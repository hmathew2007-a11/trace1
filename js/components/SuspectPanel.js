/**
 * SpillTrace AI — Suspect Vessel & Evidence Scorecard Panel
 */

window.SuspectPanel = function SuspectPanel({
  suspects,
  selectedVesselId,
  onSelectVessel,
  reviewedVessels,
  onToggleReview,
  analystSignoff,
  onToggleSignoff,
  collapsed,
  setCollapsed,
  activeTab = 'suspects',
  setActiveTab,
  activeCase,
  forecast,
  forwardOffset,
  setForwardOffset,
  onOpenRoutePlanner,
  estimateData,
  onUpdateThickness,
  liveAnalysis,
  setLiveAnalysis,
  liveComparison,
  setLiveComparison,
  selectedCandidateId,
  onSelectCandidate,
  onFocusBbox,
  onPromoteLiveCase
}) {
  const [expandedVesselId, setExpandedVesselId] = React.useState(null);

  // Auto-expand card if selected from map
  React.useEffect(() => {
    if (selectedVesselId) {
      setExpandedVesselId(selectedVesselId);
    } else if (suspects.length > 0 && !expandedVesselId) {
      setExpandedVesselId(suspects[0].vessel_id);
    }
  }, [selectedVesselId, suspects]);

  const getTierColor = (tier) => {
    switch (tier?.toLowerCase()) {
      case 'high':
        return {
          badge: 'bg-red-950/80 text-red-400 border-red-700/60',
          bar: 'bg-red-500',
          text: 'text-red-400'
        };
      case 'medium':
        return {
          badge: 'bg-amber-950/80 text-amber-400 border-amber-700/60',
          bar: 'bg-amber-500',
          text: 'text-amber-400'
        };
      case 'low':
      default:
        return {
          badge: 'bg-emerald-950/80 text-emerald-400 border-emerald-700/60',
          bar: 'bg-emerald-500',
          text: 'text-emerald-400'
        };
    }
  };

  return (
    <aside className={`h-full bg-[#111726]/95 border-l border-[#26334D] flex flex-col transition-all duration-300 z-20 select-none shrink-0 ${collapsed ? 'w-11' : 'w-full md:w-[370px] lg:w-[395px]'}`}>
      {/* Panel Top Header & 3-Tab Selector */}
      <div className="p-2 border-b border-[#26334D] flex items-center justify-between gap-1.5 bg-[#151D2F]">
        {!collapsed && (
          <div className="flex items-center bg-[#090D16]/70 p-0.5 rounded-lg border border-[#26334D] flex-1 min-w-0 gap-0.5">
            <button
              onClick={() => setActiveTab && setActiveTab('suspects')}
              className={`flex-1 py-1.5 px-2 rounded-md text-[11px] font-semibold font-mono transition-all whitespace-nowrap cursor-pointer ${
                activeTab === 'suspects'
                  ? 'bg-cyan-950 text-cyan-300 border border-cyan-800/80 shadow-sm'
                  : 'bg-transparent text-gray-400 border border-transparent hover:text-gray-200'
              }`}
              title="Inspect Dark Vessels & Radar Suspects"
            >
              Suspects ({suspects.length})
            </button>

            <button
              onClick={() => setActiveTab && setActiveTab('forecast')}
              className={`flex-1 py-1.5 px-2 rounded-md text-[11px] font-semibold font-mono transition-all flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer ${
                activeTab === 'forecast'
                  ? 'bg-purple-950 text-purple-300 border border-purple-800/80 shadow-sm'
                  : 'bg-transparent text-gray-400 border border-transparent hover:text-gray-200'
              }`}
              title="Spill Movement Forecast & Eco Impact"
            >
              <span>Forecast</span>
            </button>

            <button
              onClick={() => setActiveTab && setActiveTab('estimator')}
              className={`flex-1 py-1.5 px-2 rounded-md text-[11px] font-semibold font-mono transition-all flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer ${
                activeTab === 'estimator'
                  ? 'bg-emerald-950 text-emerald-300 border border-emerald-800/80 shadow-sm'
                  : 'bg-transparent text-gray-400 border border-transparent hover:text-gray-200'
              }`}
              title="Cleanup Cost & Volume Estimator"
            >
              <span>Estimator</span>
            </button>
          </div>
        )}

        <button
          onClick={() => setCollapsed(!collapsed)}
          className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-[#1F2A42] border border-transparent hover:border-[#26334D] transition-colors shrink-0 cursor-pointer"
          title={collapsed ? 'Expand Inspector Panel' : 'Collapse Inspector Panel'}
        >
          <svg className={`w-4 h-4 transform transition-transform ${collapsed ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
          </svg>
        </button>
      </div>

      {!collapsed && (
        <>
          {activeTab === 'forecast' ? (
            <window.ForecastTab
              activeCase={activeCase}
              forecast={forecast}
              forwardOffset={forwardOffset}
              setForwardOffset={setForwardOffset}
              onOpenRoutePlanner={onOpenRoutePlanner}
              onUpdateThickness={onUpdateThickness}
            />
          ) : activeTab === 'estimator' ? (
            <window.CleanupEstimatorCard
              activeCase={activeCase}
              estimateData={estimateData}
              onUpdateThickness={onUpdateThickness}
            />
          ) : (
            <>
          {/* Global Analyst Sign-Off Control */}
          <div className="px-3 py-2 border-b border-[#26334D] bg-[#090D16]/70 flex items-center justify-between gap-2 shrink-0">
            <label htmlFor="analyst-signoff" className="flex items-center gap-2 text-xs font-mono text-gray-300 font-semibold cursor-pointer">
              <input
                type="checkbox"
                id="analyst-signoff"
                checked={analystSignoff}
                onChange={(e) => onToggleSignoff(e.target.checked)}
                className="w-4 h-4 rounded border-gray-700 bg-gray-900 text-cyan-500 focus:ring-0 cursor-pointer"
              />
              <span>Analyst Human Sign-Off</span>
            </label>
            <span className={`text-[10px] font-mono px-2 py-0.5 rounded border uppercase font-bold shrink-0 ${
              analystSignoff
                ? 'bg-emerald-950 text-emerald-400 border-emerald-800'
                : 'bg-amber-950 text-amber-400 border-amber-800'
            }`}>
              {analystSignoff ? 'Verified' : 'Pending'}
            </span>
          </div>

          {/* Suspect Vessels Scrollable List */}
          <div className="flex-1 overflow-y-auto p-2.5 space-y-2.5">
            {suspects.map((suspect, index) => {
              const isSelected = selectedVesselId === suspect.vessel_id;
              const isExpanded = expandedVesselId === suspect.vessel_id;
              const isReviewed = reviewedVessels.includes(suspect.vessel_id);
              const tierStyles = getTierColor(suspect.scorecard.confidence_tier);

              return (
                <div
                  key={suspect.vessel_id}
                  className={`rounded-xl border transition-all duration-200 ${
                    isSelected
                      ? 'bg-[#1A243A] border-cyan-500/80 shadow-lg shadow-cyan-950/30'
                      : 'bg-[#151D2F] border-[#26334D] hover:border-gray-600'
                  }`}
                >
                  {/* Card Header (Clean 2-row layout, zero overlap) */}
                  <div
                    onClick={() => {
                      onSelectVessel(suspect.vessel_id);
                      setExpandedVesselId(isExpanded ? null : suspect.vessel_id);
                    }}
                    className="p-3 cursor-pointer space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <span className="flex items-center justify-center w-6 h-6 rounded-md bg-[#0E1422] border border-[#26334D] font-mono text-[11px] font-bold text-cyan-400 shrink-0 mt-0.5">
                          #{index + 1}
                        </span>
                        <div className="min-w-0">
                          <div className={`font-bold text-xs leading-snug ${suspect.is_dark ? 'text-red-300 font-mono' : 'text-gray-100'}`}>
                            {suspect.name}
                          </div>
                          <div className="text-[11px] text-gray-400 font-mono flex items-center flex-wrap gap-1.5 mt-1">
                            {suspect.is_dark && (
                              <span className="bg-red-950 text-red-400 text-[9px] font-mono px-1.5 py-0.5 rounded border border-red-800/80 uppercase font-bold">
                                AIS Dark
                              </span>
                            )}
                            <span>{suspect.flag}</span>
                            <span className="text-gray-600">•</span>
                            <span className="truncate max-w-[155px]">{suspect.vessel_type}</span>
                          </div>
                        </div>
                      </div>

                      {/* Composite Score & Tier Badge */}
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase border ${tierStyles.badge}`}>
                          {suspect.scorecard.confidence_tier}
                        </span>
                        <span className="text-[11px] font-mono font-bold text-gray-200 whitespace-nowrap">
                          {suspect.scorecard.composite_score}% Score
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Expanded Evidence Scorecard */}
                  {isExpanded && (
                    <div className="px-3 pb-3 pt-2 border-t border-[#26334D]/80 space-y-2.5 text-xs font-mono">
                      {/* 2-Column Progress Metrics */}
                      <div className="grid grid-cols-2 gap-2.5">
                        <div className="bg-[#0E1422]/80 p-2 rounded-lg border border-[#26334D]/80">
                          <div className="flex justify-between text-[10px] mb-1.5">
                            <span className="text-gray-400">Route Overlap</span>
                            <span className="text-cyan-300 font-bold">{suspect.scorecard.route_overlap_pct}%</span>
                          </div>
                          <div className="w-full h-1.5 bg-gray-800 rounded-full overflow-hidden">
                            <div className="h-full bg-cyan-500 rounded-full" style={{ width: `${suspect.scorecard.route_overlap_pct}%` }}></div>
                          </div>
                        </div>

                        <div className="bg-[#0E1422]/80 p-2 rounded-lg border border-[#26334D]/80">
                          <div className="flex justify-between text-[10px] mb-1.5">
                            <span className="text-gray-400">Drift Match</span>
                            <span className="text-amber-400 font-bold">{suspect.scorecard.drift_match_pct}%</span>
                          </div>
                          <div className="w-full h-1.5 bg-gray-800 rounded-full overflow-hidden">
                            <div className="h-full bg-amber-500 rounded-full" style={{ width: `${suspect.scorecard.drift_match_pct}%` }}></div>
                          </div>
                        </div>
                      </div>

                      {/* 2-Column Status Indicators */}
                      <div className="grid grid-cols-2 gap-2 text-[10px]">
                        <div className="bg-[#0E1422]/80 px-2.5 py-2 rounded-lg border border-[#26334D]/80 flex flex-col gap-0.5">
                          <span className="text-gray-500 uppercase">Time Window</span>
                          <span className={suspect.scorecard.presence_window.present ? 'text-emerald-400 font-bold' : 'text-gray-500'}>
                            {suspect.scorecard.presence_window.present ? `YES (${suspect.scorecard.presence_window.duration_minutes}m)` : 'NO'}
                          </span>
                        </div>

                        <div className="bg-[#0E1422]/80 px-2.5 py-2 rounded-lg border border-[#26334D]/80 flex flex-col gap-0.5">
                          <span className="text-gray-500 uppercase">AIS Blackout</span>
                          <span className={suspect.scorecard.dark_period_flag ? 'text-red-400 font-bold' : 'text-gray-400'}>
                            {suspect.scorecard.dark_period_flag ? '⚠ Transponder Off' : 'Continuous'}
                          </span>
                        </div>
                      </div>

                      {/* Historical Record Flag */}
                      {suspect.scorecard.historical_flag && (
                        <div className="bg-red-950/35 border border-red-800/50 px-2.5 py-2 rounded-lg text-[10px] text-red-300 font-sans leading-relaxed">
                          <strong className="font-mono text-red-400 uppercase">Historical Flag: </strong>
                          {suspect.scorecard.historical_flag}
                        </div>
                      )}

                      {/* Plain-Language AI Summary */}
                      <div className="bg-[#0E1422]/80 border border-[#26334D]/80 p-2.5 rounded-lg text-[11px] text-gray-300 leading-relaxed font-sans">
                        <span className="text-cyan-400 font-semibold font-mono text-[10px] block mb-1">EVIDENCE SUMMARY</span>
                        {suspect.scorecard.summary_text}
                      </div>

                      {/* Individual Analyst Review Checkbox */}
                      <div className="flex items-center justify-between pt-1">
                        <label className="flex items-center gap-2 text-[11px] text-gray-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={isReviewed}
                            onChange={() => onToggleReview(suspect.vessel_id)}
                            className="w-3.5 h-3.5 rounded border-gray-700 bg-gray-900 text-cyan-500 focus:ring-0 cursor-pointer"
                          />
                          <span>Mark as Reviewed</span>
                        </label>
                        <span className={`text-[10px] font-bold uppercase ${isReviewed ? 'text-emerald-400' : 'text-gray-500'}`}>
                          {isReviewed ? '✓ Reviewed' : 'Pending'}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
            </>
          )}
        </>
      )}
    </aside>
  );
};
