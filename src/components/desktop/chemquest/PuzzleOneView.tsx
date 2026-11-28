import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { speakerSpatialAudio } from '../../../scene/speakerSpatialAudio';
import {
  CHEMQUEST_SFX,
  getAtomColorSprite,
  loadPuzzleOneDataset,
  type ChemCompound,
  type PuzzleOneDataset,
} from './data';

interface PuzzleOneViewProps {
  muted: boolean;
  onToggleMute?: () => void;
  onPassPuzzle: (score: number) => void;
  onExitToHouse: () => void;
}

interface SpawnedAtom {
  id: number;
  symbol: string;
  name: string;
  colorSprite: string;
  placed: boolean;
  // Relative scatter offset inside left AtomContainer (mirrors spawner.gd non-overlapping scatter)
  xPct: number;
  yPct: number;
}

const MAX_ROUNDS = 15;
const PASS_SCORE = 12;
const ROUND_SECONDS = 30;

// Clean non-overlapping 2x2-ish organic slots inside the left spawner zone
const SCATTER_SLOTS: Array<[number, number]> = [
  [24, 30],
  [68, 26],
  [30, 72],
  [72, 70],
  [48, 48],
];

const OUTLINE_STYLE = {
  textShadow:
    '-2px -2px 0 #000, 2px -2px 0 #000, -2px 2px 0 #000, 2px 2px 0 #000, 0 2px 0 #000',
};

export function PuzzleOneView({
  muted,
  onPassPuzzle,
  onExitToHouse,
}: PuzzleOneViewProps) {
  const [dataset, setDataset] = useState<PuzzleOneDataset | null>(null);
  const [showGuide, setShowGuide] = useState(true);
  const [showBackModal, setShowBackModal] = useState(false);

  const [round, setRound] = useState(1);
  const [score, setScore] = useState(0);
  const [target, setTarget] = useState<ChemCompound | null>(null);
  const [atoms, setAtoms] = useState<SpawnedAtom[]>([]);
  const [remainingSec, setRemainingSec] = useState(ROUND_SECONDS);
  const [feedback, setFeedback] = useState<{ text: string; tone: 'neutral' | 'good' | 'bad' } | null>(
    null,
  );
  const [locked, setLocked] = useState(false);
  const [finished, setFinished] = useState(false);
  const [dragHover, setDragHover] = useState(false);

  const usedSymbolsRef = useRef<Set<string>>(new Set());
  const nextAtomIdRef = useRef(1);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const timeoutRef = useRef<number | null>(null);

  const playSfx = useCallback((key: keyof typeof CHEMQUEST_SFX, vol = 0.6) => {
    if (mutedRef.current) return;
    speakerSpatialAudio.playFromSpeaker(CHEMQUEST_SFX[key], vol);
  }, []);

  const spawnRound = useCallback((ds: PuzzleOneDataset) => {
    if (usedSymbolsRef.current.size >= ds.compounds.length - 5) {
      usedSymbolsRef.current.clear();
    }

    const pool = ds.compounds.filter((c) => {
      const sym = c.components[0]?.symbol ?? '';
      return sym && !usedSymbolsRef.current.has(sym);
    });
    const source = pool.length > 0 ? pool : ds.compounds;
    const chosen = source[Math.floor(Math.random() * source.length)];
    const chosenSym = chosen.components[0]?.symbol ?? '';
    if (chosenSym) usedSymbolsRef.current.add(chosenSym);

    const rawAtoms: Array<{ symbol: string; name: string; colorSprite: string }> = [];

    const pushAtom = (sym: string) => {
      const info = ds.elements.find((e) => e.symbol === sym);
      rawAtoms.push({
        symbol: sym,
        name: info?.name ?? sym,
        colorSprite: getAtomColorSprite(info?.color),
      });
    };

    // Exact spawner.gd: spawn required atoms + 3 unique distractors
    for (const comp of chosen.components) {
      const count = Math.max(1, comp.count || 1);
      for (let i = 0; i < count; i++) {
        pushAtom(comp.symbol);
      }
    }

    const distractorSyms = new Set<string>(chosen.components.map((c) => c.symbol));
    let attempts = 0;
    while (distractorSyms.size < chosen.components.length + 3 && attempts < 40) {
      attempts += 1;
      const randComp = ds.compounds[Math.floor(Math.random() * ds.compounds.length)];
      const dSym = randComp.components[0]?.symbol;
      if (dSym && !distractorSyms.has(dSym)) {
        distractorSyms.add(dSym);
        pushAtom(dSym);
      }
    }

    // Shuffle atom order
    for (let i = rawAtoms.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [rawAtoms[i], rawAtoms[j]] = [rawAtoms[j], rawAtoms[i]];
    }

    const spawned: SpawnedAtom[] = rawAtoms.map((item, idx) => {
      const slot = SCATTER_SLOTS[idx % SCATTER_SLOTS.length];
      const jitterX = (Math.random() - 0.5) * 10;
      const jitterY = (Math.random() - 0.5) * 10;
      return {
        id: nextAtomIdRef.current++,
        ...item,
        placed: false,
        xPct: Math.max(16, Math.min(84, slot[0] + jitterX)),
        yPct: Math.max(18, Math.min(82, slot[1] + jitterY)),
      };
    });

    setTarget(chosen);
    setAtoms(spawned);
    setRemainingSec(ROUND_SECONDS);
    setFeedback(null);
    setLocked(false);
  }, []);

  useEffect(() => {
    let active = true;
    void loadPuzzleOneDataset().then((ds) => {
      if (!active) return;
      setDataset(ds);
      spawnRound(ds);
    });
    return () => {
      active = false;
      if (timeoutRef.current) window.clearTimeout(timeoutRef.current);
    };
  }, [spawnRound]);

  const advanceAfterDelay = useCallback(
    (nextRoundNum: number, ds: PuzzleOneDataset) => {
      if (timeoutRef.current) window.clearTimeout(timeoutRef.current);
      timeoutRef.current = window.setTimeout(() => {
        if (nextRoundNum > MAX_ROUNDS) {
          setFinished(true);
          playSfx('showresults', 0.55);
        } else {
          setRound(nextRoundNum);
          spawnRound(ds);
        }
      }, 1050);
    },
    [playSfx, spawnRound],
  );

  // 30-second smooth green-to-red timer (exact game_timer.gd behavior)
  useEffect(() => {
    if (!dataset || showGuide || showBackModal || locked || finished) return;
    const id = window.setInterval(() => {
      setRemainingSec((prev) => {
        if (prev <= 0.1) {
          window.clearInterval(id);
          setLocked(true);
          playSfx('wrong', 0.55);
          const ansFormula = target
            ? target.components
                .map((c) => `${c.symbol}${c.count > 1 ? c.count : ''}`)
                .join('')
            : '';
          setFeedback({
            text: `Time's up! Correct Element: ${ansFormula}`,
            tone: 'bad',
          });
          advanceAfterDelay(round + 1, dataset);
          return 0;
        }
        return Math.max(0, Number((prev - 0.1).toFixed(1)));
      });
    }, 100);
    return () => window.clearInterval(id);
  }, [dataset, showGuide, showBackModal, locked, finished, round, target, playSfx, advanceAfterDelay]);

  const placedAtoms = useMemo(() => atoms.filter((a) => a.placed), [atoms]);
  const trayAtoms = useMemo(() => atoms.filter((a) => !a.placed), [atoms]);

  const placedFormulaText = useMemo(() => {
    if (placedAtoms.length === 0) return '';
    const counts: Record<string, number> = {};
    for (const a of placedAtoms) {
      counts[a.symbol] = (counts[a.symbol] ?? 0) + 1;
    }
    const order = dataset?.elements_order ?? [];
    const keys = Object.keys(counts).sort((a, b) => order.indexOf(a) - order.indexOf(b));
    return keys.map((sym) => `${sym}${counts[sym] > 1 ? counts[sym] : ''}`).join(' + ');
  }, [placedAtoms, dataset]);

  const toggleAtomPlacement = (atomId: number, place?: boolean) => {
    if (locked || finished || showGuide) return;
    playSfx('button', 0.35);
    setAtoms((prev) =>
      prev.map((a) =>
        a.id === atomId ? { ...a, placed: place !== undefined ? place : !a.placed } : a,
      ),
    );
  };

  const handleConfirm = () => {
    if (!dataset || !target || locked || placedAtoms.length === 0) return;
    setLocked(true);

    const actualCounts: Record<string, number> = {};
    for (const a of placedAtoms) {
      actualCounts[a.symbol] = (actualCounts[a.symbol] ?? 0) + 1;
    }

    const expectedCounts: Record<string, number> = {};
    for (const comp of target.components) {
      expectedCounts[comp.symbol] = comp.count || 1;
    }

    const keysExpected = Object.keys(expectedCounts);
    const keysActual = Object.keys(actualCounts);
    const isCorrect =
      keysExpected.length === keysActual.length &&
      keysExpected.every((k) => actualCounts[k] === expectedCounts[k]);

    if (isCorrect) {
      playSfx('correct', 0.65);
      setScore((s) => s + 1);
      setFeedback({ text: 'Correct!', tone: 'good' });
    } else {
      playSfx('wrong', 0.65);
      const ansFormula = target.components
        .map((c) => `${c.symbol}${c.count > 1 ? c.count : ''}`)
        .join('');
      setFeedback({
        text: `Wrong! Correct Element: ${ansFormula}`,
        tone: 'bad',
      });
    }

    advanceAfterDelay(round + 1, dataset);
  };

  const handleRetry = () => {
    if (!dataset) return;
    usedSymbolsRef.current.clear();
    setScore(0);
    setRound(1);
    setFinished(false);
    spawnRound(dataset);
  };

  // Exact game_timer.gd green -> yellow -> red interpolation
  const ratio = Math.max(0, Math.min(1, remainingSec / ROUND_SECONDS));
  const timerColor =
    ratio > 0.5
      ? `rgb(${Math.round((1 - ratio) * 2 * 235 + 34)}, 205, 74)`
      : `rgb(239, ${Math.round(ratio * 2 * 195 + 45)}, 68)`;

  if (!dataset) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-black text-sm text-zinc-300">
        Loading Book I...
      </div>
    );
  }

  return (
    <div
      className="relative flex h-full w-full flex-col overflow-hidden bg-black text-white select-none"
      style={{ fontFamily: '"ChemLilita", "ChemRoboto", sans-serif' }}
    >
      {/* TOP BAR: Exact lesson_one.tscn layout — BackButton (left), Target Pass + line.png (center), MusicButton (right) */}
      <div className="relative z-10 flex items-start justify-between px-4 pt-3">
        {/* Top-Left: Borderless BackButton + Question GuideButton directly underneath */}
        <div className="flex flex-col items-start gap-2">
          <button
            type="button"
            onClick={() => {
              playSfx('button', 0.35);
              setShowBackModal(true);
            }}
            className="flex items-center gap-2 bg-transparent px-1 py-0.5 transition hover:opacity-80"
          >
            <img
              src="/assets/chemquest/back.png"
              alt="Back"
              className="h-8 w-8 object-contain"
              style={{ imageRendering: 'pixelated' }}
            />
            <span className="text-2xl tracking-wide text-white" style={OUTLINE_STYLE}>
              BACK
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              playSfx('button', 0.35);
              setShowGuide(true);
            }}
            title="How to play"
            className="ml-1 flex h-8 w-8 items-center justify-center bg-transparent transition hover:scale-110"
          >
            <img
              src="/assets/chemquest/question.png"
              alt="Guide"
              className="h-7 w-7 object-contain"
            />
          </button>
        </div>

        {/* Top-Center: Borderless Target Name (Pass) + decorative line.png directly underneath */}
        <div className="flex flex-col items-center pt-1 text-center">
          <div
            className="text-3xl tracking-wide text-white sm:text-4xl"
            style={OUTLINE_STYLE}
          >
            {target?.name ?? ''}
          </div>
          <img
            src="/assets/chemquest/line.png"
            alt=""
            className="mt-2 h-2 w-64 max-w-[46vw] object-fill opacity-95 sm:w-96"
          />
        </div>

        {/* Top-Right balance spacer (in lesson_one.tscn MusicButton has visible = false) */}
        <div className="w-24 pt-1 pr-1" />
      </div>

      {/* MIDDLE PLAYFIELD: Pure black split — Left Atom Spawner Area | Right Dropzone.png */}
      <div className="relative z-10 flex flex-1 items-center justify-between gap-4 px-6 pb-2 sm:px-10">
        {/* Left-Center: AtomContainer (floating pixel-art atom orbs on black) */}
        <div className="relative h-full min-h-[190px] flex-1">
          {trayAtoms.map((atom) => (
            <button
              key={atom.id}
              type="button"
              draggable={!locked}
              onDragStart={(e) => {
                e.dataTransfer.setData('text/plain', String(atom.id));
              }}
              onClick={() => toggleAtomPlacement(atom.id, true)}
              style={{ left: `${atom.xPct}%`, top: `${atom.yPct}%` }}
              className="group absolute -translate-x-1/2 -translate-y-1/2 transition-transform duration-150 hover:scale-110 active:scale-95"
            >
              <div className="relative flex h-16 w-16 items-center justify-center sm:h-20 sm:w-20">
                <img
                  src={atom.colorSprite}
                  alt={atom.symbol}
                  draggable={false}
                  className="h-full w-full object-contain drop-shadow-[0_4px_10px_rgba(0,0,0,0.85)]"
                  style={{ imageRendering: 'pixelated' }}
                />
                <span
                  className="absolute text-2xl text-white sm:text-3xl"
                  style={OUTLINE_STYLE}
                >
                  {atom.symbol}
                </span>
              </div>
            </button>
          ))}
        </div>

        {/* Right-Center: Exact Dropzone.png box (200x200 scaled cleanly) */}
        <div className="flex shrink-0 flex-col items-center justify-center pr-2 sm:pr-6">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragHover(true);
            }}
            onDragLeave={() => setDragHover(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragHover(false);
              const raw = e.dataTransfer.getData('text/plain');
              const id = Number(raw);
              if (!Number.isNaN(id)) toggleAtomPlacement(id, true);
            }}
            className={`relative flex h-36 w-36 items-center justify-center transition-transform sm:h-44 sm:w-44 ${
              dragHover ? 'scale-105 brightness-125' : ''
            }`}
          >
            <img
              src="/assets/chemquest/dropzone.png"
              alt="Drop Here"
              className="pointer-events-none absolute inset-0 h-full w-full object-contain"
              style={{ imageRendering: 'pixelated' }}
            />

            {placedAtoms.length === 0 ? (
              <span
                className="relative z-10 text-sm text-zinc-200"
                style={{ fontFamily: '"ChemRoboto", sans-serif' }}
              >
                Drop Here
              </span>
            ) : (
              <div className="relative z-10 flex flex-wrap items-center justify-center gap-1.5 p-3">
                {placedAtoms.map((atom) => (
                  <button
                    key={atom.id}
                    type="button"
                    onClick={() => toggleAtomPlacement(atom.id, false)}
                    title="Click to return atom"
                    className="relative flex h-16 w-16 items-center justify-center transition hover:scale-105 sm:h-20 sm:w-20"
                  >
                    <img
                      src={atom.colorSprite}
                      alt={atom.symbol}
                      className="h-full w-full object-contain"
                      style={{ imageRendering: 'pixelated' }}
                    />
                    <span
                      className="absolute text-2xl text-white sm:text-3xl"
                      style={OUTLINE_STYLE}
                    >
                      {atom.symbol}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* LOWER-CENTER: Exact Godot ConfirmButton */}
      <div className="relative z-10 flex justify-center pb-2">
        <button
          type="button"
          disabled={locked || placedAtoms.length === 0}
          onClick={handleConfirm}
          className={`min-w-[200px] rounded border px-8 py-2 text-2xl tracking-wider transition sm:min-w-[240px] sm:text-3xl ${
            placedAtoms.length > 0 && !locked
              ? 'border-zinc-500 bg-[#2a2a2e] text-white hover:border-white hover:bg-[#38383f] active:scale-[0.98]'
              : 'cursor-not-allowed border-zinc-800 bg-[#18181b] text-zinc-500'
          }`}
          style={OUTLINE_STYLE}
        >
          CONFIRM
        </button>
      </div>

      {/* BOTTOM FULL-WIDTH: Exact GameTimerControl (Time label left, seconds right, sleek thin bar) */}
      <div
        className="relative z-10 px-6 pb-1 sm:px-10"
        style={{ fontFamily: '"ChemRoboto", sans-serif' }}
      >
        <div className="mb-1 flex items-center justify-between text-xs tracking-wide text-zinc-200 tabular-nums">
          <span>Time</span>
          <span>{Math.ceil(remainingSec)}</span>
        </div>
        <div className="h-2.5 w-full overflow-hidden rounded-full bg-zinc-800">
          <div
            className="h-full rounded-full transition-all duration-100"
            style={{ width: `${ratio * 100}%`, backgroundColor: timerColor }}
          />
        </div>
      </div>

      {/* BOTTOM FOOTER ROW: ScorePanel (bottom-left) + CheckerPanel formula/feedback (bottom-center) */}
      <div className="relative z-10 flex min-h-[54px] items-center justify-between px-6 pb-3 sm:px-10">
        {/* Bottom-Left ScorePanel (exact Godot layout: Score: N / Round X/15) */}
        <div className="flex flex-col leading-tight">
          <div className="flex items-baseline gap-2 text-sm text-zinc-200">
            <span style={{ fontFamily: '"ChemRoboto", sans-serif' }}>Score:</span>
            <span className="text-lg text-white tabular-nums" style={OUTLINE_STYLE}>
              {score}
            </span>
          </div>
          <div className="flex items-baseline gap-2 text-sm text-zinc-200">
            <span style={{ fontFamily: '"ChemRoboto", sans-serif' }}>Round</span>
            <span className="text-lg text-white tabular-nums" style={OUTLINE_STYLE}>
              {Math.min(round, MAX_ROUNDS)}/{MAX_ROUNDS}
            </span>
          </div>
        </div>

        {/* Bottom-Center CheckerPanel readout */}
        <div
          className="flex-1 text-center text-xl tracking-wide sm:text-2xl"
          style={{ fontFamily: '"ChemRoboto", sans-serif', ...OUTLINE_STYLE }}
        >
          {feedback ? (
            <span className={feedback.tone === 'good' ? 'text-emerald-400' : 'text-rose-400'}>
              {feedback.text}
            </span>
          ) : (
            <span className="text-white">{placedFormulaText}</span>
          )}
        </div>

        {/* Balance spacer */}
        <div className="w-20" />
      </div>

      {/* GUIDE OVERLAY (Exact lesson_one.tscn Guide node: tut1.png + tut-bubble.png, click anywhere) */}
      {showGuide && (
        <button
          type="button"
          onClick={() => {
            playSfx('button', 0.4);
            setShowGuide(false);
          }}
          className="absolute inset-0 z-30 flex cursor-pointer flex-col items-center justify-center bg-black/75 p-4 text-center"
        >
          <div
            className="mb-3 text-xl tracking-wide text-white sm:text-2xl"
            style={{ fontFamily: '"ChemRoboto", sans-serif', ...OUTLINE_STYLE }}
          >
            CLICK ANYWHERE TO CONTINUE
          </div>
          <div className="relative flex max-w-[78%] items-center justify-center">
            <img
              src="/assets/chemquest/tut1.png"
              alt="ChemQuest Tutorial"
              className="max-h-[300px] w-auto rounded object-contain shadow-2xl"
            />
            <div className="absolute -bottom-3 -left-4 flex w-44 items-center justify-center sm:w-52">
              <img
                src="/assets/chemquest/tut-bubble.png"
                alt=""
                className="h-auto w-full object-contain"
              />
              <span
                className="absolute px-4 text-center text-xs leading-snug text-white sm:text-sm"
                style={{ fontFamily: '"ChemRoboto", sans-serif', ...OUTLINE_STYLE }}
              >
                Sort the CORRECT Element based on the target element. ^^
              </span>
            </div>
          </div>
        </button>
      )}

      {/* BACK CONFIRMATION PANEL (Exact lesson_one.tscn BackPanel with btn-gray.png buttons) */}
      {showBackModal && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-black/80 p-4">
          <div className="mb-5 text-3xl text-white" style={OUTLINE_STYLE}>
            Are you sure?
          </div>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => {
                playSfx('button', 0.45);
                onExitToHouse();
              }}
              className="relative flex h-12 w-36 items-center justify-center transition hover:brightness-110 active:scale-95"
            >
              <img
                src="/assets/chemquest/btn-gray.png"
                alt=""
                className="absolute inset-0 h-full w-full object-fill"
                style={{ imageRendering: 'pixelated' }}
              />
              <span
                className="relative z-10 text-xl text-white"
                style={{ fontFamily: '"ChemRoboto", sans-serif', ...OUTLINE_STYLE }}
              >
                Yes
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                playSfx('button', 0.35);
                setShowBackModal(false);
              }}
              className="relative flex h-12 w-36 items-center justify-center transition hover:brightness-110 active:scale-95"
            >
              <img
                src="/assets/chemquest/btn-gray.png"
                alt=""
                className="absolute inset-0 h-full w-full object-fill"
                style={{ imageRendering: 'pixelated' }}
              />
              <span
                className="relative z-10 text-xl text-white"
                style={{ fontFamily: '"ChemRoboto", sans-serif', ...OUTLINE_STYLE }}
              >
                No
              </span>
            </button>
          </div>
        </div>
      )}

      {/* RESULTS PANEL (Exact lesson_one.tscn ResultsPanel: #0f172a bg, rect1.png, rect3.png, red/green/gray buttons) */}
      {finished && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#0f172a] p-4">
          <div className="relative flex h-[360px] w-full max-w-[540px] flex-col items-center justify-between px-6 py-5 text-center">
            <img
              src="/assets/chemquest/rect1.png"
              alt=""
              className="pointer-events-none absolute inset-0 h-full w-full object-fill"
              style={{ imageRendering: 'pixelated' }}
            />

            <div className="relative z-10">
              <div className="text-3xl text-white sm:text-4xl" style={OUTLINE_STYLE}>
                Round Complete!
              </div>
              <div className="mt-1 text-2xl text-white" style={OUTLINE_STYLE}>
                Your Score
              </div>
            </div>

            <div className="relative z-10 flex w-full items-center justify-center gap-5">
              <div
                className="w-36 text-center text-sm leading-snug text-white"
                style={{ fontFamily: '"ChemRoboto", sans-serif', ...OUTLINE_STYLE }}
              >
                {score >= PASS_SCORE
                  ? 'You passed!'
                  : `${PASS_SCORE} is the passing score. Try again!`}
              </div>

              <div className="relative flex h-24 w-28 items-center justify-center">
                <img
                  src="/assets/chemquest/rect3.png"
                  alt=""
                  className="absolute inset-0 h-full w-full object-fill"
                  style={{ imageRendering: 'pixelated' }}
                />
                <span className="relative z-10 text-3xl text-white tabular-nums" style={OUTLINE_STYLE}>
                  {score}/{MAX_ROUNDS}
                </span>
              </div>

              <div className="w-36" />
            </div>

            <div className="relative z-10 flex flex-wrap items-center justify-center gap-3 pb-1">
              <button
                type="button"
                onClick={() => {
                  playSfx('button', 0.45);
                  handleRetry();
                }}
                className="relative flex h-11 w-32 items-center justify-center transition hover:brightness-110 active:scale-95"
              >
                <img
                  src="/assets/chemquest/btn-red.png"
                  alt=""
                  className="absolute inset-0 h-full w-full object-fill"
                  style={{ imageRendering: 'pixelated' }}
                />
                <span
                  className="relative z-10 text-lg text-white"
                  style={{ fontFamily: '"ChemRoboto", sans-serif', ...OUTLINE_STYLE }}
                >
                  Retry
                </span>
              </button>

              {score >= PASS_SCORE && (
                <button
                  type="button"
                  onClick={() => {
                    playSfx('button', 0.5);
                    onPassPuzzle(score);
                  }}
                  className="relative flex h-11 w-32 items-center justify-center transition hover:brightness-110 active:scale-95"
                >
                  <img
                    src="/assets/chemquest/btn-green.png"
                    alt=""
                    className="absolute inset-0 h-full w-full object-fill"
                    style={{ imageRendering: 'pixelated' }}
                  />
                  <span
                    className="relative z-10 text-lg text-white"
                    style={{ fontFamily: '"ChemRoboto", sans-serif', ...OUTLINE_STYLE }}
                  >
                    Continue
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  playSfx('button', 0.4);
                  onExitToHouse();
                }}
                className="relative flex h-11 w-32 items-center justify-center transition hover:brightness-110 active:scale-95"
              >
                <img
                  src="/assets/chemquest/btn-gray.png"
                  alt=""
                  className="absolute inset-0 h-full w-full object-fill"
                  style={{ imageRendering: 'pixelated' }}
                />
                <span
                  className="relative z-10 text-lg text-white"
                  style={{ fontFamily: '"ChemRoboto", sans-serif', ...OUTLINE_STYLE }}
                >
                  Go Back
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
