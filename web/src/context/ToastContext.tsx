import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { cn } from '../lib/utils';

type ToastVariant = 'default' | 'success' | 'error' | 'info';

interface ToastItem {
  id: number;
  message: string;
  variant: ToastVariant;
  action?: { label: string; onClick: () => void };
}

interface ToastContextValue {
  showToast: (
    message: string,
    options?: {
      variant?: ToastVariant;
      durationMs?: number;
      action?: { label: string; onClick: () => void };
    },
  ) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const idRef = useRef(1);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (
      message: string,
      options?: {
        variant?: ToastVariant;
        durationMs?: number;
        action?: { label: string; onClick: () => void };
      },
    ) => {
      const id = idRef.current++;
      const variant = options?.variant ?? 'default';
      const durationMs = options?.durationMs ?? 3600;
      setToasts((prev) => [...prev.slice(-2), { id, message, variant, action: options?.action }]);
      window.setTimeout(() => dismiss(id), durationMs);
    },
    [dismiss],
  );

  const value = useMemo(() => ({ showToast }), [showToast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed bottom-20 left-4 right-4 z-50 flex flex-col items-center gap-2 sm:bottom-6 sm:left-auto sm:right-6 sm:items-end"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={cn(
              'animate-toast-in pointer-events-auto flex max-w-md items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-[13px] font-medium text-white shadow-xl',
              toast.variant === 'success' && 'border-emerald-500/40 bg-[#0b2a1c]',
              toast.variant === 'error' && 'border-red-500/40 bg-[#3a1114]',
              toast.variant === 'info' && 'border-sky-500/40 bg-[#0c2238]',
              toast.variant === 'default' && 'border-white/15 bg-[#0f172a] dark:bg-[#262626]',
            )}
          >
            {toast.variant === 'success' && <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />}
            {toast.variant === 'error' && <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />}
            {toast.variant === 'info' && <Info className="h-4 w-4 shrink-0 text-sky-400" />}
            <span className="flex-1 leading-snug">{toast.message}</span>
            {toast.action && (
              <button
                type="button"
                onClick={() => {
                  toast.action?.onClick();
                  dismiss(toast.id);
                }}
                className="shrink-0 rounded-md px-2 py-0.5 text-xs font-bold text-emerald-400 hover:bg-white/10"
              >
                {toast.action.label}
              </button>
            )}
            <button
              type="button"
              onClick={() => dismiss(toast.id)}
              aria-label="Dismiss notification"
              className="shrink-0 rounded-md p-0.5 text-white/60 hover:bg-white/10 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}
