import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Bell,
  BellOff,
  CheckCheck,
  CheckCircle2,
  Loader2,
  PieChart,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { formatRelativeTime } from '../lib/formatters';
import { cn } from '../lib/utils';
import type { NotificationItem, NotificationType } from '../types/api';

function getIconStyle(type: NotificationType) {
  switch (type) {
    case 'ALLOTMENT_ALLOTTED':
      return { Icon: CheckCircle2, fg: 'var(--success)', bg: 'var(--success-light)' };
    case 'ALLOTMENT_MIXED':
      return { Icon: PieChart, fg: 'var(--accent)', bg: 'var(--info-light)' };
    case 'ALLOTMENT_NOT_ALLOTTED':
      return { Icon: XCircle, fg: 'var(--error)', bg: 'var(--error-light)' };
    case 'TEST':
    default:
      return { Icon: Bell, fg: 'var(--primary-fg)', bg: 'var(--info-light)' };
  }
}

function getTargetRoute(item: NotificationItem): string | null {
  const rawRoute = item.data?.route;
  if (typeof rawRoute === 'string' && rawRoute.startsWith('/')) {
    return rawRoute;
  }
  if (item.ipoId) return `/ipo/${item.ipoId}`;
  return null;
}

export function NotificationsPage() {
  const {
    notifications,
    unreadCount,
    isLoadingNotifications,
    notificationError,
    fetchNotifications,
    markNotificationRead,
    markAllNotificationsRead,
  } = useAppData();
  const navigate = useNavigate();

  useEffect(() => {
    void fetchNotifications();
  }, [fetchNotifications]);

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('/dashboard')}
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[13px] font-semibold text-[var(--text-secondary)] hover:bg-[var(--surface)] hover:text-[var(--text-primary)]"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back</span>
          </button>
          <h1 className="text-[20px] font-extrabold tracking-tight text-[var(--text-primary)]">
            Notifications
          </h1>
          {unreadCount > 0 && (
            <span className="tabular-nums rounded-full bg-[var(--error)] px-2 py-0.5 text-[11px] font-extrabold text-white">
              {unreadCount} new
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={() => void markAllNotificationsRead()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-[12px] font-bold text-[var(--accent)] hover:border-[var(--accent)]"
            >
              <CheckCheck className="h-3.5 w-3.5" />
              Mark all read
            </button>
          )}
          <button
            type="button"
            onClick={() => void fetchNotifications()}
            className="flex h-8 w-8 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            title="Refresh notifications"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', isLoadingNotifications && 'animate-spin')} />
          </button>
        </div>
      </div>

      {notificationError && (
        <div className="rounded-xl border border-[color-mix(in_srgb,var(--error)_30%,transparent)] bg-[var(--error-light)] px-4 py-2.5 text-[13px] text-[var(--error)]">
          {notificationError}
        </div>
      )}

      {isLoadingNotifications && notifications.length === 0 ? (
        <div className="flex justify-center py-14">
          <Loader2 className="h-6 w-6 animate-spin text-[var(--accent)]" />
        </div>
      ) : notifications.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-6 py-16 text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--neutral-light)] text-[var(--text-secondary)]">
            <BellOff className="h-8 w-8" />
          </div>
          <h2 className="mt-4 text-[17px] font-extrabold text-[var(--text-primary)]">
            No allotment alerts yet
          </h2>
          <p className="mt-1.5 max-w-md text-[13.5px] leading-relaxed text-[var(--text-secondary)]">
            Mark an IPO as applied and we will automatically check KFintech and MUFG Intime
            starting at 5:00 PM IST on the allotment date.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {notifications.map((item) => {
            const isUnread = !item.readAt;
            const { Icon, fg, bg } = getIconStyle(item.type);
            const route = getTargetRoute(item);

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (isUnread) void markNotificationRead(item.id);
                  if (route && route !== '/notifications') navigate(route);
                }}
                className={cn(
                  'flex w-full items-start gap-3.5 rounded-2xl border p-4 text-left transition hover:border-[var(--border-strong)]',
                  isUnread
                    ? 'border-[color-mix(in_srgb,var(--accent)_38%,transparent)] bg-[var(--info-light)]/55'
                    : 'border-[var(--border)] bg-[var(--surface)]',
                )}
              >
                <div
                  style={{ color: fg, backgroundColor: bg }}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                >
                  <Icon className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <span
                      className={cn(
                        'text-[14px] text-[var(--text-primary)]',
                        isUnread ? 'font-extrabold' : 'font-bold',
                      )}
                    >
                      {item.title}
                    </span>
                    {isUnread && (
                      <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[var(--accent)]" />
                    )}
                  </div>
                  <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                    {item.body}
                  </p>
                  <div className="tabular-nums mt-1.5 text-[11.5px] font-medium text-[var(--text-tertiary)]">
                    {formatRelativeTime(item.createdAt)}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
