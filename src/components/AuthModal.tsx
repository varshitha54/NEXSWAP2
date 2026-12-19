import { useEffect, useState } from 'react';
import { Eye, EyeOff, Lock, Mail, User, X } from 'lucide-react';
import {
  getAuthErrorMessage,
  registerWithEmail,
  requestPasswordReset,
  signInWithEmail,
} from '../lib/firebase';

export type AuthModalMode = 'login' | 'register' | 'reset';

interface AuthModalProps {
  initialMode?: AuthModalMode;
  onClose: () => void;
  onSuccess: (registeredFullName?: string) => Promise<void> | void;
  onToast: (msg: string, isError?: boolean) => void;
}

export function AuthModal({
  initialMode = 'login',
  onClose,
  onSuccess,
  onToast,
}: AuthModalProps) {
  const [mode, setMode] = useState<AuthModalMode>(initialMode);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setMode(initialMode);
    setError('');
    setNotice('');
  }, [initialMode]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const switchMode = (next: AuthModalMode) => {
    setMode(next);
    setError('');
    setNotice('');
    setPassword('');
    setConfirmPassword('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');

    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }

    setBusy(true);
    try {
      if (mode === 'login') {
        if (!password) {
          setError('Please enter your password.');
          return;
        }
        await signInWithEmail(cleanEmail, password);
        await onSuccess();
        onToast('Signed in to NexSwap.');
        onClose();
      } else if (mode === 'register') {
        const cleanName = fullName.trim();
        if (cleanName.length < 2) {
          setError('Please enter your full name.');
          return;
        }
        if (password.length < 6) {
          setError('Password must be at least 6 characters long.');
          return;
        }
        if (password !== confirmPassword) {
          setError('Passwords do not match.');
          return;
        }
        await registerWithEmail(cleanName, cleanEmail, password);
        await onSuccess(cleanName);
        onToast('Account created! Welcome to NexSwap.');
        onClose();
      } else {
        await requestPasswordReset(cleanEmail);
        setNotice(
          'Password reset link sent. Check your inbox (and spam folder) for instructions.',
        );
      }
    } catch (err) {
      setError(getAuthErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div
        className="w-full max-w-md bg-[#FAF9F6] border border-[#E6E3DC] p-6 md:p-8 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#E6E3DC] pb-4">
          <div>
            <p className="text-xs text-[#5C5852]">NexSwap Account</p>
            <h2 id="auth-modal-title" className="mt-1 font-display text-2xl text-[#171614]">
              {mode === 'login'
                ? 'Sign In'
                : mode === 'register'
                  ? 'Create Account'
                  : 'Reset Password'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign-in dialog"
            className="p-1.5 text-[#5C5852] hover:text-[#171614]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {mode !== 'reset' && (
          <div className="mt-5 grid grid-cols-2 border border-[#E6E3DC] bg-white">
            <button
              type="button"
              onClick={() => switchMode('login')}
              className={`py-2.5 text-xs font-medium transition-colors ${
                mode === 'login'
                  ? 'bg-[#1B4332] text-white'
                  : 'text-[#5C5852] hover:text-[#171614]'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => switchMode('register')}
              className={`py-2.5 text-xs font-medium transition-colors ${
                mode === 'register'
                  ? 'bg-[#1B4332] text-white'
                  : 'text-[#5C5852] hover:text-[#171614]'
              }`}
            >
              Create Account
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {mode === 'register' && (
            <div>
              <label htmlFor="auth-name" className="block text-xs font-medium text-[#171614] mb-1">
                Full Name
              </label>
              <div className="relative">
                <User className="h-4 w-4 text-[#5C5852] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="auth-name"
                  type="text"
                  required
                  autoComplete="name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Enter your full name"
                  className="w-full bg-white border border-[#E6E3DC] pl-9 pr-3 py-2.5 text-sm focus:outline-none focus:border-[#1B4332]"
                />
              </div>
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="block text-xs font-medium text-[#171614] mb-1">
              Email Address
            </label>
            <div className="relative">
              <Mail className="h-4 w-4 text-[#5C5852] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="auth-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full bg-white border border-[#E6E3DC] pl-9 pr-3 py-2.5 text-sm focus:outline-none focus:border-[#1B4332]"
              />
            </div>
          </div>

          {mode !== 'reset' && (
            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="auth-password" className="block text-xs font-medium text-[#171614]">
                  Password
                </label>
                {mode === 'login' && (
                  <button
                    type="button"
                    onClick={() => switchMode('reset')}
                    className="text-xs text-[#1B4332] hover:underline"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <div className="relative">
                <Lock className="h-4 w-4 text-[#5C5852] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'register' ? 'At least 6 characters' : 'Enter your password'}
                  className="w-full bg-white border border-[#E6E3DC] pl-9 pr-10 py-2.5 text-sm focus:outline-none focus:border-[#1B4332]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="p-1 text-[#5C5852] hover:text-[#171614] absolute right-2 top-1/2 -translate-y-1/2"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
          )}

          {mode === 'register' && (
            <div>
              <label
                htmlFor="auth-confirm-password"
                className="block text-xs font-medium text-[#171614] mb-1"
              >
                Confirm Password
              </label>
              <div className="relative">
                <Lock className="h-4 w-4 text-[#5C5852] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="auth-confirm-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter your password"
                  className="w-full bg-white border border-[#E6E3DC] pl-9 pr-3 py-2.5 text-sm focus:outline-none focus:border-[#1B4332]"
                />
              </div>
            </div>
          )}

          {error && (
            <div className="border border-[#B91C1C]/30 bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C]">
              {error}
            </div>
          )}

          {notice && (
            <div className="border border-[#1B4332]/30 bg-[#EDF4F0] px-3 py-2 text-xs text-[#1B4332]">
              {notice}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full py-2.5 text-sm font-medium bg-[#1B4332] text-white hover:bg-[#143225] transition-colors disabled:opacity-60"
          >
            {busy
              ? mode === 'login'
                ? 'Signing In...'
                : mode === 'register'
                  ? 'Creating Account...'
                  : 'Sending Reset Link...'
              : mode === 'login'
                ? 'Sign In'
                : mode === 'register'
                  ? 'Create Account'
                  : 'Send Reset Link'}
          </button>

          {mode === 'reset' && (
            <button
              type="button"
              onClick={() => switchMode('login')}
              className="w-full py-2 text-xs font-medium text-[#5C5852] hover:text-[#171614]"
            >
              &larr; Back to Sign In
            </button>
          )}
        </form>
      </div>
    </div>
  );
}
