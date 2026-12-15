import { useCallback, useMemo, useState } from "react";
import { login, register, loginWithGoogle, resendVerification } from "../../services/authService";
import { GoogleOAuthProvider, GoogleLogin } from '@react-oauth/google';
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../hooks/useAuth";
import { Check, X, Eye, EyeOff, Sparkles, Copy } from "lucide-react";
import TurnstileChallenge from './TurnstileChallenge';

// ---- Signup validation: mirrors the backend policy exactly, so the user
// sees the same rule before submitting that the server enforces. ----
const COMMON_PASSWORDS = new Set(['password','password1','password123','12345678','123456789','qwerty123','iloveyou','admin123','tenzora','tenzora123','anime123','letmein123','welcome123','abc12345']);

export function passwordChecks(password, username = '', email = '') {
  const local = String(email).split('@')[0].toLowerCase();
  const lower = String(password).toLowerCase();
  return [
    { key: 'length', label: 'At least 8 characters', ok: password.length >= 8 && password.length <= 128 },
    { key: 'lower', label: 'Lowercase letter (a-z)', ok: /[a-z]/.test(password) },
    { key: 'upper', label: 'Uppercase letter (A-Z)', ok: /[A-Z]/.test(password) },
    { key: 'number', label: 'Number (0-9)', ok: /[0-9]/.test(password) },
    { key: 'symbol', label: 'Symbol (! @ # $ ...)', ok: /[^A-Za-z0-9]/.test(password) },
    { key: 'personal', label: 'Not your username / email name', ok: password.length > 0 && !COMMON_PASSWORDS.has(lower) && !(username && lower.includes(username.trim().toLowerCase())) && !(local.length >= 3 && lower.includes(local)) },
  ];
}

function generateStrongPassword() {
  const sets = ['abcdefghjkmnpqrstuvwxyz', 'ABCDEFGHJKMNPQRSTUVWXYZ', '23456789', '!@#$%^&*_-+'];
  const all = sets.join('');
  const pick = (chars) => chars[crypto.getRandomValues(new Uint32Array(1))[0] % chars.length];
  const chars = sets.map(pick);
  while (chars.length < 16) chars.push(pick(all));
  // Fisher-Yates shuffle with crypto randomness
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

const inputClass = (invalid) =>
  `w-full bg-[#111111] px-3.5 py-2.5 text-[13px] text-white/80 placeholder-white/30 outline-none focus:bg-[#151515] transition-colors rounded-lg border ${invalid ? 'border-red-500/70' : 'border-transparent focus:border-white/15'}`;

function FieldError({ message }) {
  if (!message) return null;
  return <p className="text-red-400 text-[11.5px] leading-snug break-words -mt-1 px-0.5">{message}</p>;
}

export default function LoginModal({ isOpen, onClose }) {
  const [isLogin, setIsLogin] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [username, setUsername] = useState("");
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [notice, setNotice] = useState("");
  const [needsVerify, setNeedsVerify] = useState(false);
  const [emailTaken, setEmailTaken] = useState(false);
  const [generated, setGenerated] = useState(false);
  const [copied, setCopied] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [, setChallengeAttempt] = useState(0);

  const { loginAuth } = useAuth();
  const navigate = useNavigate();
  const handleTurnstileVerify = useCallback((token) => setTurnstileToken(token), []);

  const checks = useMemo(() => passwordChecks(password, username, email), [password, username, email]);
  const passedCount = checks.filter((c) => c.ok).length;
  const strength = !password ? 0 : passedCount <= 2 ? 1 : passedCount <= 4 ? 2 : passedCount === 5 ? 3 : 4;
  const strengthLabel = ['', 'Weak', 'Fair', 'Good', 'Strong'][strength];
  const strengthColor = ['', 'bg-red-500', 'bg-orange-400', 'bg-yellow-400', 'bg-emerald-400'][strength];
  const mismatch = !isLogin && confirmPassword.length > 0 && password !== confirmPassword;

  if (!isOpen) return null;

  const clearField = (field) => setFieldErrors((prev) => ({ ...prev, [field]: '' }));

  const validateSignup = () => {
    const errors = {};
    const name = username.trim();
    if (!name) errors.username = 'Please enter a username.';
    else if (!/^[a-zA-Z0-9_-]{3,32}$/.test(name)) errors.username = 'Username must be 3-32 characters: letters, numbers, underscore (_) or hyphen (-) only, no spaces.';
    if (!email.trim()) errors.email = 'Please enter your email address.';
    else if (!/^[^\s@]+@gmail\.com$/i.test(email.trim())) errors.email = 'Please enter a valid Gmail address (for example name@gmail.com). Only @gmail.com accounts can register.';
    if (!password) errors.password = 'Please enter a password.';
    else if (passedCount < checks.length) errors.password = 'Please make your password stronger - complete every requirement below.';
    if (!confirmPassword) errors.confirmPassword = 'Please repeat your password.';
    else if (password !== confirmPassword) errors.confirmPassword = 'Passwords do not match. Please type the same password again.';
    return errors;
  };

  const handleSuggest = () => {
    const suggestion = generateStrongPassword();
    setPassword(suggestion);
    setConfirmPassword(suggestion);
    setShowPassword(true);
    setShowConfirmPassword(true);
    setGenerated(true);
    setCopied(false);
    clearField('password');
    clearField('confirmPassword');
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setNotice("");
    setEmailTaken(false);

    if (!isLogin) {
      const errors = validateSignup();
      setFieldErrors(errors);
      if (Object.keys(errors).length > 0) return;
    } else {
      const errors = {};
      if (!email.trim()) errors.email = 'Please enter your email address.';
      if (!password) errors.password = 'Please enter your password.';
      setFieldErrors(errors);
      if (Object.keys(errors).length > 0) return;
    }

    setIsLoading(true);
    try {
      if (isLogin) {
        const res = await login(email.trim(), password, turnstileToken);
        if (res.token) {
          loginAuth(res.user, res.token);
          onClose();
        } else {
          setError(res.message || "Login failed");
        }
      } else {
        const res = await register(username.trim(), email.trim(), password, turnstileToken, confirmPassword);
        if (res.code === 'EMAIL_VERIFICATION_SENT') {
          setNeedsVerify(true);
          setNotice(res.message || "Check your email to verify your account.");
          setResendCooldown(60);
        } else if (res.token) {
          loginAuth(res.user, res.token);
          onClose();
        } else {
          setError(res.message || "Registration failed");
        }
      }
    } catch (err) {
      const data = err.response?.data;
      if (err.code === 'ERR_NETWORK') {
        setError("Network Error: Cannot connect to the Cloudflare Edge API.");
      } else if (data?.code === 'EMAIL_NOT_VERIFIED') {
        setNeedsVerify(true);
        setNotice(data.message);
        if (data.field) setFieldErrors({ [data.field]: data.message });
      } else if (data?.field) {
        // Duplicate email / username / weak password: show it under the field.
        setFieldErrors({ [data.field]: data.message });
        if (data.code === 'EMAIL_ALREADY_REGISTERED') setEmailTaken(true);
      } else {
        setError(data?.message || err.message || "Something went wrong");
      }
    } finally {
      setIsLoading(false);
      setTurnstileToken('');
      setChallengeAttempt(attempt => attempt + 1);
    }
  };

  const handleResend = async () => {
    if (resendCooldown > 0 || !email) return;
    setError("");
    try {
      const res = await resendVerification(email.trim());
      setNotice(res.message || "If this email has an unverified account, a new link has been sent.");
    } catch {
      setNotice("If this email has an unverified account, a new link has been sent. Check your inbox and spam folder.");
    }
    setResendCooldown(60);
    const timer = setInterval(() => {
      setResendCooldown((s) => {
        if (s <= 1) { clearInterval(timer); return 0; }
        return s - 1;
      });
    }, 1000);
  };

  const handleGoogleSuccess = async (credentialResponse) => {
    if (!turnstileToken) {
      setError("Please complete the verification challenge.");
      return;
    }
    setIsLoading(true);
    setError("");
    try {
      const res = await loginWithGoogle(credentialResponse.credential, turnstileToken);
      if (res.token) {
        loginAuth(res.user, res.token);
        onClose();
      } else {
        setError(res.message || "Google Login failed");
      }
    } catch (err) {
      setError(err.response?.data?.message || err.message || "Something went wrong");
    } finally {
      setIsLoading(false);
    }
  };

  const switchMode = (loginMode) => {
    setIsLogin(loginMode);
    setError("");
    setNotice("");
    setFieldErrors({});
    setNeedsVerify(false);
    setEmailTaken(false);
    setGenerated(false);
    setPassword("");
    setConfirmPassword("");
    if (loginMode) setUsername("");
  };

  return (
    <GoogleOAuthProvider clientId={import.meta.env.VITE_GOOGLE_CLIENT_ID || "missing_client_id"}>
      <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-[#1a1a1a] w-[min(400px,calc(100vw-2rem))] max-h-[92dvh] overflow-y-auto rounded-2xl border border-white/10 shadow-2xl animate-in zoom-in-95 duration-200 relative font-sans">

        <button
          onClick={onClose}
          aria-label="Close"
          className="absolute top-0 right-0 p-3 text-white/40 hover:text-white transition-colors bg-[#111111] rounded-bl-xl"
        >
          <X size={16} strokeWidth={2.5} />
        </button>

        <div className="p-5 sm:p-6">
          <div className="mb-4">
            <h2 className="text-[17px] font-bold text-white mb-1">
              {isLogin ? "SIGN IN" : "SIGN UP"}
            </h2>
            <p className="text-white/40 text-[12px] leading-relaxed break-words">
              {isLogin ? "Welcome back!" : "Create an account to explore more features. We will email you a verification link."}
            </p>
          </div>

          {error && (
            <div className="bg-red-500/10 border border-red-500/50 text-red-400 p-3 mb-3 rounded-xl text-[12.5px] font-medium leading-relaxed break-words">
              {error}
            </div>
          )}

          {notice && (
            <div className="bg-emerald-500/10 border border-emerald-500/50 text-emerald-300 p-3.5 mb-3 rounded-xl text-[12.5px] font-medium leading-relaxed break-words">
              {notice}
              {needsVerify && (
                <button type="button" onClick={handleResend} disabled={resendCooldown > 0} className="mt-2.5 inline-block rounded-full border border-emerald-400/50 px-3.5 py-1.5 text-white transition-colors hover:bg-emerald-400/10 disabled:opacity-50">
                  {resendCooldown > 0 ? `Resend verification email (${resendCooldown}s)` : "Resend verification email"}
                </button>
              )}
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col gap-2.5" autoComplete="off" noValidate>
            {!isLogin && (
              <>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => { setUsername(e.target.value); clearField('username'); }}
                  placeholder="Username"
                  autoComplete="new-username"
                  aria-invalid={!!fieldErrors.username}
                  className={inputClass(fieldErrors.username)}
                />
                <FieldError message={fieldErrors.username} />
                {!fieldErrors.username && (
                  <p className="text-white/30 text-[11px] leading-snug -mt-1 px-0.5 break-words">3-32 characters: letters, numbers, _ or - . This name must be unique.</p>
                )}
              </>
            )}

            <input
              type="email"
              value={email}
              onChange={(e) => { setEmail(e.target.value); clearField('email'); setEmailTaken(false); }}
              placeholder="Email (Gmail)"
              autoComplete="new-email"
              aria-invalid={!!fieldErrors.email}
              className={inputClass(fieldErrors.email)}
            />
            <FieldError message={fieldErrors.email} />
            {emailTaken && (
              <button type="button" onClick={() => switchMode(true)} className="self-start text-[12px] font-semibold text-white underline underline-offset-2 -mt-0.5 px-0.5">
                Sign in with this email instead
              </button>
            )}

            <div className="relative group">
              <input
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => { setPassword(e.target.value); clearField('password'); setGenerated(false); }}
                placeholder="Password"
                autoComplete="new-password"
                aria-invalid={!!fieldErrors.password}
                className={`${inputClass(fieldErrors.password)} pr-10`}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-white/30 hover:text-white/60 transition-colors"
                tabIndex="-1"
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
            <FieldError message={fieldErrors.password} />

            {!isLogin && (
              <div className="rounded-xl bg-[#111111] border border-white/5 p-3 flex flex-col gap-2">
                <div className="flex items-center gap-2">
                  <div className="flex gap-1 flex-1" aria-hidden="true">
                    {[1, 2, 3, 4].map((i) => (
                      <span key={i} className={`h-1.5 flex-1 rounded-full ${strength >= i ? strengthColor : 'bg-white/10'}`} />
                    ))}
                  </div>
                  <span className="text-[11px] font-semibold text-white/60 whitespace-nowrap">
                    {password ? `Password strength: ${strengthLabel}` : 'Password strength'}
                  </span>
                </div>
                <ul className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-x-3 gap-y-1">
                  {checks.map((check) => (
                    <li key={check.key} className={`flex items-start gap-1.5 text-[11px] leading-snug break-words ${check.ok ? 'text-emerald-400' : 'text-white/40'}`}>
                      {check.ok ? <Check size={12} className="mt-[1px] shrink-0" /> : <X size={12} className="mt-[1px] shrink-0" />}
                      <span>{check.label}</span>
                    </li>
                  ))}
                </ul>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={handleSuggest} className="inline-flex items-center gap-1.5 rounded-full border border-white/15 px-3 py-1.5 text-[11.5px] font-semibold text-white hover:bg-white/10 transition-colors">
                    <Sparkles size={13} /> Suggest a strong password
                  </button>
                  {generated && (
                    <button type="button" onClick={handleCopy} className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/40 px-3 py-1.5 text-[11.5px] font-semibold text-emerald-300 hover:bg-emerald-400/10 transition-colors">
                      <Copy size={13} /> {copied ? 'Copied!' : 'Copy password'}
                    </button>
                  )}
                </div>
                {generated && (
                  <p className="text-amber-300/90 text-[11px] leading-snug break-words">We filled in a strong password for you. Copy and save it somewhere safe before you sign up - you will need it to sign in.</p>
                )}
                {!generated && (
                  <p className="text-white/30 text-[11px] leading-snug break-words">Tip: a long phrase works well, for example <span className="text-white/50">River-Moon-42!Sky</span> - never reuse your Gmail password.</p>
                )}
              </div>
            )}

            {!isLogin && (
              <>
                <div className="relative group">
                  <input
                    type={showConfirmPassword ? "text" : "password"}
                    value={confirmPassword}
                    onChange={(e) => { setConfirmPassword(e.target.value); clearField('confirmPassword'); }}
                    placeholder="Repeat your password"
                    autoComplete="new-password"
                    aria-invalid={!!(fieldErrors.confirmPassword || mismatch)}
                    className={`${inputClass(fieldErrors.confirmPassword || mismatch)} pr-10`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    aria-label={showConfirmPassword ? "Hide password" : "Show password"}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-white/30 hover:text-white/60 transition-colors"
                    tabIndex="-1"
                  >
                    {showConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
                {mismatch && !fieldErrors.confirmPassword && (
                  <FieldError message="Passwords do not match. Please type the same password again." />
                )}
                <FieldError message={fieldErrors.confirmPassword} />
                {!mismatch && confirmPassword && password === confirmPassword && (
                  <p className="text-emerald-400 text-[11.5px] leading-snug -mt-1 px-0.5 flex items-center gap-1"><Check size={12} /> Passwords match.</p>
                )}
              </>
            )}

            <TurnstileChallenge onVerify={handleTurnstileVerify} />

            {isLogin && (
              <div className="text-center mt-0.5 mb-0.5">
                <button
                  type="button"
                  onClick={() => { onClose(); navigate("/forgot-password"); }}
                  className="text-[13px] text-white/80 hover:text-white transition-colors"
                >
                  Forgot Password?
                </button>
              </div>
            )}

            <button
              type="submit"
              disabled={isLoading}
              className="w-full bg-[#E50914] hover:bg-[#f40612] text-white font-bold text-[13px] py-2.5 mt-1 rounded-lg transition-colors disabled:opacity-70 disabled:cursor-not-allowed"
            >
              {isLoading ? "PLEASE WAIT..." : isLogin ? "SIGN IN" : "SIGN UP"}
            </button>

            <div className="relative flex py-2 items-center">
              <div className="flex-grow border-t border-white/10"></div>
              <span className="flex-shrink-0 mx-4 text-white/30 text-[11px] font-bold">OR</span>
              <div className="flex-grow border-t border-white/10"></div>
            </div>

            <div className="flex justify-center w-full">
              <GoogleLogin
                onSuccess={handleGoogleSuccess}
                onError={() => setError("Google Login was unsuccessful")}
                theme="filled_black"
                shape="rectangular"
                width="100%"
                text={isLogin ? "signin_with" : "signup_with"}
              />
            </div>
          </form>

          <div className="mt-4 text-center text-white/40 text-[13px] break-words">
            {isLogin ? "Don't have an account? " : "Already have an account? "}
            <button
              type="button"
              onClick={() => switchMode(!isLogin)}
              className="text-white hover:underline transition-colors font-medium"
            >
              {isLogin ? "Sign up" : "Sign in"}
            </button>
          </div>
        </div>
      </div>
      </div>
    </GoogleOAuthProvider>
  );
}
