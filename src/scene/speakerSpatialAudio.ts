import * as THREE from 'three';

/**
 * Spatial 3D Speaker Audio Engine
 * Routes all desktop application audio (ChemQuest, TypeDuel, UI SFX) through a Web Audio API
 * 3D PannerNode + speaker cabinet EQ filter positioned at the compact desktop speaker on the computer desk
 * (-1.36, 0.74, -2.08), while continuously syncing the Web Audio AudioListener with the live 3D camera.
 */
class SpeakerSpatialAudioEngine {
  private ctx: AudioContext | null = null;
  private speakerPanner: PannerNode | null = null;
  private cabinetHighpass: BiquadFilterNode | null = null;
  private bufferCache = new Map<string, Promise<AudioBuffer | null>>();

  // Exact 3D position of the compact desktop speaker cone on the computer desk (mesh_221)
  private speakerPos = new THREE.Vector3(-1.36, 0.74, -2.08);
  // Speaker is rotated rotY = 0.28 facing +Z/+X toward the desk chair
  private speakerDir = new THREE.Vector3(Math.sin(0.28), 0.05, Math.cos(0.28)).normalize();

  private _camPos = new THREE.Vector3();
  private _camFwd = new THREE.Vector3();
  private _camUp = new THREE.Vector3();
  private _hasLastListener = false;
  private _lastCamPos = new THREE.Vector3();
  private _lastCamFwd = new THREE.Vector3();
  private _lastCamUp = new THREE.Vector3();

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      const ctx = new AudioCtx();
      this.ctx = ctx;

      // 1. Small desktop speaker acoustic cabinet EQ (rolls off deep sub-bass < 135Hz, adds 2.4kHz cone presence)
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

      // 2. 3D HRTF Spatial PannerNode anchored at the desktop speaker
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

      const master = ctx.createGain();
      master.gain.value = 1.0;

      hp.connect(presence);
      presence.connect(panner);
      panner.connect(master);
      master.connect(ctx.destination);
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
  setSpeakerWorldPosition(worldPos: THREE.Vector3, rotY = 0.28) {
    this.speakerPos.copy(worldPos);
    this.speakerDir.set(Math.sin(rotY), 0.05, Math.cos(rotY)).normalize();
    if (this.ctx && this.speakerPanner) {
      this.applySpeakerNodePosition(this.ctx.currentTime, this.speakerPanner);
    }
  }

  /**
   * Called every frame from BedroomSceneController.tick() to keep the 3D AudioListener
   * locked to the user's current camera position and orientation in the bedroom.
   */
  updateListenerFromCamera(camera: THREE.Camera) {
    if (!this.ctx) return;
    const listener = this.ctx.listener;
    camera.getWorldPosition(this._camPos);
    camera.getWorldDirection(this._camFwd);
    this._camUp.set(0, 1, 0).applyQuaternion(camera.quaternion).normalize();

    if (
      this._hasLastListener &&
      this._camPos.distanceToSquared(this._lastCamPos) < 1e-8 &&
      this._camFwd.distanceToSquared(this._lastCamFwd) < 1e-8 &&
      this._camUp.distanceToSquared(this._lastCamUp) < 1e-8
    ) {
      return;
    }
    this._hasLastListener = true;
    this._lastCamPos.copy(this._camPos);
    this._lastCamFwd.copy(this._camFwd);
    this._lastCamUp.copy(this._camUp);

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

  /**
   * Plays an audio clip emitted spatially from the 3D desktop speaker on the computer desk.
   */
  playFromSpeaker(url: string, volume = 0.6) {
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
