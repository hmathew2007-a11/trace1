"""
End-to-end verification tests for SpillTrace AI Backend & SAR Detection Pipeline.
"""
import numpy as np
import requests
from sar_detector import detect_oil_spills_from_sar

BASE = "http://localhost:8080"


def test_api_endpoints():
    r = requests.get(f"{BASE}/api/health", timeout=10)
    assert r.status_code == 200, r.text
    health = r.json()
    print("[PASS] /api/health:", health["status"], "| mode:", health["copernicus"]["mode"])

    r = requests.get(f"{BASE}/api/copernicus/regions", timeout=10)
    assert r.status_code == 200, r.text
    regions = r.json()["regions"]
    print(f"[PASS] /api/copernicus/regions: {len(regions)} regions loaded")

    # Real Copernicus Sentinel-1 catalog search (last 30 days over North Sea)
    r = requests.post(
        f"{BASE}/api/copernicus/search",
        json={
            "bbox": [1.80, 56.15, 2.55, 56.75],
            "start_date": "2026-11-25",
            "end_date": "2026-12-27",
            "limit": 5,
        },
        timeout=30,
    )
    assert r.status_code == 200, r.text
    search_res = r.json()
    print(
        f"[PASS] /api/copernicus/search (REAL CDSE): {search_res['count']} Sentinel-1 scenes found via {search_res['source']}"
    )
    if search_res["scenes"]:
        s0 = search_res["scenes"][0]
        print("       Latest scene:", s0["id"], "|", s0["datetime"])

        # Test graceful auth error handling when CDSE_CLIENT_ID is not yet configured
        r = requests.post(
            f"{BASE}/api/copernicus/analyze",
            json={
                "scene_id": s0["id"],
                "bbox": [1.80, 56.15, 2.55, 56.75],
                "acquisition_datetime": s0["datetime"],
            },
            timeout=20,
        )
        if not health["copernicus"]["process_api_ready"]:
            assert r.status_code == 401, f"Expected 401, got {r.status_code}: {r.text}"
            print("[PASS] /api/copernicus/analyze graceful 401 auth prompt verified")
        else:
            assert r.status_code == 200, r.text
            print("[PASS] /api/copernicus/analyze live Sentinel-1 SAR analysis succeeded")


def test_sar_detector_unit():
    rng = np.random.default_rng(42)
    vv_db = rng.normal(loc=-11.5, scale=0.8, size=(256, 256)).astype(np.float32)
    valid = np.ones((256, 256), dtype=bool)

    # Inject an elongated dark slick (-19.5 dB)
    for i in range(60, 170):
        j_center = int(80 + (i - 60) * 0.45)
        vv_db[i, j_center - 4 : j_center + 4] = -19.5

    wind_good = {"available": True, "wind_speed_ms": 5.5}
    res_good = detect_oil_spills_from_sar(vv_db, valid, [1.8, 56.15, 2.55, 56.75], wind_good)
    assert res_good["candidate_count"] >= 1, "Expected elongated slick candidate"
    c0 = res_good["candidates"][0]
    assert c0["confirmed"] is False
    assert len(c0["polygon"]) >= 4
    print(
        f"[PASS] SAR detector (5.5 m/s wind): {c0['classification']} | conf={c0['confidence_pct']}% | area={c0['area_km2']} km2"
    )

    # Same dark feature under low wind (<2.5 m/s) should be downgraded as lookalike risk
    wind_low = {"available": True, "wind_speed_ms": 1.4}
    res_low = detect_oil_spills_from_sar(vv_db, valid, [1.8, 56.15, 2.55, 56.75], wind_low)
    c_low = res_low["candidates"][0]
    assert c_low["confidence"] < c0["confidence"], "Low wind should penalize confidence"
    print(
        f"[PASS] SAR detector (1.4 m/s low-wind filter): {c_low['classification']} | conf={c_low['confidence_pct']}%"
    )


if __name__ == "__main__":
    test_sar_detector_unit()
    test_api_endpoints()
