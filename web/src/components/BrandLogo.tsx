import type { ReactNode } from 'react';

export function BrandLogo({ size = 72 }: { size?: number }) {
  const radius = Math.round(size * 0.25);
  return (
    <div
      style={{ width: size, height: size, borderRadius: radius }}
      className="overflow-hidden border border-sky-400/30 bg-[#081633] shadow-[0_10px_28px_rgba(16,42,99,0.35)]"
    >
      <img
        src="/app-icon.png"
        alt="IPO Allotment Tracker"
        className="h-full w-full object-cover"
      />
    </div>
  );
}

export function AuthScreenShell({
  title,
  subtitle,
  eyebrow,
  footer,
  children,
}: {
  title: string;
  subtitle: string;
  eyebrow?: string;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="relative min-h-screen bg-[var(--bg)]">
      {/* Top pitch-black brand backdrop matching the mobile app */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-[280px] overflow-hidden rounded-b-[32px]"
        style={{
          background: 'linear-gradient(135deg, #000000 0%, #0a0a0a 55%, #171717 100%)',
        }}
      >
        <div
          className="absolute inset-0 opacity-60"
          style={{
            backgroundImage: 'repeating-linear-gradient(to bottom, transparent 0, transparent 35px, rgba(255,255,255,0.05) 36px)',
          }}
        />
        <div
          className="absolute -right-12 top-0 h-72 w-72 rounded-full"
          style={{
            background: 'radial-gradient(circle, rgba(16,185,129,0.18) 0%, transparent 70%)',
          }}
        />
      </div>

      <div className="relative z-10 flex min-h-screen items-center justify-center px-5 py-10">
        <div className="w-full max-w-[440px]">
          <div className="flex flex-col items-center text-center">
            <BrandLogo size={72} />
            {eyebrow && (
              <span className="mt-4 inline-flex items-center rounded-full border border-white/20 bg-white/15 px-3 py-1 text-[11px] font-semibold tracking-wide text-white">
                {eyebrow}
              </span>
            )}
            <h1 className="mt-4 text-[26px] font-extrabold tracking-tight text-white">{title}</h1>
            <p className="mt-1.5 max-w-sm text-[13.5px] leading-relaxed text-white/80">
              {subtitle}
            </p>
          </div>

          <div className="mt-6 rounded-[22px] border border-[var(--border)] bg-[var(--surface)] p-6 shadow-[0_14px_36px_rgba(0,0,0,0.09)] dark:shadow-[0_14px_36px_rgba(0,0,0,0.45)]">
            {children}
          </div>

          {footer && <div className="mt-4 text-center">{footer}</div>}
        </div>
      </div>
    </div>
  );
}
