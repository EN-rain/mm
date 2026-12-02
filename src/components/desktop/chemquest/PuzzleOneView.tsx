import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { speakerSpatialAudio } from '../../../scene/speakerSpatialAudio';
import {
  BOOK_THREE_MIXTURES,
  BOOK_TWO_COMPOUNDS,
  CHEMQUEST_SFX,
  getAtomColorSprite,
  loadPuzzleOneDataset,
  type ChemCompound,
  type MixtureItem,
  type PuzzleOneDataset,
} from './data';

export type ChemLessonMode = 'book1' | 'book2' | 'book3';

interface PuzzleOneViewProps {
  muted: boolean;
  lessonMode?: ChemLessonMode;
  onToggleMute?: () => void;
  onPassPuzzle: (score: number, mode: ChemLessonMode) => void;
  onExitToHouse: () => void;
  onOpenGlossary?: () => void;
}

interface SpawnedAtom {
  id: number;
  symbol: string;
  name: string;
  colorSprite: string;
  placed: boolean;
  xPct: number;
  yPct: number;
}

const MAX_ROUNDS = 15;
const PASS_SCORE = 12;
const ROUND_SECONDS = 30;

// Clean non-overlapping organic scatter slots inside the left spawner zone
const SCATTER_SLOTS: Array<[number, number]> = [
  [22, 26],
  [66, 24],
  [26, 72],
  [70, 70],
  [46, 48],
  [45, 22],
  [48, 76],
  [18, 50],
  [78, 48],
];

const OUTLINE_STYLE = {
  textShadow:
    '-2px -2px 0 #000, 2px -2px 0 #000, -2px 2px 0 #000, 2px 2px 0 #000, 0 2px 0 #000',
};

export function PuzzleOneView({
  muted,
  lessonMode = 'book1',
  onToggleMute,
  onPassPuzzle,
  onExitToHouse,
  onOpenGlossary,
}: PuzzleOneViewProps) {
  const [dataset, setDataset] = useState<PuzzleOneDataset | null>(null);
  const [showGuide, setShowGuide] = useState(true);
  const [showBackModal, setShowBackModal] = useState(false);

  // Book I & II state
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

  // Pointer drag state for Book I & II atoms
  const [draggingAtom, setDraggingAtom] = useState<{
    id: number;
    startX: number;
    startY: number;
    currX: number;
    currY: number;
    moved: boolean;
  } | null>(null);
  const dropzoneRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  // Book III (Lesson 3: Mixtures) state
  const [mixtureQueue, setMixtureQueue] = useState<MixtureItem[]>([]);
  const [sortedHistory, setSortedHistory] = useState<
    Array<{ item: MixtureItem; chosenType: 'homogeneous' | 'heterogeneous'; correct: boolean }>
  >([]);
  const [showMistakesModal, setShowMistakesModal] = useState(false);
  const [draggingMixture, setDraggingMixture] = useState<{
    startX: number;
    startY: number;
    currX: number;
    currY: number;
    moved: boolean;
  } | null>(null);
  const [mixtureHoverBox, setMixtureHoverBox] = useState<'homogeneous' | 'heterogeneous' | null>(
    null,
  );
  const homoBoxRef = useRef<HTMLButtonElement | null>(null);
  const heteroBoxRef = useRef<HTMLButtonElement | null>(null);

  const usedSymbolsRef = useRef<Set<string>>(new Set());
  const nextAtomIdRef = useRef(1);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const timeoutRef = useRef<number | null>(null);

  const playSfx = useCallback((key: keyof typeof CHEMQUEST_SFX, vol = 0.6) => {
    if (mutedRef.current) return;
    speakerSpatialAudio.playFromSpeaker(CHEMQUEST_SFX[key], vol);
  }, []);

  const initBookThree = useCallback(() => {
    const shuffled = [...BOOK_THREE_MIXTURES].sort(() => Math.random() - 0.5);
    setMixtureQueue(shuffled);
    setSortedHistory([]);
    setShowMistakesModal(false);
    setDraggingMixture(null);
    setMixtureHoverBox(null);
    setRemainingSec(120);
    setScore(0);
    setFinished(false);
    setLocked(false);
  }, []);

  const spawnRound = useCallback(
    (ds: PuzzleOneDataset) => {
      const sourcePool = lessonMode === 'book2' ? BOOK_TWO_COMPOUNDS : ds.compounds;
      if (usedSymbolsRef.current.size >= Math.max(1, sourcePool.length - 3)) {
        usedSymbolsRef.current.clear();
      }

      const pool = sourcePool.filter((c) => {
        const key = c.formula || c.components[0]?.symbol || c.name;
        return key && !usedSymbolsRef.current.has(key);
      });
      const source = pool.length > 0 ? pool : sourcePool;
      const chosen = source[Math.floor(Math.random() * source.length)];
      const chosenKey = chosen.formula || chosen.components[0]?.symbol || chosen.name;
      if (chosenKey) usedSymbolsRef.current.add(chosenKey);

      const rawAtoms: Array<{ symbol: string; name: string; colorSprite: string }> = [];

      const pushAtom = (sym: string) => {
        const info = ds.elements.find((e) => e.symbol === sym);
        rawAtoms.push({
          symbol: sym,
          name: info?.name ?? sym,
          colorSprite: getAtomColorSprite(info?.color),
        });
      };

      // Exact spawner.gd: spawn required atoms + 3 distractors
      for (const comp of chosen.components) {
        const count = Math.max(1, comp.count || 1);
        for (let i = 0; i < count; i++) {
          pushAtom(comp.symbol);
        }
      }

      const distractorSyms = new Set<string>(chosen.components.map((c) => c.symbol));
      let attempts = 0;
      const targetDistractors = chosen.components.length + 3;
      while (distractorSyms.size < targetDistractors && attempts < 50) {
        attempts += 1;
        const randElem = ds.elements[Math.floor(Math.random() * ds.elements.length)];
        const dSym = randElem?.symbol;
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
        const jitterX = (Math.random() - 0.5) * 8;
        const jitterY = (Math.random() - 0.5) * 8;
        return {
          id: nextAtomIdRef.current++,
          ...item,
          placed: false,
          xPct: Math.max(14, Math.min(86, slot[0] + jitterX)),
          yPct: Math.max(16, Math.min(84, slot[1] + jitterY)),
        };
      });

      setTarget(chosen);
      setAtoms(spawned);
      setRemainingSec(ROUND_SECONDS);
      setFeedback(null);
      setLocked(false);
    },
    [lessonMode],
  );

  useEffect(() => {
    let active = true;
    void loadPuzzleOneDataset().then((ds) => {
      if (!active) return;
      setDataset(ds);
      if (lessonMode === 'book3') {
        initBookThree();
      } else {
        spawnRound(ds);
      }
    });
    return () => {
      active = false;
      if (timeoutRef.current) window.clearTimeout(timeoutRef.current);
    };
  }, [lessonMode, spawnRound, initBookThree]);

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

  // Timer for Book I & Book II (30s per round) and Book III (120s total)
  useEffect(() => {
    if (!dataset || showGuide || showBackModal || locked || finished) return;
    const totalWindow = lessonMode === 'book3' ? 120 : ROUND_SECONDS;
    const id = window.setInterval(() => {
      setRemainingSec((prev) => {
        if (prev <= 0.1) {
          window.clearInterval(id);
          if (lessonMode === 'book3') {
            setFinished(true);
            playSfx('showresults', 0.55);
            return 0;
          }
          setLocked(true);
          playSfx('wrong', 0.55);
          const ansFormula = target
            ? target.components
                .map((c) => `${c.symbol}${c.count > 1 ? c.count : ''}`)
                .join('')
            : '';
          setFeedback({
            text: `Time's up! Correct: ${ansFormula}`,
            tone: 'bad',
          });
          advanceAfterDelay(round + 1, dataset);
          return 0;
        }
        return Math.max(0, Math.min(totalWindow, Number((prev - 0.1).toFixed(1))));
      });
    }, 100);
    return () => window.clearInterval(id);
  }, [
    dataset,
    lessonMode,
    showGuide,
    showBackModal,
    locked,
    finished,
    round,
    target,
    playSfx,
    advanceAfterDelay,
  ]);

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

  const toggleAtomPlacement = useCallback(
    (atomId: number, place?: boolean) => {
      if (locked || finished || showGuide) return;
      playSfx('button', 0.35);
      setAtoms((prev) =>
        prev.map((a) =>
          a.id === atomId ? { ...a, placed: place !== undefined ? place : !a.placed } : a,
        ),
      );
    },
    [locked, finished, showGuide, playSfx],
  );

  // Pointer drag handlers for smooth dragging inside 3D CSS-transformed monitor
  useEffect(() => {
    if (!draggingAtom) return;

    const handlePointerMove = (e: PointerEvent) => {
      const dx = e.clientX - draggingAtom.startX;
      const dy = e.clientY - draggingAtom.startY;
      const moved = draggingAtom.moved || Math.hypot(dx, dy) > 6;
      setDraggingAtom((prev) =>
        prev ? { ...prev, currX: e.clientX, currY: e.clientY, moved } : null,
      );

      if (dropzoneRef.current) {
        const rect = dropzoneRef.current.getBoundingClientRect();
        const over =
          e.clientX >= rect.left - 14 &&
          e.clientX <= rect.right + 14 &&
          e.clientY >= rect.top - 14 &&
          e.clientY <= rect.bottom + 14;
        setDragHover(over);
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      const current = draggingAtom;
      setDraggingAtom(null);
      setDragHover(false);

      if (!current.moved) {
        // Click behavior: toggle placed state
        toggleAtomPlacement(current.id);
        return;
      }

      if (dropzoneRef.current) {
        const rect = dropzoneRef.current.getBoundingClientRect();
        const over =
          e.clientX >= rect.left - 18 &&
          e.clientX <= rect.right + 18 &&
          e.clientY >= rect.top - 18 &&
          e.clientY <= rect.bottom + 18;
        toggleAtomPlacement(current.id, over);
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [draggingAtom, toggleAtomPlacement]);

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
        text: `Wrong! Correct ${lessonMode === 'book2' ? 'Formula' : 'Element'}: ${ansFormula}`,
        tone: 'bad',
      });
    }

    advanceAfterDelay(round + 1, dataset);
  };

  // Book III sorting handlers (exact boxes.gd mechanics)
  const currentMixture = useMemo(() => {
    if (sortedHistory.length >= MAX_ROUNDS) return null;
    return mixtureQueue[sortedHistory.length] ?? null;
  }, [mixtureQueue, sortedHistory.length]);

  const handleSortMixture = useCallback(
    (chosenType: 'homogeneous' | 'heterogeneous') => {
      if (!currentMixture || sortedHistory.length >= MAX_ROUNDS) return;
      const isCorrect = currentMixture.type === chosenType;
      playSfx('button', 0.45);
      const nextHistory = [
        ...sortedHistory,
        { item: currentMixture, chosenType, correct: isCorrect },
      ];
      setSortedHistory(nextHistory);
      setScore(nextHistory.filter((h) => h.correct).length);
    },
    [currentMixture, sortedHistory, playSfx],
  );

  // Pointer drag-and-drop for Lesson 3 mixture card into Homogenous / Heterogenous boxes
  useEffect(() => {
    if (!draggingMixture) return;

    const getHoveredBox = (cx: number, cy: number): 'homogeneous' | 'heterogeneous' | null => {
      if (homoBoxRef.current) {
        const r = homoBoxRef.current.getBoundingClientRect();
        if (cx >= r.left - 12 && cx <= r.right + 12 && cy >= r.top - 12 && cy <= r.bottom + 12) {
          return 'homogeneous';
        }
      }
      if (heteroBoxRef.current) {
        const r = heteroBoxRef.current.getBoundingClientRect();
        if (cx >= r.left - 12 && cx <= r.right + 12 && cy >= r.top - 12 && cy <= r.bottom + 12) {
          return 'heterogeneous';
        }
      }
      return null;
    };

    const onMove = (e: PointerEvent) => {
      const dx = e.clientX - draggingMixture.startX;
      const dy = e.clientY - draggingMixture.startY;
      const moved = draggingMixture.moved || Math.hypot(dx, dy) > 6;
      setDraggingMixture((prev) =>
        prev ? { ...prev, currX: e.clientX, currY: e.clientY, moved } : null,
      );
      setMixtureHoverBox(getHoveredBox(e.clientX, e.clientY));
    };

    const onUp = (e: PointerEvent) => {
      const box = getHoveredBox(e.clientX, e.clientY);
      setDraggingMixture(null);
      setMixtureHoverBox(null);
      if (box) {
        handleSortMixture(box);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [draggingMixture, handleSortMixture]);

  const handleUndoMixture = () => {
    if (sortedHistory.length === 0) return;
    playSfx('button', 0.4);
    const nextHistory = sortedHistory.slice(0, -1);
    setSortedHistory(nextHistory);
    setScore(nextHistory.filter((h) => h.correct).length);
  };

  const handleFinalizeMixtures = () => {
    playSfx('showresults', 0.6);
    setFinished(true);
  };

  const handleRetry = () => {
    if (!dataset) return;
    usedSymbolsRef.current.clear();
    setScore(0);
    setRound(1);
    setFinished(false);
    if (lessonMode === 'book3') {
      initBookThree();
    } else {
      spawnRound(dataset);
    }
  };

  const totalTimerSec = lessonMode === 'book3' ? 120 : ROUND_SECONDS;
  const ratio = Math.max(0, Math.min(1, remainingSec / totalTimerSec));
  const timerColor =
    ratio > 0.5
      ? `rgb(${Math.round((1 - ratio) * 2 * 235 + 34)}, 205, 74)`
      : `rgb(239, ${Math.round(ratio * 2 * 195 + 45)}, 68)`;

  if (!dataset) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-black text-sm text-zinc-300">
        Loading {lessonMode === 'book2' ? 'Book II' : lessonMode === 'book3' ? 'Book III' : 'Book I'}...
      </div>
    );
  }

  const activeDraggingAtomObj = draggingAtom
    ? atoms.find((a) => a.id === draggingAtom.id) ?? null
    : null;

  const mistakesList = sortedHistory.filter((h) => !h.correct);

  return (
    <div
      ref={rootRef}
      className="relative flex h-full w-full flex-col overflow-hidden bg-black text-white select-none"
      style={{ fontFamily: '"ChemLilita", "ChemRoboto", sans-serif' }}
    >
      {/* TOP BAR */}
      <div className="relative z-10 flex items-start justify-between px-4 pt-3">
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

        {/* Top-Center Target Name / Lesson Header (exact Level1.tscn / Lesson2.tscn / Lesson3.tscn) */}
        <div className="flex flex-col items-center pt-1 text-center">
          <div
            className="text-2xl tracking-wide text-white sm:text-4xl"
            style={OUTLINE_STYLE}
          >
            {lessonMode === 'book3' ? 'Homogenous or Heterogenous' : target?.name ?? ''}
          </div>
          <img
            src="/assets/chemquest/line.png"
            alt=""
            className="mt-1.5 h-2 w-64 max-w-[46vw] object-fill opacity-95 sm:w-96"
          />
        </div>

        {/* Top-Right MusicButton (exact notew1.png / notew2.png from Level1.tscn & Lesson3.tscn) */}
        <div className="flex w-20 justify-end pt-1 pr-1">
          <button
            type="button"
            onClick={() => {
              onToggleMute?.();
            }}
            title={muted ? 'Unmute Music' : 'Mute Music'}
            className="flex h-10 w-10 items-center justify-center bg-transparent transition hover:scale-110 active:scale-95"
          >
            <img
              src={muted ? '/assets/chemquest/notew2.png' : '/assets/chemquest/notew1.png'}
              alt="Audio"
              className="h-8 w-8 object-contain"
              style={{ imageRendering: 'pixelated' }}
            />
          </button>
        </div>
      </div>

      {/* PLAYFIELD: Book III (Lesson3.tscn: SpawnerPanel with card(2).png + Boxes with Group 2.png) vs Book I & II */}
      {lessonMode === 'book3' ? (
        <div className="relative z-10 flex flex-1 flex-col items-center justify-between px-6 py-1 sm:px-10">
          {/* Upper SpawnerPanel (exact Lesson3.tscn & mixtures.tscn: card (2).png with mixture name) */}
          <div className="flex min-h-[155px] w-full flex-col items-center justify-center">
            {currentMixture ? (
              <div
                onPointerDown={(e) => {
                  if (locked || finished || showGuide) return;
                  e.preventDefault();
                  setDraggingMixture({
                    startX: e.clientX,
                    startY: e.clientY,
                    currX: e.clientX,
                    currY: e.clientY,
                    moved: false,
                  });
                }}
                style={{
                  opacity: draggingMixture?.moved ? 0.35 : 1,
                }}
                className="relative flex h-[145px] w-[260px] cursor-grab touch-none items-center justify-center transition-transform hover:scale-105 active:cursor-grabbing sm:h-[160px] sm:w-[290px]"
              >
                <img
                  src="/assets/chemquest/mixture-card.png"
                  alt=""
                  draggable={false}
                  className="pointer-events-none absolute inset-0 h-full w-full object-contain drop-shadow-[0_8px_18px_rgba(0,0,0,0.85)]"
                  style={{ imageRendering: 'pixelated' }}
                />
                <span
                  className="relative z-10 px-6 text-center text-2xl leading-tight text-white sm:text-[26px]"
                  style={OUTLINE_STYLE}
                >
                  {currentMixture.name}
                </span>
              </div>
            ) : (
              <div
                className="text-2xl text-white sm:text-3xl"
                style={OUTLINE_STYLE}
              >
                15 / 15 Sorted — Click FINALIZE!
              </div>
            )}
          </div>

          {/* Lower Row: Left Homogenous Box | Center SortLabel + UNDO + FINALIZE | Right Heterogenous Box (exact Lesson3.tscn) */}
          <div className="mb-1 flex w-full max-w-[940px] items-center justify-between gap-4">
            {/* Left Box: Homogenous (Group 2.png) */}
            <button
              ref={homoBoxRef}
              type="button"
              disabled={!currentMixture}
              onClick={() => handleSortMixture('homogeneous')}
              className={`group relative flex h-[155px] w-[225px] shrink-0 items-center justify-center transition sm:h-[175px] sm:w-[260px] ${
                currentMixture
                  ? 'cursor-pointer hover:scale-105 active:scale-95'
                  : 'cursor-default opacity-75'
              } ${mixtureHoverBox === 'homogeneous' ? 'scale-105 brightness-125' : ''}`}
            >
              <img
                src="/assets/chemquest/mixture-box.png"
                alt="Homogenous"
                draggable={false}
                className="pointer-events-none absolute inset-0 h-full w-full object-contain"
                style={{ imageRendering: 'pixelated' }}
              />
              <span
                className="relative z-10 mt-6 text-2xl text-white sm:text-[28px]"
                style={OUTLINE_STYLE}
              >
                Homogenous
              </span>
            </button>

            {/* Center Column: SortLabel ("X / 15\nSorted") + UNDO + FINALIZE (exact Lesson3.tscn) */}
            <div className="flex flex-col items-center justify-center gap-2 text-center">
              <div className="leading-tight" style={OUTLINE_STYLE}>
                <div className="text-3xl text-white tabular-nums sm:text-4xl">
                  {sortedHistory.length} / {MAX_ROUNDS}
                </div>
                <div className="text-2xl text-white sm:text-3xl">Sorted</div>
              </div>

              <button
                type="button"
                disabled={sortedHistory.length === 0}
                onClick={handleUndoMixture}
                className={`min-w-[140px] rounded border px-5 py-1.5 text-xl tracking-wider transition sm:min-w-[165px] sm:text-2xl ${
                  sortedHistory.length > 0
                    ? 'border-zinc-700 bg-[#1f2937] text-white hover:bg-[#374151] active:scale-95'
                    : 'cursor-not-allowed border-zinc-800 bg-[#111827] text-zinc-600'
                }`}
                style={{ fontFamily: '"ChemRoboto", sans-serif', ...OUTLINE_STYLE }}
              >
                UNDO
              </button>

              {sortedHistory.length >= MAX_ROUNDS && (
                <button
                  type="button"
                  onClick={handleFinalizeMixtures}
                  className="min-w-[165px] rounded border border-zinc-600 bg-[#1f2937] px-6 py-2 text-2xl tracking-wider text-white transition hover:bg-[#374151] active:scale-95 sm:min-w-[190px] sm:text-3xl"
                  style={{ fontFamily: '"ChemRoboto", sans-serif', ...OUTLINE_STYLE }}
                >
                  FINALIZE
                </button>
              )}
            </div>

            {/* Right Box: Heterogenous (Group 2.png) */}
            <button
              ref={heteroBoxRef}
              type="button"
              disabled={!currentMixture}
              onClick={() => handleSortMixture('heterogeneous')}
              className={`group relative flex h-[155px] w-[225px] shrink-0 items-center justify-center transition sm:h-[175px] sm:w-[260px] ${
                currentMixture
                  ? 'cursor-pointer hover:scale-105 active:scale-95'
                  : 'cursor-default opacity-75'
              } ${mixtureHoverBox === 'heterogeneous' ? 'scale-105 brightness-125' : ''}`}
            >
              <img
                src="/assets/chemquest/mixture-box.png"
                alt="Heterogenous"
                draggable={false}
                className="pointer-events-none absolute inset-0 h-full w-full object-contain"
                style={{ imageRendering: 'pixelated' }}
              />
              <span
                className="relative z-10 mt-6 text-2xl text-white sm:text-[28px]"
                style={OUTLINE_STYLE}
              >
                Heterogenous
              </span>
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* MIDDLE PLAYFIELD: Left Atom Spawner Area | Right Dropzone.png */}
          <div className="relative z-10 flex flex-1 items-center justify-between gap-4 px-6 pb-2 sm:px-10">
            <div className="relative h-full min-h-[190px] flex-1">
              {trayAtoms.map((atom) => {
                const isDraggingThis =
                  draggingAtom?.id === atom.id && draggingAtom.moved;
                return (
                  <button
                    key={atom.id}
                    type="button"
                    disabled={locked}
                    onPointerDown={(e) => {
                      if (locked || finished || showGuide) return;
                      e.preventDefault();
                      setDraggingAtom({
                        id: atom.id,
                        startX: e.clientX,
                        startY: e.clientY,
                        currX: e.clientX,
                        currY: e.clientY,
                        moved: false,
                      });
                    }}
                    style={{
                      left: `${atom.xPct}%`,
                      top: `${atom.yPct}%`,
                      opacity: isDraggingThis ? 0.3 : 1,
                    }}
                    className="group absolute -translate-x-1/2 -translate-y-1/2 touch-none transition-transform duration-150 hover:scale-110 active:scale-95"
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
                );
              })}
            </div>

            {/* Right-Center: Exact Dropzone.png box */}
            <div className="flex shrink-0 flex-col items-center justify-center pr-2 sm:pr-6">
              <div
                ref={dropzoneRef}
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
                    className="relative z-10 text-center text-sm text-zinc-200 px-2"
                    style={{ fontFamily: '"ChemRoboto", sans-serif' }}
                  >
                    Drag or Click Atom Here
                  </span>
                ) : (
                  <div className="relative z-10 flex flex-wrap items-center justify-center gap-1 p-2">
                    {placedAtoms.map((atom) => (
                      <button
                        key={atom.id}
                        type="button"
                        onClick={() => toggleAtomPlacement(atom.id, false)}
                        title="Click to return atom"
                        className="relative flex h-14 w-14 items-center justify-center transition hover:scale-105 sm:h-16 sm:w-16"
                      >
                        <img
                          src={atom.colorSprite}
                          alt={atom.symbol}
                          draggable={false}
                          className="h-full w-full object-contain"
                          style={{ imageRendering: 'pixelated' }}
                        />
                        <span
                          className="absolute text-xl text-white sm:text-2xl"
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
        </>
      )}

      {/* Floating ghost card while pointer-dragging a Lesson 3 mixture card */}
      {draggingMixture && draggingMixture.moved && currentMixture && (
        <div
          style={{
            position: 'fixed',
            left: draggingMixture.currX,
            top: draggingMixture.currY,
            transform: 'translate(-50%, -50%)',
            pointerEvents: 'none',
            zIndex: 9999,
          }}
          className="relative flex h-[130px] w-[235px] items-center justify-center"
        >
          <img
            src="/assets/chemquest/mixture-card.png"
            alt=""
            className="h-full w-full object-contain drop-shadow-[0_10px_22px_rgba(0,0,0,0.92)]"
            style={{ imageRendering: 'pixelated' }}
          />
          <span
            className="absolute px-5 text-center text-xl leading-tight text-white"
            style={OUTLINE_STYLE}
          >
            {currentMixture.name}
          </span>
        </div>
      )}

      {/* Floating ghost orb while pointer-dragging an atom */}
      {draggingAtom && draggingAtom.moved && activeDraggingAtomObj && (
        <div
          style={{
            position: 'fixed',
            left: draggingAtom.currX,
            top: draggingAtom.currY,
            transform: 'translate(-50%, -50%)',
            pointerEvents: 'none',
            zIndex: 9999,
          }}
          className="flex h-16 w-16 items-center justify-center"
        >
          <img
            src={activeDraggingAtomObj.colorSprite}
            alt={activeDraggingAtomObj.symbol}
            className="h-full w-full object-contain drop-shadow-[0_6px_16px_rgba(0,0,0,0.9)]"
            style={{ imageRendering: 'pixelated' }}
          />
          <span className="absolute text-2xl text-white" style={OUTLINE_STYLE}>
            {activeDraggingAtomObj.symbol}
          </span>
        </div>
      )}

      {/* BOTTOM FULL-WIDTH: GameTimerControl */}
      <div
        className="relative z-10 px-6 pb-1 sm:px-10"
        style={{ fontFamily: '"ChemRoboto", sans-serif' }}
      >
        <div className="mb-1 flex items-center justify-between text-xs tracking-wide text-zinc-200 tabular-nums">
          <span>Time</span>
          <span>{Math.ceil(remainingSec)}s</span>
        </div>
        <div className="h-2.5 w-full overflow-hidden rounded-full bg-zinc-800">
          <div
            className="h-full rounded-full transition-all duration-100"
            style={{ width: `${ratio * 100}%`, backgroundColor: timerColor }}
          />
        </div>
      </div>

      {/* BOTTOM FOOTER ROW: ScorePanel + CheckerPanel (Book I & II only; Lesson3.tscn has no ScorePanel at bottom) */}
      {lessonMode !== 'book3' ? (
        <div className="relative z-10 flex min-h-[54px] items-center justify-between px-6 pb-3 sm:px-10">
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
                {`${Math.min(round, MAX_ROUNDS)}/${MAX_ROUNDS}`}
              </span>
            </div>
          </div>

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

          <div className="w-20" />
        </div>
      ) : (
        <div className="h-2" />
      )}

      {/* GUIDE OVERLAY (exact Level1.tscn tut1.png / Lesson3.tscn tut2.png + tut-bubble.png + concise lesson steps) */}
      {showGuide && (
        <button
          type="button"
          onClick={() => {
            playSfx('button', 0.4);
            setShowGuide(false);
          }}
          className="absolute inset-0 z-30 flex cursor-pointer flex-col items-center justify-center bg-black/80 p-4 text-center"
        >
          <div
            className="mb-2 text-xl tracking-wide text-amber-300 sm:text-2xl"
            style={{ fontFamily: '"ChemLilita", sans-serif', ...OUTLINE_STYLE }}
          >
            {lessonMode === 'book2'
              ? 'BOOK II TUTORIAL — SYNTHESIZING COMPOUNDS'
              : lessonMode === 'book3'
                ? 'BOOK III TUTORIAL — SORTING MIXTURES'
                : 'BOOK I TUTORIAL — IDENTIFYING ELEMENTS'}
          </div>
          <div className="relative flex max-w-[78%] items-center justify-center">
            <img
              src={lessonMode === 'book3' ? '/assets/chemquest/tut2.webp' : '/assets/chemquest/tut1.webp'}
              alt="ChemQuest Tutorial"
              className="max-h-[260px] w-auto rounded object-contain shadow-2xl"
            />
            <div className="absolute -bottom-3 -left-4 flex w-56 items-center justify-center sm:w-64">
              <img
                src="/assets/chemquest/tut-bubble.png"
                alt=""
                className="h-auto w-full object-contain"
              />
              <span
                className="absolute px-4 text-center text-xs leading-snug text-white sm:text-sm"
                style={{ fontFamily: '"ChemRoboto", sans-serif', ...OUTLINE_STYLE }}
              >
                {lessonMode === 'book2'
                  ? 'Drag the CORRECT Elements into the Box based on the Given Name!'
                  : lessonMode === 'book3'
                    ? 'Sort the mixtures into the right box — Homogenous or Heterogenous!'
                    : 'Drag the CORRECT Element into the Box based on the Given Name!'}
              </span>
            </div>
          </div>
          <div
            className="mt-5 max-w-xl rounded-lg border border-white/15 bg-[#141824]/95 px-4 py-2 text-xs leading-relaxed text-zinc-200"
            style={{ fontFamily: '"ChemRoboto", sans-serif', ...OUTLINE_STYLE }}
          >
            {lessonMode === 'book3'
              ? 'Drag or click each Mixture Card into Homogenous (uniform throughout, like Saltwater or Air) or Heterogenous (visibly separate parts, like Oil & Water or Trail Mix). Use UNDO to fix mistakes, then click FINALIZE at 15/15!'
              : lessonMode === 'book2'
                ? 'Drag or click the required element atoms from the left tray into the right Dropzone to build the target compound formula (e.g. 2 H + 1 O for Water), then click CONFIRM before the 30s timer runs out. Score 12/15 to pass!'
                : 'Drag or click the matching element atom orb into the right Dropzone based on the element name shown at the top, then click CONFIRM before the 30s timer runs out. Score 12/15 to pass!'}
          </div>
          <div
            className="mt-2.5 text-base tracking-wider text-white sm:text-lg"
            style={{ fontFamily: '"ChemRoboto", sans-serif', ...OUTLINE_STYLE }}
          >
            CLICK ANYWHERE TO START LESSON
          </div>
        </button>
      )}

      {/* BACK CONFIRMATION PANEL */}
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

      {/* RESULTS PANEL */}
      {finished && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#0f172a] p-4">
          <div className="relative flex h-[380px] w-full max-w-[580px] flex-col items-center justify-between px-6 py-5 text-center">
            <img
              src="/assets/chemquest/rect1.webp"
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
                className="w-40 text-center text-sm leading-snug text-white"
                style={{ fontFamily: '"ChemRoboto", sans-serif', ...OUTLINE_STYLE }}
              >
                {score >= PASS_SCORE
                  ? 'You passed! The tome’s wisdom is yours.'
                  : `${PASS_SCORE} is the passing score. Try again or check the Glossary!`}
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

              <div className="w-40 flex flex-col items-center justify-center gap-2">
                {lessonMode === 'book3' && mistakesList.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      playSfx('button', 0.4);
                      setShowMistakesModal(true);
                    }}
                    className="rounded border border-amber-400/70 bg-amber-950/70 px-3 py-1.5 text-xs text-amber-200 transition hover:bg-amber-900"
                    style={{ fontFamily: '"ChemRoboto", sans-serif', ...OUTLINE_STYLE }}
                  >
                    View Mistakes ({mistakesList.length})
                  </button>
                )}
                {onOpenGlossary && lessonMode !== 'book3' && (
                  <button
                    type="button"
                    onClick={() => {
                      playSfx('button', 0.4);
                      onOpenGlossary();
                    }}
                    className="rounded border border-sky-400/70 bg-sky-950/70 px-3 py-1.5 text-xs text-sky-200 transition hover:bg-sky-900"
                    style={{ fontFamily: '"ChemRoboto", sans-serif', ...OUTLINE_STYLE }}
                  >
                    Correction / Glossary
                  </button>
                )}
              </div>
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
                  Try Again
                </span>
              </button>

              {score >= PASS_SCORE && (
                <button
                  type="button"
                  onClick={() => {
                    playSfx('button', 0.5);
                    onPassPuzzle(score, lessonMode);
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
                  if (score >= PASS_SCORE) {
                    onPassPuzzle(score, lessonMode);
                  } else {
                    onExitToHouse();
                  }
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

          {/* Lesson 3 Mistakes Review Modal (exact mistakes_panel.gd) */}
          {showMistakesModal && (
            <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/85 p-6">
              <div className="flex max-h-[90%] w-full max-w-[520px] flex-col rounded-xl border-2 border-zinc-600 bg-[#141824] p-5">
                <div className="mb-3 flex items-center justify-between border-b border-zinc-700 pb-2">
                  <span className="text-2xl text-amber-300" style={OUTLINE_STYLE}>
                    Mistakes Review
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowMistakesModal(false)}
                    className="rounded bg-zinc-800 px-3 py-1 text-sm text-white hover:bg-zinc-700"
                  >
                    Close
                  </button>
                </div>
                <div
                  className="flex-1 space-y-2.5 overflow-y-auto pr-1 text-left text-sm"
                  style={{ fontFamily: '"ChemRoboto", sans-serif' }}
                >
                  {mistakesList.map((m, idx) => (
                    <div
                      key={`${m.item.id}-${idx}`}
                      className="rounded-lg border border-rose-500/30 bg-rose-950/20 p-3"
                    >
                      <div className="font-bold text-white">{m.item.name}</div>
                      <div className="mt-0.5 text-xs text-rose-300">
                        You sorted: {m.chosenType.toUpperCase()} • Correct:{' '}
                        <span className="text-emerald-300">{m.item.type.toUpperCase()}</span>
                      </div>
                      <div className="mt-1 text-xs text-zinc-300">
                        {m.item.feedback[m.chosenType]}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
