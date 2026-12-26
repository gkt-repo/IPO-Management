import { useEffect, useState } from 'react';
import { Loader2, Lock, X } from 'lucide-react';
import { allotmentStatusLabel, panDisplayName } from '../lib/formatters';
import { cn } from '../lib/utils';
import type { IpoItem, SavedPan } from '../types/api';

export function PanApplicationModal({
  ipo,
  pans,
  onClose,
  onSave,
}: {
  ipo: IpoItem;
  pans: SavedPan[];
  onClose: () => void;
  onSave: (selectedPanIds: string[]) => Promise<boolean>;
}) {
  const validPanIds = new Set(pans.map((p) => p.id));
  const lockedIds = new Set(
    ipo.panChecks
      .filter((c) => c.status === 'ALLOTTED' && validPanIds.has(c.panId))
      .map((c) => c.panId),
  );
  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    () =>
      new Set(
        ipo.panChecks
          .filter((c) => c.hasApplied && validPanIds.has(c.panId))
          .map((c) => c.panId),
      ),
  );
  const [isSaving, setIsSaving] = useState(false);

  const allLocked = lockedIds.size === pans.length;
  const allSelected = selectedIds.size === pans.length;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isSaving, onClose]);

  const togglePan = (panId: string) => {
    if (lockedIds.has(panId) || isSaving) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(panId)) next.delete(panId);
      else next.add(panId);
      return next;
    });
  };

  const toggleAll = () => {
    if (allLocked || isSaving) return;
    if (allSelected) {
      setSelectedIds(new Set(lockedIds));
    } else {
      setSelectedIds(new Set(pans.map((p) => p.id)));
    }
  };

  const handleSave = async () => {
    setIsSaving(true);
    const ok = await onSave(Array.from(selectedIds));
    setIsSaving(false);
    if (ok) onClose();
  };

  return (
    <div
      className="animate-fade-in fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={() => !isSaving && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Applied PANs for ${ipo.name}`}
        className="flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border)] px-5 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-[16px] font-bold text-[var(--text-primary)]">
              Applied PANs • {ipo.name}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              Select the PAN cards used to apply for this IPO.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              disabled={isSaving || allLocked}
              onClick={toggleAll}
              className="rounded-lg px-2.5 py-1 text-xs font-bold text-[var(--accent)] hover:bg-[var(--surface-subtle)] disabled:opacity-40"
            >
              {allSelected ? 'Clear' : 'Select All'}
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={onClose}
              aria-label="Close modal"
              className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-primary)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-2 overflow-y-auto px-5 py-3.5">
          {pans.map((pan) => {
            const check = ipo.panChecks.find((c) => c.panId === pan.id);
            const isLocked = lockedIds.has(pan.id);
            const isChecked = selectedIds.has(pan.id);
            const subtitle = isLocked
              ? `Confirmed allotted (${check?.allottedQuantity ?? 0} shares)`
              : check && check.hasApplied
                ? `Status: ${allotmentStatusLabel(check.status)}`
                : pan.panMasked;

            return (
              <label
                key={pan.id}
                className={cn(
                  'flex items-center gap-3 rounded-[14px] border px-3.5 py-3 transition',
                  isLocked
                    ? 'cursor-not-allowed border-[color-mix(in_srgb,var(--success)_35%,transparent)] bg-[var(--success-light)]/70'
                    : isChecked
                      ? 'cursor-pointer border-[color-mix(in_srgb,var(--primary-fg)_42%,transparent)] bg-[color-mix(in_srgb,var(--primary-fg)_7%,transparent)]'
                      : 'cursor-pointer border-[var(--border)] bg-[var(--surface-subtle)] hover:border-[var(--border-strong)]',
                )}
              >
                <input
                  type="checkbox"
                  checked={isChecked}
                  disabled={isLocked || isSaving}
                  onChange={() => togglePan(pan.id)}
                  className="h-4 w-4 rounded accent-[var(--primary-btn)]"
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13.5px] font-bold text-[var(--text-primary)]">
                    {panDisplayName(pan)}
                  </div>
                  <div
                    className={cn(
                      'tabular-nums text-[12px]',
                      isLocked
                        ? 'font-semibold text-[var(--success)]'
                        : 'text-[var(--text-secondary)]',
                    )}
                  >
                    {subtitle}
                  </div>
                </div>
                {isLocked && (
                  <span title="Allotted PANs cannot be unmarked" className="text-[var(--success)]">
                    <Lock className="h-4 w-4" />
                  </span>
                )}
              </label>
            );
          })}
        </div>

        <div className="border-t border-[var(--border-subtle)] bg-[var(--surface)] px-5 py-3.5">
          <button
            type="button"
            disabled={isSaving}
            onClick={handleSave}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[var(--primary-btn)] text-[14px] font-bold text-white transition hover:bg-[var(--primary-btn-hover)] disabled:opacity-60"
          >
            {isSaving && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>
              Save ({selectedIds.size} PAN{selectedIds.size === 1 ? '' : 's'})
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
