import { useEffect, useRef } from 'react';
import {
  ANIM_SHEETS,
  type AnimName,
  type CharacterId,
} from './data';

export interface FighterAnimCommand {
  id: number;
  anim: AnimName;
  stepToTarget?: boolean;
  onHit?: () => void;
  onComplete?: () => void;
}

export interface FloatingTextEvent {
  id: number;
  side: 'player' | 'bot';
  text: string;
  color: string;
}

export interface HitBurstEvent {
  id: number;
  side: 'player' | 'bot';
}

interface ArenaCanvasProps {
  playerChar: CharacterId;
  botChar: CharacterId;
  playerCmd: FighterAnimCommand;
  botCmd: FighterAnimCommand;
  floatingEvents: FloatingTextEvent[];
  hitBursts: HitBurstEvent[];
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  color: string;
}

interface FloatingPopup {
  id: number;
  x: number;
  y: number;
  text: string;
  color: string;
  age: number;
  duration: number;
}

interface ActiveSpriteState {
  cmdId: number;
  anim: AnimName;
  elapsed: number;
  firedHits: Set<number>;
  completed: boolean;
  flashAge: number;
  stepToTarget: boolean;
  onHit?: () => void;
  onComplete?: () => void;
}

const VIRTUAL_W = 1152;
const VIRTUAL_H = 648;
const P1_X = 330;
const P2_X = 822;
const GROUND_Y = 432;
const SPRITE_SCALE = 2.15;
const MARKER_OFFSET = 108;

// Module-level image cache so rematches and fighter swaps render instantaneously
const imageCache = new Map<string, HTMLImageElement>();

function loadCachedImage(src: string): HTMLImageElement {
  const existing = imageCache.get(src);
  if (existing) return existing;
  const img = new Image();
  img.src = src;
  imageCache.set(src, img);
  return img;
}

export function preloadTypeDuelAssets() {
  loadCachedImage('/assets/typeduel/colosseum-bg.webp');
  (Object.keys(ANIM_SHEETS) as AnimName[]).forEach((name) => {
    loadCachedImage(ANIM_SHEETS[name].src);
  });
}

export function ArenaCanvas({
  playerChar,
  botChar,
  playerCmd,
  botCmd,
  floatingEvents,
  hitBursts,
}: ArenaCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const p1CharRef = useRef<CharacterId>(playerChar);
  const p2CharRef = useRef<CharacterId>(botChar);

  const p1StateRef = useRef<ActiveSpriteState>({
    cmdId: -1,
    anim: 'idle',
    elapsed: 0,
    firedHits: new Set(),
    completed: false,
    flashAge: 99,
    stepToTarget: false,
  });

  const p2StateRef = useRef<ActiveSpriteState>({
    cmdId: -1,
    anim: 'idle',
    elapsed: 0,
    firedHits: new Set(),
    completed: false,
    flashAge: 99,
    stepToTarget: false,
  });

  const particlesRef = useRef<Particle[]>([]);
  const popupsRef = useRef<FloatingPopup[]>([]);
  const seenFloatIdsRef = useRef<Set<number>>(new Set());
  const seenBurstIdsRef = useRef<Set<number>>(new Set());

  p1CharRef.current = playerChar;
  p2CharRef.current = botChar;

  useEffect(() => {
    if (p1StateRef.current.cmdId !== playerCmd.id) {
      p1StateRef.current = {
        cmdId: playerCmd.id,
        anim: playerCmd.anim,
        elapsed: 0,
        firedHits: new Set(),
        completed: false,
        flashAge: playerCmd.anim === 'hurt' ? 0 : 99,
        stepToTarget: Boolean(playerCmd.stepToTarget),
        onHit: playerCmd.onHit,
        onComplete: playerCmd.onComplete,
      };
    }
  }, [playerCmd]);

  useEffect(() => {
    if (p2StateRef.current.cmdId !== botCmd.id) {
      p2StateRef.current = {
        cmdId: botCmd.id,
        anim: botCmd.anim,
        elapsed: 0,
        firedHits: new Set(),
        completed: false,
        flashAge: botCmd.anim === 'hurt' ? 0 : 99,
        stepToTarget: Boolean(botCmd.stepToTarget),
        onHit: botCmd.onHit,
        onComplete: botCmd.onComplete,
      };
    }
  }, [botCmd]);

  useEffect(() => {
    for (const evt of floatingEvents) {
      if (seenFloatIdsRef.current.has(evt.id)) continue;
      seenFloatIdsRef.current.add(evt.id);
      const baseX = evt.side === 'player' ? P1_X : P2_X;
      const stagger = (popupsRef.current.length % 3) * 26;
      popupsRef.current.push({
        id: evt.id,
        x: baseX + (Math.random() - 0.5) * 30,
        y: GROUND_Y - 102 - stagger,
        text: evt.text,
        color: evt.color,
        age: 0,
        duration: 1.25,
      });
    }
  }, [floatingEvents]);

  useEffect(() => {
    for (const burst of hitBursts) {
      if (seenBurstIdsRef.current.has(burst.id)) continue;
      seenBurstIdsRef.current.add(burst.id);
      const bx = burst.side === 'player' ? P1_X : P2_X;
      const by = GROUND_Y - 20;
      for (let i = 0; i < 18; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 110 + Math.random() * 200;
        particlesRef.current.push({
          x: bx,
          y: by,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 70,
          size: 4 + Math.random() * 5,
          life: 0,
          maxLife: 0.35 + Math.random() * 0.25,
          color: i % 4 === 0 ? '#fca5a5' : '#dc2626',
        });
      }
      if (burst.side === 'player') {
        p1StateRef.current.flashAge = 0;
      } else {
        p2StateRef.current.flashAge = 0;
      }
    }
  }, [hitBursts]);

  useEffect(() => {
    preloadTypeDuelAssets();
    const bgImg = loadCachedImage('/assets/typeduel/colosseum-bg.webp');
    let rafId = 0;
    let lastTime = performance.now();

    const stepFighter = (state: ActiveSpriteState, dt: number) => {
      const sheet = ANIM_SHEETS[state.anim];
      state.elapsed += dt;
      state.flashAge += dt;

      const totalDuration = sheet.frameCount * sheet.frameDuration;
      const rawFrame = Math.floor(state.elapsed / sheet.frameDuration);

      if (sheet.hitFrames.length > 0 && state.onHit) {
        for (const hf of sheet.hitFrames) {
          if (rawFrame >= hf && !state.firedHits.has(hf)) {
            state.firedHits.add(hf);
            state.onHit();
          }
        }
      }

      if (!sheet.loop && state.elapsed >= totalDuration && !state.completed) {
        state.completed = true;
        state.onComplete?.();
      }
    };

    const drawFighter = (
      ctx: CanvasRenderingContext2D,
      state: ActiveSpriteState,
      charId: CharacterId,
      baseX: number,
      targetX: number,
      flip: boolean,
    ) => {
      const sheet = ANIM_SHEETS[state.anim];
      const img = loadCachedImage(sheet.src);
      const totalFrames = sheet.frameCount;
      const frameIdx = sheet.loop
        ? Math.floor(state.elapsed / sheet.frameDuration) % totalFrames
        : Math.min(totalFrames - 1, Math.floor(state.elapsed / sheet.frameDuration));

      let drawX = baseX;
      if (state.stepToTarget && sheet.stepToTarget) {
        drawX = flip ? targetX + MARKER_OFFSET : targetX - MARKER_OFFSET;
      }

      // Ground contact shadow
      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
      ctx.beginPath();
      ctx.ellipse(drawX, GROUND_Y + 66, 56, 14, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      if (!img.complete || img.naturalWidth === 0) return;

      const sx = frameIdx * sheet.frameWidth;
      const sy = sheet.rows[charId];
      const sw = sheet.frameWidth;
      const sh = sheet.frameHeight;
      const dw = sw * SPRITE_SCALE;
      const dh = sh * SPRITE_SCALE;

      // Subtle blink/fade during hurt frames (mirrors fade_out_in in animation_controller.gd)
      let alpha = 1;
      if (state.flashAge < 0.28) {
        alpha = state.flashAge < 0.14 ? 0.35 : 0.85;
      }

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(drawX, GROUND_Y);
      if (flip) ctx.scale(-1, 1);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, sx, sy, sw, sh, -dw / 2, -dh / 2, dw, dh);
      ctx.restore();
    };

    const render = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          stepFighter(p1StateRef.current, dt);
          stepFighter(p2StateRef.current, dt);

          ctx.clearRect(0, 0, VIRTUAL_W, VIRTUAL_H);
          ctx.imageSmoothingEnabled = false;

          // Draw Colosseum arena background (cover-fit to 1152x648)
          if (bgImg.complete && bgImg.naturalWidth > 0) {
            const scale = Math.max(VIRTUAL_W / bgImg.naturalWidth, VIRTUAL_H / bgImg.naturalHeight);
            const bw = bgImg.naturalWidth * scale;
            const bh = bgImg.naturalHeight * scale;
            const bx = (VIRTUAL_W - bw) / 2;
            const by = (VIRTUAL_H - bh) * 0.62;
            ctx.drawImage(bgImg, bx, by, bw, bh);
          } else {
            ctx.fillStyle = '#18141c';
            ctx.fillRect(0, 0, VIRTUAL_W, VIRTUAL_H);
          }

          // Subtle top & bottom contrast scrims for HUD legibility
          const topGrad = ctx.createLinearGradient(0, 0, 0, 150);
          topGrad.addColorStop(0, 'rgba(8, 9, 14, 0.72)');
          topGrad.addColorStop(1, 'rgba(8, 9, 14, 0)');
          ctx.fillStyle = topGrad;
          ctx.fillRect(0, 0, VIRTUAL_W, 150);

          const botGrad = ctx.createLinearGradient(0, VIRTUAL_H - 130, 0, VIRTUAL_H);
          botGrad.addColorStop(0, 'rgba(8, 9, 14, 0)');
          botGrad.addColorStop(1, 'rgba(8, 9, 14, 0.76)');
          ctx.fillStyle = botGrad;
          ctx.fillRect(0, VIRTUAL_H - 130, VIRTUAL_W, 130);

          // Draw attacker on top of defender when attacking
          const p1Attacking =
            p1StateRef.current.anim === 'quickslash' ||
            p1StateRef.current.anim === 'soulbreak' ||
            p1StateRef.current.anim === 'whiplash';

          if (p1Attacking) {
            drawFighter(ctx, p2StateRef.current, p2CharRef.current, P2_X, P1_X, true);
            drawFighter(ctx, p1StateRef.current, p1CharRef.current, P1_X, P2_X, false);
          } else {
            drawFighter(ctx, p1StateRef.current, p1CharRef.current, P1_X, P2_X, false);
            drawFighter(ctx, p2StateRef.current, p2CharRef.current, P2_X, P1_X, true);
          }

          // Update & draw hit particles
          const nextParticles: Particle[] = [];
          for (const p of particlesRef.current) {
            p.life += dt;
            if (p.life >= p.maxLife) continue;
            p.vy += 560 * dt;
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            const alpha = Math.max(0, 1 - p.life / p.maxLife);
            ctx.fillStyle = p.color;
            ctx.globalAlpha = alpha;
            ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
            nextParticles.push(p);
          }
          ctx.globalAlpha = 1;
          particlesRef.current = nextParticles;

          // Update & draw floating combat popups
          const nextPopups: FloatingPopup[] = [];
          for (const pop of popupsRef.current) {
            pop.age += dt;
            if (pop.age >= pop.duration) continue;
            const progress = pop.age / pop.duration;
            const py = pop.y - progress * 48;
            const alpha = progress > 0.65 ? Math.max(0, 1 - (progress - 0.65) / 0.35) : 1;

            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.font = 'bold 30px "PixelOperatorHB", "PixelOperatorBold", monospace';
            ctx.textAlign = 'center';
            ctx.lineWidth = 5;
            ctx.strokeStyle = 'rgba(0, 0, 0, 0.9)';
            ctx.strokeText(pop.text, pop.x, py);
            ctx.fillStyle = pop.color;
            ctx.fillText(pop.text, pop.x, py);
            ctx.restore();

            nextPopups.push(pop);
          }
          popupsRef.current = nextPopups;
        }
      }

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  return (
    <canvas
      ref={canvasRef}
      width={VIRTUAL_W}
      height={VIRTUAL_H}
      className="h-full w-full object-cover"
      style={{ imageRendering: 'pixelated' }}
    />
  );
}
