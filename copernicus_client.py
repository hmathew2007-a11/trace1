"""
Copernicus Data Space Ecosystem (CDSE) Client
- STAC Catalog search for Sentinel-1 GRD acquisitions
- OAuth2 Client Credentials / Password authentication
- Sentinel Hub Process API retrieval of calibrated Sentinel-1 VV backscatter (dB)
"""

import io
import os
import time
import base64
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import requests
import tifffile
from PIL import Image

CDSE_TOKEN_URL = (
    "https://identity.dataspace.copernicus.eu/auth/realms/CDSE/protocol/openid-connect/token"
)
CDSE_STAC_URL = "https://sh.dataspace.copernicus.eu/catalog/v1/search"
CDSE_ODATA_URL = "https://catalogue.dataspace.copernicus.eu/odata/v1/Products"
CDSE_PROCESS_URL = "https://sh.dataspace.copernicus.eu/api/v1/process"


class CopernicusAuthError(Exception):
    """Raised when Copernicus credentials are missing or authentication fails."""


class CopernicusAPIError(Exception):
    """Raised when a Copernicus API request fails or returns invalid data."""


class CopernicusClient:
    def __init__(self) -> None:
        self._access_token: Optional[str] = None
        self._token_expires_at: float = 0.0
        self._token_grant_type: Optional[str] = None

    @property
    def client_id(self) -> str:
        return os.getenv("CDSE_CLIENT_ID", "").strip()

    @property
    def client_secret(self) -> str:
        return os.getenv("CDSE_CLIENT_SECRET", "").strip()

    @property
    def username(self) -> str:
        return os.getenv("CDSE_USERNAME", "").strip()

    @property
    def password(self) -> str:
        return os.getenv("CDSE_PASSWORD", "").strip()

    def get_auth_status(self) -> Dict[str, Any]:
        has_oauth = bool(self.client_id and self.client_secret)
        has_user_pass = bool(self.username and self.password)
        return {
            "oauth_client_configured": has_oauth,
            "user_credentials_configured": has_user_pass,
            "process_api_ready": has_oauth,
            "catalog_search_ready": True,
            "mode": "oauth_client_credentials"
            if has_oauth
            else ("password_grant" if has_user_pass else "unauthenticated_catalog_only"),
        }

    def get_access_token(self, require_oauth_client: bool = False) -> str:
        now = time.time()
        if (
            self._access_token
            and now < self._token_expires_at - 30
            and (not require_oauth_client or self._token_grant_type == "client_credentials")
        ):
            return self._access_token

        if self.client_id and self.client_secret:
            payload = {
                "grant_type": "client_credentials",
                "client_id": self.client_id,
                "client_secret": self.client_secret,
            }
            grant_used = "client_credentials"
        elif not require_oauth_client and self.username and self.password:
            payload = {
                "grant_type": "password",
                "client_id": "cdse-public",
                "username": self.username,
                "password": self.password,
            }
            grant_used = "password"
        else:
            raise CopernicusAuthError(
                "Copernicus OAuth Client credentials (CDSE_CLIENT_ID and CDSE_CLIENT_SECRET) are not configured in backend/.env. "
                "Create a free OAuth client in your Copernicus Data Space Ecosystem Dashboard (User Settings -> OAuth Clients) to enable SAR imagery retrieval."
            )

        try:
            resp = requests.post(CDSE_TOKEN_URL, data=payload, timeout=20)
        except requests.RequestException as exc:
            raise CopernicusAPIError(f"Failed to reach Copernicus identity server: {exc}") from exc

        if resp.status_code != 200:
            raise CopernicusAuthError(
                f"Copernicus OAuth authentication failed ({resp.status_code}): {resp.text[:300]}"
            )

        token_data = resp.json()
        access_token = token_data.get("access_token")
        if not access_token:
            raise CopernicusAuthError("Copernicus token response did not contain an access_token.")

        expires_in = int(token_data.get("expires_in", 300))
        self._access_token = access_token
        self._token_expires_at = now + expires_in
        self._token_grant_type = grant_used
        return access_token

    def search_sentinel1_scenes(
        self,
        bbox: List[float],
        start_date: str,
        end_date: str,
        limit: int = 15,
    ) -> Dict[str, Any]:
        """
        Search Copernicus STAC API for real Sentinel-1 GRD acquisitions.
        Falls back to CDSE OData catalog if STAC requires auth and none is configured.
        """
        if len(bbox) != 4:
            raise ValueError("bbox must be [min_lng, min_lat, max_lng, max_lat]")

        start_iso = self._normalize_iso(start_date, end_of_day=False)
        end_iso = self._normalize_iso(end_date, end_of_day=True)

        headers: Dict[str, str] = {"Content-Type": "application/json"}
        if self.client_id and self.client_secret:
            try:
                token = self.get_access_token()
                headers["Authorization"] = f"Bearer {token}"
            except CopernicusAuthError:
                pass

        stac_payload = {
            "bbox": bbox,
            "datetime": f"{start_iso}/{end_iso}",
            "collections": ["sentinel-1-grd"],
            "limit": min(max(1, limit), 30),
        }

        try:
            resp = requests.post(CDSE_STAC_URL, json=stac_payload, headers=headers, timeout=25)
            if resp.status_code == 200:
                data = resp.json()
                features = data.get("features", [])
                scenes = [self._parse_stac_feature(f) for f in features]
                scenes.sort(key=lambda s: s["datetime"], reverse=True)
                return {
                    "source": "Copernicus Data Space Ecosystem (STAC sentinel-1-grd)",
                    "authenticated": "Authorization" in headers,
                    "count": len(scenes),
                    "scenes": scenes,
                }
        except requests.RequestException:
            pass

        # Fallback to public CDSE OData v1 catalog for Sentinel-1 GRD metadata
        return self._search_odata_fallback(bbox, start_iso, end_iso, limit)

    def _search_odata_fallback(
        self, bbox: List[float], start_iso: str, end_iso: str, limit: int
    ) -> Dict[str, Any]:
        min_lng, min_lat, max_lng, max_lat = bbox
        polygon_wkt = (
            f"POLYGON(({min_lng} {min_lat},{max_lng} {min_lat},"
            f"{max_lng} {max_lat},{min_lng} {max_lat},{min_lng} {min_lat}))"
        )
        odata_filter = (
            "Collection/Name eq 'SENTINEL-1' "
            "and Attributes/OData.CSC.StringAttribute/any(att:att/Name eq 'productType' and att/OData.CSC.StringAttribute/Value eq 'GRD') "
            f"and ContentDate/Start ge {start_iso} "
            f"and ContentDate/Start le {end_iso} "
            f"and OData.CSC.Intersects(area=geography'SRID=4326;{polygon_wkt}')"
        )
        params = {
            "$filter": odata_filter,
            "$orderby": "ContentDate/Start desc",
            "$top": str(min(max(1, limit), 30)),
            "$expand": "Assets",
        }
        try:
            resp = requests.get(CDSE_ODATA_URL, params=params, timeout=25)
        except requests.RequestException as exc:
            raise CopernicusAPIError(f"Failed to query Copernicus catalog: {exc}") from exc

        if resp.status_code != 200:
            raise CopernicusAPIError(
                f"Copernicus catalog returned HTTP {resp.status_code}: {resp.text[:300]}"
            )

        items = resp.json().get("value", [])
        scenes = []
        for item in items:
            footprint = item.get("GeoFootprint") or {}
            scene_bbox = self._bbox_from_geojson(footprint) or bbox
            sat = "Sentinel-1"
            name = item.get("Name", "")
            if name.startswith("S1A"):
                sat = "Sentinel-1A"
            elif name.startswith("S1B"):
                sat = "Sentinel-1B"
            elif name.startswith("S1C"):
                sat = "Sentinel-1C"
            elif name.startswith("S1D"):
                sat = "Sentinel-1D"

            quicklook_asset_id = None
            for asset in item.get("Assets") or []:
                if str(asset.get("Type", "")).upper() == "QUICKLOOK" and asset.get("Id"):
                    quicklook_asset_id = asset["Id"]
                    break

            scenes.append(
                {
                    "id": name or item.get("Id"),
                    "odata_id": item.get("Id"),
                    "datetime": item.get("ContentDate", {}).get("Start", ""),
                    "satellite": sat,
                    "instrument_mode": "IW",
                    "polarizations": ["VV", "VH"],
                    "orbit_direction": "Unknown",
                    "bbox": scene_bbox,
                    "geometry": footprint if footprint else None,
                    "quicklook_url": f"/api/copernicus/quicklook/{quicklook_asset_id}"
                    if quicklook_asset_id
                    else None,
                    "source": "Copernicus Data Space Ecosystem (OData)",
                }
            )

        return {
            "source": "Copernicus Data Space Ecosystem (OData SENTINEL-1 GRD)",
            "authenticated": False,
            "count": len(scenes),
            "scenes": scenes,
        }

    def fetch_sar_vv_scene(
        self,
        bbox: List[float],
        acquisition_datetime: str,
        width: int = 512,
        height: int = 512,
    ) -> Tuple[np.ndarray, str, Dict[str, Any]]:
        """
        Retrieve real Sentinel-1 GRD VV backscatter (in dB) from Copernicus Process API.
        Returns (vv_db_array, preview_png_data_url, metadata).
        """
        token = self.get_access_token(require_oauth_client=True)

        dt = datetime.fromisoformat(acquisition_datetime.replace("Z", "+00:00"))
        win_from = (dt - timedelta(hours=6)).strftime("%Y-%m-%dT%H:%M:%SZ")
        win_to = (dt + timedelta(hours=6)).strftime("%Y-%m-%dT%H:%M:%SZ")

        evalscript = """//VERSION=3
function setup() {
  return {
    input: [{ bands: ["VV", "dataMask"] }],
    output: { bands: 2, sampleType: "FLOAT32" }
  };
}
function evaluatePixel(sample) {
  if (sample.dataMask === 0 || sample.VV <= 0) {
    return [-9999.0, 0.0];
  }
  let vv_db = 10.0 * Math.log10(sample.VV);
  return [vv_db, 1.0];
}"""

        payload = {
            "input": {
                "bounds": {
                    "bbox": bbox,
                    "properties": {"crs": "http://www.opengis.net/def/crs/EPSG/0/4326"},
                },
                "data": [
                    {
                        "type": "sentinel-1-grd",
                        "dataFilter": {
                            "timeRange": {"from": win_from, "to": win_to},
                            "acquisitionMode": "IW",
                        },
                        "processing": {
                            "orthorectify": True,
                            "backCoeff": "SIGMA0_ELLIPSOID",
                            "speckleFilter": {
                                "type": "LEE",
                                "windowSizeX": 5,
                                "windowSizeY": 5,
                            },
                        },
                    }
                ],
            },
            "output": {
                "width": width,
                "height": height,
                "responses": [{"identifier": "default", "format": {"type": "image/tiff"}}],
            },
            "evalscript": evalscript,
        }

        headers = {
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
            "Accept": "image/tiff",
        }

        try:
            resp = requests.post(CDSE_PROCESS_URL, json=payload, headers=headers, timeout=60)
        except requests.RequestException as exc:
            raise CopernicusAPIError(f"Failed to retrieve SAR imagery from Copernicus Process API: {exc}") from exc

        if resp.status_code == 401:
            self._access_token = None
            raise CopernicusAuthError("Copernicus OAuth token rejected (401). Check CDSE_CLIENT_ID / CDSE_CLIENT_SECRET.")
        if resp.status_code != 200:
            raise CopernicusAPIError(
                f"Copernicus Process API error ({resp.status_code}): {resp.text[:400]}"
            )

        arr = tifffile.imread(io.BytesIO(resp.content))
        if arr.ndim != 3 or arr.shape[2] < 2:
            raise CopernicusAPIError(f"Unexpected SAR GeoTIFF shape returned: {arr.shape}")

        vv_db = arr[:, :, 0].astype(np.float32)
        valid_mask = (arr[:, :, 1] > 0.5) & (vv_db > -60.0) & (vv_db < 20.0) & np.isfinite(vv_db)

        if np.sum(valid_mask) < 100:
            raise CopernicusAPIError(
                "Retrieved Sentinel-1 scene contains insufficient valid ocean pixels in the selected bounding box."
            )

        preview_data_url = self._render_sar_preview_png(vv_db, valid_mask)
        meta = {
            "width": int(vv_db.shape[1]),
            "height": int(vv_db.shape[0]),
            "valid_pixel_ratio": round(float(np.mean(valid_mask)), 3),
            "mean_vv_db": round(float(np.mean(vv_db[valid_mask])), 2),
            "min_vv_db": round(float(np.min(vv_db[valid_mask])), 2),
            "max_vv_db": round(float(np.max(vv_db[valid_mask])), 2),
        }
        return vv_db, valid_mask, preview_data_url, meta

    @staticmethod
    def _render_sar_preview_png(vv_db: np.ndarray, valid_mask: np.ndarray) -> str:
        """Render calibrated VV dB backscatter (-28 dB to -2 dB) into a transparent RGBA PNG data URL."""
        vmin, vmax = -28.0, -2.0
        norm = np.clip((vv_db - vmin) / (vmax - vmin), 0.0, 1.0)
        gray = (norm * 255.0).astype(np.uint8)

        rgba = np.zeros((vv_db.shape[0], vv_db.shape[1], 4), dtype=np.uint8)
        # Subtle cool-slate SAR tint for clear visibility over dark ocean basemap
        rgba[:, :, 0] = (gray * 0.85).astype(np.uint8)
        rgba[:, :, 1] = (gray * 0.95).astype(np.uint8)
        rgba[:, :, 2] = gray
        rgba[:, :, 3] = np.where(valid_mask, 220, 0).astype(np.uint8)

        img = Image.fromarray(rgba, mode="RGBA")
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        b64 = base64.b64encode(buf.getvalue()).decode("ascii")
        return f"data:image/png;base64,{b64}"

    @staticmethod
    def _normalize_iso(date_str: str, end_of_day: bool) -> str:
        s = date_str.strip()
        if "T" in s:
            return s if s.endswith("Z") else s + "Z"
        return f"{s}T23:59:59Z" if end_of_day else f"{s}T00:00:00Z"

    @staticmethod
    def _parse_stac_feature(feature: Dict[str, Any]) -> Dict[str, Any]:
        props = feature.get("properties", {})
        fid = feature.get("id", "")
        sat = props.get("platform", "Sentinel-1")
        if fid.startswith("S1A"):
            sat = "Sentinel-1A"
        elif fid.startswith("S1B"):
            sat = "Sentinel-1B"
        elif fid.startswith("S1C"):
            sat = "Sentinel-1C"

        return {
            "id": fid,
            "datetime": props.get("datetime", ""),
            "satellite": sat,
            "instrument_mode": props.get("sar:instrument_mode", "IW"),
            "polarizations": props.get("sar:polarizations", ["VV", "VH"]),
            "orbit_direction": props.get("sat:orbit_state", "unknown"),
            "bbox": feature.get("bbox"),
            "geometry": feature.get("geometry"),
            "source": "Copernicus Data Space Ecosystem (STAC)",
        }

    @staticmethod
    def _bbox_from_geojson(geom: Dict[str, Any]) -> Optional[List[float]]:
        coords = geom.get("coordinates")
        if not coords:
            return None
        pts: List[Tuple[float, float]] = []

        def collect(node: Any) -> None:
            if isinstance(node, (list, tuple)) and len(node) >= 2 and isinstance(node[0], (int, float)):
                pts.append((float(node[0]), float(node[1])))
            elif isinstance(node, (list, tuple)):
                for child in node:
                    collect(child)

        collect(coords)
        if not pts:
            return None
        lngs = [p[0] for p in pts]
        lats = [p[1] for p in pts]
        return [min(lngs), min(lats), max(lngs), max(lats)]
