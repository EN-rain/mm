import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  ListMusic,
  Pause,
  Play,
  Shuffle,
  SkipBack,
  SkipForward,
  Speaker,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { BGM_PLAYLIST, bedroomAudio } from '../../scene/bedroomAudio';
import { MUSIC_WIDGET_RECT } from '../../scene/desktopLayout';

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

const subscribe = (cb: () => void) => bedroomAudio.subscribeMusic(cb);
const getSnapshot = () => bedroomAudio.getMusicSnapshot();

export function DesktopMusicWidget() {
  const snap = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const [showQueue, setShowQueue] = useState(false);

  useEffect(() => {
    bedroomAudio.preloadMetadata();
  }, []);

  const progressPct =
    snap.duration > 0 ? Math.min(100, Math.max(0, (snap.currentTime / snap.duration) * 100)) : 0;
  const effectiveVolume = snap.isMuted ? 0 : snap.volume;

  return (
    <aside
      aria-label="Desktop music player"
      style={{
        left: `${MUSIC_WIDGET_RECT.x}px`,
        top: `${MUSIC_WIDGET_RECT.y}px`,
        width: `${MUSIC_WIDGET_RECT.w}px`,
        height: `${MUSIC_WIDGET_RECT.h}px`,
        touchAction: 'none',
      }}
      onDragStart={(e) => e.preventDefault()}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      className="absolute z-10 box-border rounded-xl border border-white/12 bg-[#141821]/[0.95] px-3.5 py-3 text-zinc-100 shadow-[0_14px_32px_rgba(0,0,0,0.45)] select-none"
    >
      {/* Track header */}
      <div className="flex items-center gap-3">
        {/* Compact vinyl emblem */}
        <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/15 bg-[#0e1118] shadow-inner">
          <span
            aria-hidden="true"
            className="absolute inset-[5px] rounded-full border border-white/10"
          />
          <span
            aria-hidden="true"
            className="absolute inset-[9px] rounded-full border border-white/8"
          />
          <span
            aria-hidden="true"
            className="flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[#c97b96]"
          >
            <span className="h-1 w-1 rounded-full bg-[#141821]" />
          </span>
        </div>

        <div className="min-w-0 flex-1">
          <div className="truncate text-[12.5px] leading-tight font-semibold tracking-[0.01em] text-zinc-100">
            {snap.track.title}
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] text-zinc-400 tabular-nums">
            <span className="truncate">{snap.track.mood}</span>
            <span aria-hidden="true">·</span>
            <span className="shrink-0">
              {snap.trackIndex + 1}/{snap.trackCount}
            </span>
          </div>
        </div>

        {/* Subtle 3-bar level indicator */}
        <div
          aria-hidden="true"
          className="flex h-4 w-3.5 shrink-0 items-end justify-between pb-0.5"
        >
          <span
            className={`w-[2.5px] rounded-full bg-[#e29ab5]/90 transition-all ${
              snap.isPlaying ? 'music-eq-bar-1 h-3' : 'h-1 opacity-40'
            }`}
          />
          <span
            className={`w-[2.5px] rounded-full bg-[#e29ab5]/90 transition-all ${
              snap.isPlaying ? 'music-eq-bar-2 h-4' : 'h-1.5 opacity-40'
            }`}
          />
          <span
            className={`w-[2.5px] rounded-full bg-[#e29ab5]/90 transition-all ${
              snap.isPlaying ? 'music-eq-bar-3 h-2.5' : 'h-1 opacity-40'
            }`}
          />
        </div>
      </div>

      {/* Seek bar */}
      <div className="mt-3">
        <div className="relative flex h-3 items-center">
          <div className="h-[3px] w-full overflow-hidden rounded-full bg-white/12">
            <div
              className="h-full rounded-full bg-[#e29ab5] transition-[width] duration-150"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <input
            type="range"
            min={0}
            max={snap.duration > 0 ? snap.duration : 100}
            step={0.5}
            value={snap.duration > 0 ? snap.currentTime : 0}
            disabled={snap.duration <= 0}
            onChange={(e) => bedroomAudio.seek(Number(e.target.value))}
            aria-label="Seek track position"
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-default"
          />
        </div>
        <div className="mt-0.5 flex items-center justify-between font-mono text-[9.5px] text-zinc-400 tabular-nums">
          <span>{formatTime(snap.currentTime)}</span>
          <span>{snap.duration > 0 ? formatTime(snap.duration) : '--:--'}</span>
        </div>
      </div>

      {/* Transport + volume */}
      <div className="mt-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => bedroomAudio.toggleShuffle()}
            aria-pressed={snap.isShuffled}
            aria-label={snap.isShuffled ? 'Shuffle on' : 'Shuffle off'}
            title={snap.isShuffled ? 'Shuffle on' : 'Shuffle off'}
            className={`flex h-7 w-7 cursor-pointer items-center justify-center rounded-md transition-colors focus:outline-none ${
              snap.isShuffled
                ? 'bg-white/12 text-[#e29ab5]'
                : 'text-zinc-400 hover:bg-white/10 hover:text-white'
            }`}
          >
            <Shuffle className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => bedroomAudio.prevTrack()}
            aria-label="Previous track"
            title="Previous track"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-zinc-300 transition-colors hover:bg-white/10 hover:text-white focus:outline-none"
          >
            <SkipBack className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => bedroomAudio.togglePlayPause()}
            aria-label={snap.isPlaying ? 'Pause music' : 'Play music'}
            title={snap.isPlaying ? 'Pause' : 'Play'}
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-zinc-100 text-[#11141a] transition-colors hover:bg-white focus:outline-none"
          >
            {snap.isPlaying ? (
              <Pause className="h-3.5 w-3.5 fill-current" />
            ) : (
              <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
            )}
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => bedroomAudio.nextTrack()}
            aria-label="Next track"
            title="Next track"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-zinc-300 transition-colors hover:bg-white/10 hover:text-white focus:outline-none"
          >
            <SkipForward className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => bedroomAudio.setMuted(!snap.isMuted)}
            aria-label={snap.isMuted ? 'Unmute speaker' : 'Mute speaker'}
            title={snap.isMuted ? 'Unmute' : 'Mute'}
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded text-zinc-400 transition-colors hover:bg-white/10 hover:text-zinc-100 focus:outline-none"
          >
            {snap.isMuted || snap.volume <= 0.01 ? (
              <VolumeX className="h-3.5 w-3.5" />
            ) : (
              <Volume2 className="h-3.5 w-3.5" />
            )}
          </button>
          <div className="relative flex h-4 w-[58px] items-center">
            <div className="h-[3px] w-full overflow-hidden rounded-full bg-white/12">
              <div
                className="h-full rounded-full bg-zinc-200"
                style={{ width: `${Math.round(effectiveVolume * 100)}%` }}
              />
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={effectiveVolume}
              onChange={(e) => bedroomAudio.setUserVolume(Number(e.target.value))}
              aria-label="Speaker volume"
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            />
          </div>
        </div>
      </div>

      {/* Footer hairline: spatial speaker output & tracklist toggle */}
      <div className="mt-2.5 flex items-center justify-between border-t border-white/10 pt-2">
        <div className="flex items-center">
          <Speaker className="h-3 w-3 shrink-0 text-[#e29ab5]/90" aria-hidden="true" />
        </div>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setShowQueue((prev) => !prev)}
          aria-expanded={showQueue}
          aria-label="Toggle track list"
          title="Tracks"
          className={`flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors focus:outline-none ${
            showQueue
              ? 'bg-white/12 text-zinc-100'
              : 'text-zinc-400 hover:bg-white/8 hover:text-zinc-200'
          }`}
        >
          <ListMusic className="h-3 w-3" aria-hidden="true" />
          <span>Tracks</span>
        </button>
      </div>

      {/* Compact inline playlist drawer opening cleanly downward when toggled */}
      {showQueue && (
        <div
          role="listbox"
          aria-label="Piano playlist"
          className="desktop-scrollbar absolute top-[calc(100%+8px)] left-0 z-30 max-h-[208px] w-full overflow-y-auto rounded-xl border border-white/12 bg-[#141821]/[0.98] p-1.5 shadow-[0_16px_36px_rgba(0,0,0,0.6)]"
        >
          {BGM_PLAYLIST.map((item, idx) => {
            const isCurrent = idx === snap.trackIndex;
            return (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={isCurrent}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  bedroomAudio.selectTrack(idx, true);
                  setShowQueue(false);
                }}
                className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors focus:outline-none ${
                  isCurrent
                    ? 'bg-white/12 text-white'
                    : 'text-zinc-300 hover:bg-white/8 hover:text-white'
                }`}
              >
                <span className="min-w-0 truncate text-[11px] font-medium">
                  {idx + 1}. {item.title}
                </span>
                <span className="shrink-0 text-[9.5px] text-zinc-400">
                  {isCurrent && snap.isPlaying ? 'Playing' : item.mood}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </aside>
  );
}
