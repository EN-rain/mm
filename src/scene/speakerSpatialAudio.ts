import type * as THREE from 'three';

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

function setNormalized(out: Vec3, x: number, y: number, z: number): void {
  const len = Math.hypot(x, y, z) || 1;
  out.x = x / len;
  out.y = y / len;
  out.z = z / len;
}

function distSq(a: Vec3, b: Vec3): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return dx * dx + dy * dy + dz * dz;
}

/**
 * Spatial 3D Speaker Audio Engine
 * Routes desktop application audio (ChemQuest, TypeDuel) AND the bedroom lo-fi music stream
 * through Web Audio API HRTF 3D PannerNodes + speaker cabinet EQ positioned at the compact
 * desktop speaker on the computer desk (-1.36, 0.74, -2.08), continuously syncing the Web Audio
 * AudioListener with the live 3D camera.
 */
class SpeakerSpatialAudioEngine {
  private ctx: AudioContext | null = null;
  private speakerPanner: PannerNode | null = null;
  private cabinetHighpass: BiquadFilterNode | null = null;
  private bgmPanner: PannerNode | null = null;
  private bgmHighpass: BiquadFilterNode | null = null;
  private bgmGain: GainNode | null = null;
  private masterGain: GainNode | null = null;
  private muted = false;
  private pendingMusicGain = 0;
  private bufferCache = new Map<string, Promise<AudioBuffer | null>>();
  private attachedMedia = new WeakMap<HTMLAudioElement, MediaElementAudioSourceNode>();

  // Exact 3D position of the compact desktop speaker cone on the computer desk (mesh_221)
  private speakerPos: Vec3 = { x: -1.36, y: 0.74, z: -2.08 };
  // Speaker is rotated rotY = 0.28 facing +Z/+X toward the desk chair & room interior
  private speakerDir: Vec3 = (() => {
    const out: Vec3 = { x: 0, y: 0, z: 1 };
    setNormalized(out, Math.sin(0.28), 0.05, Math.cos(0.28));
    return out;
  })();

  private _camPos: Vec3 = { x: 0, y: 0, z: 0 };
  private _camFwd: Vec3 = { x: 0, y: 0, z: -1 };
  private _camUp: Vec3 = { x: 0, y: 1, z: 0 };
  private _hasLastListener = false;
  private _lastCamPos: Vec3 = { x: 0, y: 0, z: 0 };
  private _lastCamFwd: Vec3 = { x: 0, y: 0, z: -1 };
  private _lastCamUp: Vec3 = { x: 0, y: 1, z: 0 };

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0.0 : 1.0;
      master.connect(ctx.destination);
      this.masterGain = master;

      // 1. Desktop app SFX chain (tight near-field cabinet EQ + HRTF panner)
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 135;
      hp.Q.value = 0.85;
      this.cabinetHighpass = hp;

      const presence = ctx.createBiquadFilter();
      presence.type = 'peaking';
      presence.frequency.value = 2450;
      presence.Q.value = 1.2;
      presence.gain.value = 2.8;

      const panner = ctx.createPanner();
      panner.panningModel = 'HRTF';
      panner.distanceModel = 'inverse';
      panner.refDistance = 0.52;
      panner.maxDistance = 12.0;
      panner.rolloffFactor = 1.65;
      panner.coneInnerAngle = 110;
      panner.coneOuterAngle = 250;
      panner.coneOuterGain = 0.38;
      this.applySpeakerNodePosition(ctx.currentTime, panner);
      this.speakerPanner = panner;

      hp.connect(presence);
      presence.connect(panner);
      panner.connect(master);

      // 2. Spatial 3D Speaker Music chain (warmer cabinet EQ + room-tuned HRTF panner)
      // Keeps unmistakable 3D stereo panning & distance rolloff while remaining cozy from overview
      const bgmHp = ctx.createBiquadFilter();
      bgmHp.type = 'highpass';
      bgmHp.frequency.value = 78;
      bgmHp.Q.value = 0.72;
      this.bgmHighpass = bgmHp;

      const bgmPresence = ctx.createBiquadFilter();
      bgmPresence.type = 'peaking';
      bgmPresence.frequency.value = 2150;
      bgmPresence.Q.value = 0.95;
      bgmPresence.gain.value = 1.8;

      const bgmPanner = ctx.createPanner();
      bgmPanner.panningModel = 'HRTF';
      bgmPanner.distanceModel = 'inverse';
      bgmPanner.refDistance = 1.15;
      bgmPanner.maxDistance = 11.5;
      bgmPanner.rolloffFactor = 1.15;
      bgmPanner.coneInnerAngle = 125;
      bgmPanner.coneOuterAngle = 260;
      bgmPanner.coneOuterGain = 0.48;
      this.applySpeakerNodePosition(ctx.currentTime, bgmPanner);
      this.bgmPanner = bgmPanner;

      const bgmGain = ctx.createGain();
      bgmGain.gain.value = this.pendingMusicGain;
      this.bgmGain = bgmGain;

      bgmHp.connect(bgmPresence);
      bgmPresence.connect(bgmPanner);
      bgmPanner.connect(bgmGain);
      bgmGain.connect(master);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private applySpeakerNodePosition(now: number, panner: PannerNode) {
    if (panner.positionX) {
      panner.positionX.setValueAtTime(this.speakerPos.x, now);
      panner.positionY.setValueAtTime(this.speakerPos.y, now);
      panner.positionZ.setValueAtTime(this.speakerPos.z, now);
      panner.orientationX.setValueAtTime(this.speakerDir.x, now);
      panner.orientationY.setValueAtTime(this.speakerDir.y, now);
      panner.orientationZ.setValueAtTime(this.speakerDir.z, now);
    } else {
      panner.setPosition(this.speakerPos.x, this.speakerPos.y, this.speakerPos.z);
      panner.setOrientation(this.speakerDir.x, this.speakerDir.y, this.speakerDir.z);
    }
  }

  /**
   * Updates the 3D world position of the desktop speaker (including roomRoot offset).
   */
  setSpeakerWorldPosition(worldPos: Vec3, rotY = 0.28) {
    this.speakerPos.x = worldPos.x;
    this.speakerPos.y = worldPos.y;
    this.speakerPos.z = worldPos.z;
    setNormalized(this.speakerDir, Math.sin(rotY), 0.05, Math.cos(rotY));
    if (this.ctx) {
      const now = this.ctx.currentTime;
      if (this.speakerPanner) this.applySpeakerNodePosition(now, this.speakerPanner);
      if (this.bgmPanner) this.applySpeakerNodePosition(now, this.bgmPanner);
    }
  }

  /**
   * Routes an HTMLAudioElement through the 3D spatial desktop speaker HRTF panner.
   */
  connectMusicElement(audio: HTMLAudioElement): boolean {
    const ctx = this.ensureContext();
    if (!ctx || !this.bgmHighpass) return false;
    if (this.attachedMedia.has(audio)) return true;

    try {
      const source = ctx.createMediaElementSource(audio);
      source.connect(this.bgmHighpass);
      this.attachedMedia.set(audio, source);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Smoothly adjusts the spatial speaker music output gain (0..1.5).
   */
  setMusicGain(targetGain: number, timeConstantSec = 0.14) {
    const clamped = Math.max(0, Math.min(1.5, targetGain));
    this.pendingMusicGain = clamped;
    if (this.ctx && this.bgmGain) {
      const now = this.ctx.currentTime;
      this.bgmGain.gain.cancelScheduledValues(now);
      this.bgmGain.gain.setTargetAtTime(clamped, now, Math.max(0.015, timeConstantSec));
    }
  }

  resumeContext() {
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  /**
   * Called every frame from BedroomSceneController.tick() to keep the 3D AudioListener
   * locked to the user's current camera position and orientation in the bedroom.
   */
  updateListenerFromCamera(camera: THREE.Camera) {
    if (!this.ctx) return;
    const listener = this.ctx.listener;
    if (camera.parent) {
      camera.updateWorldMatrix(true, false);
    } else {
      camera.updateMatrixWorld();
    }
    const e = camera.matrixWorld.elements;
    this._camPos.x = e[12];
    this._camPos.y = e[13];
    this._camPos.z = e[14];
    setNormalized(this._camFwd, -e[8], -e[9], -e[10]);
    setNormalized(this._camUp, e[4], e[5], e[6]);

    if (
      this._hasLastListener &&
      distSq(this._camPos, this._lastCamPos) < 1e-8 &&
      distSq(this._camFwd, this._lastCamFwd) < 1e-8 &&
      distSq(this._camUp, this._lastCamUp) < 1e-8
    ) {
      return;
    }
    this._hasLastListener = true;
    this._lastCamPos.x = this._camPos.x;
    this._lastCamPos.y = this._camPos.y;
    this._lastCamPos.z = this._camPos.z;
    this._lastCamFwd.x = this._camFwd.x;
    this._lastCamFwd.y = this._camFwd.y;
    this._lastCamFwd.z = this._camFwd.z;
    this._lastCamUp.x = this._camUp.x;
    this._lastCamUp.y = this._camUp.y;
    this._lastCamUp.z = this._camUp.z;

    const now = this.ctx.currentTime;
    if (listener.positionX) {
      listener.positionX.setValueAtTime(this._camPos.x, now);
      listener.positionY.setValueAtTime(this._camPos.y, now);
      listener.positionZ.setValueAtTime(this._camPos.z, now);
      listener.forwardX.setValueAtTime(this._camFwd.x, now);
      listener.forwardY.setValueAtTime(this._camFwd.y, now);
      listener.forwardZ.setValueAtTime(this._camFwd.z, now);
      listener.upX.setValueAtTime(this._camUp.x, now);
      listener.upY.setValueAtTime(this._camUp.y, now);
      listener.upZ.setValueAtTime(this._camUp.z, now);
    } else {
      listener.setPosition(this._camPos.x, this._camPos.y, this._camPos.z);
      listener.setOrientation(
        this._camFwd.x,
        this._camFwd.y,
        this._camFwd.z,
        this._camUp.x,
        this._camUp.y,
        this._camUp.z,
      );
    }
  }

  private loadBuffer(url: string): Promise<AudioBuffer | null> {
    const cached = this.bufferCache.get(url);
    if (cached) return cached;

    // Keep speaker spatial SFX buffer cache bounded to prevent memory growth
    const MAX_SPEAKER_SFX_BUFFERS = 8;
    while (this.bufferCache.size >= MAX_SPEAKER_SFX_BUFFERS) {
      const oldestKey = this.bufferCache.keys().next().value;
      if (!oldestKey) break;
      this.bufferCache.delete(oldestKey);
    }

    const promise = (async () => {
      const ctx = this.ensureContext();
      if (!ctx) return null;
      try {
        const res = await fetch(url);
        if (!res.ok) {
          this.bufferCache.delete(url);
          return null;
        }
        const arr = await res.arrayBuffer();
        return await ctx.decodeAudioData(arr);
      } catch {
        this.bufferCache.delete(url);
        return null;
      }
    })();

    this.bufferCache.set(url, promise);
    return promise;
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(muted ? 0.0 : 1.0, now, 0.025);
    }
  }

  /**
   * Plays an audio clip emitted spatially from the 3D desktop speaker on the computer desk.
   */
  playFromSpeaker(url: string, volume = 0.6) {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.cabinetHighpass) return;

    void this.loadBuffer(url).then((buffer) => {
      if (!buffer || !this.ctx || !this.cabinetHighpass) return;
      try {
        const src = this.ctx.createBufferSource();
        src.buffer = buffer;

        const gainNode = this.ctx.createGain();
        gainNode.gain.value = Math.max(0, Math.min(1.5, volume));

        src.connect(gainNode);
        gainNode.connect(this.cabinetHighpass);
        src.start(0);
      } catch {
        // Ignore playback errors prior to user interaction
      }
    });
  }
}

export const speakerSpatialAudio = new SpeakerSpatialAudioEngine();
