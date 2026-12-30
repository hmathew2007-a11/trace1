/**
 * SpillTrace AI — One-Click "Get Live Data" Modal
 * User picks an ocean location -> clicks "Get Live Data" -> backend searches Copernicus
 * Sentinel-1, extracts real spill/vessel/dark-vessel data, and maps everything straight
 * onto the main Dashboard 3D map.
 */

window.GetLiveDataModal = function GetLiveDataModal({
  isOpen,
  onClose,
  onLiveDataReady,
  onFocusBbox
}) {
  const [regions, setRegions] = React.useState([]);
  const [selectedRegionId, setSelectedRegionId] = React.useState('north-sea');
  const [status, setStatus] = React.useState('idle'); // 'idle' | 'searching' | 'extracting' | 'done' | 'empty' | 'error'
  const [statusMessage, setStatusMessage] = React.useState('');
  const [errorMsg, setErrorMsg] = React.useState(null);
  const [lastScene, setLastScene] = React.useState(null);

  React.useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setStatus('idle');
    setStatusMessage('');
    fetch('/api/copernicus/regions')
      .then(r => r.json())
      .then(data => {
        if (data.regions && data.regions.length > 0) {
          setRegions(data.regions);
          if (!selectedRegionId) setSelectedRegionId(data.regions[0].id);
        }
      })
      .catch(() => {
        setErrorMsg('Could not load regions from backend server.');
      });
  }, [isOpen]);

  if (!isOpen) return null;

  const selectedRegion = regions.find(r => r.id === selectedRegionId);

  const handleFetchAndMap = async () => {
    if (!selectedRegion) return;
    setErrorMsg(null);
    setLastScene(null);
    setStatus('searching');
    setStatusMessage(`Searching Copernicus Sentinel-1 passes over ${selectedRegion.name}...`);

    const endDate = new Date().toISOString().slice(0, 10);
    const startDate = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    const bbox = selectedRegion.bbox;

    if (onFocusBbox) onFocusBbox(bbox);

    try {
      const searchResp = await fetch('/api/copernicus/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bbox,
          start_date: startDate,
          end_date: endDate,
          limit: 6
        })
      });
      const searchData = await searchResp.json();
      if (!searchResp.ok) {
        throw new Error(typeof searchData.detail === 'string' ? searchData.detail : JSON.stringify(searchData.detail));
      }

      const scenes = searchData.scenes || [];
      if (scenes.length === 0) {
        setStatus('empty');
        setStatusMessage('No Sentinel-1 acquisitions found in this region over the last 30 days. Try another location.');
        return;
      }

      // Prefer the newest scene that has a quicklook image available
      const chosen = scenes.find(s => s.quicklook_url) || scenes[0];
      setLastScene(chosen);
      setStatus('extracting');
      setStatusMessage(`Extracting oil spill, vessel & wind-drift data from ${chosen.satellite} (${chosen.datetime.slice(0, 16).replace('T', ' ')} UTC)...`);

      const analyzeResp = await fetch('/api/copernicus/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scene_id: chosen.id,
          bbox: chosen.bbox && chosen.bbox.length === 4 ? chosen.bbox : bbox,
          acquisition_datetime: chosen.datetime,
          region_name: selectedRegion.name,
          quicklook_url: chosen.quicklook_url || null
        })
      });
      const analyzeData = await analyzeResp.json();
      if (!analyzeResp.ok) {
        const msg = analyzeData.detail?.message || (typeof analyzeData.detail === 'string' ? analyzeData.detail : JSON.stringify(analyzeData.detail));
        throw new Error(msg);
      }

      setStatus('done');
      if (onLiveDataReady) {
        onLiveDataReady(analyzeData, selectedRegion);
      }
      onClose();
    } catch (err) {
      setStatus('error');
      setErrorMsg(err.message || 'Failed to retrieve live satellite data.');
    }
  };

  const isBusy = status === 'searching' || status === 'extracting';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 select-none">
      <div className="bg-[#111726] border border-[#26334D] w-full max-w-lg rounded-2xl shadow-2xl overflow-hidden flex flex-col font-mono text-xs text-gray-200">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#26334D] bg-[#151D2F] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse"></span>
            <div>
              <h2 className="text-sm font-bold text-white uppercase tracking-wider">Get Live Satellite Data</h2>
              <p className="text-[10px] text-gray-400 font-sans">
                Select an ocean location to fetch real Copernicus Sentinel-1 data and map it automatically.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={isBusy}
            className="text-gray-400 hover:text-white p-1 rounded cursor-pointer disabled:opacity-40"
            title="Close"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Location List */}
        <div className="p-4 space-y-2.5 bg-[#090D16] max-h-[55vh] overflow-y-auto">
          <div className="text-[10px] uppercase text-gray-400 font-bold tracking-wider px-1">
            Choose Location
          </div>
          {regions.length === 0 && !errorMsg && (
            <div className="p-4 text-center text-gray-400 text-[11px]">Loading locations...</div>
          )}
          <div className="space-y-2">
            {regions.map(region => {
              const isSelected = selectedRegionId === region.id;
              return (
                <button
                  key={region.id}
                  type="button"
                  disabled={isBusy}
                  onClick={() => setSelectedRegionId(region.id)}
                  className={`w-full text-left p-3 rounded-xl border transition-all cursor-pointer disabled:opacity-60 ${
                    isSelected
                      ? 'bg-emerald-950/40 border-emerald-500/80 shadow-md shadow-emerald-950/40'
                      : 'bg-[#151D2F] border-[#26334D] hover:border-gray-600'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`font-bold text-xs ${isSelected ? 'text-emerald-300' : 'text-gray-100'}`}>
                      {region.name}
                    </span>
                    <span className="text-[10px] text-gray-400 shrink-0">
                      {region.center.lat.toFixed(2)}°, {region.center.lng.toFixed(2)}°
                    </span>
                  </div>
                  <p className="text-[11px] text-gray-400 font-sans mt-1 leading-snug">
                    {region.description}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Progress / Error Feedback */}
          {isBusy && (
            <div className="mt-2 p-3 rounded-xl bg-cyan-950/40 border border-cyan-700/70 flex items-center gap-2.5 text-[11px] text-cyan-200 font-sans">
              <span className="w-4 h-4 border-2 border-cyan-400 border-t-transparent rounded-full animate-spin shrink-0"></span>
              <span>{statusMessage}</span>
            </div>
          )}

          {status === 'empty' && (
            <div className="mt-2 p-3 rounded-xl bg-amber-950/40 border border-amber-700/70 text-[11px] text-amber-200 font-sans">
              {statusMessage}
            </div>
          )}

          {errorMsg && (
            <div className="mt-2 p-3 rounded-xl bg-red-950/50 border border-red-800/80 text-[11px] text-red-200 font-sans">
              <strong className="font-mono text-red-400 block mb-0.5">ERROR</strong>
              {errorMsg}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3 border-t border-[#26334D] bg-[#151D2F] flex items-center justify-between gap-3">
          <div className="text-[10px] text-gray-400 font-sans truncate">
            {lastScene ? `Scene: ${lastScene.satellite}` : 'Powered by Copernicus Sentinel-1 + Open-Meteo'}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={isBusy}
              className="px-3 py-1.5 rounded-lg bg-[#182032] hover:bg-gray-800 text-gray-300 border border-[#26334D] text-xs cursor-pointer disabled:opacity-40"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleFetchAndMap}
              disabled={!selectedRegion || isBusy}
              className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold text-xs cursor-pointer shadow-md shadow-emerald-900/40 transition-colors flex items-center gap-1.5"
            >
              <span>{isBusy ? 'Processing...' : 'Get Live Data'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
