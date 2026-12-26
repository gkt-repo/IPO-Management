import { useEffect, useRef, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Bell,
  CreditCard,
  Database,
  Monitor,
  Moon,
  Search,
  Sun,
  X,
} from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { cn } from '../lib/utils';

export function AppLayout({ children }: { children: ReactNode }) {
  const { unreadCount, pans } = useAppData();
  const { user } = useAuth();
  const { mode, cycleMode } = useTheme();
  const canAccessDataTools = user?.canAccessDataTools === true;
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const searchInputRef = useRef<HTMLInputElement>(null);

  const isDashboard = location.pathname === '/dashboard';
  const searchValue = isDashboard ? (searchParams.get('q') ?? '') : '';

  const updateSearch = (nextVal: string) => {
    if (!isDashboard) {
      const qs = nextVal.trim() ? `?q=${encodeURIComponent(nextVal)}` : '';
      navigate(`/dashboard${qs}`);
      return;
    }
    const next = new URLSearchParams(searchParams);
    if (nextVal) next.set('q', nextVal);
    else next.delete('q');
    setSearchParams(next, { replace: true });
  };

  // Global `/` shortcut to focus search pill
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const tag = (document.activeElement?.tagName || '').toLowerCase();
        const isEditable =
          tag === 'input' ||
          tag === 'textarea' ||
          tag === 'select' ||
          (document.activeElement as HTMLElement | null)?.isContentEditable;
        if (!isEditable) {
          e.preventDefault();
          searchInputRef.current?.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const themeTitle =
    mode === 'system'
      ? 'Theme: System (click for Light)'
      : mode === 'light'
        ? 'Theme: Light (click for Dark)'
        : 'Theme: Dark (click for System)';

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text-primary)]">
      {/* Always-black top bar matching the Flutter app identity */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-black text-white">
        <div className="mx-auto flex h-15 max-w-[1280px] items-center gap-3 px-4 sm:px-6">
          <Link
            to="/dashboard"
            className="flex shrink-0 items-center gap-2.5 rounded-lg py-1 pr-1 transition-opacity hover:opacity-90"
          >
            <img
              src="/app-icon.png"
              alt="IPO Tracker"
              className="h-8 w-8 rounded-lg border border-white/20 object-cover"
            />
            <span className="hidden text-[15px] font-extrabold tracking-tight sm:inline">
              IPO Tracker
            </span>
          </Link>

          {/* Search pill */}
          <div className="flex flex-1 justify-center">
            <div className="relative w-full max-w-[440px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/70" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchValue}
                onChange={(e) => updateSearch(e.target.value)}
                placeholder="Search IPO or registrar..."
                aria-label="Search IPO or registrar"
                className="h-9 w-full rounded-full border border-white/25 bg-white/14 pl-9 pr-12 text-[13px] font-medium text-white placeholder-white/65 outline-none transition focus:border-white/60 focus:bg-white/20"
              />
              {searchValue ? (
                <button
                  type="button"
                  onClick={() => updateSearch('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-white/80 hover:bg-white/15 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : (
                <kbd className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded border border-white/25 bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold text-white/70 sm:inline">
                  /
                </kbd>
              )}
            </div>
          </div>

          {/* Right action bar */}
          <nav className="flex shrink-0 items-center gap-1 sm:gap-1.5">
            {canAccessDataTools && (
              <Link
                to="/data"
                title="Data Status & Exports"
                aria-label="Data Status & Exports"
                className={cn(
                  'flex h-9 w-9 items-center justify-center rounded-lg transition hover:bg-white/12',
                  location.pathname === '/data' && 'bg-white/18 text-emerald-400',
                )}
              >
                <Database className="h-[18px] w-[18px]" />
              </Link>
            )}

            <button
              type="button"
              onClick={cycleMode}
              title={themeTitle}
              aria-label={themeTitle}
              className="flex h-9 w-9 items-center justify-center rounded-lg transition hover:bg-white/12"
            >
              {mode === 'system' ? (
                <Monitor className="h-[18px] w-[18px]" />
              ) : mode === 'light' ? (
                <Sun className="h-[18px] w-[18px]" />
              ) : (
                <Moon className="h-[18px] w-[18px]" />
              )}
            </button>

            <Link
              to="/notifications"
              title="Notifications"
              aria-label="Notifications"
              className={cn(
                'relative flex h-9 w-9 items-center justify-center rounded-lg transition hover:bg-white/12',
                location.pathname === '/notifications' && 'bg-white/18',
              )}
            >
              <Bell className="h-[19px] w-[19px]" />
              {unreadCount > 0 && (
                <span className="tabular-nums absolute right-0.5 top-0.5 min-w-[17px] rounded-full border-[1.5px] border-black bg-[#dc2626] px-1 text-center text-[9.5px] font-extrabold leading-[14px] text-white">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </Link>

            <Link
              to="/pan-settings"
              title="PANs & Account Settings"
              aria-label="PANs & Account Settings"
              className={cn(
                'relative flex h-9 w-9 items-center justify-center rounded-lg transition hover:bg-white/12',
                location.pathname === '/pan-settings' && 'bg-white/18',
              )}
            >
              <CreditCard className="h-[19px] w-[19px]" />
              {pans.length > 0 && (
                <span className="tabular-nums absolute right-0.5 top-0.5 min-w-[17px] rounded-full border-[1.5px] border-black bg-[#10b981] px-1 text-center text-[9.5px] font-extrabold leading-[14px] text-white">
                  {pans.length}
                </span>
              )}
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-[1280px] px-4 py-5 pb-14 sm:px-6">{children}</main>
    </div>
  );
}
