import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  Info,
  KeyRound,
  Lightbulb,
  Loader2,
  Mail,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function ForgotPasswordModal({
  initialEmail,
  onClose,
  onResetSuccess,
}: {
  initialEmail: string;
  onClose: () => void;
  onResetSuccess: (email: string, message: string) => void;
}) {
  const { requestPasswordResetOtp, resetPassword, getPasswordHint } = useAuth();
  const [mode, setMode] = useState<'otp' | 'hint'>('otp');

  const [email, setEmail] = useState(initialEmail);
  const [otpSent, setOtpSent] = useState(false);
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPwd, setShowNewPwd] = useState(false);
  const [showConfirmPwd, setShowConfirmPwd] = useState(false);
  const [resendSeconds, setResendSeconds] = useState(0);

  const [hintResult, setHintResult] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (resendSeconds <= 0) return;
    const t = window.setInterval(() => setResendSeconds((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearInterval(t);
  }, [resendSeconds]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isSubmitting, onClose]);

  const handleSendOtp = async () => {
    const trimmed = email.trim();
    if (!trimmed || !trimmed.includes('@')) {
      setErrorMessage('Please enter a valid email address.');
      return;
    }
    setIsSubmitting(true);
    setErrorMessage(null);
    const res = await requestPasswordResetOtp(trimmed);
    setIsSubmitting(false);
    if (res.success) {
      setOtpSent(true);
      setInfoMessage(res.message);
      setResendSeconds(60);
    } else {
      setErrorMessage(res.message);
    }
  };

  const handleSubmitReset = async () => {
    const trimmed = email.trim();
    if (!/^\d{6}$/.test(otp.trim())) {
      setErrorMessage('Enter the 6-digit verification code.');
      return;
    }
    if (newPassword.length < 6) {
      setErrorMessage('Password must be at least 6 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMessage('Passwords do not match.');
      return;
    }
    setIsSubmitting(true);
    setErrorMessage(null);
    const res = await resetPassword({
      email: trimmed,
      otp: otp.trim(),
      newPassword,
    });
    setIsSubmitting(false);
    if (res.success) {
      onResetSuccess(trimmed, res.message);
      onClose();
    } else {
      setErrorMessage(res.message);
    }
  };

  const handleFetchHint = async () => {
    const trimmed = email.trim();
    if (!trimmed || !trimmed.includes('@')) {
      setErrorMessage('Please enter a valid email address.');
      return;
    }
    setIsSubmitting(true);
    setErrorMessage(null);
    setHintResult(null);
    setCopied(false);
    const res = await getPasswordHint(trimmed);
    setIsSubmitting(false);
    if (res.success && res.hint) {
      setHintResult(res.hint);
    } else {
      setErrorMessage(res.message || 'No password hint found.');
    }
  };

  const copyHint = async () => {
    if (!hintResult) return;
    try {
      await navigator.clipboard.writeText(hintResult);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const inputClass =
    'w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-[14px] text-[var(--text-primary)] placeholder-[var(--text-tertiary)] outline-none transition focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/20';

  return (
    <div
      className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px]"
      onClick={() => !isSubmitting && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-md overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--info-light)] text-[var(--accent)]">
              {mode === 'otp' ? (
                <KeyRound className="h-[18px] w-[18px]" />
              ) : (
                <Lightbulb className="h-[18px] w-[18px]" />
              )}
            </div>
            <h2 className="text-[17px] font-bold text-[var(--text-primary)]">
              {mode === 'hint'
                ? 'Password Hint'
                : otpSent
                  ? 'Enter Reset Code'
                  : 'Reset Password'}
            </h2>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3.5 px-5 py-4">
          {mode === 'otp' ? (
            !otpSent ? (
              <>
                <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
                  Enter your registered email address to receive a 6-digit OTP to reset your
                  password.
                </p>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]" />
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && !isSubmitting && handleSendOtp()}
                    placeholder="you@example.com"
                    autoFocus
                    className={`${inputClass} pl-9`}
                  />
                </div>
              </>
            ) : (
              <>
                {infoMessage && (
                  <div className="rounded-xl border border-[color-mix(in_srgb,var(--success)_35%,transparent)] bg-[var(--success-light)] px-3 py-2.5 text-[12.5px] text-[var(--success)]">
                    {infoMessage}
                  </div>
                )}
                <div className="flex items-center justify-between gap-2 text-[12.5px]">
                  <span className="truncate font-semibold text-[var(--text-secondary)]">
                    {email.trim()}
                  </span>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => {
                      setOtpSent(false);
                      setResendSeconds(0);
                      setErrorMessage(null);
                    }}
                    className="shrink-0 font-semibold text-[var(--accent)] hover:underline"
                  >
                    Change
                  </button>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                    6-Digit Email OTP
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="123456"
                    className={`${inputClass} tabular-nums text-center text-lg font-bold tracking-[0.4em]`}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                    New Password
                  </label>
                  <div className="relative">
                    <input
                      type={showNewPwd ? 'text' : 'password'}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="At least 6 characters"
                      className={`${inputClass} pr-10`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPwd((v) => !v)}
                      aria-label={showNewPwd ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[var(--text-secondary)]"
                    >
                      {showNewPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                    Confirm Password
                  </label>
                  <div className="relative">
                    <input
                      type={showConfirmPwd ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && !isSubmitting && handleSubmitReset()}
                      placeholder="Re-enter new password"
                      className={`${inputClass} pr-10`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPwd((v) => !v)}
                      aria-label={showConfirmPwd ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[var(--text-secondary)]"
                    >
                      {showConfirmPwd ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="text-right">
                  <button
                    type="button"
                    disabled={isSubmitting || resendSeconds > 0}
                    onClick={handleSendOtp}
                    className="text-xs font-semibold text-[var(--accent)] hover:underline disabled:text-[var(--text-tertiary)] disabled:no-underline"
                  >
                    {resendSeconds > 0 ? `Resend OTP in ${resendSeconds}s` : 'Resend OTP'}
                  </button>
                </div>
              </>
            )
          ) : (
            <>
              <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
                Enter your registered email address to recall the password hint you saved during
                registration.
              </p>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && !isSubmitting && handleFetchHint()}
                  placeholder="you@example.com"
                  autoFocus
                  className={`${inputClass} pl-9`}
                />
              </div>

              {hintResult && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-[color-mix(in_srgb,var(--success)_35%,transparent)] bg-[var(--success-light)] px-3.5 py-3">
                  <div className="min-w-0">
                    <div className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--success)]">
                      Your Password Hint
                    </div>
                    <div className="mt-0.5 break-words text-[13.5px] font-semibold text-[var(--text-primary)]">
                      {hintResult}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={copyHint}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)]"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-[var(--success)]" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copied ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              )}
            </>
          )}

          {errorMessage && (
            <div className="flex items-start gap-2 rounded-xl border border-[color-mix(in_srgb,var(--error)_30%,transparent)] bg-[var(--error-light)] px-3 py-2.5 text-[12.5px] text-[var(--error)]">
              <Info className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => {
              setMode((m) => (m === 'otp' ? 'hint' : 'otp'));
              setErrorMessage(null);
            }}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent)] hover:underline"
          >
            {mode === 'otp' ? (
              <>
                <Lightbulb className="h-3.5 w-3.5" />
                <span>Use password hint instead</span>
              </>
            ) : (
              <>
                <KeyRound className="h-3.5 w-3.5" />
                <span>Reset with email OTP instead</span>
              </>
            )}
          </button>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-[var(--border-subtle)] px-5 py-3.5">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="rounded-xl px-4 py-2 text-[13px] font-semibold text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]"
          >
            Close
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={
              mode === 'hint' ? handleFetchHint : otpSent ? handleSubmitReset : handleSendOtp
            }
            className="inline-flex items-center gap-2 rounded-xl bg-[var(--primary-btn)] px-4 py-2 text-[13px] font-bold text-white transition hover:bg-[var(--primary-btn-hover)] disabled:opacity-60"
          >
            {isSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>
              {mode === 'hint'
                ? 'Get Hint'
                : otpSent
                  ? 'Reset Password'
                  : 'Send OTP'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
