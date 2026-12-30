/**
 * SpillTrace AI — Timeline Scrubber & Animation Controller
 */

window.TimelineScrubber = function TimelineScrubber({
  activeCase,
  timelineProgress, // 0 to 1
  setTimelineProgress,
  isPlaying,
  setIsPlaying
}) {
  const [playbackSpeed, setPlaybackSpeed] = React.useState(1); // 1x, 2x, 4x

  // Auto-play animation timer loop
  React.useEffect(() => {
    let interval = null;
    if (isPlaying) {
      interval = setInterval(() => {
        setTimelineProgress(prev => {
          const next = prev + 0.015 * playbackSpeed;
          if (next >= 1) {
            setIsPlaying(false);
            return 1;
          }
          return next;
        });
      }, 100);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [isPlaying, playbackSpeed, setTimelineProgress, setIsPlaying]);

  // Format timestamps based on timeline window
  const timeWindow = activeCase?.origin_zone?.time_window || {
    start: "2026-09-03T06:00:00Z",
    end: "2026-09-03T14:30:00Z"
  };

  const getScrubbedTimeLabel = () => {
    const startMs = new Date(timeWindow.start).getTime();
    const endMs = new Date(timeWindow.end).getTime();
    const currentMs = startMs + (endMs - startMs) * timelineProgress;
    const d = new Date(currentMs);
    return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}:${String(d.getUTCSeconds()).padStart(2, '0')} UTC`;
  };

  return (
    <footer className="h-14 bg-[#111726]/95 border-t border-[#26334D] px-3 flex items-center justify-between gap-4 z-30 select-none font-mono text-xs shadow-2xl shrink-0">
      {/* Left: Playback Controls */}
      <div className="flex items-center gap-2.5 shrink-0">
        <button
          onClick={() => {
            if (timelineProgress >= 1) setTimelineProgress(0);
            setIsPlaying(!isPlaying);
          }}
          className="w-8 h-8 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white flex items-center justify-center transition-all shadow-md shadow-cyan-600/30 cursor-pointer shrink-0"
          title={isPlaying ? "Pause Replay" : "Play Backtrack Replay"}
        >
          {isPlaying ? (
            <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 24 24">
              <path d="M6 4h4v16H6V4zm8 0h4v16h-4V4z" />
            </svg>
          ) : (
            <svg className="w-3.5 h-3.5 ml-0.5" fill="currentColor" viewBox="0 0 24 24">
              <path d="M8 5v14l11-7z" />
            </svg>
          )}
        </button>

        {/* Speed Toggle */}
        <div className="flex bg-[#182032] border border-[#26334D] rounded-lg p-0.5 text-[10px]">
          {[1, 2, 4].map(spd => (
            <button
              key={spd}
              onClick={() => setPlaybackSpeed(spd)}
              className={`px-2 py-0.5 rounded-md cursor-pointer transition-colors ${playbackSpeed === spd ? 'bg-cyan-600 text-white font-bold' : 'text-gray-400 hover:text-gray-200'}`}
            >
              {spd}x
            </button>
          ))}
        </div>
      </div>

      {/* Center: Timeline Slider */}
      <div className="flex-1 min-w-0 flex flex-col justify-center gap-1">
        <div className="flex justify-between items-center text-[10px] text-gray-400 gap-2">
          <span className="whitespace-nowrap hidden sm:inline">Release: {timeWindow.start.slice(11, 16)} UTC</span>
          <span className="text-cyan-400 font-bold tracking-wider text-[11px] whitespace-nowrap mx-auto sm:mx-0">
            ▶ {getScrubbedTimeLabel()}
          </span>
          <span className="whitespace-nowrap hidden sm:inline">Detection: {timeWindow.end.slice(11, 16)} UTC</span>
        </div>

        <div className="relative flex items-center">
          <input
            type="range"
            min="0"
            max="1"
            step="0.001"
            value={timelineProgress}
            onChange={(e) => {
              setTimelineProgress(parseFloat(e.target.value));
              if (isPlaying) setIsPlaying(false);
            }}
            className="w-full h-1.5 bg-[#182032] rounded-lg appearance-none cursor-pointer accent-cyan-400 border border-[#26334D]"
          />
        </div>
      </div>

      {/* Right: Reset / Jump Buttons */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          onClick={() => {
            setTimelineProgress(0);
            setIsPlaying(false);
          }}
          className="px-2.5 py-1 bg-[#182032] hover:bg-[#1F2A42] text-gray-300 border border-[#26334D] rounded-lg text-[11px] transition-colors whitespace-nowrap cursor-pointer"
        >
          Reset
        </button>
        <button
          onClick={() => {
            setTimelineProgress(1);
            setIsPlaying(false);
          }}
          className="px-2.5 py-1 bg-[#182032] hover:bg-[#1F2A42] text-gray-300 border border-[#26334D] rounded-lg text-[11px] transition-colors whitespace-nowrap cursor-pointer"
        >
          Jump to End
        </button>
      </div>
    </footer>
  );
};
