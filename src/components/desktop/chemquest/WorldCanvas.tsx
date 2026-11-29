import { useEffect, useRef, useState } from 'react';
import { type QuestId } from './data';

export type WorldMapId = 'hometown' | 'building_one';
export type ControlScheme = 'arrows' | 'joystick';

interface WorldCanvasProps {
  mapId: WorldMapId;
  spawnName?: string;
  questId: QuestId;
  dialogueOpen: boolean;
  bookshelfOpen: boolean;
  mapOpen: boolean;
  settingsOpen?: boolean;
  feedbackOpen?: boolean;
  cameraZoom?: number;
  controlScheme?: ControlScheme;
  onEnterOldHouse: () => void;
  onExitOldHouse: () => void;
  onInteractWiz: () => void;
  onInteractBookshelf: () => void;
  onShowNotice: (msg: string) => void;
  onPlayerPosChange?: (pos: { x: number; y: number }) => void;
}

interface SceneSprite {
  order: number;
  name: string;
  src: string;
  x: number;
  y: number;
  sx: number;
  sy: number;
  centered: boolean;
  z: number;
}

interface SceneTileLayer {
  order: number;
  name: string;
  x: number;
  y: number;
  sx: number;
  sy: number;
  z: number;
  sources: Record<string, string>;
  // [cellX, cellY, sourceId, atlasX, atlasY, altFlags]
  tiles: Array<[number, number, number, number, number, number]>;
}

interface ScenePolygon {
  name: string;
  build_mode: number;
  points: Array<[number, number]>;
}

interface SceneArea {
  cx: number;
  cy: number;
  w: number;
  h: number;
}

interface SceneDef {
  sprites: SceneSprite[];
  tileLayers: SceneTileLayer[];
  polygons: ScenePolygon[];
  areas: Record<string, SceneArea>;
  spawns: Record<string, [number, number]>;
  wizPos?: [number, number];
}

interface WorldDataBundle {
  hometown: SceneDef;
  building1: SceneDef;
}

const VIEW_W = 1120;
const VIEW_H = 630;
const DEFAULT_CAMERA_ZOOM = 0.58; // Matches Godot Camera2D zoom (0.6, 0.6) closely on desktop window

// Exact 8-vertex sleek notched arrow from games/chapter_one/hometown/scripts/arrow_visual.gd
const ARROW_POINTS: ReadonlyArray<[number, number]> = [
  [22, 0], // Sharp tip
  [5, -13], // Upper wing tip
  [7, -5], // Upper inner notch
  [-14, -5], // Upper tail corner
  [-10, 0], // Center tail indent
  [-14, 5], // Lower tail corner
  [7, 5], // Lower inner notch
  [5, 13], // Lower wing tip
];

// Hometown baked offscreen canvas spans exact land.png bounds: [-2800..2800] -> 2800x2800px at 0.5x scale
const HT_HALF = 2800;
const HT_SCALE = 0.5;
const HT_CANVAS_SIZE = HT_HALF * 2 * HT_SCALE; // 2800px

let cachedWorldData: WorldDataBundle | null = null;
let worldDataPromise: Promise<WorldDataBundle> | null = null;
function loadWorldData(): Promise<WorldDataBundle> {
  if (cachedWorldData) return Promise.resolve(cachedWorldData);
  if (!worldDataPromise) {
    worldDataPromise = fetch('/assets/chemquest/world-data.json')
      .then((r) => r.json() as Promise<WorldDataBundle>)
      .then((data) => {
        cachedWorldData = data;
        return data;
      });
  }
  return worldDataPromise;
}

const imageMap = new Map<string, HTMLImageElement>();
function loadImage(src: string): Promise<HTMLImageElement> {
  const existing = imageMap.get(src);
  if (existing && existing.complete && existing.naturalWidth > 0) {
    return Promise.resolve(existing);
  }
  return new Promise((resolve) => {
    const img = existing ?? new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(img);
    if (!existing) {
      imageMap.set(src, img);
      img.src = src;
    }
  });
}

let cachedHometownBg: HTMLCanvasElement | null = null;
let cachedHometownFg: HTMLCanvasElement | null = null;

function drawSpriteToCtx(
  ctx: CanvasRenderingContext2D,
  sp: SceneSprite,
  img: HTMLImageElement,
  offsetX: number,
  offsetY: number,
  scale: number,
) {
  if (!img.complete || img.naturalWidth === 0) return;
  const dw = img.naturalWidth * sp.sx * scale;
  const dh = img.naturalHeight * sp.sy * scale;
  const dx = (sp.x + offsetX) * scale - (sp.centered ? dw / 2 : 0);
  const dy = (sp.y + offsetY) * scale - (sp.centered ? dh / 2 : 0);
  ctx.drawImage(img, dx, dy, dw, dh);
}

function drawTileLayerToCtx(
  ctx: CanvasRenderingContext2D,
  layer: SceneTileLayer,
  srcImages: Record<string, HTMLImageElement>,
  offsetX: number,
  offsetY: number,
  worldToCanvas: number,
) {
  const tileW = 16 * layer.sx * worldToCanvas;
  const tileH = 16 * layer.sy * worldToCanvas;
  const baseX = (layer.x + offsetX) * worldToCanvas;
  const baseY = (layer.y + offsetY) * worldToCanvas;

  for (let i = 0; i < layer.tiles.length; i++) {
    const [cx, cy, srcId, ax, ay, alt] = layer.tiles[i];
    const img = srcImages[String(srcId)];
    if (!img || !img.complete || img.naturalWidth === 0) continue;

    const dx = baseX + cx * tileW;
    const dy = baseY + cy * tileH;
    const sx = ax * 16;
    const sy = ay * 16;

    if (alt === 0) {
      ctx.drawImage(img, sx, sy, 16, 16, dx, dy, tileW, tileH);
    } else {
      const flipH = (alt & 0x1000) !== 0;
      const flipV = (alt & 0x2000) !== 0;
      const transpose = (alt & 0x4000) !== 0;

      ctx.save();
      ctx.translate(dx + tileW * 0.5, dy + tileH * 0.5);
      // Godot TileMapLayer transform order: transpose first, then flipH / flipV
      if (transpose) {
        ctx.transform(0, 1, 1, 0, 0, 0);
      }
      if (flipH || flipV) {
        ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
      }
      ctx.drawImage(img, sx, sy, 16, 16, -tileW * 0.5, -tileH * 0.5, tileW, tileH);
      ctx.restore();
    }
  }
}

async function ensureHometownCanvases(scene: SceneDef): Promise<{
  bg: HTMLCanvasElement;
  fg: HTMLCanvasElement;
}> {
  if (cachedHometownBg && cachedHometownFg) {
    return { bg: cachedHometownBg, fg: cachedHometownFg };
  }

  // Gather all unique texture URLs
  const urls = new Set<string>();
  for (const s of scene.sprites) urls.add(s.src);
  for (const l of scene.tileLayers) {
    for (const u of Object.values(l.sources)) urls.add(u);
  }
  await Promise.all(Array.from(urls).map((u) => loadImage(u)));

  const bg = document.createElement('canvas');
  bg.width = HT_CANVAS_SIZE;
  bg.height = HT_CANVAS_SIZE;
  const bgCtx = bg.getContext('2d')!;
  bgCtx.imageSmoothingEnabled = false;
  bgCtx.fillStyle = '#2f6a08';
  bgCtx.fillRect(0, 0, HT_CANVAS_SIZE, HT_CANVAS_SIZE);

  const fg = document.createElement('canvas');
  fg.width = HT_CANVAS_SIZE;
  fg.height = HT_CANVAS_SIZE;
  const fgCtx = fg.getContext('2d')!;
  fgCtx.imageSmoothingEnabled = false;

  // Merge sprites + tileLayers and sort strictly by Godot (z_index, scene tree order)
  type DrawItem =
    | { kind: 'sprite'; z: number; order: number; data: SceneSprite }
    | { kind: 'tiles'; z: number; order: number; data: SceneTileLayer };

  const items: DrawItem[] = [
    ...scene.sprites.map((data) => ({ kind: 'sprite' as const, z: data.z, order: data.order, data })),
    ...scene.tileLayers.map((data) => ({ kind: 'tiles' as const, z: data.z, order: data.order, data })),
  ];
  items.sort((a, b) => (a.z !== b.z ? a.z - b.z : a.order - b.order));

  for (const item of items) {
    // Player is z=1, so everything z <= 1 goes on bg, z >= 10 (TreesBoundary & trees3 canopy) goes on fg!
    const targetCtx = item.z >= 10 ? fgCtx : bgCtx;
    if (item.kind === 'sprite') {
      const img = imageMap.get(item.data.src);
      if (img) drawSpriteToCtx(targetCtx, item.data, img, HT_HALF, HT_HALF, HT_SCALE);
    } else {
      const srcImgs: Record<string, HTMLImageElement> = {};
      for (const [k, url] of Object.entries(item.data.sources)) {
        const img = imageMap.get(url);
        if (img) srcImgs[k] = img;
      }
      drawTileLayerToCtx(targetCtx, item.data, srcImgs, HT_HALF, HT_HALF, HT_SCALE);
    }
  }

  cachedHometownBg = bg;
  cachedHometownFg = fg;
  return { bg, fg };
}

// Circle-vs-segment collision solver against Godot build_mode=1 CollisionPolygon2D segments
function resolvePolygonCollisions(
  x: number,
  y: number,
  radius: number,
  polygons: ScenePolygon[],
): [number, number] {
  let px = x;
  let py = y;
  const r2 = radius * radius;

  for (let iter = 0; iter < 3; iter++) {
    for (let p = 0; p < polygons.length; p++) {
      const pts = polygons[p].points;
      const len = pts.length;
      if (len < 2) continue;
      for (let i = 0; i < len; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % len];
        const abx = b[0] - a[0];
        const aby = b[1] - a[1];
        const abLen2 = abx * abx + aby * aby;
        if (abLen2 < 1e-4) continue;
        let t = ((px - a[0]) * abx + (py - a[1]) * aby) / abLen2;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
        const cx = a[0] + abx * t;
        const cy = a[1] + aby * t;
        const dx = px - cx;
        const dy = py - cy;
        const d2 = dx * dx + dy * dy;
        if (d2 < r2 && d2 > 1e-6) {
          const d = Math.sqrt(d2);
          const push = radius - d;
          px += (dx / d) * push;
          py += (dy / d) * push;
        }
      }
    }
  }

  return [px, py];
}

function pointInArea(x: number, y: number, area: SceneArea, pad = 0): boolean {
  return (
    Math.abs(x - area.cx) <= area.w * 0.5 + pad &&
    Math.abs(y - area.cy) <= area.h * 0.5 + pad
  );
}

// Helper to trace the 8-vertex arrow polygon from arrow_visual.gd
function traceArrowPath(
  ctx: CanvasRenderingContext2D,
  offsetX = 0,
  offsetY = 0,
  expand = 0,
) {
  ctx.beginPath();
  for (let i = 0; i < ARROW_POINTS.length; i++) {
    const [px, py] = ARROW_POINTS[i];
    let ex = px;
    let ey = py;
    if (expand !== 0) {
      const len = Math.hypot(px, py);
      if (len > 0) {
        ex += (px / len) * expand;
        ey += (py / len) * expand;
      }
    }
    if (i === 0) ctx.moveTo(ex + offsetX, ey + offsetY);
    else ctx.lineTo(ex + offsetX, ey + offsetY);
  }
  ctx.closePath();
}

export function WorldCanvas({
  mapId,
  spawnName = 'default',
  questId,
  dialogueOpen,
  bookshelfOpen,
  mapOpen,
  settingsOpen = false,
  feedbackOpen = false,
  cameraZoom = DEFAULT_CAMERA_ZOOM,
  controlScheme = 'arrows',
  onEnterOldHouse,
  onExitOldHouse,
  onInteractWiz,
  onInteractBookshelf,
  onShowNotice,
  onPlayerPosChange,
}: WorldCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [worldReady, setWorldReady] = useState(false);
  const [nearInteractable, setNearInteractable] = useState(false);

  // Virtual Joystick visual state
  const [joyKnob, setJoyKnob] = useState<{ x: number; y: number; active: boolean }>({
    x: 0,
    y: 0,
    active: false,
  });
  const joyVecRef = useRef<{ x: number; y: number; running: boolean }>({
    x: 0,
    y: 0,
    running: false,
  });
  const joyCenterRef = useRef<{ x: number; y: number } | null>(null);

  const worldDataRef = useRef<WorldDataBundle | null>(null);
  const htCanvasesRef = useRef<{ bg: HTMLCanvasElement; fg: HTMLCanvasElement } | null>(null);
  const b1ImgsLoadedRef = useRef(false);

  // Player state in exact Godot world coordinates
  const playerRef = useRef({
    x: 24,
    y: 2626,
    dirRow: 0, // 0=up, 1=left, 2=down, 3=right (exact character.tscn LPC layout)
    moving: false,
    running: false,
    walkTime: 0,
    targetX: null as number | null,
    targetY: null as number | null,
    pendingAction: null as 'wiz' | 'shelf' | null,
    stuckFrames: 0,
    doorCooldown: 0.7,
    // NavArrow idle timer & alpha/glide state (exact nav_arrow.gd)
    idleTime: 2.0, // start visible immediately on spawn
    arrowAlpha: 1.0,
    arrowSlide: 1.0,
  });

  const cameraRef = useRef({ x: 24, y: 2400 });
  const keysRef = useRef<Set<string>>(new Set());
  const dpadRef = useRef<Set<string>>(new Set());
  const lastTapRef = useRef<{ dir: string; time: number }>({ dir: '', time: 0 });
  const doubleTapRunRef = useRef(false);
  const lastPosEmitRef = useRef(0);

  const modalBlocked =
    dialogueOpen || bookshelfOpen || mapOpen || settingsOpen || feedbackOpen;

  const propsRef = useRef({
    mapId,
    questId,
    modalBlocked,
    cameraZoom,
    onEnterOldHouse,
    onExitOldHouse,
    onInteractWiz,
    onInteractBookshelf,
    onShowNotice,
    onPlayerPosChange,
  });
  propsRef.current = {
    mapId,
    questId,
    modalBlocked,
    cameraZoom,
    onEnterOldHouse,
    onExitOldHouse,
    onInteractWiz,
    onInteractBookshelf,
    onShowNotice,
    onPlayerPosChange,
  };

  // Load decoded Godot world bundle & bake Hometown tilemaps
  useEffect(() => {
    let active = true;
    void loadWorldData().then(async (bundle) => {
      if (!active) return;
      worldDataRef.current = bundle;

      // Preload character + wiz + building1 sprites alongside hometown bake
      const extraPromises = [
        loadImage('/assets/chemquest/player-idle.png'),
        loadImage('/assets/chemquest/player-walk.png'),
        loadImage('/assets/chemquest/world/player-run.png'),
        loadImage('/assets/chemquest/wiz-idle.png'),
        loadImage('/assets/chemquest/world/interact.png'),
        loadImage('/assets/chemquest/world/up.png'),
        loadImage('/assets/chemquest/world/down.png'),
        loadImage('/assets/chemquest/world/left.png'),
        loadImage('/assets/chemquest/world/right.png'),
        ...bundle.building1.sprites.map((s) => loadImage(s.src)),
      ];

      const [htBaked] = await Promise.all([
        ensureHometownCanvases(bundle.hometown),
        Promise.all(extraPromises),
      ]);

      if (!active) return;
      htCanvasesRef.current = htBaked;
      b1ImgsLoadedRef.current = true;

      // Place player at exact Godot SpawnPoint for initial map
      const scene = mapId === 'hometown' ? bundle.hometown : bundle.building1;
      const pt = scene.spawns[spawnName] ?? scene.spawns.default ?? [0, 0];
      playerRef.current.x = pt[0];
      playerRef.current.y = pt[1];
      playerRef.current.dirRow = 0;
      playerRef.current.idleTime = 2.0;
      playerRef.current.arrowAlpha = 1.0;
      playerRef.current.arrowSlide = 1.0;
      cameraRef.current.x = pt[0];
      cameraRef.current.y = pt[1];

      setWorldReady(true);
    });

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Reposition player cleanly whenever switching between Hometown & Uncle Wiz's Old House
  useEffect(() => {
    const bundle = worldDataRef.current;
    if (!bundle) return;
    const scene = mapId === 'hometown' ? bundle.hometown : bundle.building1;
    const pt = scene.spawns[spawnName] ?? scene.spawns.default ?? [0, 0];
    playerRef.current = {
      x: pt[0],
      y: pt[1],
      dirRow: mapId === 'hometown' && spawnName === 'from_building_one' ? 2 : 0,
      moving: false,
      running: false,
      walkTime: 0,
      targetX: null,
      targetY: null,
      pendingAction: null,
      stuckFrames: 0,
      doorCooldown: 0.75,
      idleTime: 2.0, // show NavArrow immediately on spawn
      arrowAlpha: 1.0,
      arrowSlide: 1.0,
    };
    cameraRef.current = { x: pt[0], y: pt[1] };
    keysRef.current.clear();
    dpadRef.current.clear();
    joyVecRef.current = { x: 0, y: 0, running: false };
    setJoyKnob({ x: 0, y: 0, active: false });
  }, [mapId, spawnName]);

  const triggerNearestInteraction = () => {
    const {
      mapId: curMap,
      questId: curQuest,
      modalBlocked: blocked,
      onEnterOldHouse: enterHouse,
      onExitOldHouse: exitHouse,
      onInteractWiz: talkWiz,
      onInteractBookshelf: openShelf,
      onShowNotice: notify,
    } = propsRef.current;
    const bundle = worldDataRef.current;
    if (blocked || !bundle) return;
    const p = playerRef.current;

    if (curMap === 'hometown') {
      const b1Area = bundle.hometown.areas.BuildingOneEntry;
      if (b1Area && pointInArea(p.x, p.y, b1Area, 75)) {
        enterHouse();
        return;
      }
      const b2Area = bundle.hometown.areas.BuildingTwoEntry;
      if (b2Area && pointInArea(p.x, p.y, b2Area, 75)) {
        notify('Blacksmith unlocks after Chapter 1 Puzzle 1 (Full ChemQuest).');
      }
      return;
    }

    // Inside Building One (Uncle Wiz's Old House)
    const wizPos = bundle.building1.wizPos ?? [1206, 511];
    const shelfArea = bundle.building1.areas.LevelOne;
    const goBackArea = bundle.building1.areas.GoBack;

    if (Math.hypot(p.x - wizPos[0], p.y - wizPos[1]) < 155) {
      talkWiz();
    } else if (shelfArea && pointInArea(p.x, p.y, shelfArea, 60)) {
      if (curQuest === 'find_wiz') {
        notify('Talk to Uncle Wiz first!');
      } else {
        openShelf();
      }
    } else if (goBackArea && pointInArea(p.x, p.y, goBackArea, 45)) {
      exitHouse();
    } else {
      // Check other tables (LevelTwo..Four) for informative demo notice
      for (const key of ['LevelTwo', 'LevelThree', 'LevelFour']) {
        const a = bundle.building1.areas[key];
        if (a && pointInArea(p.x, p.y, a, 40)) {
          notify('Available in the full ChemQuest game — try the Bookshelf (Book I)!');
          return;
        }
      }
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (propsRef.current.modalBlocked) {
        return;
      }
      const k = e.key.toLowerCase();
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift'].includes(k)) {
        e.preventDefault();
        e.stopPropagation();
        if (!keysRef.current.has(k) && k !== 'shift') {
          const now = performance.now();
          if (lastTapRef.current.dir === k && now - lastTapRef.current.time < 300) {
            doubleTapRunRef.current = true;
          }
          lastTapRef.current = { dir: k, time: now };
        }
        keysRef.current.add(k);
        playerRef.current.targetX = null;
        playerRef.current.targetY = null;
        playerRef.current.pendingAction = null;
      } else if (k === 'f' || k === 'e' || k === 'enter' || k === ' ') {
        e.preventDefault();
        e.stopPropagation();
        triggerNearestInteraction();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      keysRef.current.delete(k);
      const anyMove = ['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].some(
        (m) => keysRef.current.has(m),
      );
      if (!anyMove && dpadRef.current.size === 0) {
        doubleTapRunRef.current = false;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();

    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const tSec = now / 1000;

      const bundle = worldDataRef.current;
      const htBaked = htCanvasesRef.current;
      const canvas = canvasRef.current;

      if (bundle && htBaked && canvas) {
        const {
          mapId: curMap,
          questId: curQuest,
          modalBlocked: blocked,
          cameraZoom: curZoom,
          onEnterOldHouse: enterHouse,
          onExitOldHouse: exitHouse,
          onPlayerPosChange: emitPos,
        } = propsRef.current;

        const p = playerRef.current;
        if (p.doorCooldown > 0) p.doorCooldown = Math.max(0, p.doorCooldown - dt);

        const activeScene = curMap === 'hometown' ? bundle.hometown : bundle.building1;

        // Movement input (WASD / Arrows + On-Screen D-Pad + VirtualJoystick + Shift/Double-tap run + click-to-walk)
        let dx = 0;
        let dy = 0;
        let isRunning =
          keysRef.current.has('shift') || doubleTapRunRef.current || joyVecRef.current.running;

        if (!blocked) {
          const keys = keysRef.current;
          const dpad = dpadRef.current;
          if (keys.has('w') || keys.has('arrowup') || dpad.has('up')) dy -= 1;
          if (keys.has('s') || keys.has('arrowdown') || dpad.has('down')) dy += 1;
          if (keys.has('a') || keys.has('arrowleft') || dpad.has('left')) dx -= 1;
          if (keys.has('d') || keys.has('arrowright') || dpad.has('right')) dx += 1;

          if (dx === 0 && dy === 0 && (joyVecRef.current.x !== 0 || joyVecRef.current.y !== 0)) {
            dx = joyVecRef.current.x;
            dy = joyVecRef.current.y;
          }

          if (dx === 0 && dy === 0 && p.targetX !== null && p.targetY !== null) {
            const tx = p.targetX - p.x;
            const ty = p.targetY - p.y;
            const dist = Math.hypot(tx, ty);
            if (dist > 14) {
              dx = tx / dist;
              dy = ty / dist;
              if (dist > 260) isRunning = true;
            } else {
              p.targetX = null;
              p.targetY = null;
            }
          }
        }

        // Exact player.gd speeds: walk = 300, run = 600
        const speed = isRunning ? 600 : 340;
        if (dx !== 0 || dy !== 0) {
          const len = Math.hypot(dx, dy);
          dx /= len;
          dy /= len;

          const totalMove = speed * dt;
          const steps = Math.max(1, Math.ceil(totalMove / 12));
          const stepX = (dx * totalMove) / steps;
          const stepY = (dy * totalMove) / steps;

          const colRadius = 18;
          const prevX = p.x;
          const prevY = p.y;
          for (let s = 0; s < steps; s++) {
            const [nx, ny] = resolvePolygonCollisions(
              p.x + stepX,
              p.y + stepY,
              colRadius,
              activeScene.polygons,
            );
            p.x = nx;
            p.y = ny;
          }

          // If click-to-walk is blocked against a wall or doorway, stop after a few frames
          if (p.targetX !== null && p.targetY !== null) {
            if (Math.hypot(p.x - prevX, p.y - prevY) < 0.35) {
              p.stuckFrames += 1;
              if (p.stuckFrames > 10) {
                p.targetX = null;
                p.targetY = null;
                p.pendingAction = null;
                p.stuckFrames = 0;
              }
            } else {
              p.stuckFrames = 0;
            }
          }

          // Hard safety clamp within world bounds
          if (curMap === 'hometown') {
            p.x = Math.max(-2500, Math.min(2480, p.x));
            p.y = Math.max(-2720, Math.min(2730, p.y));
          } else {
            p.x = Math.max(175, Math.min(1760, p.x));
            p.y = Math.max(-80, Math.min(1000, p.y));
          }

          p.moving = true;
          p.running = isRunning;
          p.walkTime += dt;
          p.idleTime = 0;

          if (Math.abs(dx) > Math.abs(dy)) {
            p.dirRow = dx < 0 ? 1 : 3;
          } else {
            p.dirRow = dy < 0 ? 0 : 2;
          }
        } else {
          p.moving = false;
          p.running = false;
          p.walkTime += dt * 0.5;
          p.idleTime += dt;
        }

        // Exact nav_arrow.gd idle fade & slide-in behavior:
        // Hides while moving (fade_out_duration ~0.22s), glides into orbit after stopping (~0.9s idle)
        const shouldShowArrow = !p.moving && p.idleTime >= 0.85;
        if (shouldShowArrow) {
          p.arrowAlpha = Math.min(1, p.arrowAlpha + dt / 0.35);
          p.arrowSlide = Math.min(1, p.arrowSlide + dt / 0.4);
        } else {
          p.arrowAlpha = Math.max(0, p.arrowAlpha - dt / 0.22);
          if (p.arrowAlpha <= 0.02) {
            p.arrowSlide = 0;
          }
        }

        // Emit player world position throttled for live Hometown map marker
        if (emitPos && now - lastPosEmitRef.current > 120) {
          lastPosEmitRef.current = now;
          emitPos({ x: p.x, y: p.y });
        }

        // Exact Godot Area2D walk-into-door transitions (building_one_entry.gd, building_two_entry.gd & go_back.gd)
        // Note: In Godot, Area2D.body_entered checks overlap between the Area2D rect and the player's
        // CollisionShape2D (half-height ~18px). Because the Hometown doorway collision wall sits at y≈1653.5
        // and BuildingOneEntry bottom edge is y=1658.8, the player center stops at y≈1671.5 when hitting the door.
        // Including the player's collision radius pad (32px) triggers automatic house entry immediately on contact!
        if (!blocked && p.doorCooldown <= 0) {
          if (curMap === 'hometown') {
            const b1Entry = bundle.hometown.areas.BuildingOneEntry;
            if (b1Entry && pointInArea(p.x, p.y, b1Entry, 32)) {
              p.doorCooldown = 1.0;
              p.targetX = null;
              p.targetY = null;
              p.pendingAction = null;
              enterHouse();
            } else {
              const b2Entry = bundle.hometown.areas.BuildingTwoEntry;
              if (b2Entry && pointInArea(p.x, p.y, b2Entry, 32)) {
                p.doorCooldown = 1.2;
                p.targetX = null;
                p.targetY = null;
                propsRef.current.onShowNotice(
                  'Blacksmith unlocks after Uncle Wiz’s lessons (Full ChemQuest).',
                );
              }
            }
          } else {
            const goBack = bundle.building1.areas.GoBack;
            if (goBack && pointInArea(p.x, p.y, goBack, 24)) {
              p.doorCooldown = 1.0;
              p.targetX = null;
              p.targetY = null;
              p.pendingAction = null;
              exitHouse();
            }
          }
        }

        // Check click-to-interact arrival in building_one
        if (!blocked && curMap === 'building_one' && p.pendingAction) {
          const wizPos = bundle.building1.wizPos ?? [1206, 511];
          const shelfArea = bundle.building1.areas.LevelOne;
          if (p.pendingAction === 'wiz' && Math.hypot(p.x - wizPos[0], p.y - wizPos[1]) < 150) {
            p.pendingAction = null;
            p.targetX = null;
            p.targetY = null;
            propsRef.current.onInteractWiz();
          } else if (
            p.pendingAction === 'shelf' &&
            shelfArea &&
            pointInArea(p.x, p.y, shelfArea, 65)
          ) {
            p.pendingAction = null;
            p.targetX = null;
            p.targetY = null;
            if (curQuest === 'find_wiz') {
              propsRef.current.onShowNotice('Talk to Uncle Wiz first!');
            } else {
              propsRef.current.onInteractBookshelf();
            }
          }
        }

        // Exact Godot %interact button visibility (wiz.gd & building_one.gd):
        // Only shown in building_one when inside Uncle Wiz's Area2D or LevelOne Area2D (after find_wiz)
        let isNear = false;
        if (!blocked && curMap === 'building_one') {
          const wizPos = bundle.building1.wizPos ?? [1206, 511];
          const shelfArea = bundle.building1.areas.LevelOne;
          if (
            Math.hypot(p.x - wizPos[0], p.y - wizPos[1]) < 155 ||
            (curQuest !== 'find_wiz' && shelfArea && pointInArea(p.x, p.y, shelfArea, 60))
          ) {
            isNear = true;
          }
        }
        setNearInteractable((prev) => (prev === isNear ? prev : isNear));

        // Smooth Godot Camera2D tracking
        const cam = cameraRef.current;
        const lerpAmt = 1 - Math.exp(-9 * dt);
        cam.x += (p.x - cam.x) * lerpAmt;
        cam.y += (p.y - cam.y) * lerpAmt;

        const halfViewW = VIEW_W / (2 * curZoom);
        const halfViewH = VIEW_H / (2 * curZoom);

        if (curMap === 'hometown') {
          cam.x = Math.max(-HT_HALF + halfViewW, Math.min(HT_HALF - halfViewW, cam.x));
          cam.y = Math.max(-HT_HALF + halfViewH, Math.min(HT_HALF - halfViewH, cam.y));
        }

        // RENDER
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.imageSmoothingEnabled = false;
          ctx.fillStyle = curMap === 'hometown' ? '#234a08' : '#000000';
          ctx.fillRect(0, 0, VIEW_W, VIEW_H);

          ctx.save();
          // World-to-screen transform matching Godot Camera2D
          ctx.translate(VIEW_W * 0.5, VIEW_H * 0.5);
          ctx.scale(curZoom, curZoom);
          ctx.translate(-cam.x, -cam.y);

          if (curMap === 'hometown') {
            // 1. Exact baked Hometown ground + roads + water + 8 houses + trees + rocks + farm + benches
            // (In hometown.tscn there is NO floating "?" on the ground; the "?" is inside MapPanel)
            ctx.drawImage(
              htBaked.bg,
              -HT_HALF,
              -HT_HALF,
              HT_HALF * 2,
              HT_HALF * 2,
            );
          } else {
            // Inside Uncle Wiz's Old House: Exact building1.png + LevelOne..Four furniture sprites!
            for (const sp of bundle.building1.sprites) {
              const img = imageMap.get(sp.src);
              if (img) drawSpriteToCtx(ctx, sp, img, 0, 0, 1);
            }

            // Draw Uncle Wiz (exact wiz.tscn: scale 3.5, 4 frames of 32x32 at 5fps)
            const wizImg = imageMap.get('/assets/chemquest/wiz-idle.png');
            const wizPos = bundle.building1.wizPos ?? [1206, 511];
            const wizFrame = Math.floor(tSec * 5) % 4;
            if (wizImg && wizImg.complete && wizImg.naturalWidth > 0) {
              const wSize = 32 * 3.5; // 112
              ctx.drawImage(
                wizImg,
                wizFrame * 32,
                0,
                32,
                32,
                wizPos[0] - wSize / 2,
                wizPos[1] - wSize / 2,
                wSize,
                wSize,
              );
            }

            // Cyan "?" Quest Indicator (exact wiz.tscn & building_one.tscn Color(0, 0.967, 1, 1))
            const bob = Math.sin(tSec * 5) * 10;
            ctx.font = 'bold 74px "ChemLilita", sans-serif';
            ctx.textAlign = 'center';
            ctx.lineWidth = 8;
            ctx.strokeStyle = '#000000';
            if (
              curQuest === 'find_wiz' ||
              curQuest === 'after_book1' ||
              curQuest === 'after_book2' ||
              curQuest === 'after_book3'
            ) {
              ctx.strokeText('?', wizPos[0], wizPos[1] - 80 + bob);
              ctx.fillStyle = '#00f6ff';
              ctx.fillText('?', wizPos[0], wizPos[1] - 80 + bob);
            } else if (
              curQuest === 'read_books' ||
              curQuest === 'finish_book1' ||
              curQuest === 'finish_book2' ||
              curQuest === 'finish_book3'
            ) {
              const shelf = bundle.building1.areas.LevelOne;
              if (shelf) {
                ctx.strokeText('?', shelf.cx, shelf.cy - 135 + bob);
                ctx.fillStyle = '#00f6ff';
                ctx.fillText('?', shelf.cx, shelf.cy - 135 + bob);
              }
            }
          }

          // 2. Draw Player Sprite (exact character.tscn: scale 2.2 on 64x64 = 140.8px, offset (1, -10))
          const idleImg = imageMap.get('/assets/chemquest/player-idle.png');
          const walkImg = imageMap.get('/assets/chemquest/player-walk.png');
          const runImg = imageMap.get('/assets/chemquest/world/player-run.png');

          const activeSheet = !p.moving
            ? idleImg
            : p.running && runImg && runImg.naturalWidth > 0
              ? runImg
              : walkImg;
          const frameCount = !p.moving ? 2 : p.running ? 8 : 9;
          const fps = !p.moving ? 4 : p.running ? 12 : 10;
          const frame = Math.floor(p.walkTime * fps) % frameCount;

          if (activeSheet && activeSheet.complete && activeSheet.naturalWidth > 0) {
            const pSize = 64 * 2.2; // 140.8 exact match to character.tscn
            ctx.drawImage(
              activeSheet,
              frame * 64,
              p.dirRow * 64,
              64,
              64,
              p.x + 1 - pSize / 2,
              p.y - 10 - pSize / 2,
              pSize,
              pSize,
            );
          }

          // 3. Exact NavArrow (arrow_visual.gd & nav_arrow.gd: pure white 8-vertex notched arrow with glow, shadow, and idle fade/glide)
          let goalX: number | null = null;
          let goalY: number | null = null;
          if (curMap === 'hometown' && curQuest !== 'demo_done') {
            const b1 = bundle.hometown.areas.BuildingOneEntry;
            if (b1) {
              goalX = b1.cx;
              goalY = b1.cy;
            }
          } else if (curMap === 'building_one' && curQuest !== 'demo_done') {
            if (
              curQuest === 'read_books' ||
              curQuest === 'finish_book1' ||
              curQuest === 'finish_book2' ||
              curQuest === 'finish_book3'
            ) {
              const shelf = bundle.building1.areas.LevelOne;
              if (shelf) {
                goalX = shelf.cx;
                goalY = shelf.cy;
              }
            } else {
              const wizPos = bundle.building1.wizPos ?? [1206, 511];
              goalX = wizPos[0];
              goalY = wizPos[1];
            }
          }

          if (goalX !== null && goalY !== null && p.arrowAlpha > 0.01) {
            const distGoal = Math.hypot(goalX - p.x, goalY - p.y);
            if (distGoal > 95) {
              const angle = Math.atan2(goalY - p.y, goalX - p.x);
              // Exact nav_arrow.gd: base_orbit_distance = 78, bob_amplitude = 5.0, bob_speed = 3.5, slide_start_ratio = 0.35
              const easeSlide = 1 - Math.pow(1 - p.arrowSlide, 3);
              const slideRatio = 0.35 + 0.65 * easeSlide;
              const bobOffset = Math.sin(tSec * 3.5) * 5.0;
              const orbitR = 78 * slideRatio + bobOffset;
              const ax = p.x + Math.cos(angle) * orbitR;
              const ay = p.y + Math.sin(angle) * orbitR;
              const scaleFactor = 0.85 + 0.15 * easeSlide;
              const glowAlpha = 0.16 + 0.12 * (0.5 + 0.5 * Math.sin(tSec * 3.2));

              ctx.save();
              ctx.globalAlpha = p.arrowAlpha;
              ctx.translate(ax, ay);
              ctx.rotate(angle);
              ctx.scale(scaleFactor * 1.15, scaleFactor * 1.15);

              // 1. Soft drop shadow offset (+2, +3)
              traceArrowPath(ctx, 2, 3, 0);
              ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
              ctx.fill();

              // 2. Pulsing white glow aura (expanded by 3.5px)
              traceArrowPath(ctx, 0, 0, 3.5);
              ctx.fillStyle = `rgba(255, 255, 255, ${glowAlpha.toFixed(3)})`;
              ctx.fill();

              // 3. Crisp pure white arrow core + dark rim (rgba(38, 38, 46, 0.65))
              traceArrowPath(ctx, 0, 0, 0);
              ctx.fillStyle = '#ffffff';
              ctx.fill();
              ctx.lineWidth = 2.0;
              ctx.lineJoin = 'round';
              ctx.strokeStyle = 'rgba(38, 38, 46, 0.65)';
              ctx.stroke();

              ctx.restore();
            }
          }

          // 4. Foreground canopy overlay in Hometown (TreesBoundary z=10 + trees3 z=12 drawn OVER player!)
          if (curMap === 'hometown') {
            ctx.drawImage(
              htBaked.fg,
              -HT_HALF,
              -HT_HALF,
              HT_HALF * 2,
              HT_HALF * 2,
            );
          }

          ctx.restore();
        }
      }

      raf = window.requestAnimationFrame(loop);
    };

    raf = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(raf);
  }, []);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (modalBlocked) return;
    const bundle = worldDataRef.current;
    if (!bundle) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const sx = ((e.clientX - rect.left) / rect.width) * VIEW_W;
    const sy = ((e.clientY - rect.top) / rect.height) * VIEW_H;

    // Convert screen click back into Godot world coordinates
    const cam = cameraRef.current;
    const wx = cam.x + (sx - VIEW_W * 0.5) / cameraZoom;
    const wy = cam.y + (sy - VIEW_H * 0.5) / cameraZoom;

    // If clicking on Wiz or Bookshelf, interact immediately if nearby, or walk there and interact on arrival
    playerRef.current.pendingAction = null;
    playerRef.current.stuckFrames = 0;
    if (mapId === 'building_one') {
      const wizPos = bundle.building1.wizPos ?? [1206, 511];
      if (Math.hypot(wx - wizPos[0], wy - wizPos[1]) < 105) {
        if (Math.hypot(playerRef.current.x - wizPos[0], playerRef.current.y - wizPos[1]) < 165) {
          onInteractWiz();
          return;
        }
        playerRef.current.pendingAction = 'wiz';
      }
      const shelf = bundle.building1.areas.LevelOne;
      if (shelf && pointInArea(wx, wy, shelf, 65)) {
        if (pointInArea(playerRef.current.x, playerRef.current.y, shelf, 75)) {
          if (questId === 'find_wiz') {
            onShowNotice('Talk to Uncle Wiz first!');
          } else {
            onInteractBookshelf();
          }
          return;
        }
        playerRef.current.pendingAction = 'shelf';
      }
    }

    playerRef.current.targetX = wx;
    playerRef.current.targetY = wy;
  };

  // D-Pad button press/release handlers (with double-tap to run, exact player.gd)
  const handleDpadPress = (dir: 'up' | 'down' | 'left' | 'right') => {
    if (modalBlocked) return;
    const now = performance.now();
    if (lastTapRef.current.dir === dir && now - lastTapRef.current.time < 300) {
      doubleTapRunRef.current = true;
    }
    lastTapRef.current = { dir, time: now };
    dpadRef.current.add(dir);
    playerRef.current.targetX = null;
    playerRef.current.targetY = null;
  };

  const handleDpadRelease = (dir: 'up' | 'down' | 'left' | 'right') => {
    dpadRef.current.delete(dir);
    if (dpadRef.current.size === 0 && keysRef.current.size === 0) {
      doubleTapRunRef.current = false;
    }
  };

  // VirtualJoystick pointer handlers (exact virtual_joystick.gd: radius 44, run threshold 0.72)
  const JOY_MAX_R = 42;
  const handleJoyDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (modalBlocked) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = e.currentTarget.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    joyCenterRef.current = { x: cx, y: cy };
    updateJoyFromClient(e.clientX, e.clientY, cx, cy);
  };

  const handleJoyMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!joyCenterRef.current) return;
    e.stopPropagation();
    updateJoyFromClient(e.clientX, e.clientY, joyCenterRef.current.x, joyCenterRef.current.y);
  };

  const handleJoyUp = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    joyCenterRef.current = null;
    joyVecRef.current = { x: 0, y: 0, running: false };
    setJoyKnob({ x: 0, y: 0, active: false });
  };

  const updateJoyFromClient = (clientX: number, clientY: number, cx: number, cy: number) => {
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    const clampedDist = Math.min(JOY_MAX_R, dist);
    if (dist > 0.001) {
      dx = (dx / dist) * clampedDist;
      dy = (dy / dist) * clampedDist;
    }
    const norm = clampedDist / JOY_MAX_R;
    if (norm < 0.15) {
      joyVecRef.current = { x: 0, y: 0, running: false };
    } else {
      joyVecRef.current = {
        x: dx / clampedDist,
        y: dy / clampedDist,
        running: norm >= 0.72,
      };
      playerRef.current.targetX = null;
      playerRef.current.targetY = null;
    }
    setJoyKnob({ x: dx, y: dy, active: true });
  };

  return (
    <div className="relative h-full w-full overflow-hidden bg-black">
      <canvas
        ref={canvasRef}
        width={VIEW_W}
        height={VIEW_H}
        onClick={handleCanvasClick}
        className="h-full w-full cursor-pointer object-cover"
        style={{ imageRendering: 'pixelated' }}
      />

      {!worldReady && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-black text-sm text-zinc-300">
          Loading {mapId === 'hometown' ? 'Hometown' : "Uncle Wiz's House"}...
        </div>
      )}

      {/* On-screen mobile D-Pad / VirtualJoystick hidden on desktop (exact hometown.tscn: Buttons.visible = false, VirtualJoystick.visible = false) */}
      {!modalBlocked && (
        <>
          {false && (controlScheme === 'arrows' ? (
            <div
              className="absolute bottom-3 left-4 z-20 h-28 w-28 select-none opacity-85 transition-opacity hover:opacity-100"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onPointerDown={() => handleDpadPress('up')}
                onPointerUp={() => handleDpadRelease('up')}
                onPointerLeave={() => handleDpadRelease('up')}
                onPointerCancel={() => handleDpadRelease('up')}
                className="absolute top-0 left-1/2 -translate-x-1/2 p-0.5 active:scale-90"
                title="Move Up (W / Up)"
              >
                <img
                  src="/assets/chemquest/world/up.png"
                  alt="Up"
                  draggable={false}
                  className="h-9 w-9 object-contain"
                  style={{ imageRendering: 'pixelated' }}
                />
              </button>
              <button
                type="button"
                onPointerDown={() => handleDpadPress('down')}
                onPointerUp={() => handleDpadRelease('down')}
                onPointerLeave={() => handleDpadRelease('down')}
                onPointerCancel={() => handleDpadRelease('down')}
                className="absolute bottom-0 left-1/2 -translate-x-1/2 p-0.5 active:scale-90"
                title="Move Down (S / Down)"
              >
                <img
                  src="/assets/chemquest/world/down.png"
                  alt="Down"
                  draggable={false}
                  className="h-9 w-9 object-contain"
                  style={{ imageRendering: 'pixelated' }}
                />
              </button>
              <button
                type="button"
                onPointerDown={() => handleDpadPress('left')}
                onPointerUp={() => handleDpadRelease('left')}
                onPointerLeave={() => handleDpadRelease('left')}
                onPointerCancel={() => handleDpadRelease('left')}
                className="absolute top-1/2 left-0 -translate-y-1/2 p-0.5 active:scale-90"
                title="Move Left (A / Left)"
              >
                <img
                  src="/assets/chemquest/world/left.png"
                  alt="Left"
                  draggable={false}
                  className="h-9 w-9 object-contain"
                  style={{ imageRendering: 'pixelated' }}
                />
              </button>
              <button
                type="button"
                onPointerDown={() => handleDpadPress('right')}
                onPointerUp={() => handleDpadRelease('right')}
                onPointerLeave={() => handleDpadRelease('right')}
                onPointerCancel={() => handleDpadRelease('right')}
                className="absolute top-1/2 right-0 -translate-y-1/2 p-0.5 active:scale-90"
                title="Move Right (D / Right)"
              >
                <img
                  src="/assets/chemquest/world/right.png"
                  alt="Right"
                  draggable={false}
                  className="h-9 w-9 object-contain"
                  style={{ imageRendering: 'pixelated' }}
                />
              </button>
            </div>
          ) : (
            <div
              onPointerDown={handleJoyDown}
              onPointerMove={handleJoyMove}
              onPointerUp={handleJoyUp}
              onPointerCancel={handleJoyUp}
              onClick={(e) => e.stopPropagation()}
              title="Drag Virtual Joystick to move"
              className="absolute bottom-4 left-5 z-20 flex h-24 w-24 cursor-grab touch-none items-center justify-center rounded-full border-2 border-white/35 bg-black/45 shadow-lg backdrop-blur-xs select-none active:cursor-grabbing"
            >
              <div
                style={{ transform: `translate(${joyKnob.x}px, ${joyKnob.y}px)` }}
                className={`h-10 w-10 rounded-full border-2 transition-colors ${
                  joyKnob.active
                    ? 'border-amber-200 bg-amber-400/80 shadow-[0_0_12px_rgba(251,191,36,0.7)]'
                    : 'border-white/60 bg-white/35'
                }`}
              />
            </div>
          ))}

          {nearInteractable && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                triggerNearestInteraction();
              }}
              title="Interact (F / E / Space)"
              className="absolute right-5 bottom-4 z-20 flex h-16 w-16 items-center justify-center transition hover:scale-110 active:scale-90"
            >
              <img
                src="/assets/chemquest/world/interact.png"
                alt="Interact"
                draggable={false}
                className="h-full w-full object-contain drop-shadow-[0_4px_10px_rgba(0,0,0,0.85)]"
                style={{ imageRendering: 'pixelated' }}
              />
            </button>
          )}
        </>
      )}
    </div>
  );
}
