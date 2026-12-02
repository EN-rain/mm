import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { speakerSpatialAudio } from '../../scene/speakerSpatialAudio';
import {
  BOOK_TWO_COMPOUNDS,
  CHEMQUEST_ACHIEVEMENTS,
  CHEMQUEST_REVIEW_PUZZLES,
  CHEMQUEST_SFX,
  ensureChemQuestFonts,
  GLOSSARY_BUTTON_RECTS,
  loadPuzzleOneDataset,
  PROLOGUE_SENTENCES,
  QUESTS,
  WIZ_DIALOGUES,
  type ChemCompound,
  type ChemElement,
  type PuzzleOneDataset,
  type QuestId,
} from './chemquest/data';
import { WorldCanvas, type ControlScheme, type WorldMapId } from './chemquest/WorldCanvas';
import { PuzzleOneView, type ChemLessonMode } from './chemquest/PuzzleOneView';

type ScreenState =
  | 'LOADING'
  | 'MAIN_MENU'
  | 'SETTINGS'
  | 'GLOSSARY'
  | 'ACHIEVEMENTS'
  | 'ABOUT'
  | 'REVIEW'
  | 'PROLOGUE'
  | 'WORLD'
  | 'PUZZLE_ONE'
  | 'DEMO_COMPLETE';

const PRELOAD_IMAGES = [
  '/assets/chemquest/icon.webp',
  '/assets/chemquest/mainbgx.webp',
  '/assets/chemquest/linedesign.png',
  '/assets/chemquest/shadow1.webp',
  '/assets/chemquest/shadow2.webp',
  '/assets/chemquest/chapter1.webp',
  '/assets/chemquest/chapter2.webp',
  '/assets/chemquest/chapter3.webp',
  '/assets/chemquest/mask-bar.png',
  '/assets/chemquest/settingsicon.webp',
  '/assets/chemquest/world/land.webp',
  '/assets/chemquest/world/building1.webp',
  '/assets/chemquest/world/mapicon.png',
  '/assets/chemquest/world/map.webp',
  '/assets/chemquest/world/up.png',
  '/assets/chemquest/world/down.png',
  '/assets/chemquest/world/left.png',
  '/assets/chemquest/world/right.png',
  '/assets/chemquest/world/interact.png',
  '/assets/chemquest/shelf.webp',
  '/assets/chemquest/book1.webp',
  '/assets/chemquest/book2.webp',
  '/assets/chemquest/book3.webp',
  '/assets/chemquest/dropzone.png',
  '/assets/chemquest/TE.webp',
  '/assets/chemquest/mixture-card.png',
  '/assets/chemquest/mixture-box.png',
  '/assets/chemquest/tut2.webp',
];

const POST_BOOK_FEEDBACK_LINES: Record<ChemLessonMode, string[]> = {
  book1: [
    'I finally finished the first book on elements!',
    'I can almost hear Uncle Wiz smiling already.',
  ],
  book2: [
    'So that is how elements combine into compounds!',
    'I should tell Uncle Wiz what I discovered in Book II.',
  ],
  book3: [
    'Homogeneous and heterogeneous mixtures make complete sense now!',
    'Uncle Wiz will be proud that I finished all three volumes.',
  ],
};

const TEXT_OUTLINE = {
  textShadow:
    '-2px -2px 0 #000, 2px -2px 0 #000, -2px 2px 0 #000, 2px 2px 0 #000, 0 3px 0 #000',
};

const TITLE_OUTLINE = {
  textShadow:
    '-3px -3px 0 #000, 3px -3px 0 #000, -3px 3px 0 #000, 3px 3px 0 #000, 0 4px 0 #000',
};

export function ChemQuestApp() {
  const [screen, setScreen] = useState<ScreenState>('LOADING');
  const [returnScreen, setReturnScreen] = useState<ScreenState>('MAIN_MENU');
  const [loadProgress, setLoadProgress] = useState(0);
  const [loadFadeOut, setLoadFadeOut] = useState(false);

  const [mapId, setMapId] = useState<WorldMapId>('hometown');
  const [spawnName, setSpawnName] = useState<string>('default');
  const [questId, setQuestId] = useState<QuestId>('find_wiz');
  const [hasStartedSession, setHasStartedSession] = useState(false);
  const [activeLessonMode, setActiveLessonMode] = useState<ChemLessonMode>('book1');
  const [completedQuests, setCompletedQuests] = useState<Set<string>>(new Set());

  // Settings & Tutorial state (matches SettingsManager & in_game_settings.gd)
  const [controlScheme, setControlScheme] = useState<ControlScheme>('arrows');
  const [soundVolume, setSoundVolume] = useState<number>(80); // 0..100
  const [viewDistance, setViewDistance] = useState<number>(50); // 0..100
  const [inGameSettingsOpen, setInGameSettingsOpen] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [tutorialPage, setTutorialPage] = useState<0 | 1 | 2 | 3>(0);

  // Glossary state (matches games/glossary/main.gd & element_info.gd)
  const [glossaryDataset, setGlossaryDataset] = useState<PuzzleOneDataset | null>(null);
  const [glossarySearch, setGlossarySearch] = useState('');
  const [selectedElement, setSelectedElement] = useState<ChemElement | null>(null);
  const [highlightedCompound, setHighlightedCompound] = useState<ChemCompound | null>(null);
  const [glossaryZoomRect, setGlossaryZoomRect] = useState<readonly [number, number, number, number] | null>(null);
  const [glossaryShowInfo, setGlossaryShowInfo] = useState(false);
  const [shakenReviewId, setShakenReviewId] = useState<string | null>(null);

  const [selectedChapter, setSelectedChapter] = useState<1 | 2 | 3>(1);
  const [menuNotice, setMenuNotice] = useState<string | null>(null);

  // Prologue typewriter state
  const [prologueIdx, setPrologueIdx] = useState(0);
  const [prologueShown, setPrologueShown] = useState('');

  // NPC Dialogue state
  const [dialogueLines, setDialogueLines] = useState<string[] | null>(null);
  const [dialogueIdx, setDialogueIdx] = useState(0);
  const [dialogueShown, setDialogueShown] = useState('');
  const [dialogueAfter, setDialogueAfter] = useState<(() => void) | null>(null);

  // Player FeedbackPanel state
  const [feedbackLines, setFeedbackLines] = useState<string[] | null>(null);
  const [feedbackIdx, setFeedbackIdx] = useState(0);
  const [feedbackShown, setFeedbackShown] = useState('');

  // Bookshelf & Hometown Map modal state
  const [bookshelfOpen, setBookshelfOpen] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [worldFade, setWorldFade] = useState(false);
  const [playerPos, setPlayerPos] = useState<{ x: number; y: number }>({ x: 24, y: 2626 });
  const [bestScore, setBestScore] = useState<number | null>(null);

  const soundVolRef = useRef(soundVolume);
  soundVolRef.current = soundVolume;
  const noticeTimerRef = useRef<number | null>(null);
  const fadeTimerRef = useRef<number | null>(null);

  const cameraZoom = Number((0.88 - (viewDistance / 100) * 0.48).toFixed(3));

  const markQuestCompleted = useCallback((id: string) => {
    setCompletedQuests((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }, []);

  const showNotice = useCallback((msg: string) => {
    setMenuNotice(msg);
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setMenuNotice(null), 2400);
  }, []);

  const transitionWorld = useCallback((nextMap: WorldMapId, nextSpawn: string) => {
    if (fadeTimerRef.current) window.clearTimeout(fadeTimerRef.current);
    setMapOpen(false);
    setInGameSettingsOpen(false);
    setWorldFade(true);
    fadeTimerRef.current = window.setTimeout(() => {
      setMapId(nextMap);
      setSpawnName(nextSpawn);
      fadeTimerRef.current = window.setTimeout(() => {
        setWorldFade(false);
      }, 180);
    }, 220);
  }, []);

  useEffect(() => {
    void loadPuzzleOneDataset().then((ds) => setGlossaryDataset(ds));
  }, []);

  // Boot / Loading animation
  useEffect(() => {
    ensureChemQuestFonts();
    let cancelled = false;
    let loaded = 0;
    const total = PRELOAD_IMAGES.length;

    const imagePromises = PRELOAD_IMAGES.map(
      (src) =>
        new Promise<void>((resolve) => {
          const img = new Image();
          img.onload = img.onerror = () => {
            loaded += 1;
            if (!cancelled) {
              setLoadProgress((prev) => Math.max(prev, Math.round((loaded / total) * 85)));
            }
            resolve();
          };
          img.src = src;
        }),
    );

    const startTime = performance.now();
    const minDurationMs = 1550;

    const tickId = window.setInterval(() => {
      if (cancelled) return;
      const elapsed = performance.now() - startTime;
      const timePct = Math.min(96, Math.round((elapsed / minDurationMs) * 96));
      setLoadProgress((prev) => Math.max(prev, timePct));
    }, 40);

    void Promise.all([
      Promise.all(imagePromises),
      fetch('/assets/chemquest/world-data.json').catch(() => null),
      new Promise<void>((r) => window.setTimeout(r, minDurationMs)),
    ]).then(() => {
      if (cancelled) return;
      window.clearInterval(tickId);
      setLoadProgress(100);
      window.setTimeout(() => {
        if (cancelled) return;
        setLoadFadeOut(true);
        window.setTimeout(() => {
          if (!cancelled) setScreen('MAIN_MENU');
        }, 380);
      }, 220);
    });

    return () => {
      cancelled = true;
      window.clearInterval(tickId);
      if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
      if (fadeTimerRef.current) window.clearTimeout(fadeTimerRef.current);
    };
  }, []);

  const playSfx = useCallback((key: keyof typeof CHEMQUEST_SFX, baseVolume = 0.5) => {
    const volPct = soundVolRef.current / 100;
    if (volPct <= 0.01) return;
    speakerSpatialAudio.playFromSpeaker(CHEMQUEST_SFX[key], Math.min(1, baseVolume * volPct));
  }, []);

  const enterHometown = useCallback(() => {
    setHasStartedSession(true);
    setMapId('hometown');
    setSpawnName('default');
    setMapOpen(false);
    setInGameSettingsOpen(false);
    setScreen('WORLD');
  }, []);

  // Typewriter effect for Elementara prologue
  useEffect(() => {
    if (screen !== 'PROLOGUE') return;
    const full = PROLOGUE_SENTENCES[prologueIdx] ?? '';
    setPrologueShown('');
    let charIdx = 0;
    let autoTimer: number | null = null;
    const id = window.setInterval(() => {
      charIdx += 1;
      setPrologueShown(full.slice(0, charIdx));
      if (charIdx >= full.length) {
        window.clearInterval(id);
        autoTimer = window.setTimeout(() => {
          if (prologueIdx + 1 < PROLOGUE_SENTENCES.length) {
            setPrologueIdx((i) => i + 1);
          } else {
            enterHometown();
          }
        }, 2000);
      }
    }, 34);
    return () => {
      window.clearInterval(id);
      if (autoTimer) window.clearTimeout(autoTimer);
    };
  }, [screen, prologueIdx, enterHometown]);

  // Typewriter effect for Uncle Wiz DialogueBox
  useEffect(() => {
    if (!dialogueLines) return;
    const full = dialogueLines[dialogueIdx] ?? '';
    setDialogueShown('');
    let charIdx = 0;
    const id = window.setInterval(() => {
      charIdx += 1;
      setDialogueShown(full.slice(0, charIdx));
      if (charIdx >= full.length) {
        window.clearInterval(id);
      }
    }, 28);
    return () => window.clearInterval(id);
  }, [dialogueLines, dialogueIdx]);

  // Typewriter effect for Player FeedbackPanel
  useEffect(() => {
    if (!feedbackLines) return;
    const full = feedbackLines[feedbackIdx] ?? '';
    setFeedbackShown('');
    let charIdx = 0;
    const id = window.setInterval(() => {
      charIdx += 1;
      setFeedbackShown(full.slice(0, charIdx));
      if (charIdx >= full.length) {
        window.clearInterval(id);
      }
    }, 28);
    return () => window.clearInterval(id);
  }, [feedbackLines, feedbackIdx]);

  const startNewQuest = () => {
    playSfx('button');
    setQuestId('find_wiz');
    setMapId('hometown');
    setSpawnName('default');
    setHasStartedSession(true);
    setPrologueIdx(0);
    setDialogueLines(null);
    setFeedbackLines(null);
    setBookshelfOpen(false);
    setMapOpen(false);
    setInGameSettingsOpen(false);
    setWorldFade(false);
    setScreen('PROLOGUE');
  };

  const handleNextPrologue = () => {
    playSfx('button', 0.35);
    const full = PROLOGUE_SENTENCES[prologueIdx] ?? '';
    if (prologueShown.length < full.length) {
      setPrologueShown(full);
      return;
    }
    if (prologueIdx + 1 < PROLOGUE_SENTENCES.length) {
      setPrologueIdx((i) => i + 1);
    } else {
      enterHometown();
    }
  };

  const openDialogue = (lines: string[], onDone?: () => void) => {
    playSfx('talk', 0.4);
    setDialogueLines(lines);
    setDialogueIdx(0);
    setDialogueShown('');
    setDialogueAfter(() => onDone ?? null);
  };

  const advanceDialogue = useCallback(() => {
    if (!dialogueLines) return;
    const full = dialogueLines[dialogueIdx] ?? '';
    if (dialogueShown.length < full.length) {
      setDialogueShown(full);
      return;
    }
    playSfx('button', 0.35);
    if (dialogueIdx + 1 < dialogueLines.length) {
      playSfx('talk', 0.35);
      setDialogueIdx((i) => i + 1);
    } else {
      const cb = dialogueAfter;
      setDialogueLines(null);
      setDialogueAfter(null);
      cb?.();
    }
  }, [dialogueLines, dialogueIdx, dialogueShown, dialogueAfter, playSfx]);

  const skipDialogue = useCallback(() => {
    if (!dialogueLines) return;
    playSfx('button', 0.35);
    const cb = dialogueAfter;
    setDialogueLines(null);
    setDialogueAfter(null);
    cb?.();
  }, [dialogueLines, dialogueAfter, playSfx]);

  const advanceFeedback = useCallback(() => {
    if (!feedbackLines) return;
    const full = feedbackLines[feedbackIdx] ?? '';
    if (feedbackShown.length < full.length) {
      setFeedbackShown(full);
      return;
    }
    playSfx('button', 0.35);
    if (feedbackIdx + 1 < feedbackLines.length) {
      setFeedbackIdx((i) => i + 1);
    } else {
      setFeedbackLines(null);
    }
  }, [feedbackLines, feedbackIdx, feedbackShown, playSfx]);

  useEffect(() => {
    if (!dialogueLines && !feedbackLines) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === ' ' || e.key === 'Enter' || e.key.toLowerCase() === 'f') {
        e.preventDefault();
        e.stopPropagation();
        if (dialogueLines) advanceDialogue();
        else if (feedbackLines) advanceFeedback();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dialogueLines, feedbackLines, advanceDialogue, advanceFeedback]);

  useEffect(() => {
    if (screen !== 'WORLD') return;
    const onKey = (e: KeyboardEvent) => {
      if (dialogueLines || feedbackLines || bookshelfOpen) return;
      const k = e.key.toLowerCase();
      if (k === 'm' && mapId === 'hometown' && !inGameSettingsOpen) {
        e.preventDefault();
        e.stopPropagation();
        playSfx('button', 0.3);
        setMapOpen((prev) => !prev);
      } else if (k === 'escape') {
        e.preventDefault();
        e.stopPropagation();
        if (mapOpen) setMapOpen(false);
        else setInGameSettingsOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [screen, mapId, dialogueLines, feedbackLines, bookshelfOpen, mapOpen, inGameSettingsOpen, playSfx]);

  // Full Uncle Wiz branching dialogue progression matching wiz_npc.gd
  const handleInteractWiz = () => {
    if (questId === 'find_wiz') {
      openDialogue(WIZ_DIALOGUES.wiz_intro, () => {
        markQuestCompleted('find_wiz');
        setQuestId('read_books');
      });
    } else if (questId === 'after_book1') {
      openDialogue(WIZ_DIALOGUES.wiz_return_after_book1, () => {
        markQuestCompleted('after_book1');
        setQuestId('finish_book2');
      });
    } else if (questId === 'finish_book2') {
      openDialogue(WIZ_DIALOGUES.wiz_remind_book2);
    } else if (questId === 'after_book2') {
      openDialogue(WIZ_DIALOGUES.wiz_return_after_book2, () => {
        markQuestCompleted('after_book2');
        setQuestId('finish_book3');
      });
    } else if (questId === 'finish_book3') {
      openDialogue(WIZ_DIALOGUES.wiz_remind_book3);
    } else if (questId === 'after_book3' || questId === 'demo_done') {
      openDialogue(WIZ_DIALOGUES.wiz_return_after_book3, () => {
        markQuestCompleted('after_book3');
        setQuestId('demo_done');
        setScreen('DEMO_COMPLETE');
      });
    } else {
      openDialogue(WIZ_DIALOGUES.wiz_after);
    }
  };

  const handleInteractBookshelf = () => {
    playSfx('button', 0.45);
    if (questId === 'read_books') {
      markQuestCompleted('read_books');
      setQuestId('finish_book1');
    }
    setBookshelfOpen(true);
  };

  const handleStartBookLesson = (mode: ChemLessonMode) => {
    playSfx('button');
    setActiveLessonMode(mode);
    setBookshelfOpen(false);
    setScreen('PUZZLE_ONE');
  };

  const handlePassPuzzle = (finalScore: number, mode: ChemLessonMode) => {
    setBestScore((prev) => (prev === null ? finalScore : Math.max(prev, finalScore)));
    markQuestCompleted('find_wiz');
    markQuestCompleted('read_books');
    if (mode === 'book1') {
      markQuestCompleted('finish_book1');
      if (questId === 'read_books' || questId === 'finish_book1' || questId === 'find_wiz') {
        setQuestId('after_book1');
      }
    } else if (mode === 'book2') {
      markQuestCompleted('finish_book1');
      markQuestCompleted('after_book1');
      markQuestCompleted('finish_book2');
      if (questId !== 'finish_book3' && questId !== 'after_book3' && questId !== 'demo_done') {
        setQuestId('after_book2');
      }
    } else if (mode === 'book3') {
      markQuestCompleted('finish_book1');
      markQuestCompleted('after_book1');
      markQuestCompleted('finish_book2');
      markQuestCompleted('after_book2');
      markQuestCompleted('finish_book3');
      setQuestId('after_book3');
    }
    setMapId('building_one');
    setSpawnName('map_spawn');
    setScreen('WORLD');
    setFeedbackLines(POST_BOOK_FEEDBACK_LINES[mode]);
    setFeedbackIdx(0);
    setFeedbackShown('');
  };

  const activeQuest = QUESTS[questId];

  // Combined compounds list for Glossary search & ElementInfo modal
  const allGlossaryCompounds = useMemo(() => {
    const base = glossaryDataset?.compounds ?? [];
    const merged: ChemCompound[] = [...BOOK_TWO_COMPOUNDS];
    const seen = new Set(merged.map((c) => c.formula));
    for (const c of base) {
      if (!seen.has(c.formula)) {
        seen.add(c.formula);
        merged.push(c);
      }
    }
    return merged;
  }, [glossaryDataset]);

  const glossarySuggestions = useMemo(() => {
    const q = glossarySearch.trim().toLowerCase();
    if (!q || !glossaryDataset) return [];
    const elemMatches = glossaryDataset.elements
      .filter((e) => e.name.toLowerCase().includes(q) || e.symbol.toLowerCase().includes(q))
      .slice(0, 5)
      .map((e) => ({ kind: 'element' as const, element: e }));
    const compMatches = allGlossaryCompounds
      .filter((c) => c.name.toLowerCase().includes(q) || c.formula.toLowerCase().includes(q))
      .slice(0, 6)
      .map((c) => ({ kind: 'compound' as const, compound: c }));
    return [...compMatches, ...elemMatches];
  }, [glossarySearch, glossaryDataset, allGlossaryCompounds]);

  const highlightedSymbolsMap = useMemo(() => {
    const map = new Map<string, number>();
    if (!highlightedCompound) return map;
    for (const comp of highlightedCompound.components) {
      map.set(comp.symbol, comp.count || 1);
    }
    return map;
  }, [highlightedCompound]);

  // Shared Controls Selection Cards (enabled in both Main Menu Settings & In-Game Settings!)
  const renderControlsSelector = () => (
    <div className="grid grid-cols-2 gap-3">
      {/* ARROWS (D-PAD) Card */}
      <button
        type="button"
        onClick={() => {
          playSfx('button', 0.35);
          setControlScheme('arrows');
        }}
        className={`flex flex-col items-center justify-between rounded-xl border p-3 text-center transition ${
          controlScheme === 'arrows'
            ? 'border-white/90 bg-white/15 shadow-[0_0_15px_rgba(255,255,255,0.12)]'
            : 'border-white/15 bg-white/5 opacity-75 hover:border-white/35 hover:opacity-100'
        }`}
      >
        <div className="relative my-1 h-14 w-20">
          <img
            src="/assets/chemquest/world/up.png"
            alt=""
            className="absolute top-0 left-1/2 h-5 w-5 -translate-x-1/2 object-contain"
            style={{ imageRendering: 'pixelated' }}
          />
          <img
            src="/assets/chemquest/world/left.png"
            alt=""
            className="absolute top-1/2 left-1 h-5 w-5 -translate-y-1/2 object-contain"
            style={{ imageRendering: 'pixelated' }}
          />
          <img
            src="/assets/chemquest/world/right.png"
            alt=""
            className="absolute top-1/2 right-1 h-5 w-5 -translate-y-1/2 object-contain"
            style={{ imageRendering: 'pixelated' }}
          />
          <img
            src="/assets/chemquest/world/down.png"
            alt=""
            className="absolute bottom-0 left-1/2 h-5 w-5 -translate-x-1/2 object-contain"
            style={{ imageRendering: 'pixelated' }}
          />
        </div>
        <div>
          <div
            className="text-sm tracking-wide text-white"
            style={{ fontFamily: '"ChemLilita", sans-serif' }}
          >
            ARROWS (D-PAD)
          </div>
          <div className="mt-0.5 text-[11px] text-zinc-400">4 directional buttons</div>
        </div>
      </button>

      {/* JOYSTICK Card */}
      <button
        type="button"
        onClick={() => {
          playSfx('button', 0.35);
          setControlScheme('joystick');
        }}
        className={`flex flex-col items-center justify-between rounded-xl border p-3 text-center transition ${
          controlScheme === 'joystick'
            ? 'border-white/90 bg-white/15 shadow-[0_0_15px_rgba(255,255,255,0.12)]'
            : 'border-white/15 bg-white/5 opacity-75 hover:border-white/35 hover:opacity-100'
        }`}
      >
        <div className="my-1 flex h-14 w-14 items-center justify-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full border-2 border-white/40 bg-white/10">
            <div className="h-5 w-5 rounded-full bg-white/75 shadow" />
          </div>
        </div>
        <div>
          <div
            className="text-sm tracking-wide text-white"
            style={{ fontFamily: '"ChemLilita", sans-serif' }}
          >
            JOYSTICK
          </div>
          <div className="mt-0.5 text-[11px] text-zinc-400">Fluid 360° analog stick</div>
        </div>
      </button>
    </div>
  );

  // Authentic ChemQuest Tutorial Modal using real Godot assets (tut1.png, tut2.png, tut-bubble.png, rect1.png, shelf.png, TE.png)
  const renderTutorialModal = () => {
    const pages = [
      {
        kicker: 'STEP 1 OF 4 · HOMETOWN & UNCLE WIZ',
        title: 'Exploring Elementara & Quests',
      },
      {
        kicker: 'STEP 2 OF 4 · BOOKS I & II',
        title: 'Synthesizing Elements & Compounds',
      },
      {
        kicker: 'STEP 3 OF 4 · BOOK III',
        title: 'Homogenous vs. Heterogenous Mixtures',
      },
      {
        kicker: 'STEP 4 OF 4 · GLOSSARY & ARCHIVE',
        title: 'Periodic Table Glossary & Review',
      },
    ] as const;

    const cur = pages[tutorialPage];

    return (
      <div
        onClick={() => setTutorialOpen(false)}
        className="absolute inset-0 z-50 flex items-center justify-center bg-black/75 p-4 select-none"
        style={{ fontFamily: '"ChemRoboto", sans-serif' }}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="relative flex w-full max-w-[700px] flex-col justify-between rounded-[14px] border-2 border-[#47526b] bg-[#131722]/98 px-6 py-5 text-white shadow-[0_16px_36px_rgba(0,0,0,0.85)]"
        >
          {/* Top Header + line.png */}
          <div className="flex items-start justify-between">
            <div>
              <div
                className="text-xs tracking-[0.16em] text-amber-300 uppercase"
                style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
              >
                {cur.kicker}
              </div>
              <h2
                className="mt-0.5 text-2xl tracking-wide text-white sm:text-3xl"
                style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
              >
                {cur.title}
              </h2>
              <img
                src="/assets/chemquest/line.png"
                alt=""
                className="mt-1.5 h-1.5 w-64 object-fill"
              />
            </div>

            <button
              type="button"
              onClick={() => {
                playSfx('button', 0.35);
                setTutorialOpen(false);
              }}
              className="flex h-8 w-8 items-center justify-center rounded border border-white/20 bg-black/50 text-base text-zinc-200 transition hover:bg-white/15 hover:text-white"
              style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
            >
              ✕
            </button>
          </div>

          {/* 4 Page Selector Tabs */}
          <div className="mt-3 grid grid-cols-4 gap-2">
            {(
              [
                { idx: 0, label: '1. Hometown' },
                { idx: 1, label: '2. Books I & II' },
                { idx: 2, label: '3. Book III' },
                { idx: 3, label: '4. Glossary' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.idx}
                type="button"
                onClick={() => {
                  playSfx('button', 0.35);
                  setTutorialPage(tab.idx);
                }}
                className={`rounded-lg border py-1.5 text-xs tracking-wide transition sm:text-sm ${
                  tutorialPage === tab.idx
                    ? 'border-amber-300 bg-[#273147] text-amber-200'
                    : 'border-white/15 bg-[#1a1f2e] text-zinc-300 hover:border-white/35 hover:text-white'
                }`}
                style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Page Body */}
          <div className="mt-3.5 min-h-[250px] rounded-xl border border-white/15 bg-black/55 p-4">
            {tutorialPage === 0 && (
              <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-12">
                <div className="relative flex flex-col items-center justify-center sm:col-span-5">
                  <img
                    src="/assets/chemquest/chapter1.webp"
                    alt="Hometown"
                    className="h-44 w-full rounded-lg border border-white/20 object-cover shadow-lg"
                    style={{ imageRendering: 'pixelated' }}
                  />
                </div>
                <div className="flex flex-col gap-2.5 text-left sm:col-span-7">
                  <div className="rounded-lg border border-white/10 bg-[#181d2a] px-3 py-2">
                    <div
                      className="text-sm text-amber-300"
                      style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
                    >
                      MOVEMENT &amp; SPRINTING
                    </div>
                    <p className="mt-0.5 text-xs leading-relaxed text-zinc-200">
                      Walk with <strong>WASD</strong> or <strong>Arrow Keys</strong> (or click
                      anywhere on the ground to auto-walk). Hold <strong>Shift</strong> or
                      double-tap a direction key to sprint.
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-[#181d2a] px-3 py-2">
                    <div
                      className="text-sm text-sky-300"
                      style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
                    >
                      QUEST NAVIGATION &amp; DOORS
                    </div>
                    <p className="mt-0.5 text-xs leading-relaxed text-zinc-200">
                      Follow the white orbiting <strong>NavArrow</strong> around Auron or press{' '}
                      <strong>M</strong> to view the Hometown Map. Walk directly into Uncle Wiz’s
                      doorway (marked with cyan <strong>?</strong>) to enter or exit automatically.
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-[#181d2a] px-3 py-2">
                    <div
                      className="text-sm text-emerald-300"
                      style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
                    >
                      TALKING TO WIZ &amp; READING BOOKS
                    </div>
                    <p className="mt-0.5 text-xs leading-relaxed text-zinc-200">
                      Approach Uncle Wiz or the <strong>Shelves of Knowledge</strong> and press{' '}
                      <strong>F</strong>, <strong>E</strong>, or <strong>Space</strong> (or click
                      them directly) to talk and unlock Books I, II, and III in order.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {tutorialPage === 1 && (
              <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-12">
                <div className="flex flex-col items-center justify-center sm:col-span-5">
                  <img
                    src="/assets/chemquest/tut1.webp"
                    alt="Elements & Compounds Tutorial"
                    className="max-h-48 w-auto rounded border border-white/20 object-contain shadow-xl"
                  />
                </div>
                <div className="flex flex-col gap-2.5 text-left sm:col-span-7">
                  <div className="rounded-lg border border-white/10 bg-[#181d2a] px-3 py-2">
                    <div
                      className="text-sm text-amber-300"
                      style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
                    >
                      BOOK I (ELEMENTS) &amp; BOOK II (COMPOUNDS)
                    </div>
                    <p className="mt-0.5 text-xs leading-relaxed text-zinc-200">
                      Read the target Element or Compound name at the top of the screen (e.g.,{' '}
                      <strong>Hydrogen</strong> in Book I, or <strong>Water / H2O</strong> in Book
                      II).
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-[#181d2a] px-3 py-2">
                    <div
                      className="text-sm text-sky-300"
                      style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
                    >
                      DRAG OR CLICK ATOMS INTO THE DROPZONE
                    </div>
                    <p className="mt-0.5 text-xs leading-relaxed text-zinc-200">
                      Drag or click the matching atom orbs from the left tray into the right{' '}
                      <strong>Dropzone</strong> box. Click any placed atom inside the box to return
                      it if you placed a distractor.
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-[#181d2a] px-3 py-2">
                    <div
                      className="text-sm text-emerald-300"
                      style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
                    >
                      CONFIRM &amp; PASS SCORE (12 / 15)
                    </div>
                    <p className="mt-0.5 text-xs leading-relaxed text-zinc-200">
                      Click <strong>CONFIRM</strong> before the 30-second round timer runs out.
                      Score at least <strong>12 / 15</strong> and report back to Uncle Wiz to unlock
                      the next book!
                    </p>
                  </div>
                </div>
              </div>
            )}

            {tutorialPage === 2 && (
              <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-12">
                <div className="flex flex-col items-center justify-center sm:col-span-5">
                  <img
                    src="/assets/chemquest/tut2.webp"
                    alt="Mixtures Sorting Tutorial"
                    className="max-h-48 w-auto rounded border border-white/20 object-contain shadow-xl"
                  />
                </div>
                <div className="flex flex-col gap-2.5 text-left sm:col-span-7">
                  <div className="rounded-lg border border-white/10 bg-[#181d2a] px-3 py-2">
                    <div
                      className="text-sm text-amber-300"
                      style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
                    >
                      HOMOGENOUS MIXTURES (UNIFORM PHASE)
                    </div>
                    <p className="mt-0.5 text-xs leading-relaxed text-zinc-200">
                      Drag or click the sample card into the left <strong>Homogenous</strong> box
                      when its components are blended uniformly throughout (e.g.,{' '}
                      <strong>Saltwater, Air, Vinegar, Brass, Coffee</strong>).
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-[#181d2a] px-3 py-2">
                    <div
                      className="text-sm text-sky-300"
                      style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
                    >
                      HETEROGENOUS MIXTURES (VISIBLE PARTS)
                    </div>
                    <p className="mt-0.5 text-xs leading-relaxed text-zinc-200">
                      Send the card into the right <strong>Heterogenous</strong> box when distinct
                      substances or phases remain visibly separate (e.g.,{' '}
                      <strong>Oil &amp; Water, Trail Mix, Pizza, Sand &amp; Water</strong>).
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-[#181d2a] px-3 py-2">
                    <div
                      className="text-sm text-emerald-300"
                      style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
                    >
                      UNDO &amp; FINALIZE
                    </div>
                    <p className="mt-0.5 text-xs leading-relaxed text-zinc-200">
                      Use <strong>UNDO</strong> anytime to re-sort your previous card. After sorting
                      all 15 cards within 120 seconds, click <strong>FINALIZE</strong> to grade your
                      work and review any mistakes.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {tutorialPage === 3 && (
              <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-12">
                <div className="flex flex-col items-center justify-center sm:col-span-5">
                  <img
                    src="/assets/chemquest/TE.webp"
                    alt="Periodic Table Glossary"
                    className="max-h-44 w-full rounded border border-white/20 object-contain bg-black p-1 shadow-xl"
                    style={{ imageRendering: 'pixelated' }}
                  />
                </div>
                <div className="flex flex-col gap-2.5 text-left sm:col-span-7">
                  <div className="rounded-lg border border-white/10 bg-[#181d2a] px-3 py-2">
                    <div
                      className="text-sm text-amber-300"
                      style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
                    >
                      INTERACTIVE PERIODIC TABLE (118 ELEMENTS)
                    </div>
                    <p className="mt-0.5 text-xs leading-relaxed text-zinc-200">
                      Open <strong>Glossary</strong> from the Main Menu or after a lesson to click
                      any of the 118 elements, zoom in 3×, and inspect its atomic number, atomic
                      mass, and real-world compounds.
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-[#181d2a] px-3 py-2">
                    <div
                      className="text-sm text-sky-300"
                      style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
                    >
                      COMPOUND FORMULA HIGHLIGHTER
                    </div>
                    <p className="mt-0.5 text-xs leading-relaxed text-zinc-200">
                      Use the top-right <strong>Search</strong> bar in the Glossary to type any
                      compound (like <strong>Water</strong> or <strong>NaCl</strong>) and highlight
                      its exact constituent elements and atom counts on the table.
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-[#181d2a] px-3 py-2">
                    <div
                      className="text-sm text-emerald-300"
                      style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
                    >
                      PUZZLE REVIEW &amp; ACHIEVEMENTS
                    </div>
                    <p className="mt-0.5 text-xs leading-relaxed text-zinc-200">
                      Press <strong>Esc</strong> in-world and open <strong>REVIEW</strong> to replay
                      any completed book lesson, or visit <strong>Settings → Achievements</strong>{' '}
                      to track your unlocked milestones.
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Bottom Pagination Controls */}
          <div className="mt-4 flex items-center justify-between">
            <button
              type="button"
              disabled={tutorialPage === 0}
              onClick={() => {
                playSfx('button', 0.35);
                setTutorialPage((p) => (p > 0 ? ((p - 1) as 0 | 1 | 2 | 3) : p));
              }}
              className={`relative flex h-10 w-28 items-center justify-center transition ${
                tutorialPage === 0 ? 'cursor-not-allowed opacity-40' : 'hover:brightness-110'
              }`}
            >
              <img
                src="/assets/chemquest/btn-gray.png"
                alt=""
                className="absolute inset-0 h-full w-full object-fill"
                style={{ imageRendering: 'pixelated' }}
              />
              <span
                className="relative z-10 text-sm text-white"
                style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
              >
                PREV
              </span>
            </button>

            <span
              className="text-sm tracking-wider text-zinc-300"
              style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
            >
              PAGE {tutorialPage + 1} / 4
            </span>

            {tutorialPage < 3 ? (
              <button
                type="button"
                onClick={() => {
                  playSfx('button', 0.35);
                  setTutorialPage((p) => (p < 3 ? ((p + 1) as 0 | 1 | 2 | 3) : p));
                }}
                className="relative flex h-10 w-28 items-center justify-center transition hover:brightness-110"
              >
                <img
                  src="/assets/chemquest/btn-green.png"
                  alt=""
                  className="absolute inset-0 h-full w-full object-fill"
                  style={{ imageRendering: 'pixelated' }}
                />
                <span
                  className="relative z-10 text-sm text-white"
                  style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
                >
                  NEXT
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  playSfx('button', 0.35);
                  setTutorialOpen(false);
                }}
                className="relative flex h-10 w-28 items-center justify-center transition hover:brightness-110"
              >
                <img
                  src="/assets/chemquest/btn-green.png"
                  alt=""
                  className="absolute inset-0 h-full w-full object-fill"
                  style={{ imageRendering: 'pixelated' }}
                />
                <span
                  className="relative z-10 text-sm text-white"
                  style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
                >
                  GOT IT!
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  // ─────────────────────────────────────────────
  // 0. AUTHENTIC CHEMQUEST LOADING / INTRO SPLASH
  // ─────────────────────────────────────────────
  if (screen === 'LOADING') {
    const loadStageText =
      loadProgress < 35
        ? 'Loading Elementara assets...'
        : loadProgress < 75
          ? 'Preparing Hometown & Puzzle 1...'
          : loadProgress < 100
            ? 'Synthesizing compounds...'
            : 'Ready';

    return (
      <div
        className={`relative flex h-full w-full flex-col items-center justify-center bg-black text-white select-none transition-opacity duration-300 ${
          loadFadeOut ? 'opacity-0' : 'opacity-100'
        }`}
        style={{ fontFamily: '"ChemLilita", "ChemRoboto", sans-serif' }}
      >
        <div className="flex flex-col items-center">
          <div className="relative flex h-36 w-36 items-center justify-center sm:h-44 sm:w-44">
            <div
              className="absolute inset-3 rounded-full blur-2xl transition-opacity duration-500"
              style={{
                background:
                  'radial-gradient(circle, rgba(245,158,11,0.34) 0%, rgba(56,189,248,0.16) 55%, transparent 75%)',
                opacity: loadProgress > 10 ? 1 : 0,
              }}
            />
            <img
              src="/assets/chemquest/icon.webp"
              alt="ChemQuest"
              className="relative z-10 h-full w-full object-contain transition-all duration-700"
              style={{
                imageRendering: 'pixelated',
                opacity: loadProgress > 5 ? 1 : 0,
                transform: loadProgress > 5 ? 'scale(1)' : 'scale(0.92)',
              }}
            />
          </div>

          <div className="mt-5 w-56 sm:w-64">
            <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-900 ring-1 ring-white/15">
              <div
                className="h-full rounded-full bg-gradient-to-r from-amber-500 via-orange-400 to-sky-400 transition-all duration-100"
                style={{ width: `${loadProgress}%` }}
              />
            </div>
            <div
              className="mt-2 flex items-center justify-between text-[11px] tracking-wide text-zinc-400 tabular-nums"
              style={{ fontFamily: '"ChemRoboto", sans-serif' }}
            >
              <span>{loadStageText}</span>
              <span className="text-amber-300">{loadProgress}%</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ─────────────────────────────────────────────
  // 1. MAIN MENU (Exact 1:1 Godot games/main.tscn)
  // ─────────────────────────────────────────────
  if (screen === 'MAIN_MENU') {
    const chapterMeta = {
      1: { title: 'Hometown', status: 'PLAYING', unlocked: true },
      2: { title: 'University', status: 'LOCKED (DEMO)', unlocked: false },
      3: { title: 'Chem Lab', status: 'LOCKED (DEMO)', unlocked: false },
    }[selectedChapter];

    return (
      <div
        className="relative h-full w-full overflow-hidden bg-black text-white select-none"
        style={{ fontFamily: '"ChemRoboto", sans-serif' }}
      >
        <img
          src="/assets/chemquest/mainbgx.webp"
          alt="ChemQuest Hometown"
          className="absolute inset-0 h-full w-full object-cover opacity-[0.69]"
          style={{ imageRendering: 'pixelated' }}
        />
        <img
          src="/assets/chemquest/linedesign.png"
          alt=""
          className="pointer-events-none absolute top-1/2 right-0 h-[125%] w-auto -translate-y-1/2 object-cover opacity-60"
        />
        <img
          src="/assets/chemquest/shadow1.webp"
          alt=""
          className="pointer-events-none absolute inset-0 h-full w-full object-cover"
        />
        <img
          src="/assets/chemquest/shadow2.webp"
          alt=""
          className="pointer-events-none absolute inset-0 h-full w-full object-cover"
        />

        {/* TOP-LEFT */}
        <div className="absolute top-4 left-5 z-20 flex flex-col items-start">
          <h1
            className="text-4xl leading-none tracking-wide text-white sm:text-5xl"
            style={{ fontFamily: '"ChemElectrone", "ChemLilita", sans-serif', ...TITLE_OUTLINE }}
          >
            ChemQuest
          </h1>
          <img
            src="/assets/chemquest/mask-bar.png"
            alt=""
            className="mt-1.5 h-1.5 w-52 object-fill sm:w-64"
          />
          <img
            src="/assets/chemquest/mask-bar.png"
            alt=""
            className="mt-1 h-1.5 w-36 -scale-y-100 object-fill sm:w-44"
          />
          <span
            className="mt-1.5 text-xs tracking-[0.22em] text-amber-300 uppercase"
            style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
          >
            DEMO
          </span>
        </div>

        {/* MID-LEFT */}
        <div className="absolute top-1/2 left-4 z-20 w-44 -translate-y-1/2 bg-black/35 px-3 py-2 text-center sm:w-56">
          <div
            className="text-3xl leading-none text-white sm:text-4xl"
            style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
          >
            {chapterMeta.title}
          </div>
          <div
            className={`mt-1 text-sm tracking-widest ${
              chapterMeta.unlocked ? 'animate-pulse text-white' : 'text-zinc-400'
            }`}
            style={TEXT_OUTLINE}
          >
            {chapterMeta.status}
          </div>
        </div>

        {/* DEAD CENTER: ScrollContainer vertical chapter cards */}
        <div className="absolute inset-y-0 left-1/2 z-10 flex w-[230px] -translate-x-1/2 flex-col items-center overflow-y-auto py-16 [scrollbar-width:none] sm:w-[270px] [&::-webkit-scrollbar]:hidden">
          <div className="flex flex-col items-center gap-8">
            <button
              type="button"
              onMouseEnter={() => setSelectedChapter(1)}
              onClick={startNewQuest}
              className="group relative h-[215px] w-[215px] shrink-0 bg-[#545454] p-[4px] shadow-2xl transition-transform hover:scale-[1.02] sm:h-[255px] sm:w-[255px]"
            >
              <img
                src="/assets/chemquest/chapter1.webp"
                alt="Chapter 1: Hometown"
                className="h-full w-full object-cover"
                style={{ imageRendering: 'pixelated' }}
              />
            </button>

            <button
              type="button"
              onMouseEnter={() => setSelectedChapter(2)}
              onClick={() => {
                playSfx('button', 0.3);
                showNotice('Demo includes Chapter 1 (Books I–III in Hometown).');
              }}
              className="relative h-[215px] w-[215px] shrink-0 bg-[#545454] p-[4px] shadow-2xl sm:h-[255px] sm:w-[255px]"
            >
              <img
                src="/assets/chemquest/chapter2.webp"
                alt="Chapter 2: University"
                className="h-full w-full object-cover brightness-[0.39]"
                style={{ imageRendering: 'pixelated' }}
              />
            </button>

            <button
              type="button"
              onMouseEnter={() => setSelectedChapter(3)}
              onClick={() => {
                playSfx('button', 0.3);
                showNotice('Demo includes Chapter 1 (Books I–III in Hometown).');
              }}
              className="relative h-[215px] w-[215px] shrink-0 bg-[#545454] p-[4px] shadow-2xl sm:h-[255px] sm:w-[255px]"
            >
              <img
                src="/assets/chemquest/chapter3.webp"
                alt="Chapter 3: Chem Lab"
                className="h-full w-full object-cover brightness-[0.39]"
                style={{ imageRendering: 'pixelated' }}
              />
            </button>
          </div>
        </div>

        {/* RIGHT SIDE: Main Menu Buttons */}
        <div className="absolute top-1/2 right-5 z-20 flex -translate-y-1/2 flex-col items-end gap-3 sm:right-7 sm:gap-4">
          <button
            type="button"
            onClick={startNewQuest}
            className="bg-transparent text-right text-3xl leading-none text-white transition hover:-translate-x-1 hover:text-amber-300 sm:text-4xl"
            style={TEXT_OUTLINE}
          >
            New Game
          </button>

          <button
            type="button"
            onClick={() => {
              playSfx('button');
              if (hasStartedSession) {
                setScreen('WORLD');
              } else {
                setHasStartedSession(true);
                setQuestId('finish_book1');
                setMapId('building_one');
                setActiveLessonMode('book1');
                setScreen('PUZZLE_ONE');
              }
            }}
            className={`bg-transparent text-right text-3xl leading-none transition hover:-translate-x-1 hover:text-amber-300 sm:text-4xl ${
              hasStartedSession ? 'text-white' : 'text-white/75'
            }`}
            style={TEXT_OUTLINE}
          >
            Continue
          </button>

          <button
            type="button"
            onClick={() => {
              playSfx('button', 0.35);
              setReturnScreen('MAIN_MENU');
              setSelectedElement(null);
              setScreen('GLOSSARY');
            }}
            className="bg-transparent text-right text-3xl leading-none text-white transition hover:-translate-x-1 hover:text-amber-300 sm:text-4xl"
            style={TEXT_OUTLINE}
          >
            Glossary
          </button>

          <button
            type="button"
            onClick={() => {
              playSfx('button', 0.35);
              setTutorialPage(0);
              setTutorialOpen(true);
            }}
            className="bg-transparent text-right text-3xl leading-none text-white transition hover:-translate-x-1 hover:text-amber-300 sm:text-4xl"
            style={TEXT_OUTLINE}
          >
            Tutorial
          </button>

          <button
            type="button"
            onClick={() => {
              playSfx('button', 0.35);
              setScreen('SETTINGS');
            }}
            className="bg-transparent text-right text-3xl leading-none text-white transition hover:-translate-x-1 hover:text-amber-300 sm:text-4xl"
            style={TEXT_OUTLINE}
          >
            Settings
          </button>

          <button
            type="button"
            onClick={() => {
              playSfx('button', 0.35);
              setLoadFadeOut(false);
              setLoadProgress(100);
              setScreen('LOADING');
              window.setTimeout(() => {
                setLoadFadeOut(true);
                window.setTimeout(() => setScreen('MAIN_MENU'), 350);
              }, 700);
            }}
            className="bg-transparent text-right text-3xl leading-none text-white transition hover:-translate-x-1 hover:text-amber-300 sm:text-4xl"
            style={TEXT_OUTLINE}
          >
            Exit
          </button>
        </div>

        {menuNotice && (
          <div className="pointer-events-none absolute bottom-4 left-1/2 z-30 -translate-x-1/2 bg-black/80 px-4 py-1.5 text-xs tracking-wide text-amber-200">
            {menuNotice}
          </div>
        )}

        {tutorialOpen && renderTutorialModal()}
      </div>
    );
  }

  // ─────────────────────────────────────────────
  // 1B. PERIODIC TABLE GLOSSARY (Exact 1:1 games/glossary/main.tscn, main.gd, element_info.tscn & element_info.gd)
  // ─────────────────────────────────────────────
  if (screen === 'GLOSSARY') {
    const elementCompounds = selectedElement
      ? allGlossaryCompounds.filter((c) =>
          c.components.some((comp) => comp.symbol === selectedElement.symbol),
        )
      : [];

    const elementsBySymbol = new Map<string, ChemElement>();
    for (const el of glossaryDataset?.elements ?? []) {
      elementsBySymbol.set(el.symbol, el);
    }

    const selectElementWithZoom = (el: ChemElement) => {
      const rect = GLOSSARY_BUTTON_RECTS[el.symbol] ?? [640, 360, 48, 48];
      setHighlightedCompound(null);
      setSelectedElement(el);
      setGlossaryZoomRect(rect);
      window.setTimeout(() => {
        setGlossaryShowInfo(true);
      }, 420);
    };

    const closeElementWithZoomOut = () => {
      setGlossaryShowInfo(false);
      setGlossaryZoomRect(null);
      window.setTimeout(() => {
        setSelectedElement(null);
      }, 420);
    };

    const zoomOriginX = glossaryZoomRect
      ? ((glossaryZoomRect[0] + glossaryZoomRect[2] * 0.5) / 1280) * 100
      : 50;
    const zoomOriginY = glossaryZoomRect
      ? ((glossaryZoomRect[1] + glossaryZoomRect[3] * 0.5) / 720) * 100
      : 50;

    return (
      <div
        className="relative flex h-full w-full items-center justify-center overflow-hidden bg-black text-white select-none"
        style={{ fontFamily: '"ChemRoboto", sans-serif' }}
      >
        {/* 1280x720 aspect-preserved Periodic Table Canvas matching main.tscn */}
        <div className="relative aspect-[16/9] max-h-full w-full max-w-full overflow-hidden bg-black">
          {/* $TableImage (TE.png) + 118 Element Buttons inside zoom container (exact main.gd zoom_to_element 3.0x tween) */}
          <div
            className="absolute inset-0 transition-transform duration-450 ease-out"
            style={{
              transformOrigin: `${zoomOriginX}% ${zoomOriginY}%`,
              transform: glossaryZoomRect ? 'scale(3)' : 'scale(1)',
            }}
          >
            <img
              src="/assets/chemquest/TE.webp"
              alt="Periodic Table of Elements"
              draggable={false}
              className="h-full w-full object-fill"
              style={{ imageRendering: 'pixelated' }}
            />

            {/* Exact 118 Element Buttons positioned from main.tscn offsets on 1280x720 */}
            {Object.entries(GLOSSARY_BUTTON_RECTS).map(([sym, [x, y, w, h]]) => {
              const el = elementsBySymbol.get(sym);
              const highlightCount = highlightedSymbolsMap.get(sym);
              const isHighlighted = highlightCount !== undefined;
              const isDimmed = highlightedCompound !== null && !isHighlighted;

              return (
                <button
                  key={sym}
                  type="button"
                  onClick={() => {
                    playSfx('button', 0.35);
                    if (el) {
                      selectElementWithZoom(el);
                    }
                  }}
                  style={{
                    left: `${(x / 1280) * 100}%`,
                    top: `${(y / 720) * 100}%`,
                    width: `${(w / 1280) * 100}%`,
                    height: `${(h / 720) * 100}%`,
                  }}
                  title={el ? `${el.atomic_number}. ${el.name} (${el.symbol})` : sym}
                  className={`absolute transition ${
                    isHighlighted
                      ? 'z-20 ring-2 ring-white bg-white/25 shadow-[0_0_16px_rgba(255,255,255,0.95)]'
                      : isDimmed
                        ? 'bg-black/65'
                        : 'bg-transparent hover:bg-white/20'
                  }`}
                >
                  {isHighlighted && (
                    <span
                      className="pointer-events-none absolute -top-2 -right-2 flex h-5 min-w-[20px] items-center justify-center rounded-full border border-white bg-black/90 px-1 text-[10px] font-bold text-white shadow"
                      style={{ fontFamily: '"ChemLilita", sans-serif' }}
                    >
                      {highlightCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Top-Left BackButton (exact main.tscn position: left 12, top 14) */}
          {!glossaryShowInfo && (
            <button
              type="button"
              onClick={() => {
                playSfx('button', 0.35);
                if (glossaryZoomRect) {
                  closeElementWithZoomOut();
                } else {
                  setHighlightedCompound(null);
                  setScreen(returnScreen);
                }
              }}
              className="absolute top-[1.9%] left-[1.1%] z-30 flex items-center gap-1.5 bg-transparent px-1 py-0.5 transition hover:opacity-80"
            >
              <img
                src="/assets/chemquest/back.png"
                alt="Back"
                className="h-7 w-7 object-contain sm:h-8 sm:w-8"
                style={{ imageRendering: 'pixelated' }}
              />
              <span
                className="text-xl tracking-wide text-white sm:text-2xl"
                style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
              >
                BACK
              </span>
            </button>
          )}

          {/* Active Compound Highlight Banner (when user searches a compound like Water / H2O) */}
          {highlightedCompound && !glossaryShowInfo && (
            <div className="absolute top-[2.2%] left-1/2 z-30 flex -translate-x-1/2 items-center gap-3 rounded-lg border border-white/25 bg-black/85 px-4 py-1.5 text-xs text-white shadow-xl">
              <span>
                Compound: <strong className="text-amber-300">{highlightedCompound.name}</strong> (
                {highlightedCompound.formula})
              </span>
              <button
                type="button"
                onClick={() => setHighlightedCompound(null)}
                className="rounded bg-white/15 px-2 py-0.5 text-[11px] text-white hover:bg-white/25"
              >
                Clear
              </button>
            </div>
          )}

          {/* Top-Right SearchBar + SuggestionsPanel (exact main.tscn position: left 833..1250, top 20..59) */}
          {!glossaryShowInfo && (
            <div
              className="absolute z-30"
              style={{
                left: `${(833 / 1280) * 100}%`,
                top: `${(20 / 720) * 100}%`,
                width: `${(417 / 1280) * 100}%`,
              }}
            >
              <div className="relative">
                <input
                  type="text"
                  value={glossarySearch}
                  onChange={(e) => setGlossarySearch(e.target.value)}
                  placeholder="Search"
                  className="w-full rounded border border-white/25 bg-[#1a1a1a]/90 px-3 py-1.5 text-sm text-white placeholder-zinc-400 outline-none focus:border-white"
                  style={{ fontFamily: '"ChemLilita", sans-serif' }}
                />
                {glossarySearch && (
                  <button
                    type="button"
                    onClick={() => {
                      setGlossarySearch('');
                      setHighlightedCompound(null);
                    }}
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 text-xs text-zinc-400 hover:text-white"
                  >
                    ✕
                  </button>
                )}
              </div>

              {glossarySuggestions.length > 0 && (
                <div className="mt-1 max-h-48 overflow-y-auto rounded bg-black/88 p-1.5 shadow-2xl">
                  {glossarySuggestions.map((item, idx) =>
                    item.kind === 'compound' ? (
                      <button
                        key={`comp-${item.compound.formula}-${idx}`}
                        type="button"
                        onClick={() => {
                          playSfx('button', 0.35);
                          setHighlightedCompound(item.compound);
                          setSelectedElement(null);
                          setGlossaryZoomRect(null);
                          setGlossaryShowInfo(false);
                          setGlossarySearch('');
                        }}
                        className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left text-xs text-white transition hover:bg-white/15"
                        style={{ fontFamily: '"ChemLilita", sans-serif' }}
                      >
                        <span>
                          {item.compound.name} ({item.compound.formula})
                        </span>
                      </button>
                    ) : (
                      <button
                        key={`elem-${item.element.symbol}-${idx}`}
                        type="button"
                        onClick={() => {
                          playSfx('button', 0.35);
                          setGlossarySearch('');
                          selectElementWithZoom(item.element);
                        }}
                        className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left text-xs text-white transition hover:bg-white/15"
                        style={{ fontFamily: '"ChemLilita", sans-serif' }}
                      >
                        <span>
                          {item.element.symbol} — {item.element.name}
                        </span>
                      </button>
                    ),
                  )}
                </div>
              )}
            </div>
          )}

          {/* Exact ElementInfo Screen (games/glossary/element_info.tscn & element_info.gd) */}
          {selectedElement && (
            <div
              className={`absolute inset-0 z-40 bg-black transition-opacity duration-300 ${
                glossaryShowInfo
                  ? 'pointer-events-auto opacity-100'
                  : 'pointer-events-none opacity-0'
              }`}
            >
              {/* Top-Left BackButton (exact element_info.tscn: left 11, top 13) */}
              <button
                type="button"
                onClick={() => {
                  playSfx('button', 0.35);
                  closeElementWithZoomOut();
                }}
                className="absolute top-[1.8%] left-[1.0%] z-20 flex items-center gap-1.5 bg-transparent px-1 py-0.5 transition hover:opacity-80"
              >
                <img
                  src="/assets/chemquest/back.png"
                  alt="Back"
                  className="h-8 w-8 object-contain"
                  style={{ imageRendering: 'pixelated' }}
                />
                <span
                  className="text-2xl tracking-wide text-white"
                  style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
                >
                  BACK
                </span>
              </button>

              {/* Top-Center Element Name + line.png (exact element_info.tscn: top 31, Line at y=98) */}
              <div className="flex flex-col items-center pt-[2.8%]">
                <h2
                  className="text-4xl tracking-wide text-white sm:text-5xl"
                  style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
                >
                  {selectedElement.name}
                </h2>
                <img
                  src="/assets/chemquest/line.png"
                  alt=""
                  className="mt-2 h-2 w-[38%] object-fill"
                />
              </div>

              {/* Main 3-Zone Body matching element_info.tscn:
                  Left: Symbol / Atomic Number / Atomic Mass (x: 41..461, y: 215..426)
                  Center-Left: Element Card Image /assets/chemquest/elements/${symbol}.png at (438, 344) scale (2,2)
                  Right: CompoundsLabel + CompoundsScroll (x: 681..1147, y: 204..617) */}
              <div className="mt-[5%] grid h-[72%] grid-cols-12 items-start px-[4%] pb-6">
                {/* Left Column: Symbol, Atomic Number, Atomic Mass */}
                <div
                  className="col-span-4 flex flex-col justify-center gap-7 pt-6 text-xl text-white sm:text-2xl"
                  style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
                >
                  <div>Symbol : {selectedElement.symbol}</div>
                  <div>Atomic Number : {selectedElement.atomic_number}</div>
                  <div>Atomic Mass : {selectedElement.atomic_mass} u</div>
                </div>

                {/* Center Column: Real Element Image (/assets/chemquest/elements/${symbol}.png) */}
                <div className="col-span-3 flex h-full items-center justify-center">
                  <img
                    src={`/assets/chemquest/elements/${selectedElement.symbol}.png`}
                    alt={selectedElement.name}
                    draggable={false}
                    className="max-h-[250px] w-auto object-contain drop-shadow-[0_10px_25px_rgba(0,0,0,0.9)]"
                    style={{ imageRendering: 'pixelated' }}
                  />
                </div>

                {/* Right Column: Example Compounds of ${symbol}: + ScrollContainer */}
                <div
                  className="col-span-5 flex h-full flex-col pl-4"
                  style={{ fontFamily: '"ChemLilita", sans-serif' }}
                >
                  <div
                    className="mb-3 text-xl tracking-wide text-white sm:text-2xl"
                    style={TEXT_OUTLINE}
                  >
                    Example Compounds of {selectedElement.symbol}:
                  </div>

                  <div className="flex-1 space-y-3 overflow-y-auto pr-2">
                    {elementCompounds.length > 0 ? (
                      elementCompounds.map((c, i) => (
                        <div
                          key={`${c.formula}-${i}`}
                          className="text-lg leading-snug text-white sm:text-xl"
                          style={TEXT_OUTLINE}
                        >
                          <div>
                            • {c.name} ({c.formula})
                          </div>
                          <div className="pl-3 text-base text-zinc-200 sm:text-lg">
                            Components:{' '}
                            {c.components.map((comp) => `${comp.symbol}${comp.count}`).join(' ')}
                          </div>
                        </div>
                      ))
                    ) : (
                      <div className="text-lg text-zinc-300" style={TEXT_OUTLINE}>
                        No known compounds.
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ─────────────────────────────────────────────
  // 1C. MAIN MENU SETTINGS SCREEN (Exact 1:1 games/settings/settings.tscn & settings.gd)
  // ─────────────────────────────────────────────
  if (screen === 'SETTINGS') {
    const unlockedAchievementCount = CHEMQUEST_ACHIEVEMENTS.filter((a) =>
      completedQuests.has(a.questId),
    ).length;

    return (
      <div
        className="relative flex h-full w-full flex-col overflow-hidden bg-black text-white select-none"
        style={{ fontFamily: '"ChemRoboto", sans-serif' }}
      >
        {/* Background: dimmed mainbgx.png + shadow2.png vignette + DarkOverlay (exact settings.tscn) */}
        <img
          src="/assets/chemquest/mainbgx.webp"
          alt=""
          className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-35 brightness-50"
          style={{ imageRendering: 'pixelated' }}
        />
        <img
          src="/assets/chemquest/shadow2.webp"
          alt=""
          className="pointer-events-none absolute inset-0 h-full w-full object-cover"
        />
        <div className="pointer-events-none absolute inset-0 bg-[#050508]/60" />

        {/* Top-Left BackButton + Top-Center Title */}
        <div className="relative z-10 flex items-center justify-center px-5 pt-5 pb-2">
          <button
            type="button"
            onClick={() => {
              playSfx('button', 0.35);
              setScreen('MAIN_MENU');
            }}
            className="absolute top-5 left-5 flex items-center gap-2 bg-transparent px-1 py-0.5 transition hover:opacity-80"
          >
            <img
              src="/assets/chemquest/back.png"
              alt="Back"
              className="h-8 w-8 object-contain"
              style={{ imageRendering: 'pixelated' }}
            />
            <span
              className="text-2xl tracking-wide text-white"
              style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
            >
              BACK
            </span>
          </button>

          <h1
            className="text-4xl tracking-wider text-white sm:text-5xl"
            style={{ fontFamily: '"ChemElectrone", "ChemLilita", sans-serif', ...TITLE_OUTLINE }}
          >
            SETTINGS
          </h1>
        </div>

        {/* Center MainCard (exact settings.tscn StyleBoxFlat_card: rgba(18, 18, 18, 0.88), corner_radius 18) */}
        <div className="relative z-10 mx-auto my-auto flex w-full max-w-[540px] flex-col gap-4 rounded-[18px] border border-white/15 bg-[#121212]/90 px-8 py-7 shadow-[0_14px_28px_rgba(0,0,0,0.65)]">
          {/* Mobile controls selector hidden on desktop */}
          {false && renderControlsSelector()}

          {/* SOUND VOLUME Section */}
          <div>
            <div className="mb-3 flex items-center justify-between">
              <span
                className="text-xl tracking-wide text-zinc-100"
                style={{ fontFamily: '"ChemLilita", sans-serif' }}
              >
                SOUND VOLUME
              </span>
              <span
                className="text-lg text-zinc-200 tabular-nums"
                style={{ fontFamily: '"ChemLilita", sans-serif' }}
              >
                {soundVolume}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={soundVolume}
              onChange={(e) => setSoundVolume(Number(e.target.value))}
              className="h-2.5 w-full cursor-pointer accent-white"
            />
          </div>

          <div className="my-1 h-[1px] w-full bg-white/15" />

          {/* ACHIEVEMENTS NavButton (exact settings.tscn StyleBoxFlat_btn_normal + Subtitle) */}
          <button
            type="button"
            onClick={() => {
              playSfx('button', 0.35);
              setScreen('ACHIEVEMENTS');
            }}
            className="flex h-[68px] w-full items-center justify-between rounded-xl border border-white/20 bg-[#212121]/95 px-5 text-left transition hover:border-white/55 hover:bg-[#333333]/95 active:bg-[#171717]"
          >
            <div className="flex flex-col">
              <span
                className="text-xl tracking-wide text-zinc-100"
                style={{ fontFamily: '"ChemLilita", sans-serif' }}
              >
                ACHIEVEMENTS
              </span>
              <span className="text-xs text-zinc-400">
                View unlocked milestones ({unlockedAchievementCount} /{' '}
                {CHEMQUEST_ACHIEVEMENTS.length})
              </span>
            </div>
            <span
              className="text-2xl text-zinc-300"
              style={{ fontFamily: '"ChemLilita", sans-serif' }}
            >
              &gt;
            </span>
          </button>

          {/* ABOUT NavButton (exact settings.tscn StyleBoxFlat_btn_normal + Subtitle) */}
          <button
            type="button"
            onClick={() => {
              playSfx('button', 0.35);
              setScreen('ABOUT');
            }}
            className="flex h-[68px] w-full items-center justify-between rounded-xl border border-white/20 bg-[#212121]/95 px-5 text-left transition hover:border-white/55 hover:bg-[#333333]/95 active:bg-[#171717]"
          >
            <div className="flex flex-col">
              <span
                className="text-xl tracking-wide text-zinc-100"
                style={{ fontFamily: '"ChemLilita", sans-serif' }}
              >
                ABOUT
              </span>
              <span className="text-xs text-zinc-400">Game credits &amp; scientific lore</span>
            </div>
            <span
              className="text-2xl text-zinc-300"
              style={{ fontFamily: '"ChemLilita", sans-serif' }}
            >
              &gt;
            </span>
          </button>
        </div>
      </div>
    );
  }

  // ─────────────────────────────────────────────
  // 1D. ACHIEVEMENTS SCREEN (Exact 1:1 games/achievements/achievements.tscn & achievements.gd)
  // ─────────────────────────────────────────────
  if (screen === 'ACHIEVEMENTS') {
    const unlockedCount = CHEMQUEST_ACHIEVEMENTS.filter((a) =>
      completedQuests.has(a.questId),
    ).length;

    // Exact achievements.gd sorting: unlocked achievements first, then locked
    const sortedAchievements = [
      ...CHEMQUEST_ACHIEVEMENTS.filter((a) => completedQuests.has(a.questId)),
      ...CHEMQUEST_ACHIEVEMENTS.filter((a) => !completedQuests.has(a.questId)),
    ];

    return (
      <div
        className="relative flex h-full w-full flex-col overflow-hidden bg-[#0a0a0a] text-white select-none"
        style={{ fontFamily: '"ChemRoboto", sans-serif' }}
      >
        <img
          src="/assets/chemquest/shadow2.webp"
          alt=""
          className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-55"
        />

        {/* Header matching achievements.tscn: BackButton + Kicker ("CHEMQUEST ARCHIVE") + Title ("ACHIEVEMENTS") + CounterPill */}
        <div className="relative z-10 flex flex-col items-center justify-center px-5 pt-4 pb-3">
          <button
            type="button"
            onClick={() => {
              playSfx('button', 0.35);
              setScreen('SETTINGS');
            }}
            className="absolute top-5 left-5 flex items-center gap-2 bg-transparent px-1 py-0.5 transition hover:opacity-80"
          >
            <img
              src="/assets/chemquest/back.png"
              alt="Back"
              className="h-8 w-8 object-contain"
              style={{ imageRendering: 'pixelated' }}
            />
            <span
              className="text-2xl tracking-wide text-white"
              style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
            >
              BACK
            </span>
          </button>

          <div
            className="text-xs tracking-[0.18em] text-[#7a7a7a] uppercase"
            style={{ fontFamily: '"ChemLilita", sans-serif' }}
          >
            CHEMQUEST ARCHIVE
          </div>
          <h1
            className="mt-0.5 text-3xl tracking-wider text-[#f5f5f5] sm:text-4xl"
            style={{ fontFamily: '"ChemElectrone", "ChemLilita", sans-serif', ...TITLE_OUTLINE }}
          >
            ACHIEVEMENTS
          </h1>
          <div
            className="mt-2 rounded-full bg-[#1a1a1a] px-6 py-1.5 text-xs tracking-wider text-[#d1d1d1]"
            style={{ fontFamily: '"ChemLilita", sans-serif' }}
          >
            PROGRESS: {unlockedCount} / {CHEMQUEST_ACHIEVEMENTS.length} UNLOCKED
          </div>
        </div>

        {/* 3-Column GridContainer (exact achievements.tscn columns = 3 & achievements.gd _create_achievement_card) */}
        <div className="relative z-10 mx-auto grid w-full max-w-[980px] flex-1 grid-cols-1 gap-3.5 overflow-y-auto px-6 py-3 sm:grid-cols-3">
          {sortedAchievements.map((ach) => {
            const unlocked = completedQuests.has(ach.questId);
            return (
              <div
                key={ach.questId}
                className={`flex min-h-[155px] flex-col items-center justify-center rounded-2xl px-5 py-4 text-center transition ${
                  unlocked ? 'bg-[#1f1f1f]' : 'bg-[#121212]'
                }`}
              >
                {/* Status Badge Pill */}
                <div
                  className={`rounded-full px-3 py-1 text-[11px] tracking-wider ${
                    unlocked
                      ? 'bg-[#333333] text-white'
                      : 'bg-[#1a1a1a] text-[#616161]'
                  }`}
                  style={{ fontFamily: '"ChemLilita", sans-serif' }}
                >
                  {unlocked ? '✓  UNLOCKED' : 'LOCKED'}
                </div>

                {/* Multi-line Achievement Text from ACHIEVEMENT_TEXT */}
                <div
                  className={`mt-3 whitespace-pre-line text-sm leading-snug sm:text-[15px] ${
                    unlocked ? 'text-[#f2f2f2]' : 'text-[#595959]'
                  }`}
                  style={{ fontFamily: '"ChemLilita", sans-serif' }}
                >
                  {ach.title}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // ─────────────────────────────────────────────
  // 1E. ABOUT SCREEN (Exact games/glossary/about.tscn)
  // ─────────────────────────────────────────────
  if (screen === 'ABOUT') {
    return (
      <div
        className="relative flex h-full w-full flex-col overflow-hidden bg-black text-white select-none"
        style={{ fontFamily: '"ChemRoboto", sans-serif' }}
      >
        <img
          src="/assets/chemquest/mainbgx.webp"
          alt=""
          className="absolute inset-0 h-full w-full object-cover opacity-35"
          style={{ imageRendering: 'pixelated' }}
        />
        <img
          src="/assets/chemquest/shadow2.webp"
          alt=""
          className="pointer-events-none absolute inset-0 h-full w-full object-cover"
        />

        <div className="relative z-10 flex items-center justify-center px-5 pt-4 pb-2">
          <button
            type="button"
            onClick={() => {
              playSfx('button', 0.35);
              setScreen('SETTINGS');
            }}
            className="absolute top-4 left-4 flex items-center gap-2 bg-transparent px-1 py-0.5 transition hover:opacity-80"
          >
            <img
              src="/assets/chemquest/back.png"
              alt="Back"
              className="h-8 w-8 object-contain"
              style={{ imageRendering: 'pixelated' }}
            />
            <span
              className="text-2xl tracking-wide text-white"
              style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
            >
              BACK
            </span>
          </button>

          <div className="flex flex-col items-center">
            <h1
              className="text-4xl tracking-wider text-white sm:text-5xl"
              style={{ fontFamily: '"ChemElectrone", "ChemLilita", sans-serif', ...TITLE_OUTLINE }}
            >
              Chemquest
            </h1>
            <img
              src="/assets/chemquest/line.png"
              alt=""
              className="mt-1 h-1.5 w-60 object-fill"
            />
          </div>
        </div>

        <div className="relative z-10 mx-auto my-auto grid max-w-[780px] grid-cols-1 gap-6 bg-black/45 p-6 sm:grid-cols-2">
          <div className="flex flex-col items-center text-center">
            <h2
              className="mb-3 text-3xl text-white"
              style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
            >
              About
            </h2>
            <p className="text-xs leading-relaxed text-zinc-100 sm:text-sm">
              We, the students of Information Technology from Western Institute of Technology,
              created this game as part of our Capstone project.
              <br />
              <br />
              We wanted to combine what we’ve learned in programming, design, and education into
              something that’s both interactive and meaningful—a game that teaches science in a
              fun, story-driven way.
              <br />
              <br />
              Our goal is to make learning feel like an adventure, not a lecture. Every challenge,
              puzzle, and scene in this game was designed to help players experience science, not
              just read about it.
            </p>
          </div>

          <div className="flex flex-col items-center text-center">
            <h2
              className="mb-3 text-3xl text-white"
              style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
            >
              Our Goal
            </h2>
            <p className="text-xs leading-relaxed text-zinc-100 sm:text-sm">
              This game was created for Senior High School students of the Western Institute of
              Technology—for those who are curious, creative, and passionate about learning through
              play.
              <br />
              <br />
              As fellow students, we hope this game helps other students build a foundation of
              understanding in General Chemistry.
              <br />
              <br />
              It’s our way of showing that learning can be exciting, inspiring, and full of
              adventure—just like the journey of Auron himself.
            </p>
          </div>
        </div>
      </div>
    );
  }

  // ─────────────────────────────────────────────
  // 1F. PUZZLE REVIEW SCREEN (Exact 1:1 games/review/review.tscn, review.gd & ReviewManager.gd)
  // ─────────────────────────────────────────────
  if (screen === 'REVIEW') {
    return (
      <div
        className="relative flex h-full w-full flex-col overflow-hidden bg-black text-white select-none"
        style={{ fontFamily: '"ChemRoboto", sans-serif' }}
      >
        {/* Background + DarkOverlay (exact review.tscn: mainbgx.png + rgba(10, 13, 20, 0.88)) */}
        <img
          src="/assets/chemquest/mainbgx.webp"
          alt=""
          className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-70"
          style={{ imageRendering: 'pixelated' }}
        />
        <div className="pointer-events-none absolute inset-0 bg-[#0a0d14]/88" />
        <img
          src="/assets/chemquest/shadow2.webp"
          alt=""
          className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-55"
        />

        {/* Top-Left BackButton (exact review.tscn: no top title, grid starts at top=96) */}
        <div className="relative z-10 flex items-center px-5 pt-4 pb-2">
          <button
            type="button"
            onClick={() => {
              playSfx('button', 0.35);
              setScreen('WORLD');
            }}
            className="flex items-center gap-2 bg-transparent px-1 py-0.5 transition hover:opacity-80"
          >
            <img
              src="/assets/chemquest/back.png"
              alt="Back"
              className="h-8 w-8 object-contain"
              style={{ imageRendering: 'pixelated' }}
            />
            <span
              className="text-2xl tracking-wide text-white"
              style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
            >
              BACK
            </span>
          </button>
        </div>

        {/* 4-Column PuzzleGrid (exact review.tscn & review.gd _create_puzzle_card) */}
        <div className="relative z-10 mx-auto grid w-full max-w-[1040px] flex-1 grid-cols-2 gap-4 overflow-y-auto px-6 py-2 sm:grid-cols-4">
          {CHEMQUEST_REVIEW_PUZZLES.map((puz) => {
            const isUnlocked = Boolean(puz.lessonMode) && completedQuests.has(puz.questId);
            const isShaking = shakenReviewId === puz.id;

            return (
              <button
                key={puz.id}
                type="button"
                onClick={() => {
                  if (isUnlocked && puz.lessonMode) {
                    playSfx('button', 0.45);
                    setActiveLessonMode(puz.lessonMode);
                    setScreen('PUZZLE_ONE');
                  } else {
                    playSfx('wrong', 0.35);
                    setShakenReviewId(puz.id);
                    window.setTimeout(() => {
                      setShakenReviewId((prev) => (prev === puz.id ? null : prev));
                    }, 340);
                    showNotice(`🔒  ${puz.title} is locked — ${puz.lockedHint}`);
                  }
                }}
                style={{
                  transform: isShaking ? 'translateX(-6px)' : undefined,
                }}
                className={`group flex flex-col justify-between rounded-[14px] border-2 p-3 text-center transition ${
                  isUnlocked
                    ? 'cursor-pointer border-[#47526b]/75 bg-[#191e2b]/95 shadow-[0_6px_14px_rgba(0,0,0,0.45)] hover:border-[#8ca1cc] hover:bg-[#22293b]'
                    : 'cursor-default border-[#292d38]/60 bg-[#11131a]/88'
                }`}
              >
                {/* PreviewFrame with real /assets/chemquest/review/*.png preview screenshot */}
                <div className="relative flex h-28 w-full items-center justify-center overflow-hidden rounded-[10px] border border-white/10 bg-[#0b0e14] p-1">
                  <img
                    src={puz.previewImage}
                    alt={puz.title}
                    draggable={false}
                    className={`h-full w-full object-cover ${
                      isUnlocked ? '' : 'brightness-[0.28]'
                    }`}
                  />
                  {!isUnlocked && (
                    <div className="absolute inset-0 flex items-center justify-center bg-[#06080d]/70">
                      <span
                        className="rounded-md border border-[#bf4d59]/65 bg-[#1f131a]/92 px-3 py-1 text-xs tracking-wider text-[#f28c94]"
                        style={{ fontFamily: '"ChemLilita", sans-serif' }}
                      >
                        LOCKED
                      </span>
                    </div>
                  )}
                </div>

                {/* Title + Chapter · Subtitle */}
                <div className="mt-2 flex flex-col items-center">
                  <div
                    className={`text-base leading-tight ${
                      isUnlocked ? 'text-[#f5f7fc]' : 'text-[#808594]'
                    }`}
                    style={{ fontFamily: '"ChemLilita", sans-serif' }}
                  >
                    {puz.title}
                  </div>
                  <div
                    className={`mt-0.5 text-[11px] ${
                      isUnlocked ? 'text-[#9ea8bf]' : 'text-[#595e6e]'
                    }`}
                  >
                    {puz.subtitle}
                  </div>
                </div>

                {/* Action Footer Button */}
                <div
                  className={`mt-2 flex h-7 w-full items-center justify-center rounded-lg text-xs tracking-wide ${
                    isUnlocked
                      ? 'border border-white/35 bg-[#293042] text-white group-hover:bg-[#38435c]'
                      : 'border border-white/10 bg-[#181a22] text-[#6b7080]'
                  }`}
                  style={{ fontFamily: '"ChemLilita", sans-serif' }}
                >
                  {isUnlocked ? 'PLAY REVIEW' : 'LOCKED'}
                </div>
              </button>
            );
          })}
        </div>

        {/* Locked Toast Notification (exact review.gd _show_locked_toast) */}
        {menuNotice && (
          <div
            className="pointer-events-none absolute bottom-5 left-1/2 z-30 -translate-x-1/2 rounded-[10px] border border-[#cc4d59]/75 bg-[#141721]/95 px-6 py-2.5 text-sm tracking-wide text-[#fad1d6] shadow-[0_6px_16px_rgba(0,0,0,0.65)]"
            style={{ fontFamily: '"ChemLilita", sans-serif' }}
          >
            {menuNotice}
          </div>
        )}
      </div>
    );
  }

  // ─────────────────────────────────────────────
  // 2. PROLOGUE
  // ─────────────────────────────────────────────
  if (screen === 'PROLOGUE') {
    return (
      <div
        onClick={handleNextPrologue}
        className="relative flex h-full w-full cursor-pointer flex-col items-center justify-center bg-black px-8 text-center text-white select-none"
        style={{ fontFamily: '"ChemRoboto", sans-serif' }}
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            playSfx('button', 0.35);
            enterHometown();
          }}
          className="absolute top-4 right-7 z-20 bg-transparent px-2 py-1 text-xl tracking-wide text-white transition hover:text-amber-300 sm:text-2xl"
          style={TEXT_OUTLINE}
        >
          SKIP
        </button>

        <p
          className="max-w-2xl text-xl leading-relaxed tracking-wide text-white sm:text-2xl"
          style={TEXT_OUTLINE}
        >
          {prologueShown}
        </p>
      </div>
    );
  }

  // ─────────────────────────────────────────────
  // 3. PUZZLE VIEW (Books I, II, and III)
  // ─────────────────────────────────────────────
  if (screen === 'PUZZLE_ONE') {
    return (
      <PuzzleOneView
        muted={soundVolume <= 1}
        lessonMode={activeLessonMode}
        onToggleMute={() => setSoundVolume((v) => (v <= 1 ? 80 : 0))}
        onPassPuzzle={handlePassPuzzle}
        onOpenGlossary={() => {
          setReturnScreen('PUZZLE_ONE');
          setSelectedElement(null);
          setScreen('GLOSSARY');
        }}
        onExitToHouse={() => {
          setMapId('building_one');
          setSpawnName('map_spawn');
          setScreen('WORLD');
        }}
      />
    );
  }

  // ─────────────────────────────────────────────
  // 4. DEMO COMPLETE SCREEN
  // ─────────────────────────────────────────────
  if (screen === 'DEMO_COMPLETE') {
    return (
      <div
        className="relative flex h-full w-full items-center justify-center bg-[#0f172a] p-4 text-center text-white select-none"
        style={{ fontFamily: '"ChemLilita", sans-serif' }}
      >
        <div className="relative flex h-[360px] w-full max-w-[540px] flex-col items-center justify-between px-8 py-6">
          <img
            src="/assets/chemquest/rect1.webp"
            alt=""
            className="pointer-events-none absolute inset-0 h-full w-full object-fill"
            style={{ imageRendering: 'pixelated' }}
          />
          <div className="relative z-10">
            <div className="text-xs tracking-widest text-amber-300 uppercase" style={TEXT_OUTLINE}>
              ChemQuest Demo Complete
            </div>
            <h2 className="mt-1 text-3xl text-white sm:text-4xl" style={TEXT_OUTLINE}>
              Shelves of Knowledge Mastered!
            </h2>
          </div>

          <p
            className="relative z-10 max-w-sm text-sm leading-relaxed text-zinc-100"
            style={{ fontFamily: '"ChemRoboto", sans-serif', ...TEXT_OUTLINE }}
          >
            You explored Hometown, studied Uncle Wiz’s library across Elements, Compounds, and
            Mixtures{bestScore !== null ? ` (Best Score: ${bestScore}/15)` : ''}.
          </p>

          <div className="relative z-10 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                playSfx('button');
                setScreen('REVIEW');
              }}
              className="relative flex h-11 w-36 items-center justify-center transition hover:brightness-110"
            >
              <img
                src="/assets/chemquest/btn-green.png"
                alt=""
                className="absolute inset-0 h-full w-full object-fill"
                style={{ imageRendering: 'pixelated' }}
              />
              <span
                className="relative z-10 text-base text-white"
                style={{ fontFamily: '"ChemRoboto", sans-serif', ...TEXT_OUTLINE }}
              >
                Puzzle Review
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                playSfx('button');
                setScreen('WORLD');
              }}
              className="relative flex h-11 w-32 items-center justify-center transition hover:brightness-110"
            >
              <img
                src="/assets/chemquest/btn-gray.png"
                alt=""
                className="absolute inset-0 h-full w-full object-fill"
                style={{ imageRendering: 'pixelated' }}
              />
              <span
                className="relative z-10 text-base text-white"
                style={{ fontFamily: '"ChemRoboto", sans-serif', ...TEXT_OUTLINE }}
              >
                Free Roam
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                playSfx('button');
                setScreen('MAIN_MENU');
              }}
              className="relative flex h-11 w-32 items-center justify-center transition hover:brightness-110"
            >
              <img
                src="/assets/chemquest/btn-gray.png"
                alt=""
                className="absolute inset-0 h-full w-full object-fill"
                style={{ imageRendering: 'pixelated' }}
              />
              <span
                className="relative z-10 text-base text-white"
                style={{ fontFamily: '"ChemRoboto", sans-serif', ...TEXT_OUTLINE }}
              >
                Main Menu
              </span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ─────────────────────────────────────────────
  // 5. WORLD EXPLORATION
  // ─────────────────────────────────────────────
  return (
    <div className="relative h-full w-full overflow-hidden bg-black text-white select-none">
      <WorldCanvas
        mapId={mapId}
        spawnName={spawnName}
        questId={questId}
        dialogueOpen={dialogueLines !== null}
        bookshelfOpen={bookshelfOpen}
        mapOpen={mapOpen}
        settingsOpen={inGameSettingsOpen}
        feedbackOpen={feedbackLines !== null}
        cameraZoom={cameraZoom}
        controlScheme={controlScheme}
        onEnterOldHouse={() => {
          playSfx('button', 0.4);
          transitionWorld('building_one', 'default');
        }}
        onExitOldHouse={() => {
          playSfx('button', 0.4);
          transitionWorld('hometown', 'from_building_one');
        }}
        onInteractWiz={handleInteractWiz}
        onInteractBookshelf={handleInteractBookshelf}
        onShowNotice={showNotice}
        onPlayerPosChange={setPlayerPos}
      />

      {/* QuestPanel */}
      <div
        className="pointer-events-none absolute left-3 z-10 max-w-[300px]"
        style={{ top: 'calc(50% - 148px)', fontFamily: '"ChemRoboto", sans-serif' }}
      >
        <div className="text-[15px] font-bold tracking-wide text-white" style={TEXT_OUTLINE}>
          {activeQuest.title}
        </div>
        <div className="my-1 h-[1px] w-[250px] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.95)]" />
        <p className="text-xs leading-snug text-white" style={TEXT_OUTLINE}>
          {activeQuest.description}
        </p>
      </div>

      {/* Top-Right HUD */}
      <div className="absolute top-3.5 right-5 z-10 flex items-start gap-3.5">
        <button
          type="button"
          onClick={() => {
            playSfx('button', 0.35);
            setTutorialPage(0);
            setTutorialOpen(true);
          }}
          title="How to Play (Tutorial)"
          className="flex flex-col items-center bg-transparent p-0.5 transition hover:scale-110 active:scale-95"
        >
          <img
            src="/assets/chemquest/question.png"
            alt="Tutorial"
            className="h-9 w-9 object-contain drop-shadow-[0_2px_4px_rgba(0,0,0,0.85)]"
            style={{ imageRendering: 'pixelated' }}
          />
        </button>

        <button
          type="button"
          onClick={() => {
            playSfx('button', 0.35);
            setInGameSettingsOpen(true);
          }}
          title="Settings (Esc)"
          className="bg-transparent p-0.5 transition hover:scale-110 active:scale-95"
        >
          <img
            src="/assets/chemquest/settingsicon.webp"
            alt="Settings"
            className="h-9 w-9 object-contain drop-shadow-[0_2px_4px_rgba(0,0,0,0.85)]"
            style={{ imageRendering: 'pixelated' }}
          />
        </button>

        {mapId === 'hometown' && (
          <button
            type="button"
            onClick={() => {
              playSfx('button', 0.35);
              setMapOpen((prev) => !prev);
            }}
            title="Hometown Map (M)"
            className="flex flex-col items-center bg-transparent transition hover:scale-105 active:scale-95"
          >
            <img
              src="/assets/chemquest/world/mapicon.png"
              alt="Map"
              className="h-9 w-9 object-contain drop-shadow-[0_2px_4px_rgba(0,0,0,0.85)]"
              style={{ imageRendering: 'pixelated' }}
            />
            <span
              className="-mt-0.5 text-sm leading-none tracking-wide text-white"
              style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
            >
              MAP
            </span>
          </button>
        )}
      </div>

      {/* DialogueBox */}
      {dialogueLines && (
        <div
          onClick={advanceDialogue}
          className="absolute inset-x-0 bottom-0 z-30 flex h-[155px] cursor-pointer flex-col justify-start bg-black/45 px-6 pt-3.5 pb-4"
          style={{ fontFamily: '"ChemLilita", sans-serif' }}
        >
          <div className="flex items-start justify-between">
            <div className="text-[26px] leading-none text-white" style={TEXT_OUTLINE}>
              Wiz
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                skipDialogue();
              }}
              className="rounded bg-zinc-800/85 px-4 py-1 text-sm text-white transition hover:bg-zinc-700"
              style={{ fontFamily: '"ChemRoboto", sans-serif', ...TEXT_OUTLINE }}
            >
              Skip
            </button>
          </div>

          <p
            className="mt-2.5 max-w-4xl text-xl leading-snug text-white sm:text-[22px]"
            style={TEXT_OUTLINE}
          >
            {dialogueShown}
          </p>
        </div>
      )}

      {/* FeedbackPanel */}
      {feedbackLines && !dialogueLines && (
        <div
          onClick={advanceFeedback}
          className="absolute inset-x-0 bottom-0 z-30 flex h-[150px] cursor-pointer flex-col justify-center bg-black/45 px-7 py-4"
          style={{ fontFamily: '"ChemLilita", sans-serif' }}
        >
          <p
            className="max-w-4xl text-xl leading-snug text-white sm:text-[22px]"
            style={TEXT_OUTLINE}
          >
            {feedbackShown}
          </p>
        </div>
      )}

      {/* Shelves of Knowledge (Exact building_one.tscn MapPanel & map_panel.gd lock progression!) */}
      {bookshelfOpen && (() => {
        const book2Unlocked =
          completedQuests.has('after_book1') ||
          questId === 'finish_book2' ||
          questId === 'after_book2' ||
          questId === 'finish_book3' ||
          questId === 'after_book3' ||
          questId === 'demo_done';
        const book3Unlocked =
          completedQuests.has('after_book2') ||
          questId === 'finish_book3' ||
          questId === 'after_book3' ||
          questId === 'demo_done';

        return (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/55 p-4">
            <div className="relative aspect-[822/464] w-full max-w-[660px] overflow-hidden shadow-2xl">
              <img
                src="/assets/chemquest/shelf.webp"
                alt="Shelves of Knowledge"
                className="pointer-events-none absolute inset-0 h-full w-full object-fill"
                style={{ imageRendering: 'pixelated' }}
              />

              <button
                type="button"
                onClick={() => {
                  playSfx('button', 0.35);
                  setBookshelfOpen(false);
                }}
                className="absolute top-2.5 right-3 z-20 rounded border border-white/25 bg-zinc-900/85 px-4 py-1 text-sm text-white transition hover:bg-zinc-800"
                style={{ fontFamily: '"ChemRoboto", sans-serif' }}
              >
                BACK
              </button>

              <div className="relative z-10 flex h-full w-full items-center justify-around px-6 pt-10 pb-6">
                {/* Book 1: Elements (Always unlocked when shelf opens) */}
                <button
                  type="button"
                  onClick={() => handleStartBookLesson('book1')}
                  className="group relative flex flex-col items-center transition-transform hover:scale-105 active:scale-95"
                >
                  <img
                    src="/assets/chemquest/book1.webp"
                    alt="Book I: Elements"
                    className="h-36 w-auto object-contain drop-shadow-xl sm:h-44"
                    style={{ imageRendering: 'pixelated' }}
                  />
                  <span
                    className="-mt-2 text-xl text-white sm:text-2xl"
                    style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
                  >
                    Elements
                  </span>
                </button>

                {/* Book 2: Compounds (Locked until after_book1 is completed, exact map_panel.gd) */}
                <button
                  type="button"
                  onClick={() => {
                    if (book2Unlocked) {
                      handleStartBookLesson('book2');
                    } else {
                      playSfx('wrong', 0.35);
                      showNotice('Finish Book I (Elements) and report back to Uncle Wiz first!');
                    }
                  }}
                  className={`group relative flex flex-col items-center transition-transform ${
                    book2Unlocked ? 'hover:scale-105 active:scale-95' : 'cursor-not-allowed'
                  }`}
                >
                  <div className="relative">
                    <img
                      src="/assets/chemquest/book2.webp"
                      alt="Book II: Compounds"
                      className={`h-36 w-auto object-contain drop-shadow-xl sm:h-44 ${
                        book2Unlocked ? '' : 'opacity-45'
                      }`}
                      style={{ imageRendering: 'pixelated' }}
                    />
                    {!book2Unlocked && (
                      <div className="absolute inset-x-2 top-1/2 flex h-9 -translate-y-1/2 items-center justify-center bg-black/75">
                        <span
                          className="text-sm tracking-wider text-white"
                          style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
                        >
                          LOCKED
                        </span>
                      </div>
                    )}
                  </div>
                  <span
                    className={`-mt-2 text-xl text-white sm:text-2xl ${
                      book2Unlocked ? '' : 'opacity-45'
                    }`}
                    style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
                  >
                    Compounds
                  </span>
                </button>

                {/* Book 3: Mixtures (Locked until after_book2 is completed, exact map_panel.gd) */}
                <button
                  type="button"
                  onClick={() => {
                    if (book3Unlocked) {
                      handleStartBookLesson('book3');
                    } else {
                      playSfx('wrong', 0.35);
                      showNotice('Finish Book II (Compounds) and report back to Uncle Wiz first!');
                    }
                  }}
                  className={`group relative flex flex-col items-center transition-transform ${
                    book3Unlocked ? 'hover:scale-105 active:scale-95' : 'cursor-not-allowed'
                  }`}
                >
                  <div className="relative">
                    <img
                      src="/assets/chemquest/book3.webp"
                      alt="Book III: Mixtures"
                      className={`h-36 w-auto object-contain drop-shadow-xl sm:h-44 ${
                        book3Unlocked ? '' : 'opacity-45'
                      }`}
                      style={{ imageRendering: 'pixelated' }}
                    />
                    {!book3Unlocked && (
                      <div className="absolute inset-x-2 top-1/2 flex h-9 -translate-y-1/2 items-center justify-center bg-black/75">
                        <span
                          className="text-sm tracking-wider text-white"
                          style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
                        >
                          LOCKED
                        </span>
                      </div>
                    )}
                  </div>
                  <span
                    className={`-mt-2 text-xl text-white sm:text-2xl ${
                      book3Unlocked ? '' : 'opacity-45'
                    }`}
                    style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
                  >
                    Mixtures
                  </span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Hometown Overview MapPanel */}
      {mapOpen && mapId === 'hometown' && (
        <div
          onClick={() => {
            playSfx('button', 0.3);
            setMapOpen(false);
          }}
          className="absolute inset-0 z-30 flex cursor-pointer items-center justify-center bg-black/30 p-4"
        >
          <div
            className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 animate-pulse text-2xl tracking-wider text-white"
            style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
          >
            CLOSE
          </div>

          <div className="relative aspect-square h-[min(78vh,470px)] w-[min(78vh,470px)] overflow-hidden shadow-2xl">
            <img
              src="/assets/chemquest/world/map.webp"
              alt="Hometown Overview Map"
              className="h-full w-full object-contain"
              style={{ imageRendering: 'pixelated' }}
            />

            {questId !== 'demo_done' && (
              <div
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 animate-bounce text-3xl font-bold text-[#00f6ff]"
                style={{
                  left: '17%',
                  top: '75%',
                  fontFamily: '"ChemLilita", sans-serif',
                  ...TEXT_OUTLINE,
                }}
              >
                ?
              </div>
            )}

            <div
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
              style={{
                left: `${6.5 + Math.max(0, Math.min(1, (playerPos.x + 2800) / 5600)) * 87}%`,
                top: `${6.5 + Math.max(0, Math.min(1, (playerPos.y + 2800) / 5600)) * 87}%`,
              }}
            >
              <span className="absolute -inset-2 animate-ping rounded-full bg-white/70" />
              <span className="relative block h-3 w-3 rounded-full border-2 border-black bg-white shadow-[0_0_8px_#ffffff]" />
            </div>
          </div>
        </div>
      )}

      {/* In-Game Settings Modal */}
      {inGameSettingsOpen && (
        <div
          onClick={() => setInGameSettingsOpen(false)}
          className="absolute inset-0 z-40 flex items-center justify-center bg-black/65 p-4"
          style={{ fontFamily: '"ChemRoboto", sans-serif' }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[92%] w-full max-w-[530px] flex-col justify-between overflow-y-auto rounded-2xl border border-[#404040]/80 bg-[#141414]/96 px-6 py-5 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2
                className="text-2xl tracking-wide text-white"
                style={{ fontFamily: '"ChemLilita", sans-serif' }}
              >
                SETTINGS
              </h2>
              <button
                type="button"
                onClick={() => {
                  playSfx('button', 0.35);
                  setInGameSettingsOpen(false);
                }}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-lg text-zinc-300 transition hover:bg-white/10 hover:text-white"
                style={{ fontFamily: '"ChemLilita", sans-serif' }}
              >
                ✕
              </button>
            </div>

            <div className="my-2.5 h-[1px] w-full bg-white/15" />

            {/* Mobile controls selector hidden on desktop */}
            {false && renderControlsSelector()}

            {/* SOUND VOLUME Section */}
            <div className="mt-3 rounded-xl border border-white/15 bg-white/5 px-4 py-2.5">
              <div className="mb-1.5 flex items-center justify-between">
                <span
                  className="text-sm tracking-wide text-zinc-200"
                  style={{ fontFamily: '"ChemLilita", sans-serif' }}
                >
                  SOUND VOLUME
                </span>
                <span className="text-xs text-zinc-300 tabular-nums">{soundVolume}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={soundVolume}
                onChange={(e) => setSoundVolume(Number(e.target.value))}
                className="h-2 w-full cursor-pointer accent-white"
              />
            </div>

            {/* VIEW DISTANCE Section */}
            <div className="mt-3 rounded-xl border border-white/15 bg-white/5 px-4 py-2.5">
              <div className="mb-1.5 flex items-center justify-between">
                <span
                  className="text-sm tracking-wide text-zinc-200"
                  style={{ fontFamily: '"ChemLilita", sans-serif' }}
                >
                  VIEW DISTANCE
                </span>
                <span className="text-xs text-zinc-300 tabular-nums">{viewDistance}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={viewDistance}
                onChange={(e) => setViewDistance(Number(e.target.value))}
                className="h-2 w-full cursor-pointer accent-white"
              />
              <div className="mt-1 text-center text-[11px] text-zinc-400">
                Narrow  ◄─────────────────►  Wide
              </div>
            </div>

            {/* Bottom Action Buttons Row: TUTORIAL | REVIEW | MAIN MENU | RESUME */}
            <div className="mt-4 grid grid-cols-4 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  playSfx('button', 0.35);
                  setInGameSettingsOpen(false);
                  setTutorialPage(0);
                  setTutorialOpen(true);
                }}
                className="h-10 rounded-xl border border-white/20 bg-[#2e2e2e] text-sm tracking-wide text-amber-200 transition hover:bg-[#3d3d3d]"
                style={{ fontFamily: '"ChemLilita", sans-serif' }}
              >
                TUTORIAL
              </button>

              <button
                type="button"
                onClick={() => {
                  playSfx('button', 0.35);
                  setInGameSettingsOpen(false);
                  setScreen('REVIEW');
                }}
                className="h-10 rounded-xl border border-white/20 bg-[#2e2e2e] text-sm tracking-wide text-zinc-100 transition hover:bg-[#3d3d3d]"
                style={{ fontFamily: '"ChemLilita", sans-serif' }}
              >
                REVIEW
              </button>

              <button
                type="button"
                onClick={() => {
                  playSfx('button', 0.4);
                  setInGameSettingsOpen(false);
                  setMapOpen(false);
                  setScreen('MAIN_MENU');
                }}
                className="h-10 rounded-xl border border-[#b34747]/70 bg-[#591f1f]/90 text-sm tracking-wide text-[#ffdede] transition hover:bg-[#732626]"
                style={{ fontFamily: '"ChemLilita", sans-serif' }}
              >
                MAIN MENU
              </button>

              <button
                type="button"
                onClick={() => {
                  playSfx('button', 0.35);
                  setInGameSettingsOpen(false);
                }}
                className="h-10 rounded-xl bg-[#e0e0e0] text-sm tracking-wide text-[#141414] transition hover:bg-white"
                style={{ fontFamily: '"ChemLilita", sans-serif' }}
              >
                RESUME
              </button>
            </div>
          </div>
        </div>
      )}

      {tutorialOpen && renderTutorialModal()}

      {menuNotice && (
        <div
          className="pointer-events-none absolute bottom-5 left-1/2 z-50 -translate-x-1/2 rounded border border-white/15 bg-black/85 px-4 py-1.5 text-xs tracking-wide text-amber-200 shadow-xl"
          style={{ fontFamily: '"ChemRoboto", sans-serif' }}
        >
          {menuNotice}
        </div>
      )}

      <div
        className={`pointer-events-none absolute inset-0 z-50 bg-black transition-opacity duration-200 ${
          worldFade ? 'opacity-100' : 'opacity-0'
        }`}
      />
    </div>
  );
}
