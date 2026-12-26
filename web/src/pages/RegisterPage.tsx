import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Eye,
  EyeOff,
  Lightbulb,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  User,
} from 'lucide-react';
import { AuthScreenShell } from '../components/BrandLogo';
import { useAuth } from '../context/AuthContext';

export function RegisterPage() {
  const { register, isSubmitting, errorMessage, clearError } = useAuth();
  const navigate = useNavigate();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordHint, setPasswordHint] = useState('');
  const [obscure, setObscure] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    clearError();

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setFormError('Enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setFormError('Password must be at least 6 characters.');
      return;
    }
    if (!passwordHint.trim()) {
      setFormError('Please provide a password hint.');
      return;
    }

    const ok = await register({
      email: trimmedEmail,
      password,
      fullName: fullName.trim() || undefined,
      passwordHint: passwordHint.trim(),
    });
    if (ok) {
      navigate('/pan-settings', { replace: true });
    }
  };

  const displayError = formError || errorMessage;

  const inputClass =
    'w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] py-3 pl-9.5 pr-3.5 text-[14px] text-[var(--text-primary)] placeholder-[var(--text-tertiary)] outline-none transition focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/20';

  return (
    <AuthScreenShell
      eyebrow="Step 1 of 2 · Account Setup"
      title="Create Account"
      subtitle="Add one or more PAN cards next to begin automated allotment tracking"
      footer={
        <div className="inline-flex items-center justify-center gap-1.5 text-[11.5px] font-medium text-[var(--text-secondary)]">
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>Zero spam • Encrypted storage</span>
        </div>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        {displayError && (
          <div className="flex items-start gap-2 rounded-xl border border-[color-mix(in_srgb,var(--error)_30%,transparent)] bg-[var(--error-light)] p-3 text-[13px] font-medium text-[var(--error)]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{displayError}</span>
          </div>
        )}

        <div>
          <label
            htmlFor="reg-name"
            className="mb-1 block text-[12.5px] font-semibold text-[var(--text-secondary)]"
          >
            Full Name (Optional)
          </label>
          <div className="relative">
            <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]" />
            <input
              id="reg-name"
              type="text"
              autoComplete="name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Your name"
              className={inputClass}
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="reg-email"
            className="mb-1 block text-[12.5px] font-semibold text-[var(--text-secondary)]"
          >
            Email Address
          </label>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]" />
            <input
              id="reg-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className={inputClass}
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="reg-password"
            className="mb-1 block text-[12.5px] font-semibold text-[var(--text-secondary)]"
          >
            Password
          </label>
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]" />
            <input
              id="reg-password"
              type={obscure ? 'password' : 'text'}
              autoComplete="new-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 6 characters"
              className={`${inputClass} pr-10`}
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

        <div>
          <label
            htmlFor="reg-hint"
            className="mb-1 block text-[12.5px] font-semibold text-[var(--text-secondary)]"
          >
            Password Hint
          </label>
          <div className="relative">
            <Lightbulb className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]" />
            <input
              id="reg-hint"
              type="text"
              required
              value={passwordHint}
              onChange={(e) => setPasswordHint(e.target.value)}
              placeholder="A clue only you understand"
              className={inputClass}
            />
          </div>
          <p className="mt-1 text-[11.5px] text-[var(--text-secondary)]">
            Shown when you click &quot;Forgot Password?&quot; to help recall your password.
          </p>
        </div>

        <button
          type="submit"
          disabled={isSubmitting}
          className="mt-2 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[var(--primary-btn)] text-[15px] font-bold text-white transition hover:bg-[var(--primary-btn-hover)] disabled:opacity-60"
        >
          {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
          <span>Create Account</span>
        </button>

        <p className="pt-1 text-center text-[13.5px] text-[var(--text-secondary)]">
          Already have an account?{' '}
          <Link to="/login" className="font-bold text-[var(--accent)] hover:underline">
            Sign In
          </Link>
        </p>
      </form>
    </AuthScreenShell>
  );
}
