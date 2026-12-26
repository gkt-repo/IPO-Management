import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Bell,
  CheckCircle2,
  CreditCard,
  Filter,
  LayoutDashboard,
  Loader2,
  Lock,
  LogOut,
  Pencil,
  Shield,
  Trash2,
  X,
} from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { isValidPanFormat, panShortLabel } from '../lib/formatters';
import { cn } from '../lib/utils';
import type { SavedPan } from '../types/api';

export function PanSettingsPage() {
  const { user, logout } = useAuth();
  const {
    pans,
    isLoadingPans,
    fetchPans,
    addPan,
    updatePanLabel,
    deletePan,
    preferences,
    isSavingPreferences,
    fetchPreferences,
    updatePreferences,
    triggerManualRefresh,
  } = useAppData();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [label, setLabel] = useState('');
  const [panInput, setPanInput] = useState('');
  const [consent, setConsent] = useState(false);
  const [panFormError, setPanFormError] = useState<string | null>(null);

  const [editingPan, setEditingPan] = useState<SavedPan | null>(null);
  const [editLabelValue, setEditLabelValue] = useState('');
  const [deletingPan, setDeletingPan] = useState<SavedPan | null>(null);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);

  useEffect(() => {
    void fetchPans();
    void fetchPreferences();
  }, [fetchPans, fetchPreferences]);

  const normalizedPan = panInput.trim().toUpperCase();
  const panValid = isValidPanFormat(normalizedPan);

  const handleAddPan = async (e: FormEvent) => {
    e.preventDefault();
    setPanFormError(null);

    if (!normalizedPan) {
      setPanFormError('PAN is required.');
      return;
    }
    if (!panValid) {
      setPanFormError('Expected format: 5 letters, 4 digits, 1 letter (e.g. ABCDE1234F).');
      return;
    }
    if (!consent) {
      setPanFormError('Please check the statutory consent box to store and process your PAN.');
      return;
    }

    const res = await addPan({
      pan: normalizedPan,
      consent: true,
      label: label.trim() || undefined,
    });
    if (res.ok) {
      setPanInput('');
      setLabel('');
      setConsent(false);
      showToast('PAN added securely with AES-256-GCM encryption.', { variant: 'success' });
    } else if (res.message) {
      setPanFormError(res.message);
    }
  };

  const handleSaveLabel = async () => {
    if (!editingPan) return;
    const res = await updatePanLabel(editingPan.id, editLabelValue.trim());
    setEditingPan(null);
    if (res.ok) {
      showToast('PAN label updated.', { variant: 'success' });
    } else {
      showToast(res.message || 'Failed to update PAN label.', { variant: 'error' });
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingPan) return;
    const target = deletingPan;
    setDeletingPan(null);
    const res = await deletePan(target.id);
    if (res.ok) {
      showToast('Saved PAN deleted permanently.', { variant: 'default' });
    } else {
      showToast(res.message || 'Failed to delete PAN.', { variant: 'error' });
    }
  };

  const initialChar = (
    user?.fullName?.trim() ||
    user?.email ||
    'U'
  )[0].toUpperCase();

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => navigate('/dashboard')}
          className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[13px] font-semibold text-[var(--text-secondary)] hover:bg-[var(--surface)] hover:text-[var(--text-primary)]"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Dashboard</span>
        </button>
        {pans.length > 0 && (
          <button
            type="button"
            onClick={() => {
              void triggerManualRefresh();
              navigate('/dashboard');
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--primary-btn)] px-3.5 py-2 text-[12.5px] font-bold text-white hover:bg-[var(--primary-btn-hover)]"
          >
            <LayoutDashboard className="h-3.5 w-3.5" />
            <span>Scan &amp; Go to Dashboard</span>
          </button>
        )}
      </div>

      {/* Security Info Banner */}
      <section className="flex items-start gap-3.5 rounded-2xl border border-[color-mix(in_srgb,var(--accent)_25%,transparent)] bg-[var(--info-light)] p-4">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--surface)] text-[var(--accent)]">
          <Shield className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-[15.5px] font-bold text-[var(--primary-fg)]">
            Multi-PAN Encrypted Storage
          </h1>
          <p className="mt-0.5 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
            Add multiple PAN cards (family members or HUF) to track IPO applications and allotments
            together. Each PAN is protected with AES-256-GCM encryption at rest and never logged.
          </p>
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left: Saved PANs + Quick Filter */}
        <div className="space-y-4 lg:col-span-7">
          {pans.length > 0 && (
            <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <div className="flex items-center gap-2">
                <Filter className="h-4 w-4 text-[var(--primary-fg)]" />
                <h2 className="text-[14px] font-bold text-[var(--text-primary)]">
                  Open Dashboard Filtered by PAN
                </h2>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <Link
                  to="/dashboard"
                  className="rounded-full border border-[var(--primary-btn)] bg-[var(--primary-btn)] px-3 py-1.5 text-[11.5px] font-semibold text-white"
                >
                  All PANs ({pans.length})
                </Link>
                {pans.map((pan) => (
                  <Link
                    key={pan.id}
                    to={`/dashboard?pan=${encodeURIComponent(pan.id)}`}
                    className="tabular-nums rounded-full border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-1.5 text-[11.5px] font-semibold text-[var(--text-primary)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
                  >
                    {pan.label?.trim() ? `${panShortLabel(pan)} · ${pan.panMasked}` : pan.panMasked}
                  </Link>
                ))}
              </div>
            </section>
          )}

          <div>
            <h2 className="tabular-nums mb-2.5 text-[17px] font-extrabold tracking-tight text-[var(--text-primary)]">
              Saved PAN Cards ({pans.length})
            </h2>

            {isLoadingPans && pans.length === 0 ? (
              <div className="flex justify-center py-8">
                <Loader2 className="h-6 w-6 animate-spin text-[var(--accent)]" />
              </div>
            ) : pans.length === 0 ? (
              <div className="flex flex-col items-center rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--neutral-light)] text-[var(--text-secondary)]">
                  <CreditCard className="h-6 w-6" />
                </div>
                <p className="mt-3 text-[15px] font-bold text-[var(--text-primary)]">
                  No PAN cards added yet
                </p>
                <p className="mt-1 text-[12.5px] text-[var(--text-secondary)]">
                  Add your first PAN card using the form to begin automated allotment tracking.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {pans.map((pan, idx) => {
                  const title = pan.label?.trim() || `PAN Card #${idx + 1}`;
                  const checksCount = pan._count?.checks ?? 0;
                  return (
                    <div
                      key={pan.id}
                      style={{
                        background: 'linear-gradient(135deg, #081633 0%, #102a63 55%, #1a3e8c 100%)',
                      }}
                      className="rounded-[18px] border border-white/10 p-4 text-white shadow-[0_8px_24px_rgba(16,42,99,0.22)]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/15">
                            <CreditCard className="h-4 w-4" />
                          </div>
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="truncate text-[15px] font-bold">{title}</span>
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-400/50 bg-emerald-500/20 px-2 py-0.5 text-[9.5px] font-extrabold tracking-wider">
                              <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                              ACTIVE
                            </span>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-0.5">
                          <button
                            type="button"
                            title="Edit label"
                            aria-label={`Edit label for ${title}`}
                            onClick={() => {
                              setEditingPan(pan);
                              setEditLabelValue(pan.label ?? '');
                            }}
                            className="rounded-lg p-1.5 text-white/80 hover:bg-white/12 hover:text-white"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            title="Delete PAN"
                            aria-label={`Delete ${title}`}
                            onClick={() => setDeletingPan(pan)}
                            className="rounded-lg p-1.5 text-red-300 hover:bg-red-500/20 hover:text-red-200"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>

                      <div className="tabular-nums mt-3.5 text-[21px] font-extrabold tracking-[0.16em]">
                        {pan.panMasked}
                      </div>

                      <div className="tabular-nums mt-2 flex items-center gap-1.5 text-[11.5px] font-medium text-white/75">
                        <Lock className="h-3 w-3" />
                        <span>
                          AES-256-GCM encrypted
                          {checksCount > 0
                            ? ` • ${checksCount} tracked IPO${checksCount === 1 ? '' : 's'}`
                            : ''}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right: Add PAN + Notifications + Account */}
        <div className="space-y-4 lg:col-span-5">
          {/* Add PAN Form */}
          <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
            <h2 className="text-[16.5px] font-extrabold tracking-tight text-[var(--text-primary)]">
              {pans.length > 0 ? 'Add Another PAN Card' : 'Add Your PAN Card'}
            </h2>
            <p className="mt-0.5 text-[12.5px] text-[var(--text-secondary)]">
              Enter a 10-character Indian PAN and an optional label.
            </p>

            <form onSubmit={handleAddPan} className="mt-4 space-y-3.5">
              <div>
                <label
                  htmlFor="pan-label"
                  className="mb-1 block text-[12px] font-semibold text-[var(--text-secondary)]"
                >
                  Holder Label (Optional)
                </label>
                <input
                  id="pan-label"
                  type="text"
                  maxLength={40}
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="e.g. Self, Mom, Spouse"
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-[14px] text-[var(--text-primary)] placeholder-[var(--text-tertiary)] outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/20"
                />
              </div>

              <div>
                <label
                  htmlFor="pan-number"
                  className="mb-1 block text-[12px] font-semibold text-[var(--text-secondary)]"
                >
                  Permanent Account Number (PAN)
                </label>
                <div className="relative">
                  <input
                    id="pan-number"
                    type="text"
                    maxLength={10}
                    value={panInput}
                    onChange={(e) => setPanInput(e.target.value.toUpperCase())}
                    placeholder="ABCDE1234F"
                    className="tabular-nums w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] py-2.5 pl-3.5 pr-12 text-[14px] font-semibold tracking-[0.1em] text-[var(--text-primary)] placeholder-[var(--text-tertiary)] outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/20"
                  />
                  {normalizedPan.length > 0 && (
                    <span className="tabular-nums absolute right-3 top-1/2 -translate-y-1/2 text-[11.5px] font-bold">
                      {panValid ? (
                        <CheckCircle2 className="h-4.5 w-4.5 text-[var(--success)]" />
                      ) : (
                        <span className="text-[var(--text-tertiary)]">
                          {normalizedPan.length}/10
                        </span>
                      )}
                    </span>
                  )}
                </div>
              </div>

              <label
                className={cn(
                  'flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-[12px] leading-snug transition',
                  consent
                    ? 'border-[color-mix(in_srgb,var(--accent)_45%,transparent)] bg-[var(--info-light)]'
                    : 'border-[var(--border)] bg-[var(--surface-subtle)]',
                )}
              >
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 rounded accent-[var(--primary-btn)]"
                />
                <span className="text-[var(--text-primary)]">
                  I explicitly consent to storing this PAN securely to check and display IPO
                  allotment status from official registrars.
                </span>
              </label>

              {panFormError && (
                <div className="rounded-xl border border-[color-mix(in_srgb,var(--error)_30%,transparent)] bg-[var(--error-light)] px-3 py-2 text-[12.5px] font-medium text-[var(--error)]">
                  {panFormError}
                </div>
              )}

              <button
                type="submit"
                disabled={isLoadingPans}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[var(--primary-btn)] text-[14px] font-bold text-white transition hover:bg-[var(--primary-btn-hover)] disabled:opacity-60"
              >
                {isLoadingPans && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>{isLoadingPans ? 'Saving...' : 'Add PAN Securely'}</span>
              </button>
            </form>
          </section>

          {/* Notifications Card */}
          <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-[var(--primary-fg)]" />
                <h2 className="text-[14.5px] font-bold text-[var(--text-primary)]">
                  Allotment Notifications
                </h2>
              </div>
              <Link
                to="/notifications"
                className="text-[12.5px] font-bold text-[var(--accent)] hover:underline"
              >
                Inbox
              </Link>
            </div>
            <p className="mt-1 text-[12px] leading-relaxed text-[var(--text-secondary)]">
              Checks KFintech and MUFG Intime starting at 5:00 PM IST on allotment day for applied
              IPOs. Web displays alerts in the Inbox; browser push can be enabled later.
            </p>

            <div className="mt-3 divide-y divide-[var(--border-subtle)]">
              <PrefSwitchRow
                title="Push Notifications (Mobile App)"
                subtitle={
                  preferences.pushConfigured
                    ? 'Android alerts using holder labels only'
                    : 'Firebase Admin key not configured on server yet'
                }
                checked={preferences.pushNotificationsEnabled}
                disabled={isSavingPreferences}
                onChange={(val) => void updatePreferences({ pushNotificationsEnabled: val })}
              />
              <PrefSwitchRow
                title="Email Alerts (Optional)"
                subtitle={
                  preferences.emailConfigured
                    ? 'Also email allotment updates to your account'
                    : 'SMTP is not configured on server yet'
                }
                checked={preferences.emailNotificationsEnabled}
                disabled={isSavingPreferences}
                onChange={(val) => void updatePreferences({ emailNotificationsEnabled: val })}
              />
            </div>
          </section>

          {/* Account & Session Card */}
          <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <h2 className="text-[14.5px] font-bold text-[var(--text-primary)]">
              Account &amp; Session
            </h2>
            {user && (
              <div className="mt-3 flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--primary-fg)_14%,transparent)] text-[15px] font-extrabold text-[var(--primary-fg)]">
                  {initialChar}
                </div>
                <div className="min-w-0">
                  {user.fullName?.trim() && (
                    <div className="truncate text-[13.5px] font-bold text-[var(--text-primary)]">
                      {user.fullName.trim()}
                    </div>
                  )}
                  <div className="truncate text-[12.5px] text-[var(--text-secondary)]">
                    {user.email}
                  </div>
                </div>
              </div>
            )}
            <button
              type="button"
              onClick={() => setShowLogoutConfirm(true)}
              className="mt-4 flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-[color-mix(in_srgb,var(--error)_45%,transparent)] text-[13px] font-bold text-[var(--error)] transition hover:bg-[var(--error-light)]"
            >
              <LogOut className="h-4 w-4" />
              <span>Log Out</span>
            </button>
          </section>
        </div>
      </div>

      {/* Edit Label Modal */}
      {editingPan && (
        <ModalDialog title="Edit PAN Label" onClose={() => setEditingPan(null)}>
          <input
            type="text"
            maxLength={40}
            autoFocus
            value={editLabelValue}
            onChange={(e) => setEditLabelValue(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void handleSaveLabel()}
            placeholder="e.g. Self, Mom, Spouse"
            className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-[14px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
          />
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditingPan(null)}
              className="rounded-xl px-4 py-2 text-[13px] font-semibold text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleSaveLabel()}
              className="rounded-xl bg-[var(--primary-btn)] px-4 py-2 text-[13px] font-bold text-white"
            >
              Save
            </button>
          </div>
        </ModalDialog>
      )}

      {/* Delete PAN Confirmation */}
      {deletingPan && (
        <ModalDialog title="Delete Saved PAN?" onClose={() => setDeletingPan(null)}>
          <p className="text-[13.5px] leading-relaxed text-[var(--text-secondary)]">
            This will permanently delete{' '}
            <strong className="text-[var(--text-primary)]">
              {deletingPan.label?.trim()
                ? `${deletingPan.label.trim()} (${deletingPan.panMasked})`
                : deletingPan.panMasked}
            </strong>{' '}
            and its allotment history. Other saved PANs will remain unaffected.
          </p>
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDeletingPan(null)}
              className="rounded-xl px-4 py-2 text-[13px] font-semibold text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleConfirmDelete()}
              className="rounded-xl bg-[#dc2626] px-4 py-2 text-[13px] font-bold text-white hover:bg-[#b91c1c]"
            >
              Delete Permanently
            </button>
          </div>
        </ModalDialog>
      )}

      {/* Logout Confirmation */}
      {showLogoutConfirm && (
        <ModalDialog title="Sign Out?" onClose={() => setShowLogoutConfirm(false)}>
          <p className="text-[13.5px] text-[var(--text-secondary)]">
            Are you sure you want to sign out of your account?
          </p>
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowLogoutConfirm(false)}
              className="rounded-xl px-4 py-2 text-[13px] font-semibold text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                setShowLogoutConfirm(false);
                logout();
                navigate('/login', { replace: true });
              }}
              className="rounded-xl bg-[#dc2626] px-4 py-2 text-[13px] font-bold text-white hover:bg-[#b91c1c]"
            >
              Sign Out
            </button>
          </div>
        </ModalDialog>
      )}
    </div>
  );
}

function PrefSwitchRow({
  title,
  subtitle,
  checked,
  disabled,
  onChange,
}: {
  title: string;
  subtitle: string;
  checked: boolean;
  disabled: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-3">
      <div className="min-w-0">
        <div className="text-[13.5px] font-semibold text-[var(--text-primary)]">{title}</div>
        <div className="text-[11.5px] text-[var(--text-secondary)]">{subtitle}</div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50',
          checked ? 'bg-[var(--primary-btn)]' : 'bg-[var(--border-strong)]',
        )}
      >
        <span
          className={cn(
            'inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow transition-transform',
            checked ? 'translate-x-5.5' : 'translate-x-1',
          )}
        />
      </button>
    </div>
  );
}

function ModalDialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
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
        className="w-full max-w-sm rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="text-[16.5px] font-bold text-[var(--text-primary)]">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
