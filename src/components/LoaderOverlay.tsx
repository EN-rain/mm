interface LoaderOverlayProps {
  progress: number;
  status: string;
  hidden: boolean;
}

export function LoaderOverlay({ progress, status, hidden }: LoaderOverlayProps) {
  const clamped = Math.max(8, Math.min(100, progress));

  return (
    <div
      id="loader"
      aria-live="polite"
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center gap-5 transition-all duration-[650ms] ease-out ${
        hidden ? 'pointer-events-none invisible opacity-0' : 'visible opacity-100'
      }`}
      style={{
        background:
          'radial-gradient(circle at 50% 42%, #361d3a 0%, #231227 58%, #160b19 100%)',
      }}
    >
      <div className="relative flex h-[82px] w-[82px] items-center justify-center">
        <div className="animate-loader-spin absolute inset-0 rounded-full border-[2.5px] border-[#ffb4da]/15 border-t-[#ff94c4] border-r-[#ff94c4]/55" />
        <div className="animate-loader-spin-rev absolute inset-[11px] rounded-full border-2 border-[#ffd898]/15 border-b-[#ffd08a] border-l-[#ffd08a]/45" />
        <div
          className="animate-loader-heart text-[22px] text-[#ffb0d6]"
          style={{ textShadow: '0 0 18px rgba(255, 132, 194, 0.7)' }}
        >
          &#9829;
        </div>
      </div>

      <div className="text-[15px] font-bold tracking-[0.16em] text-[#fff2f8] uppercase">
        Mita&apos;s Room
      </div>

      <div className="h-[5px] w-[220px] overflow-hidden rounded-full bg-[#ffd2e8]/15 shadow-inner">
        <div
          className="h-full rounded-full transition-[width] duration-300 ease-out"
          style={{
            width: `${clamped}%`,
            background: 'linear-gradient(90deg, #ff8ec7, #ffd08a)',
            boxShadow: '0 0 12px rgba(255, 142, 199, 0.65)',
          }}
        />
      </div>

      <div className="min-h-[16px] text-[11.5px] tracking-[0.06em] text-[#f6d0e4]/75">
        {status}
      </div>
    </div>
  );
}
