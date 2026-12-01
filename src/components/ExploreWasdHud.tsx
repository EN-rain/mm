import { memo, useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

type WasdKey = 'w' | 'a' | 's' | 'd';

interface ExploreWasdHudProps {
  visible: boolean;
  active?: boolean;
  freeLookActive: boolean;
  onMove: (right: number, forward: number) => void;
  onToggleFreeLook: () => void;
}

const KEY_CODE_MAP: Record<string, WasdKey> = {
  KeyW: 'w',
  ArrowUp: 'w',
  KeyA: 'a',
  ArrowLeft: 'a',
  KeyS: 's',
  ArrowDown: 's',
  KeyD: 'd',
  ArrowRight: 'd',
};

const KEY_VECTORS: Record<WasdKey, [number, number]> = {
  w: [0, 1],
  a: [-1, 0],
  s: [0, -1],
  d: [1, 0],
};

const EMPTY_KEYS: Record<WasdKey, boolean> = {
  w: false,
  a: false,
  s: false,
  d: false,
};

export const ExploreWasdHud = memo(function ExploreWasdHud({
  visible,
  active = true,
  freeLookActive,
  onMove,
  onToggleFreeLook,
}: ExploreWasdHudProps) {
  const [kbPressed, setKbPressed] = useState<Record<WasdKey, boolean>>(EMPTY_KEYS);
  const [pointerKey, setPointerKey] = useState<WasdKey | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const pointerKeyRef = useRef<WasdKey | null>(null);

  const releasePointerKey = useCallback(() => {
    if (activePointerIdRef.current === null && pointerKeyRef.current === null) {
      return;
    }
    activePointerIdRef.current = null;
    pointerKeyRef.current = null;
    setPointerKey(null);
    onMove(0, 0);
  }, [onMove]);

  useEffect(() => {
    if (!visible || !active) {
      setKbPressed((prev) => (prev === EMPTY_KEYS ? prev : EMPTY_KEYS));
      releasePointerKey();
      return;
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase() || '';
      if (tag === 'input' || tag === 'textarea') return;
      const mapped = KEY_CODE_MAP[e.code];
      if (!mapped) return;
      setKbPressed((prev) => (prev[mapped] ? prev : { ...prev, [mapped]: true }));
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      const mapped = KEY_CODE_MAP[e.code];
      if (!mapped) return;
      setKbPressed((prev) => (!prev[mapped] ? prev : { ...prev, [mapped]: false }));
    };

    const handleBlur = () => {
      setKbPressed(EMPTY_KEYS);
      releasePointerKey();
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
      releasePointerKey();
    };
  }, [visible, active, releasePointerKey]);

  if (!visible) return null;

  const handleKeyPointerDown = (key: WasdKey) => (e: ReactPointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.preventDefault();
    activePointerIdRef.current = e.pointerId;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic pointer events
    }
    pointerKeyRef.current = key;
    setPointerKey(key);
    const [right, forward] = KEY_VECTORS[key];
    onMove(right, forward);
  };

  const handleKeyPointerUp = (e: ReactPointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (activePointerIdRef.current !== null && e.pointerId !== activePointerIdRef.current) return;
    releasePointerKey();
  };

  const renderMoveKeycap = (key: WasdKey, label: string, ariaLabel: string, extraClass = '') => {
    const isPressed = active && (kbPressed[key] || pointerKey === key);
    return (
      <button
        key={key}
        type="button"
        disabled={!active}
        aria-label={ariaLabel}
        aria-pressed={isPressed}
        onPointerDown={active ? handleKeyPointerDown(key) : undefined}
        onPointerUp={active ? handleKeyPointerUp : undefined}
        onPointerCancel={active ? handleKeyPointerUp : undefined}
        onLostPointerCapture={active ? releasePointerKey : undefined}
        onClick={(e) => e.stopPropagation()}
        className={`relative h-8 w-8 border-0 bg-transparent p-0 focus:outline-none sm:h-9 sm:w-9 ${
          active ? 'pointer-events-auto cursor-pointer' : 'pointer-events-none cursor-default'
        } ${extraClass}`}
      >
        {/* Warm Cel-Shaded Offset Drop Plate */}
        <span
          aria-hidden="true"
          className={`hud-bar-clip pointer-events-none absolute inset-0 translate-x-[2.5px] translate-y-[2.5px] transition-colors duration-100 ${
            isPressed ? 'bg-[#d97789]' : 'bg-[#6e2a3f]/80'
          }`}
        />

        {/* Outer Anime Berry-Ink Cut Frame */}
        <span
          className={`hud-bar-clip relative block h-full w-full p-[1.5px] transition-transform duration-75 ${
            isPressed
              ? 'translate-x-[1.5px] translate-y-[1.5px] bg-[#4a1c2d]'
              : 'bg-[#5c283b] hover:bg-[#8a2e46]'
          }`}
        >
          {/* Inner Chamfered Keycap Face */}
          <span
            className={`hud-bar-clip hud-font-mono flex h-full w-full items-center justify-center text-[12px] leading-none font-bold sm:text-[13px] ${
              isPressed
                ? 'bg-gradient-to-br from-[#8a2e46] to-[#a63a50] text-[#faf5ed]'
                : 'bg-[#faf5ed]/[0.97] text-[#4a1c2d] hover:bg-[#fff9f3] hover:text-[#7a243b]'
            }`}
          >
            {label}
          </span>
        </span>
      </button>
    );
  };

  return (
    <div
      role="group"
      aria-label="Explore movement and free-look keys"
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      className={`pointer-events-none flex flex-col items-center transition-opacity duration-200 ${
        active ? 'opacity-100' : 'opacity-40'
      }`}
    >
      <div className="grid grid-cols-3 gap-1.5">
        <button
          type="button"
          disabled={!active}
          title="Toggle Free-Look (Q) — look around without holding mouse"
          aria-label="Toggle free-look (Q)"
          aria-pressed={active && freeLookActive}
          onPointerDown={(e) => {
            e.stopPropagation();
            e.preventDefault();
          }}
          onClick={(e) => {
            e.stopPropagation();
            if (active) onToggleFreeLook();
          }}
          className={`relative col-start-1 row-start-1 h-8 w-8 border-0 bg-transparent p-0 focus:outline-none sm:h-9 sm:w-9 ${
            active ? 'pointer-events-auto cursor-pointer' : 'pointer-events-none cursor-default'
          }`}
        >
          {/* Warm Cel-Shaded Offset Drop Plate */}
          <span
            aria-hidden="true"
            className={`hud-bar-clip pointer-events-none absolute inset-0 translate-x-[2.5px] translate-y-[2.5px] transition-colors duration-100 ${
              freeLookActive ? 'bg-[#d97789]' : 'bg-[#6e2a3f]/80'
            }`}
          />

          {/* Outer Anime Berry-Ink Cut Frame */}
          <span
            className={`hud-bar-clip relative block h-full w-full p-[1.5px] transition-transform duration-75 ${
              freeLookActive
                ? 'translate-x-[1.5px] translate-y-[1.5px] bg-[#4a1c2d]'
                : 'bg-[#5c283b] hover:bg-[#8a2e46]'
            }`}
          >
            {/* Inner Chamfered Keycap Face */}
            <span
              className={`hud-bar-clip hud-font-mono relative flex h-full w-full items-center justify-center text-[12px] leading-none font-bold sm:text-[13px] ${
                freeLookActive
                  ? 'bg-gradient-to-br from-[#8a2e46] to-[#a63a50] text-[#faf5ed]'
                  : 'bg-[#faf5ed]/[0.97] text-[#4a1c2d] hover:bg-[#fff9f3] hover:text-[#7a243b]'
              }`}
            >
              Q
              <span
                aria-hidden="true"
                className={`absolute top-1 left-1 h-1.5 w-1.5 rounded-full transition-colors duration-150 ${
                  freeLookActive ? 'bg-[#ffe6cc]' : 'bg-[#a63a50]/35'
                }`}
              />
            </span>
          </span>
        </button>

        {renderMoveKeycap('w', 'W', 'Move forward (W)', 'col-start-2 row-start-1')}
        {renderMoveKeycap('a', 'A', 'Move left (A)', 'col-start-1 row-start-2')}
        {renderMoveKeycap('s', 'S', 'Move backward (S)', 'col-start-2 row-start-2')}
        {renderMoveKeycap('d', 'D', 'Move right (D)', 'col-start-3 row-start-2')}
      </div>
    </div>
  );
});
