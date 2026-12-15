import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Loader2, MailCheck, Play, ShieldCheck } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { verifyEmail } from '../services/authService';
import Navbar from '../components/layout/Navbar';

// Signup email verification. The token is POSTed only when the user clicks,
// so email link scanners that prefetch URLs cannot consume the one-time link.
// Layout rule: every text block wraps inside the card (break-words + w-full),
// so nothing is clipped at 360px or on desktop.
export default function VerifyAccount() {
  const { token } = useParams();
  const { loginAuth } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState('idle'); // idle | success | error
  const [message, setMessage] = useState('');

  const confirm = async () => {
    setBusy(true);
    setMessage('');
    try {
      const res = await verifyEmail(token);
      if (res.token && res.user) {
        loginAuth(res.user, res.token);
        setState('success');
      } else {
        setState('error');
        setMessage(res.message || 'Email verification failed. Please sign in and resend a new link.');
      }
    } catch (error) {
      setState('error');
      setMessage(
        error.response?.data?.message ||
          'This verification link has expired or was already used. Sign in and resend a new link if needed.'
      );
    } finally {
      setBusy(false);
    }
  };

  const isSuccess = state === 'success';
  const isError = state === 'error';

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-[#070708] text-white">
      {/* soft TenZora-red glow, purely decorative */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div className="absolute left-1/2 top-[-180px] h-[420px] w-[min(720px,120vw)] -translate-x-1/2 rounded-full bg-[#E50914]/20 blur-[120px]" />
        <div className="absolute bottom-[-220px] right-[-120px] h-[360px] w-[360px] rounded-full bg-[#E50914]/10 blur-[110px]" />
      </div>

      <Navbar />

      <main className="relative mx-auto flex w-full max-w-xl flex-col items-center px-4 pb-16 pt-28 sm:px-6 sm:pt-36">
        <section className="w-full rounded-3xl border border-white/10 bg-white/[0.04] px-5 py-8 text-center shadow-2xl shadow-black/60 backdrop-blur sm:px-10 sm:py-12">
          <p className="mb-6 text-xl font-black tracking-tight">
            Ten<span className="text-[#E50914]">Zora</span>
          </p>

          <div
            className={`mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full border ${
              isSuccess
                ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300'
                : isError
                  ? 'border-amber-400/40 bg-amber-400/10 text-amber-300'
                  : 'border-[#E50914]/40 bg-[#E50914]/10 text-[#ff4d57]'
            }`}
          >
            {isSuccess ? (
              <CheckCircle2 size={40} strokeWidth={1.8} />
            ) : isError ? (
              <AlertTriangle size={38} strokeWidth={1.8} />
            ) : (
              <MailCheck size={40} strokeWidth={1.8} />
            )}
          </div>

          <h1 className="break-words text-[28px] font-extrabold leading-tight sm:text-4xl">
            {isSuccess ? 'Email verified!' : isError ? 'Link expired or already used' : 'Verify your email'}
          </h1>
          <p className="mt-2 break-words text-base font-medium leading-relaxed text-white/70">
            {isSuccess
              ? 'Your email is verified — welcome to TenZora!'
              : isError
                ? 'This link is no longer valid.'
                : 'One click and your account is ready.'}
          </p>

          {!isSuccess && !isError && (
            <p className="mx-auto mt-4 max-w-md break-words text-sm leading-relaxed text-white/45">
              Click the button below to activate your TenZora account. The link is valid for 24 hours and can be used
              only once.
            </p>
          )}

          {message && (
            <p
              role="status"
              className={`mx-auto mt-5 max-w-md break-words rounded-2xl border px-4 py-3 text-sm leading-relaxed ${
                isError
                  ? 'border-amber-400/30 bg-amber-400/10 text-amber-200'
                  : 'border-white/10 bg-white/5 text-white/75'
              }`}
            >
              {message}
            </p>
          )}

          <div className="mt-8">
            {isSuccess ? (
              <button
                onClick={() => navigate('/home')}
                className="flex w-full items-center justify-center gap-2 rounded-full bg-[#E50914] px-8 py-3.5 text-sm font-bold text-white transition-colors hover:bg-[#f40612] sm:w-auto sm:min-w-[240px]"
              >
                <Play size={17} fill="currentColor" />
                Start Watching
              </button>
            ) : (
              <button
                disabled={busy}
                onClick={confirm}
                className="flex w-full items-center justify-center gap-2 rounded-full bg-[#E50914] px-8 py-3.5 text-sm font-bold text-white transition-colors hover:bg-[#f40612] disabled:cursor-wait disabled:opacity-60 sm:w-auto sm:min-w-[240px]"
              >
                {busy ? <Loader2 size={17} className="animate-spin" /> : <ShieldCheck size={17} />}
                {busy ? 'Verifying…' : isError ? 'Try Again' : 'Verify Email'}
              </button>
            )}
          </div>

          {isError && (
            <p className="mx-auto mt-5 max-w-md break-words text-sm leading-relaxed text-white/45">
              To get a new link, sign in and tap “Resend verification email”.
            </p>
          )}

          <Link
            to="/home"
            className="mt-7 inline-block break-words text-sm font-medium text-white/40 transition-colors hover:text-white"
          >
            Back to home
          </Link>
        </section>

        <p className="mt-6 max-w-md break-words px-2 text-center text-xs leading-relaxed text-white/30">
          Watch anime free in HD — Sub &amp; Dub.
        </p>
      </main>
    </div>
  );
}
