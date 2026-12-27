import { useState, type FormEvent } from 'react';
import { X, ArrowRight } from 'lucide-react';
import { api } from '../lib/api';
import type { PublicUser } from '../types';
import { BrandMark } from './BrandMark';

interface AuthModalProps {
  initialMode: 'login' | 'signup';
  subtitle?: string;
  allowGuestLogin?: boolean;
  onClose: () => void;
  onAuthenticated: (token: string, user: PublicUser, serverTime: number) => void;
}

export function AuthModal({
  initialMode,
  subtitle,
  allowGuestLogin = true,
  onClose,
  onAuthenticated,
}: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'signup' | 'guest'>(initialMode);
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [major, setMajor] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [guestName, setGuestName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === 'signup') {
        const res = await api.signup({
          displayName,
          username,
          email,
          password,
          major: major || 'Student',
        });
        onAuthenticated(res.token, res.user, res.serverTime);
      } else if (mode === 'login') {
        const res = await api.login({ identifier, password });
        onAuthenticated(res.token, res.user, res.serverTime);
      } else {
        const res = await api.guestLogin(guestName.trim() || 'Student');
        onAuthenticated(res.token, res.user, res.serverTime);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm px-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="w-full max-w-md rounded-2xl bg-[#1A1C23] border border-white/[0.08] p-7 shadow-2xl relative page-enter">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close modal"
          className="absolute top-5 right-5 p-1.5 text-[#83899E] hover:text-[#F3F4F8] rounded-lg hover:bg-white/[0.06] transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-2.5 mb-4">
          <BrandMark size={28} />
          <span className="font-display font-semibold text-[#F3F4F8]">Padi da Parama</span>
        </div>

        <h2
          id="auth-modal-title"
          className="font-display text-2xl font-semibold text-[#F3F4F8] tracking-tight"
        >
          {mode === 'signup'
            ? 'Join the study circle'
            : mode === 'login'
            ? 'Welcome back'
            : 'Drop in as a guest'}
        </h2>
        <p className="text-sm text-[#A1A6B8] mt-1">
          {subtitle || 'Better together ! Track sessions, chat live, and study alongside friends.'}
        </p>

        {/* Segmented mode selector */}
        <div
          className={`grid gap-1 p-1 mt-5 rounded-xl bg-[#131419] border border-white/[0.06] ${
            allowGuestLogin ? 'grid-cols-3' : 'grid-cols-2'
          }`}
        >
          {(allowGuestLogin
            ? (['login', 'signup', 'guest'] as const)
            : (['login', 'signup'] as const)
          ).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => {
                setMode(tab);
                setError(null);
              }}
              className={`py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                mode === tab
                  ? 'bg-[#242731] text-[#F3F4F8]'
                  : 'text-[#83899E] hover:text-[#F3F4F8]'
              }`}
            >
              {tab === 'login' ? 'Log in' : tab === 'signup' ? 'Sign up' : 'Quick Guest'}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
          {mode === 'signup' && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[#A1A6B8] mb-1.5">Display name</label>
                  <input
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="e.g. Karthik"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#131419] border border-white/[0.08] text-sm text-[#F3F4F8] placeholder:text-[#5E6478] focus:outline-none focus:border-[#A78BFA]/70"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#A1A6B8] mb-1.5">Username</label>
                  <input
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="karthik_s"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#131419] border border-white/[0.08] text-sm text-[#F3F4F8] placeholder:text-[#5E6478] focus:outline-none focus:border-[#A78BFA]/70"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-[#A1A6B8] mb-1.5">Email</label>
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@college.edu"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#131419] border border-white/[0.08] text-sm text-[#F3F4F8] placeholder:text-[#5E6478] focus:outline-none focus:border-[#A78BFA]/70"
                />
              </div>
              <div>
                <label className="block text-xs text-[#A1A6B8] mb-1.5">Subject or major (optional)</label>
                <input
                  value={major}
                  onChange={(e) => setMajor(e.target.value)}
                  placeholder="e.g. Computer Science"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#131419] border border-white/[0.08] text-sm text-[#F3F4F8] placeholder:text-[#5E6478] focus:outline-none focus:border-[#A78BFA]/70"
                />
              </div>
              <div>
                <label className="block text-xs text-[#A1A6B8] mb-1.5">Password</label>
                <input
                  required
                  type="password"
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#131419] border border-white/[0.08] text-sm text-[#F3F4F8] placeholder:text-[#5E6478] focus:outline-none focus:border-[#A78BFA]/70"
                />
              </div>
            </>
          )}

          {mode === 'login' && (
            <>
              <div>
                <label className="block text-xs text-[#A1A6B8] mb-1.5">Username or email</label>
                <input
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="you@college.edu"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#131419] border border-white/[0.08] text-sm text-[#F3F4F8] placeholder:text-[#5E6478] focus:outline-none focus:border-[#A78BFA]/70"
                />
              </div>
              <div>
                <label className="block text-xs text-[#A1A6B8] mb-1.5">Password</label>
                <input
                  required
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Your password"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#131419] border border-white/[0.08] text-sm text-[#F3F4F8] placeholder:text-[#5E6478] focus:outline-none focus:border-[#A78BFA]/70"
                />
              </div>
            </>
          )}

          {mode === 'guest' && (
            <div>
              <label className="block text-xs text-[#A1A6B8] mb-1.5">What should we call you?</label>
              <input
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder="e.g. Ananya"
                maxLength={28}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#131419] border border-white/[0.08] text-sm text-[#F3F4F8] placeholder:text-[#5E6478] focus:outline-none focus:border-[#A78BFA]/70"
              />
              <p className="text-xs text-[#6E7489] mt-2">
                Instant access to live study rooms, your own synchronized timer, and group chat.
              </p>
            </div>
          )}

          {error && (
            <p className="text-xs text-[#F87171] bg-[#F87171]/10 border border-[#F87171]/25 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 px-4 rounded-xl bg-[#A78BFA] hover:bg-[#B9A2FB] disabled:opacity-60 text-[#131419] font-medium text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <span>
              {submitting
                ? 'Please wait...'
                : mode === 'signup'
                ? 'Create account'
                : mode === 'login'
                ? 'Log in'
                : 'Enter Padi da Parama'}
            </span>
            {!submitting && <ArrowRight className="w-4 h-4" />}
          </button>
        </form>
      </div>
    </div>
  );
}
