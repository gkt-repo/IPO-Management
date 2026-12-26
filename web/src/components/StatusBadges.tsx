import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Info,
  MinusCircle,
  XCircle,
} from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import {
  allotmentStatusLabel,
  companyAvatarColor,
  companyMonogram,
  formatSubscriptionTimes,
} from '../lib/formatters';
import { cn, getStatusVisuals } from '../lib/utils';
import type { AllotmentStatus, IpoLifecycle, IssueType } from '../types/api';

export function CompanyAvatar({ name, size = 38 }: { name: string; size?: number }) {
  const { resolved } = useTheme();
  const isDark = resolved === 'dark';
  const color = companyAvatarColor(name, isDark);

  return (
    <div
      style={{
        width: size,
        height: size,
        backgroundColor: isDark ? `${color}22` : `${color}14`,
        borderColor: isDark ? `${color}55` : `${color}30`,
        color,
        fontSize: Math.max(11, Math.round(size * 0.34)),
      }}
      className="flex shrink-0 items-center justify-center rounded-xl border font-extrabold tracking-tight select-none"
      aria-hidden="true"
    >
      {companyMonogram(name)}
    </div>
  );
}

export function StatusIcon({ status, className }: { status: AllotmentStatus | string; className?: string }) {
  switch ((status ?? '').toUpperCase()) {
    case 'ALLOTTED':
      return <CheckCircle2 className={className} />;
    case 'NOT_ALLOTTED':
      return <XCircle className={className} />;
    case 'PENDING':
      return <Clock className={className} />;
    case 'LOOKUP_FAILED':
      return <AlertCircle className={className} />;
    case 'NOT_SUPPORTED':
      return <Info className={className} />;
    case 'NOT_APPLIED':
    default:
      return <MinusCircle className={className} />;
  }
}

export function BoardBadge({ issueType }: { issueType: IssueType }) {
  const isSme = issueType === 'SME';
  return (
    <span
      style={{
        color: isSme ? 'var(--sme-fg)' : 'var(--mainboard-fg)',
        backgroundColor: isSme ? 'var(--sme-bg)' : 'var(--mainboard-bg)',
      }}
      className="inline-flex items-center rounded-md px-2 py-0.5 text-[10.5px] font-bold tracking-wide"
    >
      {isSme ? 'SME' : 'Mainboard'}
    </span>
  );
}

export function LifecycleBadge({ lifecycle }: { lifecycle: IpoLifecycle }) {
  const styles = {
    OPEN: {
      dot: 'bg-emerald-500',
      label: 'Open',
      className: 'bg-[var(--success-light)] text-[var(--success)]',
    },
    CLOSED: {
      dot: 'bg-slate-400',
      label: 'Closed',
      className: 'bg-[var(--neutral-light)] text-[var(--neutral)]',
    },
    UPCOMING: {
      dot: 'bg-sky-500',
      label: 'Upcoming',
      className: 'bg-[var(--info-light)] text-[var(--info)]',
    },
    UNKNOWN: {
      dot: 'bg-amber-500',
      label: 'Dates TBA',
      className: 'bg-[var(--warning-light)] text-[var(--warning)]',
    },
  }[lifecycle];

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10.5px] font-bold',
        styles.className,
      )}
    >
      <span className={cn('h-1.5 w-1.5 rounded-full', styles.dot, lifecycle === 'OPEN' && 'animate-pulse')} />
      {styles.label}
    </span>
  );
}

export function StatusPill({
  status,
  shares,
  allottedPanCount = 0,
}: {
  status: AllotmentStatus;
  shares?: number | null;
  allottedPanCount?: number;
}) {
  const visuals = getStatusVisuals(status);
  let text = allotmentStatusLabel(status);
  if (status === 'ALLOTTED') {
    if (shares && shares > 0) {
      text =
        allottedPanCount > 1
          ? `Allotted • ${shares} shares (${allottedPanCount} PANs)`
          : `Allotted • ${shares} shares`;
    } else if (allottedPanCount > 1) {
      text = `Allotted (${allottedPanCount} PANs)`;
    }
  }

  return (
    <span
      style={{
        color: visuals.fg,
        backgroundColor: visuals.bg,
        borderColor: visuals.border,
      }}
      className="tabular-nums inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-bold"
    >
      <StatusIcon status={status} className="h-3.5 w-3.5 shrink-0" />
      <span>{text}</span>
    </span>
  );
}

export function GmpBadge({ gmpPrice, gmpPercent }: { gmpPrice?: number | null; gmpPercent: number }) {
  const tone =
    gmpPercent < 5
      ? { fg: 'var(--error)', bg: 'var(--error-light)' }
      : gmpPercent <= 20
        ? { fg: 'var(--warning)', bg: 'var(--warning-light)' }
        : { fg: 'var(--success)', bg: 'var(--success-light)' };

  const sign = gmpPercent > 0 ? '+' : '';
  const pctText = `${sign}${gmpPercent.toFixed(1)}%`;
  const priceText =
    gmpPrice != null
      ? `${gmpPrice >= 0 ? '' : '-'}₹${Math.abs(gmpPrice).toFixed(gmpPrice % 1 === 0 ? 0 : 1)} `
      : '';

  return (
    <span
      style={{
        color: tone.fg,
        backgroundColor: tone.bg,
        borderColor: `color-mix(in srgb, ${tone.fg} 30%, transparent)`,
      }}
      className="tabular-nums inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] font-bold"
    >
      GMP {priceText}({pctText})
    </span>
  );
}

export function SubscriptionBadge({ times }: { times: number }) {
  const active = times >= 1;
  const fg = active ? 'var(--info)' : 'var(--text-secondary)';
  const bg = active ? 'var(--info-light)' : 'var(--neutral-light)';
  return (
    <span
      style={{
        color: fg,
        backgroundColor: bg,
        borderColor: `color-mix(in srgb, ${fg} 28%, transparent)`,
      }}
      className="tabular-nums inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-1 text-[11.5px] font-bold"
    >
      Sub {formatSubscriptionTimes(times)}
    </span>
  );
}

export function UrgencyBadge({ cue, lifecycle }: { cue: string; lifecycle: IpoLifecycle }) {
  const isOpen = lifecycle === 'OPEN';
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2 py-0.5 text-[10.5px] font-bold',
        isOpen
          ? 'bg-[var(--warning-light)] text-[var(--warning)]'
          : 'bg-[var(--info-light)] text-[var(--info)]',
      )}
    >
      {cue}
    </span>
  );
}
