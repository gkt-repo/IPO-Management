import type { AllotmentStatus } from '../types/api';

export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ');
}

export function getStatusVisuals(status: AllotmentStatus | string) {
  switch ((status ?? '').toUpperCase()) {
    case 'ALLOTTED':
      return {
        fg: 'var(--success)',
        bg: 'var(--success-light)',
        border: 'color-mix(in srgb, var(--success) 32%, transparent)',
      };
    case 'NOT_ALLOTTED':
      return {
        fg: 'var(--neutral)',
        bg: 'var(--neutral-light)',
        border: 'color-mix(in srgb, var(--neutral) 25%, transparent)',
      };
    case 'PENDING':
      return {
        fg: 'var(--warning)',
        bg: 'var(--warning-light)',
        border: 'color-mix(in srgb, var(--warning-bright) 32%, transparent)',
      };
    case 'LOOKUP_FAILED':
      return {
        fg: 'var(--error)',
        bg: 'var(--error-light)',
        border: 'color-mix(in srgb, var(--error) 30%, transparent)',
      };
    case 'NOT_SUPPORTED':
      return {
        fg: 'var(--info)',
        bg: 'var(--info-light)',
        border: 'color-mix(in srgb, var(--info) 30%, transparent)',
      };
    case 'NOT_APPLIED':
    default:
      return {
        fg: 'var(--text-secondary)',
        bg: 'var(--neutral-light)',
        border: 'var(--border)',
      };
  }
}

export function isPendingStatus(status: AllotmentStatus): boolean {
  return status !== 'ALLOTTED' && status !== 'NOT_ALLOTTED';
}

export function formatSourceUrlLabel(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname.replace(/^www\./, '')}${u.pathname === '/' ? '' : u.pathname}`;
  } catch {
    return url;
  }
}
