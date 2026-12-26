import { useEffect } from 'react';
import { ExternalLink, Lock, ShieldCheck, X } from 'lucide-react';
import { extractHost, formatRegistrar } from '../lib/formatters';

export function RegistrarModal({
  url,
  registrar,
  ipoName,
  onClose,
}: {
  url: string;
  registrar: string;
  ipoName: string;
  onClose: () => void;
}) {
  const isHttps = url.toLowerCase().startsWith('https://');
  const host = extractHost(url);
  const registrarName = formatRegistrar(registrar);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${registrarName} Verification Portal`}
        className="w-full max-w-md overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--info-light)] text-[var(--accent)]">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-[15.5px] font-bold text-[var(--text-primary)]">
                {registrarName} Allotment Portal
              </h2>
              <div className="mt-0.5 flex items-center gap-1 text-[11.5px] text-[var(--text-secondary)]">
                <Lock className={`h-3 w-3 ${isHttps ? 'text-emerald-500' : 'text-amber-500'}`} />
                <span className="truncate">{host}</span>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 px-5 py-4 text-[13px] leading-relaxed text-[var(--text-secondary)]">
          <p>
            Official registrar sites block embedded iframes for security, so{' '}
            <strong className="text-[var(--text-primary)]">{ipoName}</strong> opens in a new
            browser tab.
          </p>
          <div className="rounded-xl border border-[color-mix(in_srgb,var(--info)_28%,transparent)] bg-[var(--info-light)] p-3 text-[12.5px] text-[var(--text-primary)]">
            Enter your <strong>full PAN</strong> directly on the registrar&apos;s official form to
            independently verify allotment status.
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-[var(--border-subtle)] px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl px-4 py-2 text-[13px] font-semibold text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]"
          >
            Cancel
          </button>
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--primary-btn)] px-4 py-2 text-[13px] font-bold text-white transition hover:bg-[var(--primary-btn-hover)]"
          >
            <span>Open {registrarName}</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>
    </div>
  );
}
