import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type SyntheticEvent } from 'react';

interface MobileExploreJoystickProps {
  onMove: (right: number, forward: number) => void;
}

const MAX_RADIUS = 38;
const DEADZONE = 0.08;

export function MobileExploreJoystick({ onMove }: MobileExploreJoystickProps) {
  const baseRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;

  const [knobOffset, setKnobOffset] = useState({ x: 0, y: 0 });
  const [isActive, setIsActive] = useState(false);

  useEffect(() => {
    return () => {
      onMoveRef.current(0, 0);
    };
  }, []);

  const updateStickFromClient = (clientX: number, clientY: number) => {
    const el = baseRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;

    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);

    if (dist > MAX_RADIUS) {
      const scale = MAX_RADIUS / dist;
      dx *= scale;
      dy *= scale;
    }

    setKnobOffset({ x: dx, y: dy });

    const normMag = Math.min(1, dist / MAX_RADIUS);
    if (normMag < DEADZONE) {
      onMoveRef.current(0, 0);
      return;
    }

    const rescaled = (normMag - DEADZONE) / (1 - DEADZONE);
    const invDist = dist > 1e-5 ? 1 / dist : 0;
    const right = dx * invDist * rescaled;
    const forward = -dy * invDist * rescaled;
    onMoveRef.current(right, forward);
  };

  const resetStick = () => {
    pointerIdRef.current = null;
    setIsActive(false);
    setKnobOffset({ x: 0, y: 0 });
    onMoveRef.current(0, 0);
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (pointerIdRef.current !== null) return;
    pointerIdRef.current = e.pointerId;
    setIsActive(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic pointer events without capture support
    }
    updateStickFromClient(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    updateStickFromClient(e.clientX, e.clientY);
  };

  const handlePointerUpOrCancel = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    resetStick();
  };

  const stopProp = (e: SyntheticEvent) => {
    e.stopPropagation();
  };

  return (
    <div
      data-testid="mobile-explore-joystick"
      role="application"
      aria-label="Movement joystick"
      onClick={stopProp}
      onWheel={stopProp}
      style={{
        left: 'max(1.25rem, env(safe-area-inset-left))',
        bottom: 'max(1.75rem, env(safe-area-inset-bottom))',
        touchAction: 'none',
      }}
      className="fixed z-30 flex flex-col items-center select-none"
    >
      <div
        ref={baseRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUpOrCancel}
        onPointerCancel={handlePointerUpOrCancel}
        onLostPointerCapture={() => {
          if (pointerIdRef.current !== null) {
            resetStick();
          }
        }}
        className={`relative flex h-[124px] w-[124px] items-center justify-center rounded-full border-2 shadow-[0_10px_28px_rgba(90,52,84,0.22)] transition-colors duration-150 ${
          isActive
            ? 'border-[#5a3454]/55 bg-[#fff7f2]/92'
            : 'border-[#5a3454]/30 bg-[#fff7f2]/82'
        }`}
      >
        {/* Inner guide track */}
        <div className="pointer-events-none absolute h-[74px] w-[74px] rounded-full border border-[#5a3454]/14" />

        {/* Subtle directional arrows */}
        <svg
          viewBox="0 0 124 124"
          className="pointer-events-none absolute inset-0 h-full w-full text-[#5a3454]/35"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M57 18l5-5 5 5" />
          <path d="M57 106l5 5 5-5" />
          <path d="M18 57l-5 5 5 5" />
          <path d="M106 57l5 5-5 5" />
        </svg>

        {/* Movable thumbstick knob */}
        <div
          style={{
            transform: `translate3d(${knobOffset.x}px, ${knobOffset.y}px, 0)`,
          }}
          className={`pointer-events-none flex h-[52px] w-[52px] items-center justify-center rounded-full border-2 bg-[#5a3454] shadow-[0_6px_16px_rgba(90,52,84,0.34)] ${
            isActive
              ? 'border-[#f47b84] scale-105'
              : 'border-[#fff7f2]/85 transition-transform duration-150 ease-out'
          }`}
        >
          <div className="h-4 w-4 rounded-full bg-[#fff7f2]/25" />
        </div>
      </div>
    </div>
  );
}
