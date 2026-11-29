import { useMemo, type ReactNode } from 'react';

type DoodleSize = 'lg' | 'md' | 'sm';

interface DoodleTemplate {
  id: string;
  size: DoodleSize;
  viewBox: string;
  className: string;
  render: () => ReactNode;
}

interface PlacedDoodle {
  template: DoodleTemplate;
  x: number;
  y: number;
  rotate: number;
  scale: number;
  opacity: number;
  altFloat: boolean;
  durationSec: number;
  delaySec: number;
}

interface PlacedMicroMark {
  id: string;
  kind: number;
  x: number;
  y: number;
  rotate: number;
  opacity: number;
}

const DOODLE_TEMPLATES: DoodleTemplate[] = [
  {
    id: 'monitor',
    size: 'lg',
    viewBox: '0 0 96 86',
    className: 'h-16 w-18 sm:h-20 sm:w-22',
    render: () => (
      <>
        <rect
          x="10"
          y="10"
          width="74"
          height="52"
          rx="5"
          fill="#ffeef0"
          stroke="#5a3454"
          strokeWidth="2.1"
        />
        <rect
          x="17"
          y="17"
          width="60"
          height="36"
          rx="2.5"
          fill="#fff1dc"
          stroke="#5a3454"
          strokeWidth="1.7"
        />
        <path
          d="M25 29L31 34L25 39"
          stroke="#5a3454"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          className="loader-cursor-blink"
          d="M36 39H48"
          stroke="#a63a50"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <path
          d="M40 62L36 75H58L54 62M28 75H66"
          stroke="#5a3454"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </>
    ),
  },
  {
    id: 'cube',
    size: 'md',
    viewBox: '0 0 88 86',
    className: 'h-14 w-14 sm:h-18 sm:w-18',
    render: () => (
      <>
        <path
          d="M44 10L72 25V57L44 72L16 57V25L44 10Z"
          fill="#ffeef0"
          stroke="#5a3454"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M16 25L44 40L72 25M44 40V72"
          stroke="#5a3454"
          strokeWidth="1.9"
          strokeLinejoin="round"
        />
        <path
          d="M44 10V40M16 57L44 42L72 57"
          stroke="#9a677c"
          strokeWidth="1.4"
          strokeDasharray="3.5 3.5"
        />
        <circle cx="44" cy="40" r="2.6" fill="#a63a50" />
      </>
    ),
  },
  {
    id: 'book',
    size: 'lg',
    viewBox: '0 0 104 82',
    className: 'h-15 w-20 sm:h-19 sm:w-24',
    render: () => (
      <>
        <path
          d="M12 18C25 14 40 15 51 23V66C40 59 25 58 12 62V18Z"
          fill="#ffeef0"
          stroke="#5a3454"
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
        <path
          d="M90 18C77 14 62 15 51 23V66C62 59 77 58 90 62V18Z"
          fill="#fff1dc"
          stroke="#5a3454"
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
        <path
          d="M21 30H41M21 39H39M21 48H35M61 30H80M61 39H78M61 48H73"
          stroke="#9a677c"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </>
    ),
  },
  {
    id: 'phone',
    size: 'md',
    viewBox: '0 0 80 96',
    className: 'h-16 w-14 sm:h-20 sm:w-16',
    render: () => (
      <>
        <rect
          x="12"
          y="12"
          width="42"
          height="72"
          rx="8"
          fill="#ffeef0"
          stroke="#5a3454"
          strokeWidth="2.1"
        />
        <rect
          x="18"
          y="22"
          width="30"
          height="46"
          rx="2"
          fill="#fff1dc"
          stroke="#5a3454"
          strokeWidth="1.6"
        />
        <path
          d="M29 17H37M31 76H35"
          stroke="#5a3454"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d="M24 36H42M24 44H37M24 52H40"
          stroke="#9a677c"
          strokeWidth="1.7"
          strokeLinecap="round"
        />
        <path
          className="loader-wave-pulse"
          d="M60 22C65 25 67 31 65 37"
          stroke="#a63a50"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
        <path
          className="loader-wave-pulse"
          style={{ animationDelay: '0.45s' }}
          d="M66 16C74 21 77 31 73 40"
          stroke="#a63a50"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
      </>
    ),
  },
  {
    id: 'headphones',
    size: 'lg',
    viewBox: '0 0 94 86',
    className: 'h-16 w-18 sm:h-20 sm:w-22',
    render: () => (
      <>
        <path
          d="M20 48V40C20 23 32 12 47 12C62 12 74 23 74 40V48"
          stroke="#5a3454"
          strokeWidth="2.3"
          strokeLinecap="round"
        />
        <rect
          x="12"
          y="42"
          width="14"
          height="26"
          rx="6"
          fill="#e2b4c4"
          stroke="#5a3454"
          strokeWidth="2.1"
        />
        <rect
          x="68"
          y="42"
          width="14"
          height="26"
          rx="6"
          fill="#e2b4c4"
          stroke="#5a3454"
          strokeWidth="2.1"
        />
        <path className="loader-eq-bar" style={{ animationDelay: '0s' }} d="M35 53V45" stroke="#a63a50" strokeWidth="2" strokeLinecap="round" />
        <path className="loader-eq-bar" style={{ animationDelay: '0.18s' }} d="M41 57V41" stroke="#a63a50" strokeWidth="2" strokeLinecap="round" />
        <path className="loader-eq-bar" style={{ animationDelay: '0.32s' }} d="M47 60V38" stroke="#a63a50" strokeWidth="2" strokeLinecap="round" />
        <path className="loader-eq-bar" style={{ animationDelay: '0.48s' }} d="M53 56V42" stroke="#a63a50" strokeWidth="2" strokeLinecap="round" />
        <path className="loader-eq-bar" style={{ animationDelay: '0.24s' }} d="M59 52V46" stroke="#a63a50" strokeWidth="2" strokeLinecap="round" />
      </>
    ),
  },
  {
    id: 'code',
    size: 'md',
    viewBox: '0 0 104 68',
    className: 'h-13 w-20 sm:h-15 sm:w-24',
    render: () => (
      <>
        <path
          d="M28 16L12 34L28 52M76 16L92 34L76 52M58 11L46 57"
          stroke="#5a3454"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </>
    ),
  },
  {
    id: 'gamepad',
    size: 'lg',
    viewBox: '0 0 106 72',
    className: 'h-14 w-20 sm:h-17 sm:w-24',
    render: () => (
      <>
        <path
          d="M29 18H77C88 18 95 27 93 40L90 53C88.5 59 82 61 77 57L68 49H38L29 57C24 61 17.5 59 16 53L13 40C11 27 18 18 29 18Z"
          fill="#ffeef0"
          stroke="#5a3454"
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
        <path
          d="M31 28V40M25 34H37"
          stroke="#5a3454"
          strokeWidth="2.3"
          strokeLinecap="round"
        />
        <circle cx="74" cy="30" r="2.7" fill="#a63a50" />
        <circle cx="80" cy="36" r="2.7" fill="#d97789" />
        <circle cx="68" cy="36" r="2.3" fill="#9a677c" />
        <circle cx="74" cy="42" r="2.3" fill="#9a677c" />
      </>
    ),
  },
  {
    id: 'camera',
    size: 'md',
    viewBox: '0 0 98 72',
    className: 'h-14 w-18 sm:h-16 sm:w-22',
    render: () => (
      <>
        <rect
          x="12"
          y="18"
          width="74"
          height="44"
          rx="6"
          fill="#fff1dc"
          stroke="#5a3454"
          strokeWidth="2.1"
        />
        <path
          d="M30 18L36 9H58L64 18"
          fill="#ffeef0"
          stroke="#5a3454"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <circle
          cx="49"
          cy="40"
          r="14"
          fill="#ffeef0"
          stroke="#5a3454"
          strokeWidth="2.1"
        />
        <circle
          cx="49"
          cy="40"
          r="7"
          fill="#e2b4c4"
          stroke="#5a3454"
          strokeWidth="1.7"
        />
        <circle className="loader-cursor-blink" cx="74" cy="28" r="2.6" fill="#a63a50" />
      </>
    ),
  },
  {
    id: 'lamp',
    size: 'md',
    viewBox: '0 0 82 84',
    className: 'h-16 w-16 sm:h-20 sm:w-20',
    render: () => (
      <>
        <path
          d="M16 72H52M34 72L24 44L47 20"
          stroke="#5a3454"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="24" cy="44" r="3" fill="#ffeef0" stroke="#5a3454" strokeWidth="1.8" />
        <path
          d="M42 14L60 26L49 34L37 22L42 14Z"
          fill="#e2b4c4"
          stroke="#5a3454"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          className="loader-wave-pulse"
          d="M58 34L66 40M52 38L57 46"
          stroke="#a63a50"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </>
    ),
  },
  {
    id: 'mug',
    size: 'sm',
    viewBox: '0 0 64 64',
    className: 'h-12 w-12 sm:h-14 sm:w-14',
    render: () => (
      <>
        <rect
          x="14"
          y="24"
          width="28"
          height="28"
          rx="3.5"
          fill="#ffeef0"
          stroke="#5a3454"
          strokeWidth="2.1"
        />
        <path
          d="M42 30H47C50.5 30 53 32.5 53 36C53 39.5 50.5 42 47 42H42"
          stroke="#5a3454"
          strokeWidth="2.1"
          strokeLinecap="round"
        />
        <path
          className="loader-steam-rise"
          d="M23 18C22 14 26 12 24 8"
          stroke="#9a677c"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        <path
          className="loader-steam-rise"
          style={{ animationDelay: '0.75s' }}
          d="M33 18C32 14 36 12 34 8"
          stroke="#9a677c"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </>
    ),
  },
  {
    id: 'cursor',
    size: 'sm',
    viewBox: '0 0 54 58',
    className: 'h-11 w-10 sm:h-13 sm:w-12',
    render: () => (
      <path
        d="M12 8L15 44L25 35L35 50L41 46L31 31L43 28L12 8Z"
        fill="#e2b4c4"
        stroke="#5a3454"
        strokeWidth="2.1"
        strokeLinejoin="round"
      />
    ),
  },
  {
    id: 'pencil',
    size: 'sm',
    viewBox: '0 0 68 68',
    className: 'h-12 w-12 sm:h-14 sm:w-14',
    render: () => (
      <>
        <path
          d="M15 44L47 12L57 22L25 54L11 58L15 44Z"
          fill="#fff1dc"
          stroke="#5a3454"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M41 18L51 28M16 44L25 53"
          stroke="#5a3454"
          strokeWidth="1.8"
        />
        <path d="M12 57L17 55.5L13.5 52L12 57Z" fill="#5a3454" />
      </>
    ),
  },
  {
    id: 'arcArrow',
    size: 'md',
    viewBox: '0 0 112 62',
    className: 'h-12 w-22 sm:h-14 sm:w-26',
    render: () => (
      <>
        <path
          d="M10 48C32 14 70 10 98 28"
          stroke="#9a677c"
          strokeWidth="2"
          strokeLinecap="round"
          strokeDasharray="5 5"
        />
        <path
          d="M91 19L101 29L88 33"
          stroke="#5a3454"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </>
    ),
  },
  {
    id: 'axes',
    size: 'sm',
    viewBox: '0 0 72 72',
    className: 'h-13 w-13 sm:h-15 sm:w-15',
    render: () => (
      <>
        <path
          d="M34 42V12M34 42L60 54M34 42L12 56"
          stroke="#5a3454"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d="M30 17L34 11L38 17M54 55L61 54L57 48M14 50L11 56L18 56"
          stroke="#a63a50"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="34" cy="42" r="3" fill="#fff1dc" stroke="#5a3454" strokeWidth="1.8" />
      </>
    ),
  },
  {
    id: 'folder',
    size: 'md',
    viewBox: '0 0 88 68',
    className: 'h-13 w-16 sm:h-15 sm:w-20',
    render: () => (
      <>
        <path
          d="M12 18C12 15 14 13 17 13H35L42 21H73C76 21 78 23 78 26V54C78 57 76 59 73 59H17C14 59 12 57 12 54V18Z"
          fill="#ffeef0"
          stroke="#5a3454"
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
        <path d="M12 29H78" stroke="#9a677c" strokeWidth="1.6" />
        <path
          d="M23 41H45M23 48H37"
          stroke="#a63a50"
          strokeWidth="1.7"
          strokeLinecap="round"
        />
      </>
    ),
  },
  {
    id: 'cassette',
    size: 'md',
    viewBox: '0 0 96 66',
    className: 'h-13 w-19 sm:h-15 sm:w-22',
    render: () => (
      <>
        <rect
          x="10"
          y="12"
          width="76"
          height="46"
          rx="5"
          fill="#ffeef0"
          stroke="#5a3454"
          strokeWidth="2.1"
        />
        <rect
          x="18"
          y="20"
          width="60"
          height="22"
          rx="2.5"
          fill="#fff1dc"
          stroke="#5a3454"
          strokeWidth="1.6"
        />
        <g className="loader-reel-spin">
          <circle cx="34" cy="31" r="6" fill="#e2b4c4" stroke="#5a3454" strokeWidth="1.8" />
          <path d="M34 27.5V34.5M30.5 31H37.5" stroke="#5a3454" strokeWidth="1.3" strokeLinecap="round" />
        </g>
        <g className="loader-reel-spin" style={{ animationDelay: '-1.4s' }}>
          <circle cx="62" cy="31" r="6" fill="#e2b4c4" stroke="#5a3454" strokeWidth="1.8" />
          <path d="M62 27.5V34.5M58.5 31H65.5" stroke="#5a3454" strokeWidth="1.3" strokeLinecap="round" />
        </g>
        <path
          d="M27 58L32 49H64L69 58"
          stroke="#5a3454"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
      </>
    ),
  },
  {
    id: 'bolt',
    size: 'sm',
    viewBox: '0 0 54 68',
    className: 'h-12 w-10 sm:h-14 sm:w-11',
    render: () => (
      <path
        d="M32 8L12 36H26L21 60L43 30H29L32 8Z"
        fill="#fff1dc"
        stroke="#5a3454"
        strokeWidth="2.1"
        strokeLinejoin="round"
      />
    ),
  },
  {
    id: 'pyramid',
    size: 'sm',
    viewBox: '0 0 74 68',
    className: 'h-12 w-14 sm:h-15 sm:w-16',
    render: () => (
      <>
        <path
          d="M37 10L64 50L37 60L10 50L37 10Z"
          fill="#ffeef0"
          stroke="#5a3454"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path d="M37 10V60" stroke="#5a3454" strokeWidth="1.8" />
        <path
          d="M10 50L37 42L64 50"
          stroke="#9a677c"
          strokeWidth="1.4"
          strokeDasharray="3.5 3.5"
        />
      </>
    ),
  },
  {
    id: 'keycap',
    size: 'sm',
    viewBox: '0 0 64 60',
    className: 'h-11 w-12 sm:h-13 sm:w-14',
    render: () => (
      <>
        <rect
          x="8"
          y="12"
          width="48"
          height="40"
          rx="7"
          fill="#e2b4c4"
          stroke="#5a3454"
          strokeWidth="2"
        />
        <rect
          x="14"
          y="16"
          width="36"
          height="28"
          rx="4"
          fill="#ffeef0"
          stroke="#5a3454"
          strokeWidth="1.7"
        />
        <path
          d="M23 30H41M32 23V37"
          stroke="#5a3454"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
      </>
    ),
  },
  {
    id: 'zigzag',
    size: 'sm',
    viewBox: '0 0 92 40',
    className: 'h-8 w-18 sm:h-9 sm:w-20',
    render: () => (
      <>
        <path
          d="M8 26L18 14L28 26L38 14L48 26L58 14L68 26L78 14"
          stroke="#9a677c"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="84" cy="24" r="2.6" fill="#a63a50" />
      </>
    ),
  },
];

function sizeRadius(size: DoodleSize): number {
  if (size === 'lg') return 11.5;
  if (size === 'md') return 9.2;
  return 7.4;
}

function isInCenterLoaderZone(x: number, y: number, padX: number, padY: number): boolean {
  return x > 24 - padX && x < 76 + padX && y > 36 - padY && y < 64 + padY;
}

function generateScatteredLayout(): {
  doodles: PlacedDoodle[];
  marks: PlacedMicroMark[];
} {
  const shuffled = [...DOODLE_TEMPLATES];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }

  const placed: Array<{ x: number; y: number; r: number }> = [];
  const doodles: PlacedDoodle[] = [];

  for (const template of shuffled) {
    const r = sizeRadius(template.size);
    let chosen: { x: number; y: number } | null = null;

    for (let attempt = 0; attempt < 110; attempt++) {
      const x = 6 + Math.random() * 88;
      const y = 7 + Math.random() * 86;

      if (isInCenterLoaderZone(x, y, r * 0.45, r * 0.55)) continue;

      let overlaps = false;
      for (const other of placed) {
        const dx = (x - other.x) * 1.32;
        const dy = y - other.y;
        const minDist = r + other.r;
        if (dx * dx + dy * dy < minDist * minDist) {
          overlaps = true;
          break;
        }
      }

      if (!overlaps) {
        chosen = { x, y };
        break;
      }
    }

    if (chosen) {
      placed.push({ x: chosen.x, y: chosen.y, r });
      doodles.push({
        template,
        x: chosen.x,
        y: chosen.y,
        rotate: Math.round((Math.random() * 44 - 22) * 10) / 10,
        scale: Math.round((0.84 + Math.random() * 0.28) * 100) / 100,
        opacity: Math.round((0.68 + Math.random() * 0.2) * 100) / 100,
        altFloat: Math.random() > 0.5,
        durationSec: Math.round((3.4 + Math.random() * 2.2) * 10) / 10,
        delaySec: -Math.round(Math.random() * 4.5 * 10) / 10,
      });
    }
  }

  // Scatter subtle small geometric sketchbook marks across remaining open space
  const marks: PlacedMicroMark[] = [];
  for (let i = 0; i < 16; i++) {
    for (let attempt = 0; attempt < 50; attempt++) {
      const x = 4 + Math.random() * 92;
      const y = 5 + Math.random() * 90;

      if (isInCenterLoaderZone(x, y, 2, 2)) continue;

      let overlaps = false;
      for (const other of placed) {
        const dx = (x - other.x) * 1.32;
        const dy = y - other.y;
        const minDist = other.r + 3.2;
        if (dx * dx + dy * dy < minDist * minDist) {
          overlaps = true;
          break;
        }
      }

      if (!overlaps) {
        placed.push({ x, y, r: 3.4 });
        marks.push({
          id: `mark-${i}`,
          kind: i % 5,
          x,
          y,
          rotate: Math.round(Math.random() * 360),
          opacity: Math.round((0.42 + Math.random() * 0.28) * 100) / 100,
        });
        break;
      }
    }
  }

  return { doodles, marks };
}

export function LoaderDoodles() {
  const { doodles, marks } = useMemo(() => generateScatteredLayout(), []);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      {marks.map((mark, idx) => (
        <div
          key={mark.id}
          className="absolute -translate-x-1/2 -translate-y-1/2"
          style={{
            left: `${mark.x}%`,
            top: `${mark.y}%`,
            opacity: mark.opacity,
            transform: `translate(-50%, -50%) rotate(${mark.rotate}deg)`,
          }}
        >
          <svg
            viewBox="0 0 20 20"
            className="loader-doodle-twinkle h-4 w-4"
            style={{
              animationDuration: `${2.4 + (idx % 5) * 0.45}s`,
              animationDelay: `${-(idx % 7) * 0.38}s`,
            }}
            fill="none"
          >
            {mark.kind === 0 && (
              <path
                d="M10 3V17M3 10H17"
                stroke="#5a3454"
                strokeWidth="1.9"
                strokeLinecap="round"
              />
            )}
            {mark.kind === 1 && (
              <path
                d="M5 5L15 15M15 5L5 15"
                stroke="#a63a50"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            )}
            {mark.kind === 2 && (
              <polygon
                points="10,3 17,15 3,15"
                fill="#fff1dc"
                stroke="#5a3454"
                strokeWidth="1.6"
                strokeLinejoin="round"
              />
            )}
            {mark.kind === 3 && (
              <rect
                x="5"
                y="5"
                width="10"
                height="10"
                fill="#ffeef0"
                stroke="#5a3454"
                strokeWidth="1.6"
              />
            )}
            {mark.kind === 4 && (
              <circle cx="10" cy="10" r="3.4" fill="#9a677c" />
            )}
          </svg>
        </div>
      ))}

      {doodles.map((item, idx) => {
        const motionClass =
          idx % 3 === 0
            ? 'loader-doodle-sway'
            : item.altFloat
              ? 'loader-doodle-float-alt'
              : 'loader-doodle-float';
        return (
          <div
            key={item.template.id}
            className="absolute"
            style={{
              left: `${item.x}%`,
              top: `${item.y}%`,
              opacity: item.opacity,
              transform: `translate(-50%, -50%) rotate(${item.rotate}deg) scale(${item.scale})`,
            }}
          >
            <svg
              viewBox={item.template.viewBox}
              className={`${item.template.className} ${motionClass}`}
              style={{
                animationDuration: `${item.durationSec}s`,
                animationDelay: `${item.delaySec}s`,
              }}
              fill="none"
            >
              {item.template.render()}
            </svg>
          </div>
        );
      })}
    </div>
  );
}
