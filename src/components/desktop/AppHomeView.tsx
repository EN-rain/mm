import { getAppHomeContent } from './appHomeData';
import { isLandscapeGameApp, type DesktopAppMeta } from './types';

interface AppHomeViewProps {
  app: DesktopAppMeta;
  onOpenDemo: () => void;
  mobileLayout?: boolean;
}

function GitHubMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden="true">
      <path d="M8 0C3.58 0 0 3.58 0 8a8 8 0 0 0 5.47 7.59c.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.65 7.65 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
    </svg>
  );
}

export function AppHomeView({ app, onOpenDemo, mobileLayout = false }: AppHomeViewProps) {
  const info = getAppHomeContent(app.id);

  if (mobileLayout) {
    return (
      <div
        data-testid={`app-home-${app.id}`}
        className="flex h-full w-full flex-col overflow-hidden bg-[#fff7f2] text-[#462842]"
        style={{
          fontFamily: '"DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        }}
      >
        <main className="min-h-0 flex-1 overflow-y-auto px-5 py-6">
          {/* Stacked Preview Visual */}
          <div className="mb-5 flex justify-center">
            {info.previewImage ? (
              info.previewImage.src.includes('game-logo') ? (
                <div className="flex h-36 w-full items-center justify-center rounded-2xl bg-[#f5e7e1]/75 p-4">
                  <img
                    src={info.previewImage.src}
                    alt={info.previewImage.alt}
                    draggable={false}
                    className="h-24 w-24 object-contain"
                    style={info.previewImage.pixelated ? { imageRendering: 'pixelated' } : undefined}
                  />
                </div>
              ) : (
                <img
                  src={info.previewImage.src}
                  alt={info.previewImage.alt}
                  draggable={false}
                  className="aspect-[16/10] max-h-[190px] w-full rounded-2xl border border-[#5a3454]/12 object-cover"
                  style={info.previewImage.pixelated ? { imageRendering: 'pixelated' } : undefined}
                />
              )
            ) : (
              <div className="flex h-32 w-full items-center justify-center rounded-2xl bg-[#f5e7e1]/75">
                <img
                  src={app.iconSrc}
                  alt={`${app.name} icon`}
                  draggable={false}
                  className={`h-20 w-20 rounded-2xl object-contain ${
                    app.id === 'pockettrades' ? 'mix-blend-multiply' : ''
                  }`}
                />
              </div>
            )}
          </div>

          {/* Kicker + Headline + Overview */}
          <p className="text-[12px] font-semibold tracking-[0.06em] text-[#8c6684] uppercase">
            {info.subtitle}
          </p>
          <h1
            className="mt-1.5 text-[24px] leading-[1.18] font-extrabold tracking-tight text-[#462842] text-balance"
            style={{ fontFamily: '"Manrope", "DM Sans", sans-serif' }}
          >
            {info.headline}
          </h1>
          <p className="mt-3 text-[15px] leading-[1.6] text-[#6d4967]">{info.overview}</p>

          {/* Single-Column Hairline-Divided Highlights */}
          <section className="mt-6 divide-y divide-[#5a3454]/12 border-t border-[#5a3454]/14">
            {info.highlights.map((item) => (
              <div key={item.title} className="py-4">
                <h2
                  className="text-[14.5px] font-bold tracking-tight text-[#5a3454]"
                  style={{ fontFamily: '"Manrope", "DM Sans", sans-serif' }}
                >
                  {item.title}
                </h2>
                <p className="mt-1 text-[13.5px] leading-[1.55] text-[#6d4967]">{item.detail}</p>
              </div>
            ))}
          </section>

          {/* Quiet Stack & Repository Metadata */}
          <div className="mt-2 space-y-2.5 border-t border-[#5a3454]/14 pt-4 text-[13px]">
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
              <span className="font-semibold text-[#5a3454]">Built with</span>
              <span className="text-[#8c6684]">{info.stack.join(' · ')}</span>
            </div>
            <a
              href={info.repoUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 font-medium text-[#5a3454] underline-offset-4 active:text-[#d95f70]"
            >
              <GitHubMark className="h-3.5 w-3.5 shrink-0" />
              <span
                className="break-all text-[12px]"
                style={{ fontFamily: '"JetBrains Mono", ui-monospace, monospace' }}
              >
                {app.repo}
              </span>
            </a>
          </div>
        </main>

        {/* Sticky Bottom Mobile CTA */}
        <footer
          style={{ paddingBottom: 'max(0.875rem, env(safe-area-inset-bottom))' }}
          className="shrink-0 border-t border-[#5a3454]/14 bg-[#faeee8] px-5 pt-3"
        >
          {isLandscapeGameApp(app.id) && (
            <p className="mb-2 text-center text-[12px] font-medium text-[#8c6684]">
              Best played in landscape — rotate your phone to play
            </p>
          )}
          {info.hasDemo ? (
            <button
              type="button"
              onClick={onOpenDemo}
              aria-label={info.ctaLabel === 'Demo' ? `Open ${app.name} Demo` : info.ctaLabel}
              style={{ fontFamily: '"Manrope", "DM Sans", sans-serif' }}
              className="flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#5a3454] px-6 py-3 text-[14.5px] font-bold tracking-wide text-[#fff7f2] shadow-[0_6px_18px_rgba(90,52,84,0.22)] transition-colors active:bg-[#7b4673]"
            >
              <span>{info.ctaLabel}</span>
              <svg
                viewBox="0 0 16 16"
                className="h-4 w-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M3.5 8h9" />
                <path d="M8.5 4l4 4-4 4" />
              </svg>
            </button>
          ) : (
            <a
              href={info.repoUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`View ${app.name} repository on GitHub`}
              style={{ fontFamily: '"Manrope", "DM Sans", sans-serif' }}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-[#5a3454] px-6 py-3 text-[14.5px] font-bold tracking-wide text-[#fff7f2] shadow-[0_6px_18px_rgba(90,52,84,0.22)] transition-colors active:bg-[#7b4673]"
            >
              <GitHubMark className="h-4 w-4 shrink-0" />
              <span>{info.ctaLabel}</span>
              <svg
                viewBox="0 0 16 16"
                className="h-4 w-4 shrink-0"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M5 11L11 5" />
                <path d="M6.5 5H11v4.5" />
              </svg>
            </a>
          )}
        </footer>
      </div>
    );
  }

  return (
    <div
      data-testid={`app-home-${app.id}`}
      className="flex h-full w-full flex-col overflow-hidden bg-[#fff7f2] text-[#462842]"
      style={{
        fontFamily: '"DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      }}
    >
      {/* Top Bar matching 3D bedroom warm cream & plum aesthetic */}
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-[#5a3454]/14 px-8">
        <div className="flex min-w-0 items-center gap-2.5">
          <img
            src={app.iconSrc}
            alt=""
            draggable={false}
            className={`h-6 w-6 shrink-0 rounded-md object-contain ${
              app.id === 'pockettrades' ? 'mix-blend-multiply' : ''
            }`}
          />
          <span
            className="truncate text-[13.5px] font-bold tracking-tight text-[#5a3454]"
            style={{ fontFamily: '"Manrope", "DM Sans", sans-serif' }}
          >
            {app.name}
          </span>
          <span aria-hidden="true" className="text-xs text-[#8c6684]/70">
            ·
          </span>
          <span className="truncate text-xs text-[#8c6684]">{info.subtitle}</span>
        </div>

        <a
          href={info.repoUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`View ${app.name} on GitHub (${app.repo})`}
          className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-[#5a3454] underline-offset-4 transition-colors hover:text-[#d95f70] hover:underline"
        >
          <GitHubMark className="h-3.5 w-3.5 shrink-0" />
          <span
            className="max-w-[270px] truncate text-[11.5px]"
            style={{ fontFamily: '"JetBrains Mono", ui-monospace, monospace' }}
          >
            {app.repo}
          </span>
          <svg
            viewBox="0 0 16 16"
            className="h-3 w-3 shrink-0"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M5 11L11 5" />
            <path d="M6.5 5H11v4.5" />
          </svg>
        </a>
      </header>

      {/* Main Editorial Content — Calm Warm Cream Canvas Matching the 3D Scene */}
      <main className="flex min-h-0 flex-1 flex-col justify-between overflow-y-auto px-8 py-6">
        {/* Hero Statement */}
        <section className="flex items-start justify-between gap-7">
          <div className="min-w-0 flex-1">
            <h1
              className="max-w-[26ch] text-[27px] leading-[1.15] font-extrabold tracking-tight text-[#462842] text-balance"
              style={{ fontFamily: '"Manrope", "DM Sans", sans-serif' }}
            >
              {info.headline}
            </h1>
            <p className="mt-2.5 max-w-[60ch] text-[13.5px] leading-[1.6] text-[#6d4967]">
              {info.overview}
            </p>
          </div>

          {info.previewImage ? (
            info.previewImage.src.includes('game-logo') ? (
              <img
                src={info.previewImage.src}
                alt={info.previewImage.alt}
                draggable={false}
                className="h-[92px] w-[92px] shrink-0 object-contain"
                style={info.previewImage.pixelated ? { imageRendering: 'pixelated' } : undefined}
              />
            ) : (
              <img
                src={info.previewImage.src}
                alt={info.previewImage.alt}
                draggable={false}
                className="h-[108px] w-[176px] shrink-0 rounded-xl object-cover"
                style={info.previewImage.pixelated ? { imageRendering: 'pixelated' } : undefined}
              />
            )
          ) : (
            <img
              src={app.iconSrc}
              alt={`${app.name} icon`}
              draggable={false}
              className={`h-[76px] w-[76px] shrink-0 rounded-2xl object-contain ${
                app.id === 'pockettrades' ? 'mix-blend-multiply' : ''
              }`}
            />
          )}
        </section>

        {/* Three Clean Horizontal Highlights (Hairline Divided, Zero Boxes) */}
        <section className="mt-5 grid grid-cols-3 gap-6 border-t border-[#5a3454]/14 pt-5">
          {info.highlights.map((item) => (
            <div key={item.title}>
              <h2
                className="text-[13px] font-bold tracking-tight text-[#5a3454]"
                style={{ fontFamily: '"Manrope", "DM Sans", sans-serif' }}
              >
                {item.title}
              </h2>
              <p className="mt-1.5 text-[12px] leading-[1.55] text-[#6d4967]">{item.detail}</p>
            </div>
          ))}
        </section>

        {/* Quiet Stack Line */}
        <div className="mt-5 flex flex-wrap items-baseline gap-x-3 gap-y-1 border-t border-[#5a3454]/14 pt-3.5 text-xs">
          <span className="font-semibold text-[#5a3454]">Built with</span>
          <span className="text-[#8c6684]">{info.stack.join(' · ')}</span>
        </div>
      </main>

      {/* Bottom-Center Primary CTA: Demo for interactive apps, GitHub link for plugins */}
      <footer className="flex h-[64px] shrink-0 items-center justify-center border-t border-[#5a3454]/14 bg-[#faeee8]/65 px-8">
        {info.hasDemo ? (
          <button
            type="button"
            onClick={onOpenDemo}
            aria-label={info.ctaLabel === 'Demo' ? `Open ${app.name} Demo` : info.ctaLabel}
            style={{ fontFamily: '"Manrope", "DM Sans", sans-serif' }}
            className="inline-flex min-w-[164px] cursor-pointer items-center justify-center gap-2 rounded-full bg-[#5a3454] px-9 py-2.5 text-[13px] font-bold tracking-wide text-[#fff7f2] shadow-[0_6px_18px_rgba(90,52,84,0.22)] transition-all duration-150 hover:bg-[#7b4673] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5a3454]"
          >
            <span>{info.ctaLabel}</span>
            <svg
              viewBox="0 0 16 16"
              className="h-3.5 w-3.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M3.5 8h9" />
              <path d="M8.5 4l4 4-4 4" />
            </svg>
          </button>
        ) : (
          <a
            href={info.repoUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`View ${app.name} repository on GitHub`}
            style={{ fontFamily: '"Manrope", "DM Sans", sans-serif' }}
            className="inline-flex min-w-[184px] items-center justify-center gap-2 rounded-full bg-[#5a3454] px-8 py-2.5 text-[13px] font-bold tracking-wide text-[#fff7f2] shadow-[0_6px_18px_rgba(90,52,84,0.22)] transition-all duration-150 hover:bg-[#7b4673] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5a3454]"
          >
            <GitHubMark className="h-3.5 w-3.5 shrink-0" />
            <span>{info.ctaLabel}</span>
            <svg
              viewBox="0 0 16 16"
              className="h-3.5 w-3.5 shrink-0"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M5 11L11 5" />
              <path d="M6.5 5H11v4.5" />
            </svg>
          </a>
        )}
      </footer>
    </div>
  );
}
