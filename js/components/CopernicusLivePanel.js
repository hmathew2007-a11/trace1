/**
 * SpillTrace AI — Live Copernicus Sentinel-1 SAR Search, Detection & Comparison Panel
 * Connects strictly to the real backend (/api/copernicus/*). Never fabricates detections.
 */

window.CopernicusLivePanel = function CopernicusLivePanel({
  embedded = false,
  liveAnalysis,
  setLiveAnalysis,
  liveComparison,
  setLiveComparison,
  selectedCandidateId,
  onSelectCandidate,
  onFocusBbox,
  onPromoteLiveCase,
  onGoToTab = null,
  onOpenRoutePlanner = null
}) {
  const [health, setHealth] = React.useState(null);
  const [regions, setRegions] = React.useState([]);
  const [selectedRegionId, setSelectedRegionId] = React.useState('north-sea');
  const [customBbox, setCustomBbox] = React.useState({
    minLng: '1.80',
    minLat: '56.15',
    maxLng: '2.55',
    maxLat: '56.75'
  });

  const todayStr = new Date().toISOString().slice(0, 10);
  const twoWeeksAgoStr = new Date(Date.now() - 14 * 86400000).toISOString().slice(0, 10);
  const [startDate, setStartDate] = React.useState(twoWeeksAgoStr);
  const [endDate, setEndDate] = React.useState(todayStr);

  const [scenes, setScenes] = React.useState([]);
  const [searchMeta, setSearchMeta] = React.useState(null);
  const [searching, setSearching] = React.useState(false);
  const [analyzingId, setAnalyzingId] = React.useState(null);
  const [comparing, setComparing] = React.useState(false);
  const [compareIds, setCompareIds] = React.useState([]);
  const [errorMsg, setErrorMsg] = React.useState(null);
  const [authSetupInfo, setAuthSetupInfo] = React.useState(null);

  React.useEffect(() => {
    fetch('/api/health')
      .then(r => r.json())
      .then(data => setHealth(data))
      .catch(() => setHealth({ status: 'unreachable' }));

    fetch('/api/copernicus/regions')
      .then(r => r.json())
      .then(data => {
        if (data.regions && data.regions.length > 0) {
          setRegions(data.regions);
        }
      })
      .catch(() => {});
  }, []);

  const handleRegionChange = (regionId) => {
    setSelectedRegionId(regionId);
    const found = regions.find(r => r.id === regionId);
    if (found) {
      setCustomBbox({
        minLng: String(found.bbox[0]),
        minLat: String(found.bbox[1]),
        maxLng: String(found.bbox[2]),
        maxLat: String(found.bbox[3])
      });
      if (onFocusBbox) onFocusBbox(found.bbox);
    }
  };

  const getActiveBbox = () => [
    parseFloat(customBbox.minLng),
    parseFloat(customBbox.minLat),
    parseFloat(customBbox.maxLng),
    parseFloat(customBbox.maxLat)
  ];

  const handleSearchScenes = async (e) => {
    e.preventDefault();
    setSearching(true);
    setErrorMsg(null);
    setAuthSetupInfo(null);
    setScenes([]);
    setCompareIds([]);

    const bbox = getActiveBbox();
    if (bbox.some(isNaN)) {
      setErrorMsg('Invalid bounding box coordinates.');
      setSearching(false);
      return;
    }

    if (onFocusBbox) onFocusBbox(bbox);

    try {
      const resp = await fetch('/api/copernicus/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bbox,
          start_date: startDate,
          end_date: endDate,
          limit: 12
        })
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail));
      }
      setScenes(data.scenes || []);
      setSearchMeta({
        source: data.source,
        count: data.count,
        authenticated: data.authenticated
      });
    } catch (err) {
      setErrorMsg(`Catalog search failed: ${err.message}`);
    } finally {
      setSearching(false);
    }
  };

  const handleAnalyzeScene = async (scene) => {
    setAnalyzingId(scene.id);
    setErrorMsg(null);
    setAuthSetupInfo(null);
    setLiveComparison(null);

    const bbox = scene.bbox && scene.bbox.length === 4 ? scene.bbox : getActiveBbox();
    const regionObj = regions.find(r => r.id === selectedRegionId);

    try {
      const resp = await fetch('/api/copernicus/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scene_id: scene.id,
          bbox,
          acquisition_datetime: scene.datetime,
          region_name: regionObj ? regionObj.name : 'Custom Ocean Region',
          quicklook_url: scene.quicklook_url || null
        })
      });
      const data = await resp.json();
      if (!resp.ok) {
        if (resp.status === 401 && data.detail && data.detail.error_code === 'COPERNICUS_AUTH_REQUIRED') {
          setAuthSetupInfo(data.detail);
          return;
        }
        throw new Error(typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail));
      }
      setLiveAnalysis(data);
      if (data.candidates && data.candidates.length > 0 && onSelectCandidate) {
        onSelectCandidate(data.candidates[0]);
      }
      if (data.live_case && onPromoteLiveCase) {
        onPromoteLiveCase(data.live_case, data.forward_forecast, false);
      }
    } catch (err) {
      setErrorMsg(`SAR analysis failed: ${err.message}`);
    } finally {
      setAnalyzingId(null);
    }
  };

  const toggleCompareScene = (sceneId) => {
    setCompareIds(prev => {
      if (prev.includes(sceneId)) return prev.filter(id => id !== sceneId);
      if (prev.length >= 2) return [prev[1], sceneId];
      return [...prev, sceneId];
    });
  };

  const handleCompareScenes = async () => {
    if (compareIds.length !== 2) return;
    const sA = scenes.find(s => s.id === compareIds[0]);
    const sB = scenes.find(s => s.id === compareIds[1]);
    if (!sA || !sB) return;

    setComparing(true);
    setErrorMsg(null);
    setAuthSetupInfo(null);

    const bbox = getActiveBbox();
    const regionObj = regions.find(r => r.id === selectedRegionId);

    try {
      const resp = await fetch('/api/copernicus/compare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bbox,
          scene_a_id: sA.id,
          scene_a_datetime: sA.datetime,
          scene_b_id: sB.id,
          scene_b_datetime: sB.datetime,
          region_name: regionObj ? regionObj.name : 'Custom Ocean Region'
        })
      });
      const data = await resp.json();
      if (!resp.ok) {
        if (resp.status === 401 && data.detail && data.detail.error_code === 'COPERNICUS_AUTH_REQUIRED') {
          setAuthSetupInfo(data.detail);
          return;
        }
        throw new Error(typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail));
      }
      setLiveComparison(data);
      setLiveAnalysis(data.scene_b);
    } catch (err) {
      setErrorMsg(`Date comparison failed: ${err.message}`);
    } finally {
      setComparing(false);
    }
  };

  const handlePreviewQuicklookOnMap = (scene) => {
    if (!scene.quicklook_url) return;
    setLiveComparison(null);
    setLiveAnalysis({
      is_live_data: true,
      is_quicklook_only: true,
      data_classification: 'COPERNICUS SENTINEL-1 QUICKLOOK',
      source: scene.source || 'Copernicus Data Space Ecosystem (OData)',
      scene_id: scene.id,
      acquisition_datetime: scene.datetime,
      bbox: scene.bbox && scene.bbox.length === 4 ? scene.bbox : getActiveBbox(),
      sar_preview_data_url: scene.quicklook_url,
      wind_context: null,
      detection_summary: {
        possible_spill_count: 0,
        lookalike_count: 0,
        total_affected_area_km2: 0
      },
      candidates: []
    });
  };

  const isProcessReady = health?.copernicus?.process_api_ready;

  const Wrapper = embedded ? 'div' : 'aside';
  const wrapperClass = embedded
    ? 'flex-1 flex flex-col overflow-hidden select-none font-mono text-xs'
    : 'h-full w-full md:w-[410px] lg:w-[435px] bg-[#111726]/95 border-l border-[#26334D] flex flex-col z-20 select-none shrink-0 font-mono text-xs';

  return (
    <Wrapper className={wrapperClass}>
      {/* Header */}
      <div className="px-3 py-2 border-b border-[#26334D] bg-[#151D2F]/80 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className={`w-2 h-2 rounded-full shrink-0 ${isProcessReady ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`}></span>
          <div className="truncate">
            <div className="font-bold text-gray-100 text-[11px] uppercase tracking-wider">Step 1: Live Copernicus SAR</div>
            <div className="text-[10px] text-gray-400 font-sans truncate">
              {isProcessReady
                ? 'Sentinel-1 Process API Connected'
                : 'Live Catalog & Quicklook Extraction Ready'}
            </div>
          </div>
        </div>
        {liveAnalysis && (
          <button
            onClick={() => {
              setLiveAnalysis(null);
              setLiveComparison(null);
            }}
            className="px-2 py-1 rounded bg-[#182032] hover:bg-gray-800 text-gray-300 border border-[#26334D] text-[10px] cursor-pointer whitespace-nowrap"
          >
            Clear
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {/* Region & Date Search Form */}
        <form onSubmit={handleSearchScenes} className="bg-[#151D2F] border border-[#26334D] rounded-xl p-3 space-y-2.5">
          <div className="text-[10px] uppercase text-cyan-400 font-bold tracking-wider">
            1. Select Ocean Region & Date Range
          </div>

          <select
            value={selectedRegionId}
            onChange={(e) => handleRegionChange(e.target.value)}
            className="w-full bg-[#0E1422] text-gray-200 border border-[#26334D] rounded-lg px-2.5 py-1.5 text-xs focus:outline-none focus:border-cyan-500"
          >
            {regions.map(r => (
              <option key={r.id} value={r.id}>{r.name}</option>
            ))}
            <option value="custom">Custom Bounding Box</option>
          </select>

          <div className="grid grid-cols-4 gap-1.5 text-[10px]">
            <div>
              <label className="text-gray-500 block mb-0.5">Min Lng</label>
              <input
                type="number"
                step="0.01"
                value={customBbox.minLng}
                onChange={(e) => { setSelectedRegionId('custom'); setCustomBbox({ ...customBbox, minLng: e.target.value }); }}
                className="w-full bg-[#0E1422] text-gray-200 border border-[#26334D] rounded px-1.5 py-1"
              />
            </div>
            <div>
              <label className="text-gray-500 block mb-0.5">Min Lat</label>
              <input
                type="number"
                step="0.01"
                value={customBbox.minLat}
                onChange={(e) => { setSelectedRegionId('custom'); setCustomBbox({ ...customBbox, minLat: e.target.value }); }}
                className="w-full bg-[#0E1422] text-gray-200 border border-[#26334D] rounded px-1.5 py-1"
              />
            </div>
            <div>
              <label className="text-gray-500 block mb-0.5">Max Lng</label>
              <input
                type="number"
                step="0.01"
                value={customBbox.maxLng}
                onChange={(e) => { setSelectedRegionId('custom'); setCustomBbox({ ...customBbox, maxLng: e.target.value }); }}
                className="w-full bg-[#0E1422] text-gray-200 border border-[#26334D] rounded px-1.5 py-1"
              />
            </div>
            <div>
              <label className="text-gray-500 block mb-0.5">Max Lat</label>
              <input
                type="number"
                step="0.01"
                value={customBbox.maxLat}
                onChange={(e) => { setSelectedRegionId('custom'); setCustomBbox({ ...customBbox, maxLat: e.target.value }); }}
                className="w-full bg-[#0E1422] text-gray-200 border border-[#26334D] rounded px-1.5 py-1"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 text-[10px]">
            <div>
              <label className="text-gray-500 block mb-0.5">From Date</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full bg-[#0E1422] text-gray-200 border border-[#26334D] rounded px-2 py-1"
              />
            </div>
            <div>
              <label className="text-gray-500 block mb-0.5">To Date</label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full bg-[#0E1422] text-gray-200 border border-[#26334D] rounded px-2 py-1"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={searching}
            className="w-full py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-60 text-white font-bold text-xs transition-colors cursor-pointer flex items-center justify-center gap-2"
          >
            {searching ? (
              <>
                <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                <span>Searching Copernicus Catalog...</span>
              </>
            ) : (
              <span>Search Sentinel-1 Imagery</span>
            )}
          </button>
        </form>

        {/* Error or Auth Setup Box */}
        {errorMsg && (
          <div className="bg-red-950/60 border border-red-800/80 rounded-xl p-3 text-[11px] text-red-200 font-sans">
            <strong className="font-mono text-red-400 block mb-1">ERROR</strong>
            {errorMsg}
          </div>
        )}

        {authSetupInfo && (
          <div className="bg-amber-950/50 border border-amber-700/80 rounded-xl p-3 text-[11px] text-amber-100 font-sans space-y-2">
            <div className="font-mono font-bold text-amber-300 uppercase text-[10px]">
              Copernicus OAuth Credentials Required
            </div>
            <p className="text-amber-200/90 leading-relaxed">{authSetupInfo.message}</p>
            <ol className="list-decimal list-inside space-y-1 text-amber-200 text-[11px]">
              {(authSetupInfo.setup_steps || []).map((step, idx) => (
                <li key={idx}>{step}</li>
              ))}
            </ol>
          </div>
        )}

        {/* Search Results: Real Sentinel-1 Scenes */}
        {searchMeta && (
          <div className="bg-[#151D2F] border border-[#26334D] rounded-xl p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[10px] uppercase text-cyan-400 font-bold">
                2. Real Acquisitions ({searchMeta.count})
              </div>
              {compareIds.length === 2 && (
                <button
                  onClick={handleCompareScenes}
                  disabled={comparing}
                  className="px-2 py-1 rounded bg-purple-600 hover:bg-purple-500 text-white text-[10px] font-bold cursor-pointer whitespace-nowrap"
                >
                  {comparing ? 'Comparing...' : 'Compare 2 Dates'}
                </button>
              )}
            </div>
            <div className="text-[10px] text-gray-500 font-sans truncate" title={searchMeta.source}>
              Source: {searchMeta.source}
            </div>

            {scenes.length === 0 ? (
              <div className="p-3 bg-[#0E1422] rounded-lg border border-[#26334D] text-gray-400 text-[11px] font-sans">
                No Sentinel-1 GRD acquisitions found in this region and date range. Try expanding the date window.
              </div>
            ) : (
              <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
                {scenes.map(scene => {
                  const isAnalyzing = analyzingId === scene.id;
                  const isCompared = compareIds.includes(scene.id);
                  const isActive = liveAnalysis?.scene_id === scene.id;
                  return (
                    <div
                      key={scene.id}
                      className={`p-2 rounded-lg border text-[11px] space-y-1.5 ${
                        isActive
                          ? 'bg-[#1A243A] border-cyan-500/80'
                          : 'bg-[#0E1422] border-[#26334D]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        {scene.quicklook_url && (
                          <img
                            src={scene.quicklook_url}
                            alt={`Sentinel-1 ${scene.id}`}
                            className="w-10 h-10 rounded object-cover border border-[#26334D] bg-black shrink-0"
                            title="Live Copernicus Sentinel-1 source image (used for data extraction)"
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="font-bold text-gray-100 truncate">
                            {scene.datetime ? scene.datetime.replace('T', ' ').slice(0, 19) + ' UTC' : 'Unknown Date'}
                          </div>
                          <div className="text-[10px] text-gray-400 truncate">
                            {scene.satellite} • {scene.instrument_mode || 'IW'} • {(scene.polarizations || ['VV']).join('/')}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <label className="flex items-center gap-1 text-[10px] text-gray-400 cursor-pointer" title="Select for 2-date comparison">
                            <input
                              type="checkbox"
                              checked={isCompared}
                              onChange={() => toggleCompareScene(scene.id)}
                              className="rounded border-gray-700 bg-gray-900 text-purple-500"
                            />
                            <span>Cmp</span>
                          </label>
                          <button
                            onClick={() => handleAnalyzeScene(scene)}
                            disabled={!!analyzingId}
                            className="px-2.5 py-1 rounded bg-cyan-950 hover:bg-cyan-900 text-cyan-300 border border-cyan-700/80 text-[10px] font-bold cursor-pointer whitespace-nowrap"
                          >
                            {isAnalyzing ? 'Extracting...' : 'Extract & Mark'}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Date Comparison Summary */}
        {liveComparison && (
          <div className="bg-purple-950/30 border border-purple-700/70 rounded-xl p-3 space-y-2">
            <div className="text-[10px] uppercase text-purple-300 font-bold">
              Multi-Date Observation Comparison
            </div>
            <div className="grid grid-cols-2 gap-2 text-[10px]">
              <div className="bg-[#0E1422] p-2 rounded border border-[#26334D]">
                <div className="text-gray-400">Date A</div>
                <div className="text-gray-100 font-bold">{liveComparison.scene_a.acquisition_datetime.slice(0, 16)}</div>
                <div className="text-cyan-300">{liveComparison.scene_a.detection_summary.candidate_count} candidates • {liveComparison.comparison.total_area_a_km2} km²</div>
              </div>
              <div className="bg-[#0E1422] p-2 rounded border border-[#26334D]">
                <div className="text-gray-400">Date B</div>
                <div className="text-gray-100 font-bold">{liveComparison.scene_b.acquisition_datetime.slice(0, 16)}</div>
                <div className="text-cyan-300">{liveComparison.scene_b.detection_summary.candidate_count} candidates • {liveComparison.comparison.total_area_b_km2} km²</div>
              </div>
            </div>
            <div className="text-[11px] text-purple-200">
              Area Change: <strong>{liveComparison.comparison.area_delta_km2 >= 0 ? '+' : ''}{liveComparison.comparison.area_delta_km2} km²</strong> ({liveComparison.comparison.candidate_count_delta >= 0 ? '+' : ''}{liveComparison.comparison.candidate_count_delta} candidates)
            </div>
          </div>
        )}

        {/* Live Detection Results */}
        {liveAnalysis && (
          <div className="bg-[#151D2F] border border-emerald-700/60 rounded-xl p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-700/80 text-[9px] font-bold uppercase">
                {liveAnalysis.data_classification}
              </span>
              <span className="text-[10px] text-gray-400">
                {liveAnalysis.acquisition_datetime.slice(0, 16).replace('T', ' ')} UTC
              </span>
            </div>

            {liveAnalysis.live_case && (
              <div className="grid grid-cols-3 gap-1.5 pt-0.5">
                {onGoToTab && (
                  <button
                    onClick={() => onGoToTab('suspects')}
                    className="py-1.5 px-2 rounded-lg bg-cyan-950 hover:bg-cyan-900 text-cyan-300 border border-cyan-700/80 text-[10px] font-bold cursor-pointer truncate"
                  >
                    2. Suspects →
                  </button>
                )}
                {onGoToTab && (
                  <button
                    onClick={() => onGoToTab('forecast')}
                    className="py-1.5 px-2 rounded-lg bg-purple-950 hover:bg-purple-900 text-purple-300 border border-purple-700/80 text-[10px] font-bold cursor-pointer truncate"
                  >
                    3. Forecast →
                  </button>
                )}
                {onOpenRoutePlanner && (
                  <button
                    onClick={onOpenRoutePlanner}
                    className="py-1.5 px-2 rounded-lg bg-blue-950 hover:bg-blue-900 text-blue-200 border border-blue-700/80 text-[10px] font-bold cursor-pointer truncate"
                  >
                    4. Route →
                  </button>
                )}
              </div>
            )}

            {/* Retrieved Satellite Image Preview */}
            {liveAnalysis.sar_preview_data_url && (
              <div className="bg-[#090D16] border border-[#26334D] rounded-lg overflow-hidden">
                <img
                  src={liveAnalysis.sar_preview_data_url}
                  alt={`Sentinel-1 SAR ${liveAnalysis.scene_id}`}
                  className="w-full max-h-48 object-contain bg-black"
                />
                <div className="px-2.5 py-1.5 text-[10px] text-gray-400 border-t border-[#26334D] flex items-center justify-between gap-2">
                  <span className="truncate">{liveAnalysis.scene_id}</span>
                  <span className="text-emerald-400 shrink-0">Data Source Only</span>
                </div>
              </div>
            )}

            {/* Summary KPIs */}
            <div className="grid grid-cols-4 gap-1.5 text-center">
              <div className="bg-[#0E1422] p-1.5 rounded-lg border border-[#26334D]">
                <div className="text-[9px] text-gray-400 uppercase">Spills</div>
                <div className="text-xs font-bold text-amber-400">{liveAnalysis.detection_summary.possible_spill_count}</div>
              </div>
              <div className="bg-[#0E1422] p-1.5 rounded-lg border border-[#26334D]">
                <div className="text-[9px] text-gray-400 uppercase">Dark Vsl</div>
                <div className="text-xs font-bold text-red-400">{liveAnalysis.detection_summary.dark_vessel_count || 0}</div>
              </div>
              <div className="bg-[#0E1422] p-1.5 rounded-lg border border-[#26334D]">
                <div className="text-[9px] text-gray-400 uppercase">Vessels</div>
                <div className="text-xs font-bold text-sky-400">{liveAnalysis.detection_summary.vessel_target_count || 0}</div>
              </div>
              <div className="bg-[#0E1422] p-1.5 rounded-lg border border-[#26334D]">
                <div className="text-[9px] text-gray-400 uppercase">Area</div>
                <div className="text-xs font-bold text-cyan-300">{liveAnalysis.detection_summary.total_affected_area_km2} km²</div>
              </div>
            </div>

            {/* Wind & Ocean Context */}
            <div className="bg-[#0E1422] p-2 rounded-lg border border-[#26334D] text-[10px] space-y-1">
              <div className="text-gray-400 uppercase font-bold">Wind & Sea-State Context</div>
              {liveAnalysis.wind_context?.available ? (
                <div className="text-gray-200">
                  Wind: <strong className="text-cyan-300">{liveAnalysis.wind_context.wind_speed_ms} m/s ({liveAnalysis.wind_context.wind_speed_knots} kts)</strong>
                  {liveAnalysis.wind_context.wave_height_m !== null && (
                    <span> • Waves: <strong className="text-cyan-300">{liveAnalysis.wind_context.wave_height_m} m</strong></span>
                  )}
                  <div className="text-gray-400 mt-0.5 font-sans">{liveAnalysis.wind_context.regime}</div>
                </div>
              ) : (
                <div className="text-amber-300 font-sans">Weather/wind data unavailable for this timestamp.</div>
              )}
            </div>

            {/* Candidate List */}
            <div className="space-y-2">
              <div className="text-[10px] uppercase text-gray-400 font-bold">
                Detected Candidates ({liveAnalysis.candidates.length})
              </div>

              {liveAnalysis.candidates.length === 0 ? (
                <div className="p-2.5 bg-[#0E1422] rounded-lg border border-[#26334D] text-emerald-300 text-[11px] font-sans">
                  No significant oil-slick anomalies detected in this Sentinel-1 scene.
                </div>
              ) : (
                liveAnalysis.candidates.map(cand => {
                  const isSel = selectedCandidateId === cand.candidate_id;
                  return (
                    <div
                      key={cand.candidate_id}
                      onClick={() => onSelectCandidate && onSelectCandidate(cand)}
                      className={`p-2.5 rounded-lg border cursor-pointer transition-all space-y-1.5 ${
                        isSel
                          ? 'bg-[#1A243A] border-cyan-500'
                          : 'bg-[#0E1422] border-[#26334D] hover:border-gray-600'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-bold text-gray-100 text-[11px]">{cand.classification}</div>
                          <div className="text-[10px] text-gray-400">
                            {cand.centroid.lat.toFixed(4)}°, {cand.centroid.lng.toFixed(4)}° • {cand.area_km2} km²
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                            cand.confidence_tier === 'High'
                              ? 'bg-red-950 text-red-300 border-red-700'
                              : cand.confidence_tier === 'Medium'
                              ? 'bg-amber-950 text-amber-300 border-amber-700'
                              : 'bg-gray-800 text-gray-300 border-gray-600'
                          }`}>
                            {cand.confidence_pct}% Conf
                          </div>
                          <div className="text-[9px] text-gray-500 mt-0.5">±{cand.uncertainty_pct}% uncert.</div>
                        </div>
                      </div>

                      <div className="text-[10px] text-gray-400 flex gap-3">
                        <span>Contrast: <strong className="text-cyan-300">{cand.metrics.contrast_db} dB</strong></span>
                        <span>VV: <strong className="text-gray-200">{cand.metrics.mean_vv_db} dB</strong></span>
                        <span>Elong: <strong className="text-gray-200">{cand.metrics.elongation_ratio}:1</strong></span>
                      </div>

                      {cand.lookalike_warnings.length > 0 && (
                        <div className="text-[10px] text-amber-300/90 font-sans">
                          ⚠ {cand.lookalike_warnings[0]}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Detected Vessels, Containers & Probable Dark Vessels */}
            {liveAnalysis.vessel_targets && liveAnalysis.vessel_targets.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <div className="text-[10px] uppercase text-gray-400 font-bold">
                  Radar Targets: Containers / Vessels / Dark ({liveAnalysis.vessel_targets.length})
                </div>
                <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                  {liveAnalysis.vessel_targets.map(tgt => (
                    <div
                      key={tgt.target_id}
                      onClick={() => onSelectCandidate && onSelectCandidate({ centroid: tgt.location })}
                      className={`p-2 rounded-lg border cursor-pointer transition-all text-[10px] flex items-center justify-between gap-2 ${
                        tgt.is_dark_vessel_candidate
                          ? 'bg-red-950/30 border-red-800/70 hover:border-red-500'
                          : 'bg-[#0E1422] border-[#26334D] hover:border-sky-500/70'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className={`font-bold truncate ${tgt.is_dark_vessel_candidate ? 'text-red-300' : 'text-sky-300'}`}>
                          {tgt.target_type}
                        </div>
                        <div className="text-gray-400">
                          {tgt.location.lat.toFixed(4)}°, {tgt.location.lng.toFixed(4)}° • SNR +{tgt.clutter_snr_db} dB
                        </div>
                      </div>
                      {tgt.is_dark_vessel_candidate && (
                        <span className="px-1.5 py-0.5 rounded bg-red-950 text-red-300 border border-red-700 text-[9px] font-bold shrink-0">
                          {tgt.distance_to_spill_km} km
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </Wrapper>
  );
};
