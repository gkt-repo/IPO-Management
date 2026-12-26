import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, Eye, EyeOff, Loader2, Lock, Mail, ShieldCheck } from 'lucide-react';
import { AuthScreenShell } from '../components/BrandLogo';
import { ForgotPasswordModal } from '../components/ForgotPasswordModal';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export function LoginPage() {
  const { login, isSubmitting, errorMessage, clearError } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [obscure, setObscure] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [showForgot, setShowForgot] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    clearError();

    const trimmed = email.trim();
    if (!trimmed || !trimmed.includes('@')) {
      setFormError('Enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setFormError('Password must be at least 6 characters.');
      return;
    }

    const ok = await login(trimmed, password);
    if (ok) {
      navigate('/dashboard', { replace: true });
    }
  };

  const displayError = formError || errorMessage;

  return (
    <AuthScreenShell
      title="IPO Allotment Tracker"
      subtitle="Track Indian Mainboard & SME IPO allotments across your PANs securely"
      footer={
        <div className="inline-flex items-center justify-center gap-1.5 text-[11.5px] font-medium text-[var(--text-secondary)]">
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>PANs encrypted at rest with AES-256-GCM</span>
        </div>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <h2 className="text-[19px] font-bold tracking-tight text-[var(--text-primary)]">
            Welcome back
          </h2>
          <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
            Sign in to check your latest allotment results.
          </p>
        </div>

        {displayError && (
          <div className="flex items-start gap-2 rounded-xl border border-[color-mix(in_srgb,var(--error)_30%,transparent)] bg-[var(--error-light)] p-3 text-[13px] font-medium text-[var(--error)]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{displayError}</span>
          </div>
        )}

        <div>
          <label
            htmlFor="login-email"
            className="mb-1.5 block text-[12.5px] font-semibold text-[var(--text-secondary)]"
          >
            Email Address
          </label>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]" />
            <input
              id="login-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] py-3 pl-9.5 pr-3.5 text-[14px] text-[var(--text-primary)] placeholder-[var(--text-tertiary)] outline-none transition focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/20"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="login-password"
            className="mb-1.5 block text-[12.5px] font-semibold text-[var(--text-secondary)]"
          >
            Password
          </label>
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]" />
            <input
              id="login-password"
              type={obscure ? 'password' : 'text'}
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] py-3 pl-9.5 pr-10 text-[14px] text-[var(--text-primary)] placeholder-[var(--text-tertiary)] outline-none transition focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/20"
            />
            <button
              type="button"
              onClick={() => setObscure((v) => !v)}
              aria-label={obscure ? 'Show password' : 'Hide password'}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]"
            >
              {obscure ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
            </button>
          </div>
        </div>

        <div className="text-right">
          <button
            type="button"
            onClick={() => setShowForgot(true)}
            className="text-[13px] font-semibold text-[var(--accent)] hover:underline"
          >
            Forgot Password?
          </button>
        </div>

        <button
          type="submit"
          disabled={isSubmitting}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[var(--primary-btn)] text-[15px] font-bold text-white transition hover:bg-[var(--primary-btn-hover)] disabled:opacity-60"
        >
          {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
          <span>Sign In</span>
        </button>

        <p className="pt-1 text-center text-[13.5px] text-[var(--text-secondary)]">
          Don&apos;t have an account?{' '}
          <Link to="/register" className="font-bold text-[var(--accent)] hover:underline">
            Register
          </Link>
        </p>
      </form>

      {showForgot && (
        <ForgotPasswordModal
          initialEmail={email.trim()}
          onClose={() => setShowForgot(false)}
          onResetSuccess={(resetEmail, message) => {
            setEmail(resetEmail);
            setPassword('');
            showToast(message, { variant: 'success', durationMs: 5000 });
          }}
        />
      )}
    </AuthScreenShell>
  );
}
