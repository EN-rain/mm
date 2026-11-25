interface ExploreCrosshairProps {
  visible: boolean;
}

export function ExploreCrosshair({ visible }: ExploreCrosshairProps) {
  return (
    <div
      id="explore-crosshair"
      aria-hidden="true"
      className={`pointer-events-none fixed top-1/2 left-1/2 z-[28] -mt-[3.5px] -ml-[3.5px] h-[7px] w-[7px] rounded-full bg-[#fff8f4]/90 transition-opacity duration-200 ${
        visible ? 'opacity-100' : 'opacity-0'
      }`}
      style={{
        boxShadow: '0 0 0 1.5px rgba(90, 52, 84, 0.45), 0 0 8px rgba(244, 123, 132, 0.55)',
      }}
    />
  );
}
