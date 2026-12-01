import { speakerSpatialAudio } from './speakerSpatialAudio';

export interface BgmTrack {
  id: string;
  title: string;
  artist: string;
  mood: string;
  src: string;
}

export const BGM_PLAYLIST: readonly BgmTrack[] = [
  {
    id: 'gymnopedie-no-1',
    title: 'Gymnopédie No. 1',
    artist: 'Erik Satie',
    mood: 'Solo Piano',
    src: '/assets/audio/bgm-gymnopedie.mp3',
  },
  {
    id: 'clair-de-lune',
    title: 'Clair de Lune',
    artist: 'Claude Debussy',
    mood: 'Moonlit Piano',
    src: '/assets/audio/bgm-clair-de-lune.mp3',
  },
  {
    id: 'nocturne-op-9-no-2',
    title: 'Nocturne Op. 9, No. 2',
    artist: 'Frédéric Chopin',
    mood: 'Evening Piano',
    src: '/assets/audio/bgm-nocturne.mp3',
  },
  {
    id: 'arabesque-no-1',
    title: 'Arabesque No. 1',
    artist: 'Claude Debussy',
    mood: 'Flowing Piano',
    src: '/assets/audio/bgm-arabesque.mp3',
  },
  {
    id: 'gnossienne-no-1',
    title: 'Gnossienne No. 1',
    artist: 'Erik Satie',
    mood: 'Calm Piano',
    src: '/assets/audio/bgm-gnossienne.mp3',
  },
  {
    id: 'moonlight-adagio',
    title: 'Moonlight Sonata (Adagio)',
    artist: 'Ludwig van Beethoven',
    mood: 'Late Night Piano',
    src: '/assets/audio/bgm-moonlight.mp3',
  },
  {
    id: 'traumerei-op-15',
    title: 'Träumerei, Op. 15 No. 7',
    artist: 'Robert Schumann',
    mood: 'Dreamy Piano',
    src: '/assets/audio/bgm-traumerei.mp3',
  },
  {
    id: 'raindrop-prelude',
    title: 'Raindrop Prelude, Op. 28',
    artist: 'Frédéric Chopin',
    mood: 'Soft Rain Piano',
    src: '/assets/audio/bgm-raindrop.mp3',
  },
  {
    id: 'prelude-bwv-846',
    title: 'Prelude in C Major, BWV 846',
    artist: 'J.S. Bach',
    mood: 'Serene Piano',
    src: '/assets/audio/bgm-prelude-c.mp3',
  },
  {
    id: 'liebestraum-no-3',
    title: 'Liebestraum No. 3',
    artist: 'Franz Liszt',
    mood: 'Warm Nocturne',
    src: '/assets/audio/bgm-liebestraum.mp3',
  },
] as const;

export function createShuffledQueue(
  count: number,
  excludeFirstIndex?: number,
  rng: () => number = Math.random,
): number[] {
  if (count <= 0) return [];
  const pool = Array.from({ length: count }, (_, idx) => idx).filter(
    (idx) => idx !== excludeFirstIndex,
  );
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }
  return pool;
}

export interface MusicPlayerSnapshot {
  track: BgmTrack;
  trackIndex: number;
  trackCount: number;
  isPlaying: boolean;
  isShuffled: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  isMuted: boolean;
}

// Calibrated for the 3D speaker HRTF panner so music feels warm & centered at the desk
// and gently directional across the bedroom.
const BGM_MAX_SPATIAL_GAIN = 0.72;
const BGM_DUCK_FACTOR = 0.42;

const SFX_URLS = {
  bookOpen: '/assets/audio/sfx/book-open.mp3',
  pageFlips: [
    '/assets/audio/sfx/page-flip-1.mp3',
    '/assets/audio/sfx/page-flip-2.mp3',
    '/assets/audio/sfx/page-flip-3.mp3',
  ],
} as const;

// Staggered preloading timing constants (ms) to keep initial WebGL memory & bandwidth clear
const STAGGER_TIER1_AUTO_UPGRADE_MS = 120;
const STAGGER_TIER2_INITIAL_DELAY_MS = 320;
const STAGGER_TIER2_STEP_MS = 160;
const STAGGER_TIER3_INITIAL_DELAY_MS = 920;
const STAGGER_TIER3_STEP_MS = 180;
const MAX_DECODED_SFX_BUFFERS = 6;

type IdleCallbackHandle = number;
type WindowWithIdle = {
  requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => IdleCallbackHandle;
  cancelIdleCallback?: (id: IdleCallbackHandle) => void;
};

/**
 * Cozy Bedroom Audio Manager
 * - Streams a 10-track public-domain solo piano playlist spatially through the
 *   3D desktop speaker (HRTF PannerNode in speakerSpatialAudio) with shuffle playback
 *   enabled by default and play/pause/skip/seek/volume controls synced to the Desktop
 *   Music Player widget and global HUD mute toggle.
 * - Uses a 3-tier staggered preloading strategy coordinated with scene visibility to
 *   minimize initial memory overhead while guaranteeing smooth music start and lag-free SFX.
 */
class BedroomAudioManager {
  private ctx: AudioContext | null = null;
  private rawByteCache = new Map<string, Promise<ArrayBuffer | null>>();
  private bufferCache = new Map<string, Promise<AudioBuffer | null>>();
  private bgm: HTMLAudioElement | null = null;
  private nextTrackPreloader: HTMLAudioElement | null = null;
  private preloadedNextTrackIdx = -1;
  private trackIndex: number;
  private shuffled = true;
  private shuffleQueue: number[];
  private playHistory: number[] = [];
  private userVolume = 0.78;
  private lastAudibleVolume = 0.78;
  private muted = false;
  private ducked = false;
  private bgmStarted = false;
  private userPaused = false;
  private autoStartBound = false;
  private sceneVisible = false;
  private gestureUnlocked = false;
  private staggeredPreloadStarted = false;
  private staggerTimers: number[] = [];
  private staggerIdleHandles: IdleCallbackHandle[] = [];
  private prefetchAbortController: AbortController | null = null;
  private lastFlipIdx = -1;
  private lastTimeNotify = 0;
  private musicListeners = new Set<() => void>();
  private snapshotCache: MusicPlayerSnapshot | null = null;

  constructor() {
    this.trackIndex = Math.floor(Math.random() * BGM_PLAYLIST.length);
    this.shuffleQueue = createShuffledQueue(BGM_PLAYLIST.length, this.trackIndex);
  }

  private emitMusicChange() {
    this.snapshotCache = null;
    this.musicListeners.forEach((fn) => fn());
  }

  private scheduleIdleTask(task: () => void, timeoutMs = 1200) {
    if (typeof window === 'undefined') return;
    const w = window as WindowWithIdle;
    if (typeof w.requestIdleCallback === 'function') {
      const handle = w.requestIdleCallback(
        () => {
          this.staggerIdleHandles = this.staggerIdleHandles.filter((h) => h !== handle);
          task();
        },
        { timeout: timeoutMs },
      );
      this.staggerIdleHandles.push(handle);
      return;
    }
    const timerId = window.setTimeout(() => {
      this.staggerTimers = this.staggerTimers.filter((t) => t !== timerId);
      task();
    }, 48);
    this.staggerTimers.push(timerId);
  }

  private scheduleStaggerTimer(fn: () => void, delayMs: number) {
    if (typeof window === 'undefined') return;
    const timerId = window.setTimeout(() => {
      this.staggerTimers = this.staggerTimers.filter((t) => t !== timerId);
      this.scheduleIdleTask(fn);
    }, delayMs);
    this.staggerTimers.push(timerId);
  }

  private clearStaggerQueue() {
    if (typeof window === 'undefined') return;
    const w = window as WindowWithIdle;
    for (const t of this.staggerTimers) {
      window.clearTimeout(t);
    }
    this.staggerTimers = [];
    if (typeof w.cancelIdleCallback === 'function') {
      for (const h of this.staggerIdleHandles) {
        w.cancelIdleCallback(h);
      }
    }
    this.staggerIdleHandles = [];
    if (this.prefetchAbortController) {
      this.prefetchAbortController.abort();
      this.prefetchAbortController = null;
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined' || this.muted) return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  /**
   * Prefetches compressed audio bytes into a compact ArrayBuffer without creating an
   * AudioContext or allocating uncompressed 32-bit PCM AudioBuffers upfront.
   */
  private prefetchRawBytes(url: string, signal?: AbortSignal): Promise<ArrayBuffer | null> {
    if (this.bufferCache.has(url)) {
      return Promise.resolve(null);
    }
    const existing = this.rawByteCache.get(url);
    if (existing) return existing;

    const promise = (async () => {
      try {
        const res = await fetch(url, { signal, credentials: 'same-origin' });
        if (!res.ok) {
          this.rawByteCache.delete(url);
          return null;
        }
        return await res.arrayBuffer();
      } catch {
        this.rawByteCache.delete(url);
        return null;
      }
    })();

    this.rawByteCache.set(url, promise);
    return promise;
  }

  private evictOldestDecodedBuffersIfNeeded() {
    while (this.bufferCache.size >= MAX_DECODED_SFX_BUFFERS) {
      const oldestKey = this.bufferCache.keys().next().value;
      if (!oldestKey) break;
      this.bufferCache.delete(oldestKey);
    }
  }

  private loadBuffer(url: string): Promise<AudioBuffer | null> {
    const cached = this.bufferCache.get(url);
    if (cached) return cached;

    const ctx = this.ensureContext();
    if (!ctx) return Promise.resolve(null);

    this.evictOldestDecodedBuffersIfNeeded();

    const promise = (async () => {
      try {
        // Consume prefetched compressed bytes if available and immediately release rawByteCache entry
        const rawPromise = this.rawByteCache.get(url);
        this.rawByteCache.delete(url);
        let arr = rawPromise ? await rawPromise : null;
        if (!arr) {
          const res = await fetch(url, { credentials: 'same-origin' });
          if (!res.ok) {
            this.bufferCache.delete(url);
            return null;
          }
          arr = await res.arrayBuffer();
        }
        return await ctx.decodeAudioData(arr);
      } catch {
        this.bufferCache.delete(url);
        return null;
      }
    })();

    this.bufferCache.set(url, promise);
    return promise;
  }

  private playSample(url: string, volume: number, rateJitter = 0) {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    void this.loadBuffer(url).then((buffer) => {
      if (!buffer || !this.ctx || this.muted) return;
      try {
        const src = this.ctx.createBufferSource();
        src.buffer = buffer;
        if (rateJitter > 0) {
          src.playbackRate.value = 1 + (Math.random() * 2 - 1) * rateJitter;
        }
        const gain = this.ctx.createGain();
        gain.gain.value = Math.max(0, Math.min(1, volume));
        src.connect(gain);
        gain.connect(this.ctx.destination);
        src.start(0);
      } catch {
        // Ignore playback restrictions prior to a trusted user gesture
      }
    });
  }

  private computeTargetSpatialGain(): number {
    if (this.muted) return 0;
    const duck = this.ducked ? BGM_DUCK_FACTOR : 1;
    return this.userVolume * BGM_MAX_SPATIAL_GAIN * duck;
  }

  private syncSpatialGain(timeConstantSec = 0.14) {
    speakerSpatialAudio.setMusicGain(this.computeTargetSpatialGain(), timeConstantSec);
  }

  private peekNextTrackIndex(): number {
    if (this.shuffled) {
      if (this.shuffleQueue.length === 0) {
        this.shuffleQueue = createShuffledQueue(BGM_PLAYLIST.length, this.trackIndex);
      }
      return this.shuffleQueue[0] ?? ((this.trackIndex + 1) % BGM_PLAYLIST.length);
    }
    return (this.trackIndex + 1) % BGM_PLAYLIST.length;
  }

  /**
   * Lightweight single-slot metadata preloader for the next upcoming BGM track.
   * Uses a single recycled HTMLAudioElement with preload="metadata" so track transitions
   * never stall while keeping memory usage bounded to one header buffer.
   */
  private warmNextTrackMetadata() {
    if (typeof window === 'undefined' || !this.sceneVisible || this.muted) return;
    const nextIdx = this.peekNextTrackIndex();
    if (nextIdx === this.trackIndex || nextIdx === this.preloadedNextTrackIdx) return;

    this.preloadedNextTrackIdx = nextIdx;
    if (!this.nextTrackPreloader) {
      const preloader = new Audio();
      preloader.crossOrigin = 'anonymous';
      preloader.preload = 'metadata';
      preloader.volume = 0;
      this.nextTrackPreloader = preloader;
    }
    this.nextTrackPreloader.preload = 'metadata';
    this.nextTrackPreloader.src = BGM_PLAYLIST[nextIdx].src;
    this.nextTrackPreloader.load();
  }

  private createBgmElement(): HTMLAudioElement | null {
    if (typeof window === 'undefined') return null;
    if (!this.bgm) {
      const audio = new Audio(BGM_PLAYLIST[this.trackIndex].src);
      audio.crossOrigin = 'anonymous';
      audio.loop = false;
      audio.preload = 'metadata';
      audio.volume = 1.0;

      audio.addEventListener('play', () => this.emitMusicChange());
      audio.addEventListener('pause', () => this.emitMusicChange());
      audio.addEventListener('loadedmetadata', () => {
        this.emitMusicChange();
        // Promote active track to auto buffering only after scene is visible and metadata is ready
        if (this.sceneVisible && audio.preload !== 'auto') {
          audio.preload = 'auto';
        }
      });
      audio.addEventListener('durationchange', () => this.emitMusicChange());
      audio.addEventListener('timeupdate', () => {
        const now = performance.now();
        if (now - this.lastTimeNotify >= 240) {
          this.lastTimeNotify = now;
          this.emitMusicChange();
        }
      });
      audio.addEventListener('ended', () => {
        this.nextTrack();
      });

      this.bgm = audio;
    }
    return this.bgm;
  }

  private ensureBgm(): HTMLAudioElement | null {
    const audio = this.createBgmElement();
    if (!audio) return null;

    // Route through the 3D desktop speaker HRTF spatializer as soon as AudioContext can be created
    speakerSpatialAudio.connectMusicElement(audio);
    return audio;
  }

  preloadMetadata() {
    if (!this.sceneVisible) return;
    this.createBgmElement();
  }

  /**
   * Executes the 3-tier staggered audio preloading pipeline once the 3D bedroom scene becomes visible:
   * - Tier 1 (0ms): Active BGM track metadata -> auto stream promotion & smooth fade-in start.
   * - Tier 2 (+320ms, 160ms stagger): Core book & primary page-flip SFX compressed byte prefetch.
   * - Tier 3 (+920ms, 180ms stagger): Secondary page-flip variations & next-track metadata warmup.
   */
  private startStaggeredPreloadPipeline() {
    if (typeof window === 'undefined' || this.staggeredPreloadStarted) return;
    this.staggeredPreloadStarted = true;

    this.clearStaggerQueue();
    const abortController = new AbortController();
    this.prefetchAbortController = abortController;
    const { signal } = abortController;

    // Tier 1: Initialize active BGM element and promote to stream buffering after short frame settle
    const activeAudio = this.createBgmElement();
    this.scheduleStaggerTimer(() => {
      if (signal.aborted) return;
      if (activeAudio && activeAudio.preload !== 'auto') {
        activeAudio.preload = 'auto';
      }
      if (!this.bgmStarted && !this.muted && !this.userPaused) {
        this.tryStartBgm(0.65);
      }
    }, STAGGER_TIER1_AUTO_UPGRADE_MS);

    // Tier 2: Staggered compressed byte prefetch for primary interaction SFX
    const tier2Sfx: readonly string[] = [
      SFX_URLS.bookOpen,
      SFX_URLS.pageFlips[0],
    ];
    tier2Sfx.forEach((url, index) => {
      this.scheduleStaggerTimer(() => {
        if (signal.aborted) return;
        void this.prefetchRawBytes(url, signal).then((bytes) => {
          // If the user has already unlocked AudioContext, pre-decode the first-touch SFX during idle time
          if (bytes && !signal.aborted && index === 0 && this.ctx && this.ctx.state === 'running') {
            this.scheduleIdleTask(() => {
              if (!signal.aborted) void this.loadBuffer(url);
            });
          }
        });
      }, STAGGER_TIER2_INITIAL_DELAY_MS + index * STAGGER_TIER2_STEP_MS);
    });

    // Tier 3: Staggered prefetch for secondary page-flip variations + next BGM track metadata warmup
    const tier3Sfx: readonly string[] = [
      SFX_URLS.pageFlips[1],
      SFX_URLS.pageFlips[2],
    ];
    tier3Sfx.forEach((url, index) => {
      this.scheduleStaggerTimer(() => {
        if (signal.aborted) return;
        void this.prefetchRawBytes(url, signal);
      }, STAGGER_TIER3_INITIAL_DELAY_MS + index * STAGGER_TIER3_STEP_MS);
    });

    this.scheduleStaggerTimer(() => {
      if (signal.aborted) return;
      this.warmNextTrackMetadata();
    }, STAGGER_TIER3_INITIAL_DELAY_MS + tier3Sfx.length * STAGGER_TIER3_STEP_MS);
  }

  /**
   * Called by App when the 3D bedroom loader completes and the scene becomes visible.
   * Starts staggered audio preloading and smoothly fades in BGM if a user gesture already occurred.
   */
  notifySceneVisible(): () => void {
    this.sceneVisible = true;
    this.startStaggeredPreloadPipeline();
    if (this.gestureUnlocked && !this.bgmStarted && !this.muted && !this.userPaused) {
      this.tryStartBgm(0.65);
    }
    return () => {
      this.clearStaggerQueue();
    };
  }

  private tryStartBgm(fadeSec = 0.45) {
    if (this.muted || this.userPaused || !this.sceneVisible) return;
    const audio = this.ensureBgm();
    if (!audio) return;

    if (audio.preload !== 'auto') {
      audio.preload = 'auto';
    }
    speakerSpatialAudio.resumeContext();
    if (audio.paused) {
      speakerSpatialAudio.setMusicGain(0, 0.015);
      audio
        .play()
        .then(() => {
          this.bgmStarted = true;
          this.syncSpatialGain(fadeSec);
          this.emitMusicChange();
          this.scheduleIdleTask(() => this.warmNextTrackMetadata());
        })
        .catch(() => {
          // Browser blocked autoplay prior to a trusted gesture; next gesture will start it
        });
    } else {
      this.bgmStarted = true;
      this.syncSpatialGain(fadeSec);
      this.emitMusicChange();
    }
  }

  private onFirstGesture = () => {
    this.gestureUnlocked = true;
    if (!this.sceneVisible) {
      // Scene is still loading; defer actual BGM allocation & playback until notifySceneVisible()
      return;
    }
    this.tryStartBgm(0.65);
    // Pre-decode primary book-open SFX in idle time once a trusted gesture unlocks Web Audio
    this.scheduleIdleTask(() => {
      if (!this.muted) {
        void this.loadBuffer(SFX_URLS.bookOpen);
      }
    });
    if (this.bgmStarted || this.muted || this.userPaused) {
      window.removeEventListener('pointerdown', this.onFirstGesture);
      window.removeEventListener('keydown', this.onFirstGesture);
    }
  };

  private onVisibilityChange = () => {
    const audio = this.bgm;
    if (document.hidden) {
      this.clearStaggerQueue();
      if (audio && this.bgmStarted) {
        speakerSpatialAudio.setMusicGain(0, 0.08);
        audio.pause();
      }
    } else if (this.sceneVisible) {
      if (!this.staggeredPreloadStarted) {
        this.startStaggeredPreloadPipeline();
      }
      if (this.bgmStarted && !this.muted && !this.userPaused) {
        this.tryStartBgm(0.35);
      }
    }
  };

  initAutoStart(): () => void {
    if (typeof window === 'undefined' || this.autoStartBound) {
      return () => {};
    }
    this.autoStartBound = true;
    window.addEventListener('pointerdown', this.onFirstGesture, { passive: true });
    window.addEventListener('keydown', this.onFirstGesture, { passive: true });
    document.addEventListener('visibilitychange', this.onVisibilityChange);

    return () => {
      this.autoStartBound = false;
      this.clearStaggerQueue();
      window.removeEventListener('pointerdown', this.onFirstGesture);
      window.removeEventListener('keydown', this.onFirstGesture);
      document.removeEventListener('visibilitychange', this.onVisibilityChange);
      if (this.bgm) {
        this.bgm.pause();
      }
      if (this.nextTrackPreloader) {
        this.nextTrackPreloader.removeAttribute('src');
        this.nextTrackPreloader.load();
      }
    };
  }

  getMusicSnapshot(): MusicPlayerSnapshot {
    if (this.snapshotCache) return this.snapshotCache;
    const audio = this.bgm;
    const duration =
      audio && Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
    const currentTime =
      audio && Number.isFinite(audio.currentTime) && audio.currentTime >= 0 ? audio.currentTime : 0;
    this.snapshotCache = {
      track: BGM_PLAYLIST[this.trackIndex],
      trackIndex: this.trackIndex,
      trackCount: BGM_PLAYLIST.length,
      isPlaying: !!(audio && !audio.paused && !this.muted),
      isShuffled: this.shuffled,
      currentTime,
      duration,
      volume: this.userVolume,
      isMuted: this.muted,
    };
    return this.snapshotCache;
  }

  subscribeMusic(listener: () => void): () => void {
    this.musicListeners.add(listener);
    return () => {
      this.musicListeners.delete(listener);
    };
  }

  togglePlayPause() {
    const audio = this.ensureBgm();
    if (!audio) return;

    if (!audio.paused && !this.muted) {
      this.userPaused = true;
      speakerSpatialAudio.setMusicGain(0, 0.06);
      audio.pause();
      this.emitMusicChange();
      return;
    }

    this.userPaused = false;
    if (this.muted) {
      this.muted = false;
      speakerSpatialAudio.setMuted(false);
    }
    this.tryStartBgm(0.18);
  }

  toggleShuffle() {
    this.shuffled = !this.shuffled;
    if (this.shuffled) {
      this.shuffleQueue = createShuffledQueue(BGM_PLAYLIST.length, this.trackIndex);
    }
    this.emitMusicChange();
    this.scheduleIdleTask(() => this.warmNextTrackMetadata());
  }

  private applyTrackSelection(nextIdx: number, forcePlay = true, recordHistory = true) {
    if (recordHistory && nextIdx !== this.trackIndex) {
      this.playHistory.push(this.trackIndex);
      if (this.playHistory.length > 32) {
        this.playHistory.shift();
      }
    }

    this.shuffleQueue = this.shuffleQueue.filter((idx) => idx !== nextIdx);
    const audio = this.ensureBgm();
    this.trackIndex = nextIdx;
    if (!audio) {
      this.emitMusicChange();
      return;
    }

    const shouldPlay = forcePlay || (!audio.paused && !this.userPaused);
    audio.src = BGM_PLAYLIST[nextIdx].src;
    audio.load();
    audio.currentTime = 0;

    if (shouldPlay) {
      this.userPaused = false;
      if (this.muted) {
        this.muted = false;
        speakerSpatialAudio.setMuted(false);
      }
      this.tryStartBgm(0.22);
    } else {
      this.emitMusicChange();
    }

    this.scheduleIdleTask(() => this.warmNextTrackMetadata());
  }

  selectTrack(index: number, forcePlay = true) {
    const nextIdx = ((index % BGM_PLAYLIST.length) + BGM_PLAYLIST.length) % BGM_PLAYLIST.length;
    this.applyTrackSelection(nextIdx, forcePlay, true);
  }

  nextTrack() {
    if (this.shuffled) {
      if (this.shuffleQueue.length === 0) {
        this.shuffleQueue = createShuffledQueue(BGM_PLAYLIST.length, this.trackIndex);
      }
      const nextIdx = this.shuffleQueue.shift() ?? ((this.trackIndex + 1) % BGM_PLAYLIST.length);
      this.applyTrackSelection(nextIdx, true, true);
      return;
    }
    this.applyTrackSelection((this.trackIndex + 1) % BGM_PLAYLIST.length, true, true);
  }

  prevTrack() {
    const audio = this.bgm;
    if (audio && audio.currentTime > 3.5) {
      this.seek(0);
      return;
    }
    if (this.shuffled && this.playHistory.length > 0) {
      const prevIdx = this.playHistory.pop()!;
      this.applyTrackSelection(prevIdx, true, false);
      return;
    }
    const prevIdx =
      (((this.trackIndex - 1) % BGM_PLAYLIST.length) + BGM_PLAYLIST.length) % BGM_PLAYLIST.length;
    this.applyTrackSelection(prevIdx, true, false);
  }

  seek(seconds: number) {
    const audio = this.ensureBgm();
    if (!audio || !Number.isFinite(audio.duration) || audio.duration <= 0) return;
    audio.currentTime = Math.max(0, Math.min(audio.duration - 0.1, seconds));
    this.emitMusicChange();
  }

  setUserVolume(volume: number) {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : this.userVolume));
    this.userVolume = clamped;
    if (clamped > 0.02) {
      this.lastAudibleVolume = clamped;
    }
    if (clamped > 0 && this.muted) {
      this.muted = false;
      speakerSpatialAudio.setMuted(false);
      if (!this.userPaused) {
        this.tryStartBgm(0.12);
      }
    }
    this.syncSpatialGain(0.05);
    this.emitMusicChange();
  }

  isMuted(): boolean {
    return this.muted;
  }

  toggleMute(): boolean {
    const isSilent = this.muted || this.userVolume <= 0.01;
    if (isSilent) {
      const restore = Math.max(0.2, this.lastAudibleVolume || 0.78);
      this.setUserVolume(restore);
      this.setMuted(false);
      return false;
    }
    this.setMuted(true);
    return true;
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    speakerSpatialAudio.setMuted(muted);

    if (muted) {
      speakerSpatialAudio.setMusicGain(0, 0.08);
      if (this.bgm && !this.bgm.paused) {
        this.bgm.pause();
      }
    } else if (!this.userPaused) {
      this.tryStartBgm(0.25);
    }
    this.emitMusicChange();
  }

  setDucked(ducked: boolean) {
    if (this.ducked === ducked) return;
    this.ducked = ducked;
    if (!this.muted && this.bgm && !this.bgm.paused) {
      this.syncSpatialGain(0.22);
    }
  }

  playBookOpen() {
    this.playSample(SFX_URLS.bookOpen, 0.36, 0.04);
  }

  playPageFlip() {
    const list = SFX_URLS.pageFlips;
    let idx = Math.floor(Math.random() * list.length);
    if (idx === this.lastFlipIdx) idx = (idx + 1) % list.length;
    this.lastFlipIdx = idx;
    this.playSample(list[idx], 0.35, 0.06);
  }
}

export const bedroomAudio = new BedroomAudioManager();
