import { useCallback, useEffect, useRef, useState } from 'react';
import { speakerSpatialAudio } from '../../scene/speakerSpatialAudio';
import {
  CHEMQUEST_SFX,
  ensureChemQuestFonts,
  PROLOGUE_SENTENCES,
  QUESTS,
  WIZ_DIALOGUES,
  type QuestId,
} from './chemquest/data';
import { WorldCanvas, type ControlScheme, type WorldMapId } from './chemquest/WorldCanvas';
import { PuzzleOneView } from './chemquest/PuzzleOneView';

type ScreenState =
  | 'LOADING'
  | 'MAIN_MENU'
  | 'SETTINGS'
  | 'PROLOGUE'
  | 'WORLD'
  | 'PUZZLE_ONE'
  | 'DEMO_COMPLETE';

const PRELOAD_IMAGES = [
  '/assets/chemquest/icon.png',
  '/assets/chemquest/mainbgx.png',
  '/assets/chemquest/linedesign.png',
  '/assets/chemquest/shadow1.png',
  '/assets/chemquest/shadow2.png',
  '/assets/chemquest/chapter1.png',
  '/assets/chemquest/chapter2.png',
  '/assets/chemquest/chapter3.png',
  '/assets/chemquest/mask-bar.png',
  '/assets/chemquest/settingsicon.png',
  '/assets/chemquest/world/land.png',
  '/assets/chemquest/world/building1.png',
  '/assets/chemquest/world/mapicon.png',
  '/assets/chemquest/world/map.png',
  '/assets/chemquest/world/up.png',
  '/assets/chemquest/world/down.png',
  '/assets/chemquest/world/left.png',
  '/assets/chemquest/world/right.png',
  '/assets/chemquest/world/interact.png',
  '/assets/chemquest/shelf.png',
  '/assets/chemquest/book1.png',
  '/assets/chemquest/book2.png',
  '/assets/chemquest/book3.png',
  '/assets/chemquest/dropzone.png',
];

// Post-Book-1 player self-thought lines from building_one.gd (lines 34-37)
const POST_BOOK1_FEEDBACK_LINES = [
  'I finally finished the first book on elements!',
  'I can almost hear Uncle Wiz smiling already.',
];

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
  const [loadProgress, setLoadProgress] = useState(0);
  const [loadFadeOut, setLoadFadeOut] = useState(false);

  const [mapId, setMapId] = useState<WorldMapId>('hometown');
  const [spawnName, setSpawnName] = useState<string>('default');
  const [questId, setQuestId] = useState<QuestId>('find_wiz');
  const [hasStartedSession, setHasStartedSession] = useState(false);

  // Settings state (matches SettingsManager & in_game_settings.gd)
  const [controlScheme, setControlScheme] = useState<ControlScheme>('arrows');
  const [soundVolume, setSoundVolume] = useState<number>(80); // 0..100
  const [viewDistance, setViewDistance] = useState<number>(50); // 0..100 (50% -> ~0.58 camera zoom)
  const [inGameSettingsOpen, setInGameSettingsOpen] = useState(false);
  const [aboutModalOpen, setAboutModalOpen] = useState(false);

  const [selectedChapter, setSelectedChapter] = useState<1 | 2 | 3>(1);
  const [menuNotice, setMenuNotice] = useState<string | null>(null);

  // Prologue typewriter state
  const [prologueIdx, setPrologueIdx] = useState(0);
  const [prologueShown, setPrologueShown] = useState('');

  // NPC Dialogue state (with typewriter animation matching dialogue_box.gd)
  const [dialogueLines, setDialogueLines] = useState<string[] | null>(null);
  const [dialogueIdx, setDialogueIdx] = useState(0);
  const [dialogueShown, setDialogueShown] = useState('');
  const [dialogueAfter, setDialogueAfter] = useState<(() => void) | null>(null);

  // Player FeedbackPanel state (building_one.tscn FeedbackPanel after finishing Book I)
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

  // Convert viewDistance (0..100) to Godot Camera2D zoom (Narrow 0.90 .. Wide 0.40, 50% -> 0.58)
  const cameraZoom = Number((0.88 - (viewDistance / 100) * 0.48).toFixed(3));

  const showNotice = useCallback((msg: string) => {
    setMenuNotice(msg);
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setMenuNotice(null), 2200);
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

  // Boot / Loading animation preloading official ChemQuest assets & fonts (mirrors intro.tscn)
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

  // Typewriter effect + 2.0s auto-advance for Elementara prologue (exact visual_one.gd)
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

  // Typewriter effect for Uncle Wiz DialogueBox (exact dialogue_box.gd typing_speed = 0.03s)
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

  // Typewriter effect for Player FeedbackPanel (exact feedback_panel.gd typing_speed = 0.03s)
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

  const handleInteractWiz = () => {
    if (questId === 'find_wiz') {
      openDialogue(WIZ_DIALOGUES.wiz_intro, () => {
        setQuestId('read_books');
      });
    } else if (questId === 'after_book1') {
      openDialogue(WIZ_DIALOGUES.wiz_return_after_book1, () => {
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
      setQuestId('finish_book1');
    }
    setBookshelfOpen(true);
  };

  const handleStartBookOne = () => {
    playSfx('button');
    setBookshelfOpen(false);
    setScreen('PUZZLE_ONE');
  };

  const handlePassPuzzleOne = (finalScore: number) => {
    setBestScore((prev) => (prev === null ? finalScore : Math.max(prev, finalScore)));
    setQuestId('after_book1');
    setMapId('building_one');
    setSpawnName('map_spawn');
    setScreen('WORLD');
    // Trigger exact building_one.gd FeedbackPanel lines after passing Book I!
    setFeedbackLines(POST_BOOK1_FEEDBACK_LINES);
    setFeedbackIdx(0);
    setFeedbackShown('');
  };

  const activeQuest = QUESTS[questId];

  // Shared Controls Selection Cards (used in both Main Menu settings.tscn & In-Game in_game_settings.tscn)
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
        <div className="relative my-1 h-16 w-20">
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
        <div className="my-1 flex h-16 w-16 items-center justify-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full border-2 border-white/40 bg-white/10">
            <div className="h-6 w-6 rounded-full bg-white/75 shadow" />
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

  // ─────────────────────────────────────────────
  // 0. AUTHENTIC CHEMQUEST LOADING / INTRO SPLASH (intro.tscn)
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
              src="/assets/chemquest/icon.png"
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
  // 1. MAIN MENU (Exact 1:1 Godot games/main.tscn layout + DEMO text)
  //    Note: MusicButton has visible = false in main.tscn & main.gd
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
        {/* Exact main.tscn Background Layer Stack */}
        <img
          src="/assets/chemquest/mainbgx.png"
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
          src="/assets/chemquest/shadow1.png"
          alt=""
          className="pointer-events-none absolute inset-0 h-full w-full object-cover"
        />
        <img
          src="/assets/chemquest/shadow2.png"
          alt=""
          className="pointer-events-none absolute inset-0 h-full w-full object-cover"
        />

        {/* TOP-LEFT: Exact "ChemQuest" (ChemElectrone) + two Mask group bars + DEMO text */}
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

        {/* MID-LEFT: Exact "title" ColorRect (rgba(0,0,0,0.35)) with TitleLabel ("Hometown") + blinking "PLAYING" */}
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

        {/* DEAD CENTER: Exact ScrollContainer vertical chapter cards with #545454 gray frame */}
        <div className="absolute inset-y-0 left-1/2 z-10 flex w-[230px] -translate-x-1/2 flex-col items-center overflow-y-auto py-16 [scrollbar-width:none] sm:w-[270px] [&::-webkit-scrollbar]:hidden">
          <div className="flex flex-col items-center gap-8">
            {/* Chapter 1 Card (Active, Bright, Clickable) */}
            <button
              type="button"
              onMouseEnter={() => setSelectedChapter(1)}
              onClick={startNewQuest}
              className="group relative h-[215px] w-[215px] shrink-0 bg-[#545454] p-[4px] shadow-2xl transition-transform hover:scale-[1.02] sm:h-[255px] sm:w-[255px]"
            >
              <img
                src="/assets/chemquest/chapter1.png"
                alt="Chapter 1: Hometown"
                className="h-full w-full object-cover"
                style={{ imageRendering: 'pixelated' }}
              />
            </button>

            {/* Chapter 2 Card (Dimmed modulate 0.39, peeking below) */}
            <button
              type="button"
              onMouseEnter={() => setSelectedChapter(2)}
              onClick={() => {
                playSfx('button', 0.3);
                showNotice('Demo includes Chapter 1 up to Puzzle 1.');
              }}
              className="relative h-[215px] w-[215px] shrink-0 bg-[#545454] p-[4px] shadow-2xl sm:h-[255px] sm:w-[255px]"
            >
              <img
                src="/assets/chemquest/chapter2.png"
                alt="Chapter 2: University"
                className="h-full w-full object-cover brightness-[0.39]"
                style={{ imageRendering: 'pixelated' }}
              />
            </button>

            {/* Chapter 3 Card (Dimmed modulate 0.39) */}
            <button
              type="button"
              onMouseEnter={() => setSelectedChapter(3)}
              onClick={() => {
                playSfx('button', 0.3);
                showNotice('Demo includes Chapter 1 up to Puzzle 1.');
              }}
              className="relative h-[215px] w-[215px] shrink-0 bg-[#545454] p-[4px] shadow-2xl sm:h-[255px] sm:w-[255px]"
            >
              <img
                src="/assets/chemquest/chapter3.png"
                alt="Chapter 3: Chem Lab"
                className="h-full w-full object-cover brightness-[0.39]"
                style={{ imageRendering: 'pixelated' }}
              />
            </button>
          </div>
        </div>

        {/* RIGHT SIDE: Exact main.tscn VBoxContainer — borderless StyleBoxEmpty right-aligned text */}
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
              playSfx('button', 0.3);
              showNotice('Glossary is available in the full ChemQuest build.');
            }}
            className="bg-transparent text-right text-3xl leading-none text-white/45 transition hover:text-white/70 sm:text-4xl"
            style={TEXT_OUTLINE}
          >
            Glossary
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

        {/* Subtle toast notice for locked items */}
        {menuNotice && (
          <div className="pointer-events-none absolute bottom-4 left-1/2 z-30 -translate-x-1/2 bg-black/80 px-4 py-1.5 text-xs tracking-wide text-amber-200">
            {menuNotice}
          </div>
        )}
      </div>
    );
  }

  // ─────────────────────────────────────────────
  // 1B. MAIN MENU SETTINGS SCREEN (Exact games/settings/settings.tscn)
  // ─────────────────────────────────────────────
  if (screen === 'SETTINGS') {
    return (
      <div
        className="relative flex h-full w-full flex-col overflow-hidden bg-black text-white select-none"
        style={{ fontFamily: '"ChemRoboto", sans-serif' }}
      >
        {/* Top Header: BackButton (left) + SETTINGS (ChemElectrone, center) */}
        <div className="relative flex items-center justify-center px-5 pt-4 pb-2">
          <button
            type="button"
            onClick={() => {
              playSfx('button', 0.35);
              setScreen('MAIN_MENU');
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

          <h1
            className="text-3xl tracking-wider text-white sm:text-4xl"
            style={{ fontFamily: '"ChemElectrone", "ChemLilita", sans-serif', ...TITLE_OUTLINE }}
          >
            SETTINGS
          </h1>
        </div>

        {/* Centered Settings Content List (exact settings.tscn VBoxContainer in desktop mode — touch controls hidden) */}
        <div className="mx-auto flex w-full max-w-[540px] flex-1 flex-col gap-3.5 overflow-y-auto px-5 py-3">
          {false && renderControlsSelector()}

          {/* SOUND VOLUME Panel */}
          <div className="rounded-xl border border-white/15 bg-white/5 px-4 py-3">
            <div className="mb-2 flex items-center justify-between">
              <span
                className="text-base tracking-wide text-white"
                style={{ fontFamily: '"ChemLilita", sans-serif' }}
              >
                SOUND VOLUME
              </span>
              <span className="text-sm text-zinc-300 tabular-nums">{soundVolume}%</span>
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

          {/* ACHIEVEMENTS Card */}
          <button
            type="button"
            onClick={() => {
              playSfx('button', 0.3);
              showNotice('Achievements unlock across Chapters 1–3 in the full ChemQuest build.');
            }}
            className="flex items-center justify-between rounded-xl border border-white/15 bg-white/5 px-4 py-3.5 text-left transition hover:border-white/35 hover:bg-white/10"
          >
            <span
              className="text-base tracking-wide text-white"
              style={{ fontFamily: '"ChemLilita", sans-serif' }}
            >
              ACHIEVEMENTS
            </span>
            <span
              className="text-base text-zinc-300 tabular-nums"
              style={{ fontFamily: '"ChemLilita", sans-serif' }}
            >
              {bestScore !== null ? '1 / 26' : '0 / 26'}
            </span>
          </button>

          {/* ABOUT Card */}
          <button
            type="button"
            onClick={() => {
              playSfx('button', 0.3);
              setAboutModalOpen((prev) => !prev);
            }}
            className="flex items-center justify-between rounded-xl border border-white/15 bg-white/5 px-4 py-3.5 text-left transition hover:border-white/35 hover:bg-white/10"
          >
            <span
              className="text-base tracking-wide text-white"
              style={{ fontFamily: '"ChemLilita", sans-serif' }}
            >
              ABOUT
            </span>
            <span
              className="text-lg text-zinc-400"
              style={{ fontFamily: '"ChemLilita", sans-serif' }}
            >
              &gt;
            </span>
          </button>

          {aboutModalOpen && (
            <div className="rounded-xl border border-white/15 bg-zinc-900/90 p-3.5 text-xs leading-relaxed text-zinc-300">
              <div className="font-bold text-white">ChemQuest — Elementara (Demo)</div>
              <p className="mt-1">
                An interactive chemistry adventure RPG set in Elementara. Explore Hometown, meet
                Uncle Wiz, and master Book I: The Nature of Elements.
              </p>
            </div>
          )}
        </div>

        {menuNotice && (
          <div className="pointer-events-none absolute bottom-4 left-1/2 z-30 -translate-x-1/2 rounded bg-zinc-900/95 px-4 py-1.5 text-xs tracking-wide text-amber-200">
            {menuNotice}
          </div>
        )}
      </div>
    );
  }

  // ─────────────────────────────────────────────
  // 2. PROLOGUE (Exact games/chapter_one/visual_one.tscn:
  //    Full-screen invisible Next button, top-right "SKIP", centered PrologueLabel)
  // ─────────────────────────────────────────────
  if (screen === 'PROLOGUE') {
    return (
      <div
        onClick={handleNextPrologue}
        className="relative flex h-full w-full cursor-pointer flex-col items-center justify-center bg-black px-8 text-center text-white select-none"
        style={{ fontFamily: '"ChemRoboto", sans-serif' }}
      >
        {/* Top-Right SKIP button (exact visual_one.tscn SkipButton: offset_left = -120, offset_top = 16) */}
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

        {/* Centered PrologueLabel (exact visual_one.tscn PrologueLabel) */}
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
  // 3. PUZZLE ONE (Exact lesson_one.tscn: Book I)
  // ─────────────────────────────────────────────
  if (screen === 'PUZZLE_ONE') {
    return (
      <PuzzleOneView
        muted={soundVolume <= 1}
        onToggleMute={() => setSoundVolume((v) => (v <= 1 ? 80 : 0))}
        onPassPuzzle={handlePassPuzzleOne}
        onExitToHouse={() => {
          setMapId('building_one');
          setSpawnName('map_spawn');
          setScreen('WORLD');
        }}
      />
    );
  }

  // ─────────────────────────────────────────────
  // 4. DEMO COMPLETE SCREEN (Styled with rect1.png + btn-green/btn-gray)
  // ─────────────────────────────────────────────
  if (screen === 'DEMO_COMPLETE') {
    return (
      <div
        className="relative flex h-full w-full items-center justify-center bg-[#0f172a] p-4 text-center text-white select-none"
        style={{ fontFamily: '"ChemLilita", sans-serif' }}
      >
        <div className="relative flex h-[340px] w-full max-w-[520px] flex-col items-center justify-between px-8 py-6">
          <img
            src="/assets/chemquest/rect1.png"
            alt=""
            className="pointer-events-none absolute inset-0 h-full w-full object-fill"
            style={{ imageRendering: 'pixelated' }}
          />
          <div className="relative z-10">
            <div className="text-xs tracking-widest text-amber-300 uppercase" style={TEXT_OUTLINE}>
              ChemQuest Demo Complete
            </div>
            <h2 className="mt-1 text-3xl text-white sm:text-4xl" style={TEXT_OUTLINE}>
              Book I Mastered!
            </h2>
          </div>

          <p
            className="relative z-10 max-w-sm text-sm leading-relaxed text-zinc-100"
            style={{ fontFamily: '"ChemRoboto", sans-serif', ...TEXT_OUTLINE }}
          >
            You met Uncle Wiz in Hometown, explored the Shelves of Knowledge, and passed Book I:
            The Nature of Elements{bestScore !== null ? ` (${bestScore}/15)` : ''}.
          </p>

          <div className="relative z-10 flex items-center justify-center gap-4">
            <button
              type="button"
              onClick={() => {
                playSfx('button');
                setScreen('PUZZLE_ONE');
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
                Replay Puzzle 1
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
  // 5. WORLD EXPLORATION (Exact hometown.tscn & building_one.tscn HUD)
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

      {/* QuestPanel (Exact hometown.tscn & building_one.tscn position: anchor_top = 0.5, offset_top = -208 -> upper-middle-left) */}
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

      {/* Top-Right HUD (Exact ResponsiveHudLayout.gd:
          - Hometown: ingamesettings gear on left + MapButton (mapicon.png + "MAP" label) on right
          - Old House (building_one): ONLY ingamesettings gear button!) */}
      <div className="absolute top-3.5 right-5 z-10 flex items-start gap-4">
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
            src="/assets/chemquest/settingsicon.png"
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

      {/* Exact building_one.tscn DialogueBox (Full-width bottom bg-black/45 panel, "Wiz" header, typewriter text, top-right "Skip" button, no footer counter) */}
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

      {/* Exact building_one.tscn FeedbackPanel (Player self-thoughts after completing Book I) */}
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

      {/* Exact building_one.tscn MapPanel (Wooden shelf.png + 3 pixel-art books: Elements, Compounds LOCKED, Mixtures LOCKED) */}
      {bookshelfOpen && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/55 p-4">
          <div className="relative aspect-[822/464] w-full max-w-[660px] overflow-hidden shadow-2xl">
            <img
              src="/assets/chemquest/shelf.png"
              alt="Shelves of Knowledge"
              className="pointer-events-none absolute inset-0 h-full w-full object-fill"
              style={{ imageRendering: 'pixelated' }}
            />

            {/* Top-Right BACK button (exact MapPanel/Back) */}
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

            {/* 3 Side-by-Side Pixel-Art Books */}
            <div className="relative z-10 flex h-full w-full items-center justify-around px-6 pt-10 pb-6">
              {/* Book 1: Elements (Playable!) */}
              <button
                type="button"
                onClick={handleStartBookOne}
                className="group relative flex flex-col items-center transition-transform hover:scale-105 active:scale-95"
              >
                <img
                  src="/assets/chemquest/book1.png"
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

              {/* Book 2: Compounds (LOCKED in Demo) */}
              <div className="relative flex flex-col items-center">
                <img
                  src="/assets/chemquest/book2.png"
                  alt="Book II: Compounds"
                  className="h-36 w-auto object-contain opacity-90 drop-shadow-xl sm:h-44"
                  style={{ imageRendering: 'pixelated' }}
                />
                <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 bg-black/65 py-1 text-center">
                  <span
                    className="text-lg tracking-wider text-white sm:text-xl"
                    style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
                  >
                    LOCKED
                  </span>
                </div>
                <span
                  className="-mt-2 text-xl text-white/80 sm:text-2xl"
                  style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
                >
                  Compounds
                </span>
              </div>

              {/* Book 3: Mixtures (LOCKED in Demo) */}
              <div className="relative flex flex-col items-center">
                <img
                  src="/assets/chemquest/book3.png"
                  alt="Book III: Mixtures"
                  className="h-36 w-auto object-contain opacity-90 drop-shadow-xl sm:h-44"
                  style={{ imageRendering: 'pixelated' }}
                />
                <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 bg-black/65 py-1 text-center">
                  <span
                    className="text-lg tracking-wider text-white sm:text-xl"
                    style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
                  >
                    LOCKED
                  </span>
                </div>
                <span
                  className="-mt-2 text-xl text-white/80 sm:text-2xl"
                  style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
                >
                  Mixtures
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Official Hometown Overview MapPanel (Exact hometown.tscn & map_panel.gd:
          - Full-screen bg-black/30 overlay, click anywhere to close
          - Pulsing "CLOSE" label centered at top (map_button.gd)
          - Centered map.png frame with pulsing cyan "?" QuestIndicator over Uncle Wiz's Old House) */}
      {mapOpen && mapId === 'hometown' && (
        <div
          onClick={() => {
            playSfx('button', 0.3);
            setMapOpen(false);
          }}
          className="absolute inset-0 z-30 flex cursor-pointer items-center justify-center bg-black/30 p-4"
        >
          {/* Top-Center pulsing "CLOSE" label (exact hometown.tscn MapPanel/Label) */}
          <div
            className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 animate-pulse text-2xl tracking-wider text-white"
            style={{ fontFamily: '"ChemLilita", sans-serif', ...TEXT_OUTLINE }}
          >
            CLOSE
          </div>

          <div className="relative aspect-square h-[min(78vh,470px)] w-[min(78vh,470px)] overflow-hidden shadow-2xl">
            <img
              src="/assets/chemquest/world/map.png"
              alt="Hometown Overview Map"
              className="h-full w-full object-contain"
              style={{ imageRendering: 'pixelated' }}
            />

            {/* Exact hometown.tscn MapPanel/Frame/QuestIndicator:
                Cyan "?" pulsing over Uncle Wiz's Old House (bottom-left of map: offset (-205, 150) on 617x597 frame) */}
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

            {/* Live pulsing player location marker */}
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

      {/* Exact In-Game Settings Modal (games/chapter_one/hometown/in_game_settings.tscn & in_game_settings.gd) */}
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
            {/* Header: SETTINGS + ✕ CloseButton */}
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

            {/* Touch controls selector hidden in desktop mode */}

            {/* SOUND VOLUME Section */}
            <div className="mt-3.5 rounded-xl border border-white/15 bg-white/5 px-4 py-2.5">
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

            {/* VIEW DISTANCE (Camera FOV Zoom) Section */}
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

            {/* Bottom Action Buttons Row: REVIEW | MAIN MENU | RESUME */}
            <div className="mt-4 grid grid-cols-3 gap-3">
              <button
                type="button"
                onClick={() => {
                  playSfx('button', 0.35);
                  showNotice(
                    bestScore !== null
                      ? `Book I: The Nature of Elements — Best Score: ${bestScore}/15`
                      : 'Complete Book I on the Shelves of Knowledge to unlock Lesson Review.',
                  );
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

      {/* World toast notice (e.g. "Talk to Uncle Wiz first!", Blacksmith demo info) */}
      {menuNotice && (
        <div
          className="pointer-events-none absolute bottom-5 left-1/2 z-50 -translate-x-1/2 rounded border border-white/15 bg-black/85 px-4 py-1.5 text-xs tracking-wide text-amber-200 shadow-xl"
          style={{ fontFamily: '"ChemRoboto", sans-serif' }}
        >
          {menuNotice}
        </div>
      )}

      {/* Smooth black fade transition when entering/exiting Uncle Wiz's Old House */}
      <div
        className={`pointer-events-none absolute inset-0 z-50 bg-black transition-opacity duration-200 ${
          worldFade ? 'opacity-100' : 'opacity-0'
        }`}
      />
    </div>
  );
}
