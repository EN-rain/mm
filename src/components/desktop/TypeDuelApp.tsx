import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { speakerSpatialAudio } from '../../scene/speakerSpatialAudio';
import {
  ArenaCanvas,
  preloadTypeDuelAssets,
  type FighterAnimCommand,
  type FloatingTextEvent,
  type HitBurstEvent,
} from './typeduel/ArenaCanvas';
import {
  ANIM_SHEETS,
  BOT_PERSONALITIES,
  CHARACTER_LIST,
  CHARACTERS,
  createBotOpponent,
  resolveCombatRound,
  selectBotSkill,
  SENTENCES,
  SFX_PATHS,
  SKILL_LIST,
  SKILLS,
  type AnimName,
  type BotConfig,
  type CharacterId,
  type CombatState,
  type FinishMode,
  type SkillId,
} from './typeduel/data';

type MatchPhase = 'SKILL_SELECT' | 'TYPING' | 'RESOLVING' | 'GAME_OVER';

const SKILL_SELECT_SECONDS = 6;
const ROUND_LIMIT_SECONDS = 60;
const SNAP_LIMIT_SECONDS = 10;

let fontLoaded = false;
function ensurePixelFonts() {
  if (fontLoaded || typeof FontFace === 'undefined') return;
  fontLoaded = true;
  const f1 = new FontFace('PixelOperatorHB', 'url(/assets/typeduel/PixelOperatorHB.ttf)');
  const f2 = new FontFace('PixelOperatorBold', 'url(/assets/typeduel/PixelOperator-Bold.ttf)');
  void f1.load().then((face) => document.fonts.add(face)).catch(() => {});
  void f2.load().then((face) => document.fonts.add(face)).catch(() => {});
}

function makeInitialCombat(playerChar: CharacterId, botChar: CharacterId): CombatState {
  return {
    playerChar,
    botChar,
    playerHp: CHARACTERS[playerChar].hp,
    playerMaxHp: CHARACTERS[playerChar].hp,
    botHp: CHARACTERS[botChar].hp,
    botMaxHp: CHARACTERS[botChar].hp,
    playerMana: 2,
    botMana: 2,
    playerStreak: 0,
    botStreak: 0,
    playerLioraHealTotal: 0,
    botLioraHealTotal: 0,
  };
}

export function TypeDuelApp() {
  const [playerChar, setPlayerChar] = useState<CharacterId>('Riven');
  const [equippedSkills, setEquippedSkills] = useState<[SkillId, SkillId]>(['quickslash', 'whiplash']);
  const [bot, setBot] = useState<BotConfig>(() => createBotOpponent('Riven'));
  const [combat, setCombat] = useState<CombatState>(() => makeInitialCombat('Riven', bot.character));

  const [phase, setPhase] = useState<MatchPhase>('SKILL_SELECT');
  const [roundNum, setRoundNum] = useState(1);
  const [skillTimer, setSkillTimer] = useState(SKILL_SELECT_SECONDS);
  const [roundTimer, setRoundTimer] = useState(ROUND_LIMIT_SECONDS);
  const [snapTimer, setSnapTimer] = useState<number | null>(null);
  const [chosenSkill, setChosenSkill] = useState<SkillId | ''>('');
  const [botChosenSkill, setBotChosenSkill] = useState<SkillId | ''>('');

  // Typing state
  const [sentence, setSentence] = useState('');
  const [typedStatuses, setTypedStatuses] = useState<boolean[]>([]);
  const [typos, setTypos] = useState(0);
  const [playerWpm, setPlayerWpm] = useState(0);
  const [playerFinished, setPlayerFinished] = useState(false);

  // Bot live typing state
  const [botProgress, setBotProgress] = useState(0);
  const [botWpm, setBotWpm] = useState(0);
  const [botFinished, setBotFinished] = useState(false);

  // UI & audio
  const [muted, setMuted] = useState(false);
  const [bannerText, setBannerText] = useState('Choose a skill for Round 1');
  const [winner, setWinner] = useState<'player' | 'bot' | null>(null);
  const [showLoadout, setShowLoadout] = useState(false);
  const [draftChar, setDraftChar] = useState<CharacterId>('Riven');
  const [draftSkills, setDraftSkills] = useState<SkillId[]>(['quickslash', 'whiplash']);

  // Match telemetry for end screen
  const [peakWpm, setPeakWpm] = useState(0);
  const [totalCharsTyped, setTotalCharsTyped] = useState(0);
  const [totalTyposMatch, setTotalTyposMatch] = useState(0);

  // Canvas animation commands & FX
  const cmdCounterRef = useRef(1);
  const nextId = () => {
    cmdCounterRef.current += 1;
    return cmdCounterRef.current;
  };
  const [playerAnim, setPlayerAnim] = useState<FighterAnimCommand>({ id: 0, anim: 'idle' });
  const [botAnim, setBotAnim] = useState<FighterAnimCommand>({ id: 0, anim: 'idle' });
  const [floatingEvents, setFloatingEvents] = useState<FloatingTextEvent[]>([]);
  const [hitBursts, setHitBursts] = useState<HitBurstEvent[]>([]);

  // Boot loading screen state (so the game animates in cleanly instead of popping)
  const [isBooting, setIsBooting] = useState(true);
  const [bootProgress, setBootProgress] = useState(0);
  const [bootFadeOut, setBootFadeOut] = useState(false);

  // Mutable refs for accurate 60fps simulation & timer closures
  const combatRef = useRef(combat);
  combatRef.current = combat;
  const botRef = useRef(bot);
  botRef.current = bot;
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const showLoadoutRef = useRef(showLoadout);
  showLoadoutRef.current = showLoadout;
  const isBootingRef = useRef(isBooting);
  isBootingRef.current = isBooting;

  const typingStartMsRef = useRef(0);
  const playerFinishMsRef = useRef<number | null>(null);
  const botFinishMsRef = useRef<number | null>(null);
  const playerFinalWpmRef = useRef(0);
  const botFinalWpmRef = useRef(0);
  const playerWordAccCountRef = useRef(0);
  const botWordStepsGrantedRef = useRef(0);
  const playerManaBeforeSpendRef = useRef(2);
  const botManaBeforeSpendRef = useRef(2);
  const chosenSkillRef = useRef<SkillId | ''>('');
  const botChosenSkillRef = useRef<SkillId | ''>('');
  const sentenceRef = useRef('');
  const typedStatusesRef = useRef<boolean[]>([]);
  const typosRef = useRef(0);
  const botTyposRef = useRef(0);
  const botTargetSecRef = useRef(10);
  const resolvingRef = useRef(false);
  const timeoutsRef = useRef<number[]>([]);
  const usedSentenceIdxRef = useRef<Set<number>>(new Set());

  const scheduleTimeout = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timeoutsRef.current = timeoutsRef.current.filter((t) => t !== id);
      fn();
    }, ms);
    timeoutsRef.current.push(id);
    return id;
  }, []);

  const clearAllTimeouts = useCallback(() => {
    for (const id of timeoutsRef.current) {
      window.clearTimeout(id);
    }
    timeoutsRef.current = [];
  }, []);

  const playSfx = useCallback((key: keyof typeof SFX_PATHS, volume = 0.55) => {
    if (mutedRef.current) return;
    speakerSpatialAudio.playFromSpeaker(SFX_PATHS[key], volume);
  }, []);

  const pushFloat = useCallback((side: 'player' | 'bot', text: string, color: string) => {
    setFloatingEvents((prev) => [...prev.slice(-10), { id: nextId(), side, text, color }]);
  }, []);

  const pushHitBurst = useCallback((side: 'player' | 'bot') => {
    setHitBursts((prev) => [...prev.slice(-6), { id: nextId(), side }]);
  }, []);

  const pickSentence = useCallback(() => {
    if (usedSentenceIdxRef.current.size >= SENTENCES.length) {
      usedSentenceIdxRef.current.clear();
    }
    let idx = Math.floor(Math.random() * SENTENCES.length);
    while (usedSentenceIdxRef.current.has(idx)) {
      idx = (idx + 1) % SENTENCES.length;
    }
    usedSentenceIdxRef.current.add(idx);
    return SENTENCES[idx];
  }, []);

  // Preload assets & fonts with smooth pixel loading animation on mount
  useEffect(() => {
    ensurePixelFonts();
    preloadTypeDuelAssets();

    let cancelled = false;
    const coreSprites = [
      '/assets/typeduel/game-logo.png',
      '/assets/typeduel/colosseum-bg.png',
      ...SKILL_LIST.map((s) => SKILLS[s].icon),
      ...Object.values(ANIM_SHEETS).map((s) => s.src),
    ];

    let loaded = 0;
    const total = coreSprites.length;
    const imgPromises = coreSprites.map(
      (src) =>
        new Promise<void>((resolve) => {
          const img = new Image();
          img.onload = img.onerror = () => {
            loaded += 1;
            if (!cancelled) {
              setBootProgress((prev) => Math.max(prev, Math.round((loaded / total) * 85)));
            }
            resolve();
          };
          img.src = src;
        }),
    );

    const startMs = performance.now();
    const minDurationMs = 1500;
    const tickId = window.setInterval(() => {
      if (cancelled) return;
      const elapsed = performance.now() - startMs;
      const timePct = Math.min(96, Math.round((elapsed / minDurationMs) * 96));
      setBootProgress((prev) => Math.max(prev, timePct));
    }, 40);

    void Promise.all([
      Promise.all(imgPromises),
      new Promise<void>((r) => window.setTimeout(r, minDurationMs)),
    ]).then(() => {
      if (cancelled) return;
      window.clearInterval(tickId);
      setBootProgress(100);
      window.setTimeout(() => {
        if (cancelled) return;
        setBootFadeOut(true);
        window.setTimeout(() => {
          if (!cancelled) setIsBooting(false);
        }, 380);
      }, 220);
    });

    return () => {
      cancelled = true;
      window.clearInterval(tickId);
      clearAllTimeouts();
    };
  }, [clearAllTimeouts]);

  // Begin typing phase for the current round
  const beginTypingPhase = useCallback(() => {
    if (phaseRef.current !== 'SKILL_SELECT') return;

    // Bot picks skill right as typing begins
    const curCombat = combatRef.current;
    const curBot = botRef.current;
    botManaBeforeSpendRef.current = curCombat.botMana;
    const aiSkill = selectBotSkill(
      curBot,
      curCombat.botMana,
      curCombat.playerHp,
      curCombat.playerStreak,
      curCombat.botStreak,
    );

    if (aiSkill) {
      const cost = SKILLS[aiSkill].cost;
      const updated = { ...curCombat, botMana: Math.max(0, curCombat.botMana - cost) };
      combatRef.current = updated;
      setCombat(updated);
    }
    botChosenSkillRef.current = aiSkill;
    setBotChosenSkill(aiSkill);

    const nextSentence = pickSentence();
    sentenceRef.current = nextSentence;
    typedStatusesRef.current = [];
    typosRef.current = 0;
    botTyposRef.current = 0;
    playerWordAccCountRef.current = 0;
    botWordStepsGrantedRef.current = 0;
    playerFinishMsRef.current = null;
    botFinishMsRef.current = null;
    playerFinalWpmRef.current = 0;
    botFinalWpmRef.current = 0;
    resolvingRef.current = false;

    // Compute bot target completion time from BotManager.gd formula
    const words = nextSentence.length / 5;
    const variation = 1 + (Math.random() - 0.5) * 0.24;
    botTargetSecRef.current = Math.max(3.5, (words / curBot.wpm) * 60 * variation);

    typingStartMsRef.current = performance.now();

    setSentence(nextSentence);
    setTypedStatuses([]);
    setTypos(0);
    setPlayerWpm(0);
    setPlayerFinished(false);
    setBotProgress(0);
    setBotWpm(0);
    setBotFinished(false);
    setRoundTimer(ROUND_LIMIT_SECONDS);
    setSnapTimer(null);
    setBannerText('Type the sentence faster than your opponent!');
    setPhase('TYPING');
  }, [pickSentence]);

  const startSkillSelect = useCallback((nextRound: number) => {
    chosenSkillRef.current = '';
    botChosenSkillRef.current = '';
    playerManaBeforeSpendRef.current = combatRef.current.playerMana;
    botManaBeforeSpendRef.current = combatRef.current.botMana;
    setChosenSkill('');
    setBotChosenSkill('');
    setSkillTimer(SKILL_SELECT_SECONDS);
    setRoundNum(nextRound);
    setBannerText(`Round ${nextRound} — Pick a skill or press Space to skip`);
    setPlayerAnim({ id: nextId(), anim: 'idle' });
    setBotAnim({ id: nextId(), anim: 'idle' });
    setPhase('SKILL_SELECT');
  }, []);

  // Play sequenced attack animation on canvas, then return promise
  const playAttackSequence = useCallback(
    (
      attacker: 'player' | 'bot',
      skill: SkillId | '',
      dmg: number,
      targetDiesAfter: boolean,
    ): Promise<void> => {
      return new Promise((resolve) => {
        const animName: AnimName = skill || 'quickslash';
        const sheet = ANIM_SHEETS[animName];
        const durationMs = Math.round(sheet.frameCount * sheet.frameDuration * 1000) + 120;
        const defender = attacker === 'player' ? 'bot' : 'player';
        let hitApplied = false;

        playSfx('draw', 0.45);

        const triggerImpact = () => {
          playSfx(animName === 'whiplash' ? 'hit2' : 'hit1', 0.6);
          pushHitBurst(defender);

          if (!hitApplied) {
            hitApplied = true;
            if (dmg > 0) {
              pushFloat(defender, `-${dmg}`, '#f87171');
            } else {
              pushFloat(defender, 'BLOCKED', '#cbd5e1');
            }
          }

          const setDefAnim = defender === 'player' ? setPlayerAnim : setBotAnim;
          setDefAnim({
            id: nextId(),
            anim: 'hurt',
            onComplete: () => {
              if (targetDiesAfter) {
                const defChar =
                  defender === 'player' ? combatRef.current.playerChar : combatRef.current.botChar;
                playSfx(defChar === 'Zephon' ? 'deathMale' : 'deathFemale', 0.55);
                setDefAnim({ id: nextId(), anim: 'death' });
              } else {
                setDefAnim({ id: nextId(), anim: 'idle' });
              }
            },
          });
        };

        const setAtkAnim = attacker === 'player' ? setPlayerAnim : setBotAnim;
        setAtkAnim({
          id: nextId(),
          anim: animName,
          stepToTarget: sheet.stepToTarget,
          onHit: triggerImpact,
          onComplete: () => {
            setAtkAnim({ id: nextId(), anim: 'idle' });
          },
        });

        scheduleTimeout(resolve, Math.max(durationMs, 650));
      });
    },
    [playSfx, pushFloat, pushHitBurst, scheduleTimeout],
  );

  // Resolve combat round once both finish or snap/round timer expires
  const finishTypingAndResolve = useCallback(async () => {
    if (resolvingRef.current || phaseRef.current !== 'TYPING') return;
    resolvingRef.current = true;
    setPhase('RESOLVING');

    const pMs = playerFinishMsRef.current;
    const bMs = botFinishMsRef.current;
    const curSentence = sentenceRef.current;
    const typedCount = typedStatusesRef.current.length;
    const correctCount = typedStatusesRef.current.filter(Boolean).length;
    const pAcc =
      typedCount + typosRef.current > 0
        ? Math.min(100, (correctCount / (typedCount + typosRef.current)) * 100)
        : 100;

    const elapsedMin = Math.max(0.004, (performance.now() - typingStartMsRef.current) / 60000);
    const pWpm =
      pMs !== null
        ? playerFinalWpmRef.current
        : Math.min(200, Math.round(typedCount / 5 / elapsedMin));
    const bWpm = bMs !== null ? botFinalWpmRef.current : botRef.current.wpm;
    const bChars = Math.round(curSentence.length * (bMs !== null ? 1 : 0.75));
    const bAcc =
      bChars + botTyposRef.current > 0
        ? Math.min(100, (bChars / (bChars + botTyposRef.current)) * 100)
        : 92;

    if (pWpm > 0) {
      setPeakWpm((prev) => Math.max(prev, pWpm));
    }

    let pMode: FinishMode = 'no_attack';
    let bMode: FinishMode = 'no_attack';
    let firstAttacker: 'player' | 'bot' | 'none' = 'none';

    if (pMs !== null && bMs !== null) {
      if (Math.abs(pMs - bMs) < 120) {
        pMode = 'tie';
        bMode = 'tie';
        firstAttacker = 'player';
      } else if (pMs < bMs) {
        pMode = 'buff';
        bMode = 'debuff';
        firstAttacker = 'player';
      } else {
        pMode = 'debuff';
        bMode = 'buff';
        firstAttacker = 'bot';
      }
    } else if (pMs !== null && bMs === null) {
      pMode = 'full_power';
      bMode = 'dnf';
      firstAttacker = 'player';
    } else if (bMs !== null && pMs === null) {
      pMode = 'dnf';
      bMode = 'full_power';
      firstAttacker = 'bot';
    }

    const res = resolveCombatRound(
      combatRef.current,
      {
        wpm: pWpm,
        accuracy: pAcc,
        typos: typosRef.current,
        finishMode: pMode,
        skill: chosenSkillRef.current,
        manaBeforeSpend: playerManaBeforeSpendRef.current,
      },
      {
        wpm: bWpm,
        accuracy: bAcc,
        typos: botTyposRef.current,
        finishMode: bMode,
        skill: botChosenSkillRef.current,
        manaBeforeSpend: botManaBeforeSpendRef.current,
      },
    );

    const modeHeadline =
      pMode === 'full_power'
        ? 'FULL POWER! Opponent failed to finish!'
        : pMode === 'buff'
          ? 'You finished 1st — Advantage strike!'
          : pMode === 'tie'
            ? 'Simultaneous finish — Clash!'
            : pMode === 'debuff'
              ? `${botRef.current.name} finished 1st — Counter strike!`
              : pMode === 'dnf'
                ? `${botRef.current.name} hit FULL POWER!`
                : 'Time expired — Both take -5 HP!';
    setBannerText(modeHeadline);

    // Apply HP/Mana immediately to combat ref & visually sync during hits
    const prevState = combatRef.current;

    if (pMode === 'no_attack') {
      combatRef.current = res.nextState;
      setCombat(res.nextState);
      pushHitBurst('player');
      pushHitBurst('bot');
      pushFloat('player', '-5 TIMEOUT', '#f87171');
      pushFloat('bot', '-5 TIMEOUT', '#f87171');
      playSfx('hit1', 0.5);
      setPlayerAnim({
        id: nextId(),
        anim: res.nextState.playerHp <= 0 ? 'death' : 'hurt',
        onComplete: () => {
          if (res.nextState.playerHp > 0) setPlayerAnim({ id: nextId(), anim: 'idle' });
        },
      });
      setBotAnim({
        id: nextId(),
        anim: res.nextState.botHp <= 0 ? 'death' : 'hurt',
        onComplete: () => {
          if (res.nextState.botHp > 0) setBotAnim({ id: nextId(), anim: 'idle' });
        },
      });
      await new Promise<void>((r) => scheduleTimeout(r, 900));
    } else {
      const order: Array<'player' | 'bot'> =
        firstAttacker === 'bot' ? ['bot', 'player'] : ['player', 'bot'];

      let livePlayerHp = prevState.playerHp;
      let liveBotHp = prevState.botHp;

      for (const side of order) {
        const mode = side === 'player' ? pMode : bMode;
        const dmg = side === 'player' ? res.playerDmg : res.botDmg;
        const skill = side === 'player' ? chosenSkillRef.current : botChosenSkillRef.current;
        if (mode === 'dnf' || (dmg === 0 && !skill)) continue;

        if (side === 'player') {
          liveBotHp = Math.max(0, liveBotHp - dmg);
          const mid = { ...combatRef.current, botHp: liveBotHp };
          combatRef.current = mid;
          setCombat(mid);
          await playAttackSequence('player', skill, dmg, liveBotHp <= 0);
          if (liveBotHp <= 0) break;
        } else {
          livePlayerHp = Math.max(0, livePlayerHp - dmg);
          const mid = { ...combatRef.current, playerHp: livePlayerHp };
          combatRef.current = mid;
          setCombat(mid);
          await playAttackSequence('bot', skill, dmg, livePlayerHp <= 0);
          if (livePlayerHp <= 0) break;
        }
      }

      // Apply final state (heals, bloodlust recoil, mana drains/steals)
      combatRef.current = res.nextState;
      setCombat(res.nextState);

      if (res.playerSelfHpDelta > 0) {
        pushFloat('player', `+${res.playerSelfHpDelta} HP`, '#4ade80');
      } else if (res.playerSelfHpDelta < 0) {
        pushFloat('player', `${res.playerSelfHpDelta} BLOODLUST`, '#fb7185');
      }
      if (res.botSelfHpDelta > 0) {
        pushFloat('bot', `+${res.botSelfHpDelta} HP`, '#4ade80');
      } else if (res.botSelfHpDelta < 0) {
        pushFloat('bot', `${res.botSelfHpDelta} BLOODLUST`, '#fb7185');
      }
    }

    // Check victory / defeat
    const finalState = combatRef.current;
    if (finalState.botHp <= 0 || finalState.playerHp <= 0) {
      const playerWon = finalState.botHp <= 0;
      setWinner(playerWon ? 'player' : 'bot');
      setBannerText(playerWon ? 'VICTORY!' : 'DEFEAT!');
      scheduleTimeout(() => {
        setPhase('GAME_OVER');
      }, 650);
      return;
    }

    scheduleTimeout(() => {
      startSkillSelect(roundNum + 1);
    }, 550);
  }, [
    playAttackSequence,
    playSfx,
    pushFloat,
    pushHitBurst,
    roundNum,
    scheduleTimeout,
    startSkillSelect,
  ]);

  // Skill selection click / hotkey
  const handlePickSkill = useCallback(
    (skillId: SkillId | '') => {
      if (phaseRef.current !== 'SKILL_SELECT' || chosenSkillRef.current !== '') return;

      if (skillId === '') {
        chosenSkillRef.current = '';
        setChosenSkill('');
        beginTypingPhase();
        return;
      }

      const cost = SKILLS[skillId].cost;
      if (combatRef.current.playerMana < cost) return;

      playerManaBeforeSpendRef.current = combatRef.current.playerMana;
      const updated = {
        ...combatRef.current,
        playerMana: Math.max(0, combatRef.current.playerMana - cost),
      };
      combatRef.current = updated;
      setCombat(updated);

      chosenSkillRef.current = skillId;
      setChosenSkill(skillId);
      scheduleTimeout(() => {
        beginTypingPhase();
      }, 240);
    },
    [beginTypingPhase, scheduleTimeout],
  );

  // Skill Select countdown timer
  useEffect(() => {
    if (isBooting || phase !== 'SKILL_SELECT' || showLoadout) return;
    const id = window.setInterval(() => {
      setSkillTimer((prev) => {
        if (prev <= 0.1) {
          window.clearInterval(id);
          beginTypingPhase();
          return 0;
        }
        return Math.max(0, Number((prev - 0.1).toFixed(1)));
      });
    }, 100);
    return () => window.clearInterval(id);
  }, [isBooting, phase, showLoadout, beginTypingPhase]);

  // Live Typing Phase timer + Bot AI typing simulation
  useEffect(() => {
    if (phase !== 'TYPING' || showLoadout) return;

    let lastTick = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      const dt = (now - lastTick) / 1000;
      lastTick = now;

      const elapsedSec = (now - typingStartMsRef.current) / 1000;
      const remaining = Math.max(0, ROUND_LIMIT_SECONDS - elapsedSec);
      setRoundTimer(remaining);

      // Update player rolling WPM
      if (playerFinishMsRef.current === null && elapsedSec > 0.25) {
        const wpm = Math.min(
          220,
          Math.round(typedStatusesRef.current.length / 5 / (elapsedSec / 60)),
        );
        setPlayerWpm(wpm);
      }

      // Simulate Bot typing progress (mirrors BotManager.gd)
      if (botFinishMsRef.current === null) {
        const baseProg = elapsedSec / botTargetSecRef.current;
        const burst = Math.sin(elapsedSec * 3.1) * 0.018;
        let prog = Math.max(0, Math.min(1, baseProg + burst));

        // Occasional realistic bot typo
        if (Math.random() > botRef.current.accuracy && dt > 0 && Math.random() < 0.08) {
          botTyposRef.current += 1;
          prog = Math.max(0, prog - 0.01);
        }

        setBotProgress(prog);

        const curLen = sentenceRef.current.length;
        const liveBotWpm =
          elapsedSec > 0.25 ? Math.round((prog * curLen) / 5 / (elapsedSec / 60)) : 0;
        setBotWpm(liveBotWpm);

        // Bot gains +1 Mana every 2 accurate words (mirroring SkillsManager.gd)
        const totalWords = Math.max(1, sentenceRef.current.split(' ').length);
        const wordsDone = Math.floor(prog * totalWords);
        const manaSteps = Math.floor(wordsDone / 2);
        if (manaSteps > botWordStepsGrantedRef.current) {
          const deltaSteps = manaSteps - botWordStepsGrantedRef.current;
          botWordStepsGrantedRef.current = manaSteps;
          const bonusPerStep = CHARACTERS[combatRef.current.botChar].innate === 'Overdrive' ? 2 : 1;
          const updated = {
            ...combatRef.current,
            botMana: Math.min(10, combatRef.current.botMana + deltaSteps * bonusPerStep),
          };
          combatRef.current = updated;
          setCombat(updated);
        }

        if (prog >= 0.998) {
          botFinishMsRef.current = now;
          botFinalWpmRef.current = Math.max(25, liveBotWpm || botRef.current.wpm);
          setBotProgress(1);
          setBotFinished(true);
          setBotWpm(botFinalWpmRef.current);

          if (playerFinishMsRef.current === null) {
            // Bot finished first: +2 Mana bonus & start 10s snap timer
            const updated = {
              ...combatRef.current,
              botMana: Math.min(10, combatRef.current.botMana + 2),
            };
            combatRef.current = updated;
            setCombat(updated);
            setBannerText(`${botRef.current.name} finished! Finish within 10s!`);
          }
        }
      }

      // Check completion & snap timer
      const pDone = playerFinishMsRef.current !== null;
      const bDone = botFinishMsRef.current !== null;

      if (pDone && bDone) {
        window.clearInterval(id);
        void finishTypingAndResolve();
        return;
      }

      if (pDone || bDone) {
        const firstDoneMs = (pDone ? playerFinishMsRef.current : botFinishMsRef.current) ?? now;
        const snapRem = Math.max(0, SNAP_LIMIT_SECONDS - (now - firstDoneMs) / 1000);
        setSnapTimer(snapRem);
        if (snapRem <= 0) {
          window.clearInterval(id);
          void finishTypingAndResolve();
          return;
        }
      }

      if (remaining <= 0) {
        window.clearInterval(id);
        void finishTypingAndResolve();
      }
    }, 50);

    return () => window.clearInterval(id);
  }, [phase, showLoadout, finishTypingAndResolve]);

  // Global keyboard handler (Skill Select hotkeys + live Typing)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isBootingRef.current || showLoadoutRef.current) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (phaseRef.current === 'SKILL_SELECT') {
        if (e.key === '1') {
          e.preventDefault();
          handlePickSkill(equippedSkills[0]);
        } else if (e.key === '2') {
          e.preventDefault();
          handlePickSkill(equippedSkills[1]);
        } else if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          handlePickSkill('');
        }
        return;
      }

      if (phaseRef.current !== 'TYPING' || playerFinishMsRef.current !== null) return;

      if (e.key === 'Backspace') {
        e.preventDefault();
        e.stopPropagation();
        if (typedStatusesRef.current.length > 0) {
          const next = typedStatusesRef.current.slice(0, -1);
          typedStatusesRef.current = next;
          setTypedStatuses(next);
        }
        return;
      }

      if (e.key.length !== 1) return;
      e.preventDefault();
      e.stopPropagation();

      const target = sentenceRef.current;
      const idx = typedStatusesRef.current.length;
      if (idx >= target.length) return;

      const isCorrect = e.key === target[idx];
      const nextStatuses = [...typedStatusesRef.current, isCorrect];
      typedStatusesRef.current = nextStatuses;
      setTypedStatuses(nextStatuses);
      setTotalCharsTyped((c) => c + 1);

      if (!isCorrect) {
        typosRef.current += 1;
        setTypos(typosRef.current);
        setTotalTyposMatch((t) => t + 1);
      }

      // Check word completion for +1 Mana every 2 accurate words (SkillsManager.gd)
      const finishedWord = target[idx] === ' ' || idx === target.length - 1;
      if (finishedWord) {
        const wordStart = target.lastIndexOf(' ', idx - 1) + 1;
        let wordClean = true;
        for (let k = wordStart; k <= idx; k++) {
          if (!nextStatuses[k]) {
            wordClean = false;
            break;
          }
        }
        if (wordClean) {
          playerWordAccCountRef.current += 1;
          if (playerWordAccCountRef.current % 2 === 0) {
            const elapsedMin = Math.max(
              0.005,
              (performance.now() - typingStartMsRef.current) / 60000,
            );
            const curWpm = nextStatuses.length / 5 / elapsedMin;
            const overdriveBonus =
              CHARACTERS[combatRef.current.playerChar].innate === 'Overdrive' && curWpm > 80
                ? 1
                : 0;
            const updated = {
              ...combatRef.current,
              playerMana: Math.min(10, combatRef.current.playerMana + 1 + overdriveBonus),
            };
            combatRef.current = updated;
            setCombat(updated);
          }
        }
      }

      // Check full sentence completion (must have >= 85% accuracy or last char reached)
      if (nextStatuses.length >= target.length) {
        const now = performance.now();
        const elapsedMin = Math.max(0.005, (now - typingStartMsRef.current) / 60000);
        const finalWpm = Math.min(220, Math.round(target.length / 5 / elapsedMin));
        playerFinishMsRef.current = now;
        playerFinalWpmRef.current = finalWpm;
        setPlayerWpm(finalWpm);
        setPlayerFinished(true);
        setPeakWpm((prev) => Math.max(prev, finalWpm));

        if (botFinishMsRef.current === null) {
          const updated = {
            ...combatRef.current,
            playerMana: Math.min(10, combatRef.current.playerMana + 2),
          };
          combatRef.current = updated;
          setCombat(updated);
          setBannerText('Finished 1st! +2 Mana — Waiting on opponent...');
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [equippedSkills, handlePickSkill]);

  // Restart match with chosen fighter & skills
  const startNewMatch = useCallback(
    (nextChar: CharacterId, nextSkills: [SkillId, SkillId]) => {
      clearAllTimeouts();
      const nextBot = createBotOpponent(nextChar);
      const nextCombat = makeInitialCombat(nextChar, nextBot.character);
      usedSentenceIdxRef.current.clear();

      setPlayerChar(nextChar);
      setEquippedSkills(nextSkills);
      setBot(nextBot);
      botRef.current = nextBot;
      combatRef.current = nextCombat;
      setCombat(nextCombat);
      setWinner(null);
      setPeakWpm(0);
      setTotalCharsTyped(0);
      setTotalTyposMatch(0);
      setFloatingEvents([]);
      setHitBursts([]);
      setShowLoadout(false);
      startSkillSelect(1);
    },
    [clearAllTimeouts, startSkillSelect],
  );

  const openLoadout = () => {
    setDraftChar(playerChar);
    setDraftSkills([...equippedSkills]);
    setShowLoadout(true);
  };

  const toggleDraftSkill = (id: SkillId) => {
    setDraftSkills((prev) => {
      if (prev.includes(id)) {
        return prev.length > 1 ? prev.filter((s) => s !== id) : prev;
      }
      if (prev.length >= 2) {
        return [prev[1], id];
      }
      return [...prev, id];
    });
  };

  const playerProgress = sentence.length > 0 ? typedStatuses.length / sentence.length : 0;
  const playerAccuracy = useMemo(() => {
    const total = typedStatuses.length + typos;
    if (total === 0) return 100;
    const correct = typedStatuses.filter(Boolean).length;
    return Math.round((correct / total) * 100);
  }, [typedStatuses, typos]);

  const matchAccuracy =
    totalCharsTyped + totalTyposMatch > 0
      ? Math.round((totalCharsTyped / (totalCharsTyped + totalTyposMatch)) * 100)
      : 100;

  const botCharsDone = Math.round(sentence.length * botProgress);
  const botLiveTypos = botTyposRef.current;
  const botAccuracy =
    botCharsDone + botLiveTypos > 0
      ? Math.round((botCharsDone / (botCharsDone + botLiveTypos)) * 100)
      : 100;

  // Format timer exactly like game.tscn "1:00"
  const formatArenaTimer = () => {
    if (phase === 'SKILL_SELECT') {
      const s = Math.max(0, Math.ceil(skillTimer));
      return `0:${String(s).padStart(2, '0')}`;
    }
    if (phase === 'TYPING') {
      const sec = snapTimer !== null ? Math.ceil(snapTimer) : Math.ceil(roundTimer);
      const m = Math.floor(sec / 60);
      const rem = Math.max(0, sec % 60);
      return `${m}:${String(rem).padStart(2, '0')}`;
    }
    if (phase === 'RESOLVING') return 'CLASH';
    return winner === 'player' ? 'WIN' : 'KO';
  };

  const PIXEL_OUTLINE = {
    textShadow:
      '-2px -2px 0 #000, 2px -2px 0 #000, -2px 2px 0 #000, 2px 2px 0 #000, 0 2px 0 #000',
  };

  const bootStageText =
    bootProgress < 35
      ? 'Entering the Colosseum...'
      : bootProgress < 70
        ? 'Loading Fighters & Skills...'
        : bootProgress < 100
          ? `Summoning ${bot.name} (${combat.botChar})...`
          : 'DUEL READY!';

  return (
    <div
      className="relative flex h-full w-full flex-col overflow-hidden bg-[#0e0c14] text-zinc-100 select-none"
      style={{ fontFamily: '"PixelOperatorHB", "PixelOperatorBold", ui-monospace, monospace' }}
    >
      {/* Full-Bleed Colosseum Pixel-Art Canvas */}
      <div className="absolute inset-0">
        <ArenaCanvas
          playerChar={combat.playerChar}
          botChar={combat.botChar}
          playerCmd={playerAnim}
          botCmd={botAnim}
          floatingEvents={floatingEvents}
          hitBursts={hitBursts}
        />
      </div>

      {/* Authentic TypeDuel Loading Splash Overlay */}
      {isBooting && (
        <div
          className={`absolute inset-0 z-50 flex flex-col items-center justify-center bg-[#0c101b] px-6 transition-opacity duration-350 ${
            bootFadeOut ? 'pointer-events-none opacity-0' : 'opacity-100'
          }`}
        >
          <img
            src="/assets/typeduel/colosseum-bg.png"
            alt=""
            className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-20 blur-[1px]"
            style={{ imageRendering: 'pixelated' }}
          />
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(circle at center, rgba(12,16,27,0.35) 0%, rgba(7,9,16,0.94) 72%)',
            }}
          />

          <div className="relative z-10 flex flex-col items-center">
            <div className="relative flex h-36 w-36 items-center justify-center sm:h-44 sm:w-44">
              <div
                className="absolute inset-2 rounded-full blur-2xl transition-opacity duration-500"
                style={{
                  background:
                    'radial-gradient(circle, rgba(220,38,38,0.35) 0%, rgba(245,158,11,0.16) 55%, transparent 75%)',
                  opacity: bootProgress > 8 ? 1 : 0,
                }}
              />
              <img
                src="/assets/typeduel/game-logo.png"
                alt="TypeDuel"
                className="relative z-10 h-full w-full object-contain drop-shadow-[0_6px_16px_rgba(0,0,0,0.85)] transition-all duration-500"
                style={{
                  imageRendering: 'pixelated',
                  opacity: bootProgress > 5 ? 1 : 0,
                  transform: bootProgress > 5 ? 'scale(1)' : 'scale(0.92)',
                }}
              />
            </div>

            <div className="mt-2 text-2xl font-bold tracking-[0.22em] text-white drop-shadow-[0_3px_0_rgba(0,0,0,0.95)]">
              TYPEDUEL
            </div>
            <div className="mt-0.5 text-[11px] tracking-[0.18em] text-rose-300/90 uppercase">
              VS AI ARENA DEMO
            </div>

            {/* Pixel-framed progress bar */}
            <div className="mt-5 w-60 sm:w-72">
              <div className="h-3 w-full overflow-hidden rounded-[2px] border-2 border-zinc-700 bg-black/85 p-[2px] shadow-lg">
                <div
                  className="h-full bg-gradient-to-r from-red-600 via-rose-500 to-amber-400 transition-all duration-100"
                  style={{ width: `${bootProgress}%` }}
                />
              </div>
              <div className="mt-2 flex items-center justify-between text-xs tracking-wide text-zinc-300 tabular-nums">
                <span>{bootStageText}</span>
                <span className="text-amber-300">{bootProgress}%</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 1. EXACT game.tscn TOP EDGE 6px TYPING PROGRESS BARS (OwnProgress blue #0075ff left, EnemyProgress red #ff2929 fill_mode=1 right) */}
      <div className="relative z-10 flex items-center justify-between gap-4 px-5 pt-1">
        <div className="h-[6px] flex-1 overflow-hidden bg-[#262626]/80">
          <div
            className="h-full bg-[#0075ff] transition-all duration-75"
            style={{ width: `${(playerFinished ? 1 : playerProgress) * 100}%` }}
          />
        </div>
        <div className="h-[6px] flex-1 overflow-hidden bg-[#262626]/80">
          <div
            className="ml-auto h-full bg-[#ff2929] transition-all duration-75"
            style={{ width: `${(botFinished ? 1 : botProgress) * 100}%` }}
          />
        </div>
      </div>

      {/* 2. EXACT game.tscn HUD/Stats (OwnHp + 66% OwnMana on left | Timer center | EnemyHp + 66% EnemyMana right-to-left on right) */}
      <div className="relative z-10 mt-1 flex items-start justify-between gap-3 px-5">
        {/* Left: OwnHp (452px equiv) + OwnMana (299px = 66% width) */}
        <div className="w-[41%] max-w-[430px]">
          <div className="relative h-[17px] w-full overflow-hidden rounded-[1px] bg-[#262626]/80">
            <div
              className="h-full bg-[#33cc33] transition-all duration-200"
              style={{ width: `${Math.max(0, (combat.playerHp / combat.playerMaxHp) * 100)}%` }}
            />
            <span
              className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm leading-none font-bold text-white tabular-nums"
              style={{ fontFamily: '"PixelOperatorBold", monospace', ...PIXEL_OUTLINE }}
            >
              {Math.ceil(combat.playerHp)}
            </span>
          </div>

          <div className="relative mt-[2px] h-[16px] w-[66%] overflow-hidden rounded-[1px] bg-[#262626]/80">
            <div
              className="h-full bg-[#0075ff] transition-all duration-150"
              style={{ width: `${Math.max(0, (combat.playerMana / 10) * 100)}%` }}
            />
            <span
              className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm leading-none font-bold text-white tabular-nums"
              style={{ fontFamily: '"PixelOperatorBold", monospace', ...PIXEL_OUTLINE }}
            >
              {combat.playerMana}
            </span>
          </div>
        </div>

        {/* Center: Exact game.tscn Timer label + subtle Fighter/SFX buttons */}
        <div className="flex flex-col items-center text-center">
          <div
            className="text-2xl leading-none font-bold tracking-wider text-white tabular-nums"
            style={{ fontFamily: '"PixelOperatorBold", monospace', ...PIXEL_OUTLINE }}
          >
            {formatArenaTimer()}
          </div>
          <div className="mt-1 flex items-center gap-1.5">
            <button
              type="button"
              onClick={openLoadout}
              className="rounded-[2px] border border-white/15 bg-black/55 px-2 py-0.5 text-[10px] text-zinc-200 transition hover:border-amber-300/60 hover:text-white"
              style={PIXEL_OUTLINE}
            >
              {combat.playerChar} vs {bot.name}
            </button>
            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              className="rounded-[2px] border border-white/15 bg-black/55 px-1.5 py-0.5 text-[10px] text-zinc-200 transition hover:border-white/35 hover:text-white"
              style={PIXEL_OUTLINE}
            >
              {muted ? 'Mute' : 'SFX'}
            </button>
          </div>
        </div>

        {/* Right: EnemyHp (green #33cc33 fill_mode=1) + EnemyMana (66% width, right-aligned, blue #0075ff fill_mode=1) */}
        <div className="flex w-[41%] max-w-[430px] flex-col items-end">
          <div className="relative h-[17px] w-full overflow-hidden rounded-[1px] bg-[#262626]/80">
            <div
              className="ml-auto h-full bg-[#33cc33] transition-all duration-200"
              style={{ width: `${Math.max(0, (combat.botHp / combat.botMaxHp) * 100)}%` }}
            />
            <span
              className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm leading-none font-bold text-white tabular-nums"
              style={{ fontFamily: '"PixelOperatorBold", monospace', ...PIXEL_OUTLINE }}
            >
              {Math.ceil(combat.botHp)}
            </span>
          </div>

          <div className="relative mt-[2px] h-[16px] w-[66%] overflow-hidden rounded-[1px] bg-[#262626]/80">
            <div
              className="ml-auto h-full bg-[#0075ff] transition-all duration-150"
              style={{ width: `${Math.max(0, (combat.botMana / 10) * 100)}%` }}
            />
            <span
              className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm leading-none font-bold text-white tabular-nums"
              style={{ fontFamily: '"PixelOperatorBold", monospace', ...PIXEL_OUTLINE }}
            >
              {combat.botMana}
            </span>
          </div>
        </div>
      </div>

      {/* 3. EXACT game.tscn HUD/TypingText (anchor_top = 0.5, offset_top = 150 -> Lower-Center BELOW the fighters!) */}
      <div className="pointer-events-none absolute inset-x-0 bottom-[74px] z-10 flex flex-col items-center px-6 text-center">
        {phase === 'TYPING' ? (
          <div
            className="max-w-[780px] text-center text-xl leading-snug tracking-wide break-words whitespace-pre-wrap sm:text-[22px]"
            style={PIXEL_OUTLINE}
          >
            {sentence.split('').map((ch, i) => {
              if (i < typedStatuses.length) {
                return (
                  <span
                    key={i}
                    className={
                      typedStatuses[i]
                        ? 'text-[#4ade80]'
                        : 'rounded-[2px] bg-red-500/35 text-[#ff6b6b]'
                    }
                  >
                    {ch}
                  </span>
                );
              }
              if (i === typedStatuses.length) {
                return (
                  <span
                    key={i}
                    className="border-b-2 border-amber-300 bg-amber-400/25 text-amber-200"
                  >
                    {ch}
                  </span>
                );
              }
              return (
                <span key={i} className="text-white">
                  {ch}
                </span>
              );
            })}
          </div>
        ) : (
          <div
            className="text-base tracking-wide text-amber-200 sm:text-lg"
            style={PIXEL_OUTLINE}
          >
            {bannerText}
          </div>
        )}
      </div>

      {/* 4. EXACT game.tscn HUD/TypingStats (offset_top = -65 from bottom: OwnTypingStats left, OppTypingStats right) */}
      <div
        className="pointer-events-none absolute inset-x-4 bottom-[50px] z-10 flex items-center justify-between text-xs text-white tabular-nums sm:text-sm"
        style={PIXEL_OUTLINE}
      >
        <div>
          WPM: {playerWpm} | Typos: {typos} | Accuracy: {playerAccuracy}%
        </div>
        <div className="text-right">
          WPM: {botWpm} | Typos: {botLiveTypos} | Accuracy: {botAccuracy}%
        </div>
      </div>

      {/* 5. EXACT game.tscn Bottom-Left OwnSkillSelect & Bottom-Right OppSkillSelect */}
      {!showLoadout && (
        <div className="pointer-events-none absolute inset-x-4 bottom-1.5 z-10 flex items-end justify-between">
          {/* Bottom-Left: OwnSkillSelect (Skill1 44x44, Skill2 44x44, Passive 21x21, InnateAbility 21x21) */}
          <div className="pointer-events-auto flex items-end gap-1.5">
            {equippedSkills.map((skillId, idx) => {
              const skill = SKILLS[skillId];
              const canAfford = combat.playerMana >= skill.cost;
              const isPicked = chosenSkill === skillId;
              const selectable = phase === 'SKILL_SELECT' && chosenSkill === '';
              return (
                <button
                  key={skillId}
                  type="button"
                  disabled={!selectable || !canAfford}
                  onClick={() => handlePickSkill(skillId)}
                  title={`[${idx + 1}] ${skill.name} (${skill.cost} Mana) — ${skill.scaling} Scaling`}
                  className={`group relative h-11 w-11 overflow-hidden rounded-[2px] border transition ${
                    isPicked
                      ? 'border-amber-300 ring-2 ring-amber-400/70 brightness-110'
                      : selectable && canAfford
                        ? 'border-white/40 hover:scale-105 hover:border-amber-300'
                        : 'border-white/20 opacity-60'
                  } bg-[#181818]/90`}
                >
                  <img
                    src={skill.icon}
                    alt={skill.name}
                    className="h-full w-full object-cover"
                    style={{ imageRendering: 'pixelated' }}
                  />
                  <span
                    className="absolute top-0 left-0.5 text-[10px] leading-none font-bold text-white"
                    style={PIXEL_OUTLINE}
                  >
                    {idx + 1}
                  </span>
                  <span
                    className="absolute right-0.5 bottom-0 text-[10px] leading-none font-bold text-sky-300"
                    style={PIXEL_OUTLINE}
                  >
                    {skill.cost}
                  </span>
                </button>
              );
            })}

            {/* Two smaller 21x21 boxes: Passive (Win Streak) & InnateAbility */}
            <div className="flex flex-col gap-1">
              <div
                title={`Streak Passive: ${combat.playerStreak}x`}
                className="flex h-5 w-5 items-center justify-center rounded-[2px] border border-white/25 bg-[#181818]/85 text-[10px] font-bold text-amber-300"
                style={PIXEL_OUTLINE}
              >
                {combat.playerStreak > 0 ? `${combat.playerStreak}x` : 'P'}
              </div>
              <div
                title={`Innate: ${CHARACTERS[combat.playerChar].innate} — ${CHARACTERS[combat.playerChar].description}`}
                className="flex h-5 w-5 items-center justify-center rounded-[2px] border border-white/25 bg-[#181818]/85 text-[10px] font-bold text-sky-300"
                style={PIXEL_OUTLINE}
              >
                {CHARACTERS[combat.playerChar].innate[0]}
              </div>
            </div>

            {phase === 'SKILL_SELECT' && chosenSkill === '' && (
              <button
                type="button"
                onClick={() => handlePickSkill('')}
                className="ml-1 rounded-[2px] border border-white/25 bg-black/75 px-2 py-1 text-[11px] text-zinc-200 transition hover:border-amber-300 hover:text-white"
                style={PIXEL_OUTLINE}
              >
                [Space] Skip
              </button>
            )}
          </div>

          {/* Bottom-Right: OppSkillSelect (OppPassive + OppInnateAbility 21x21 on left, OppSkill1 + OppSkill2 44x44 on right) */}
          <div className="pointer-events-auto flex items-end gap-1.5">
            <div className="flex flex-col gap-1">
              <div
                title={`Opponent Streak: ${combat.botStreak}x`}
                className="flex h-5 w-5 items-center justify-center rounded-[2px] border border-white/25 bg-[#181818]/85 text-[10px] font-bold text-rose-300"
                style={PIXEL_OUTLINE}
              >
                {combat.botStreak > 0 ? `${combat.botStreak}x` : 'P'}
              </div>
              <div
                title={`Opponent Innate: ${CHARACTERS[combat.botChar].innate}`}
                className="flex h-5 w-5 items-center justify-center rounded-[2px] border border-white/25 bg-[#181818]/85 text-[10px] font-bold text-sky-300"
                style={PIXEL_OUTLINE}
              >
                {CHARACTERS[combat.botChar].innate[0]}
              </div>
            </div>

            {bot.skills.map((skillId) => {
              const skill = SKILLS[skillId];
              const isPicked = botChosenSkill === skillId;
              return (
                <div
                  key={skillId}
                  title={`Opponent Skill: ${skill.name} (${skill.cost} Mana)`}
                  className={`relative h-11 w-11 overflow-hidden rounded-[2px] border bg-[#181818]/90 ${
                    isPicked
                      ? 'border-rose-400 ring-2 ring-rose-500/70 brightness-110'
                      : 'border-white/25 opacity-75'
                  }`}
                >
                  <img
                    src={skill.icon}
                    alt={skill.name}
                    className="h-full w-full object-cover"
                    style={{ imageRendering: 'pixelated' }}
                  />
                  <span
                    className="absolute right-0.5 bottom-0 text-[10px] leading-none font-bold text-sky-300"
                    style={PIXEL_OUTLINE}
                  >
                    {skill.cost}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Fighter & Skill Loadout Modal */}
      {showLoadout && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-lg border border-amber-200/25 bg-[#12131c] p-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 pb-2">
              <h2 className="text-base font-bold text-amber-200">Select Fighter & 2 Skills</h2>
              <button
                type="button"
                onClick={() => setShowLoadout(false)}
                className="rounded px-2 py-0.5 text-xs text-zinc-400 hover:bg-white/10 hover:text-white"
              >
                Cancel
              </button>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2">
              {CHARACTER_LIST.map((cid) => {
                const c = CHARACTERS[cid];
                const active = draftChar === cid;
                return (
                  <button
                    key={cid}
                    type="button"
                    onClick={() => setDraftChar(cid)}
                    className={`rounded border p-2 text-left transition ${
                      active
                        ? 'border-amber-300 bg-amber-500/15 text-white'
                        : 'border-white/10 bg-white/5 text-zinc-300 hover:border-white/30'
                    }`}
                  >
                    <div className="text-sm font-bold">{c.id}</div>
                    <div className="text-[11px] text-zinc-300 tabular-nums">
                      {c.hp} HP · {c.baseDmg} DMG
                    </div>
                    <div className="mt-1 text-[10px] text-amber-300">{c.innate}</div>
                  </button>
                );
              })}
            </div>

            <p className="mt-2 text-[11px] text-zinc-400">{CHARACTERS[draftChar].description}</p>

            <div className="mt-3 grid grid-cols-3 gap-2">
              {SKILL_LIST.map((sid) => {
                const s = SKILLS[sid];
                const active = draftSkills.includes(sid);
                return (
                  <button
                    key={sid}
                    type="button"
                    onClick={() => toggleDraftSkill(sid)}
                    className={`flex flex-col items-center gap-1 rounded border p-2 text-center transition ${
                      active
                        ? 'border-sky-400 bg-sky-500/15 text-white'
                        : 'border-white/10 bg-white/5 text-zinc-400 hover:border-white/30'
                    }`}
                  >
                    <img src={s.icon} alt={s.name} className="h-8 w-8 rounded object-cover" />
                    <div className="text-xs font-bold">{s.name}</div>
                    <div className="text-[10px] text-sky-300">{s.cost} Mana</div>
                  </button>
                );
              })}
            </div>

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowLoadout(false)}
                className="rounded border border-white/15 px-3 py-1.5 text-xs text-zinc-300 hover:bg-white/10"
              >
                Resume Match
              </button>
              <button
                type="button"
                onClick={() => {
                  const pair: [SkillId, SkillId] = [
                    draftSkills[0] ?? 'quickslash',
                    draftSkills[1] ?? (draftSkills[0] === 'quickslash' ? 'whiplash' : 'quickslash'),
                  ];
                  startNewMatch(draftChar, pair);
                }}
                className="rounded bg-amber-500 px-4 py-1.5 text-xs font-bold text-black transition hover:bg-amber-400"
              >
                Start AI Duel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Victory / Defeat Modal */}
      {phase === 'GAME_OVER' && !showLoadout && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-lg border border-white/20 bg-[#12131c]/95 p-5 text-center shadow-2xl">
            <h2
              className={`text-3xl font-bold tracking-wider ${
                winner === 'player' ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {winner === 'player' ? 'VICTORY!' : 'DEFEAT!'}
            </h2>
            <p className="mt-1 text-xs text-zinc-400">
              {combat.playerChar} vs {bot.name} ({combat.botChar} ·{' '}
              {BOT_PERSONALITIES[bot.personality].label} AI)
            </p>

            <div className="mt-4 flex justify-center gap-5 border-y border-white/10 py-2.5 text-xs tabular-nums">
              <div>
                <div className="text-zinc-400">Rounds</div>
                <div className="text-sm font-bold text-white">{roundNum}</div>
              </div>
              <div>
                <div className="text-zinc-400">Peak WPM</div>
                <div className="text-sm font-bold text-amber-300">{peakWpm}</div>
              </div>
              <div>
                <div className="text-zinc-400">Accuracy</div>
                <div className="text-sm font-bold text-emerald-300">{matchAccuracy}%</div>
              </div>
            </div>

            <div className="mt-4 flex items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => startNewMatch(playerChar, equippedSkills)}
                className="rounded bg-amber-500 px-4 py-2 text-xs font-bold text-black transition hover:bg-amber-400"
              >
                Play Again
              </button>
              <button
                type="button"
                onClick={openLoadout}
                className="rounded border border-white/20 bg-white/5 px-4 py-2 text-xs font-medium text-zinc-200 transition hover:bg-white/15"
              >
                Switch Fighter
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
