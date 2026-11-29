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
  bookClose: '/assets/audio/sfx/book-close.mp3',
  pageFlips: [
    '/assets/audio/sfx/page-flip-1.mp3',
    '/assets/audio/sfx/page-flip-2.mp3',
    '/assets/audio/sfx/page-flip-3.mp3',
  ],
} as const;

/**
 * Cozy Bedroom Audio Manager
 * - Streams a 10-track public-domain solo piano playlist spatially through the
 *   3D desktop speaker (HRTF PannerNode in speakerSpatialAudio) with shuffle playback
 *   enabled by default and play/pause/skip/seek/volume controls synced to the Desktop
 *   Music Player widget and global HUD mute toggle.
 * - Plays recorded CC0 sound effects (Kenney RPG Audio & Interface Sounds) via Web Audio API
 *   for book handling, paper page flips, phone interactions, and monitor focus.
 */
class BedroomAudioManager {
  private ctx: AudioContext | null = null;
  private bufferCache = new Map<string, Promise<AudioBuffer | null>>();
  private bgm: HTMLAudioElement | null = null;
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

  private loadBuffer(url: string): Promise<AudioBuffer | null> {
    const cached = this.bufferCache.get(url);
    if (cached) return cached;

    const promise = (async () => {
      const ctx = this.ensureContext();
      if (!ctx) return null;
      try {
        const res = await fetch(url);
        if (!res.ok) return null;
        const arr = await res.arrayBuffer();
        return await ctx.decodeAudioData(arr);
      } catch {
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
      audio.addEventListener('loadedmetadata', () => this.emitMusicChange());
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
    this.createBgmElement();
  }

  private tryStartBgm(fadeSec = 0.45) {
    if (this.muted || this.userPaused) return;
    const audio = this.ensureBgm();
    if (!audio) return;

    speakerSpatialAudio.resumeContext();
    if (audio.paused) {
      speakerSpatialAudio.setMusicGain(0, 0.015);
      audio
        .play()
        .then(() => {
          this.bgmStarted = true;
          this.syncSpatialGain(fadeSec);
          this.emitMusicChange();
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
    this.tryStartBgm(0.65);
    if (this.bgmStarted || this.muted || this.userPaused) {
      window.removeEventListener('pointerdown', this.onFirstGesture);
      window.removeEventListener('keydown', this.onFirstGesture);
    }
  };

  private onVisibilityChange = () => {
    const audio = this.bgm;
    if (!audio || !this.bgmStarted) return;
    if (document.hidden) {
      speakerSpatialAudio.setMusicGain(0, 0.08);
      audio.pause();
    } else if (!this.muted && !this.userPaused) {
      this.tryStartBgm(0.35);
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
      window.removeEventListener('pointerdown', this.onFirstGesture);
      window.removeEventListener('keydown', this.onFirstGesture);
      document.removeEventListener('visibilitychange', this.onVisibilityChange);
      if (this.bgm) {
        this.bgm.pause();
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

  playBookClose() {
    this.playSample(SFX_URLS.bookClose, 0.34, 0.04);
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
