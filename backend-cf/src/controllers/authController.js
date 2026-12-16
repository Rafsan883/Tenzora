import User from '../models/User.js';
import mongoose from 'mongoose';
import Progress from '../models/Progress.js';
import jwt from 'jsonwebtoken';
import axios from 'axios';

import crypto from 'crypto';
import process from 'node:process';
import sendEmail from '../utils/sendEmail.js';
import { claimDailyMana } from '../services/manaService.js'; // MANA_SERVER_V2
import bcrypt from 'bcryptjs';

// Data API Removed for Standard Mongoose Driver

// Helper function to update user in online server
const updateUserInOnlineServer = async (userData) => {
  try {
    const onlineServerUrl = process.env.ONLINE_SERVER_URL || 'http://localhost:7861';
    await axios.post(`${onlineServerUrl}/update-user`, userData, {
      timeout: 5000,
      headers: { Authorization: `Bearer ${process.env.INTERNAL_SERVICE_SECRET || ''}` }
    });
  } catch (error) {
    // Non-blocking error: just log it, don't fail the main request
    console.error('Failed to update user in online server:', error.message);
  }
};



// Generate JWT Token
const generateToken = (id, env = {}, ver = 0) => {
  const secret = env.JWT_SECRET || process.env.JWT_SECRET;
  return jwt.sign({ id, ver }, secret, {
    expiresIn: '7d',
  });
};

const setSessionCookie = (res, token) => {
  const parts = [
    `tenzora_session=${encodeURIComponent(token)}`,
    'Path=/',
    'Max-Age=604800',
    'HttpOnly',
    'SameSite=Lax',
  ];
  if (process.env.NODE_ENV === 'production') parts.push('Secure');
  if (process.env.AUTH_COOKIE_DOMAIN) parts.push(`Domain=${process.env.AUTH_COOKIE_DOMAIN}`);
  res.setHeader('Set-Cookie', parts.join('; '));
};

const getFrontendUrl = () => {
  const fallbackUrl = process.env.NODE_ENV === 'development' ? 'http://localhost:5173' : 'https://tenzora.pages.dev';
  const configuredUrl = (process.env.OAUTH_FRONTEND_URL || process.env.PUBLIC_FRONTEND_URL || process.env.FRONTEND_URL)?.trim();

  if (!configuredUrl) return fallbackUrl;

  let parsedUrl;
  try {
    parsedUrl = new URL(configuredUrl);
  } catch {
    return fallbackUrl;
  }

  if (!['http:', 'https:'].includes(parsedUrl.protocol)) return fallbackUrl;

  // OAuth must finish on the SPA origin. Redirecting to Render, a Worker API
  // origin, or another backend host sends /settings into auth-protected JSON
  // routes and exposes { message: "Not authorized, no token" } in the browser.
  const backendHosts = [
    process.env.RENDER_BACKEND_URL,
    process.env.BACKEND_API_URL,
    process.env.VITE_BACKEND_API,
  ]
    .filter(Boolean)
    .flatMap(value => {
      try { return [new URL(value).hostname.toLowerCase()]; } catch { return []; }
    });
  const looksLikeBackendHost = backendHosts.includes(parsedUrl.hostname.toLowerCase())
    || /(?:^|\.)onrender\.com$/i.test(parsedUrl.hostname)
    || /(?:^|\.)workers\.dev$/i.test(parsedUrl.hostname);
  if (looksLikeBackendHost) return fallbackUrl;

  // Never generate production recovery links to a local development server.
  if (process.env.NODE_ENV === 'production' && /^(localhost|127\.0\.0\.1)$/i.test(parsedUrl.hostname)) {
    return fallbackUrl;
  }

  return parsedUrl.toString().replace(/\/+$/, '');
};

// ---- Email verification helpers (new password signups) ----
// Grandfather rule: emailVerifiedAt === undefined means the account predates
// this feature and is treated as verified. Only === null means unverified.
const VERIFY_TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // link valid 24 hours
const VERIFY_RESEND_COOLDOWN_MS = 60 * 1000; // 1 email per minute per account
const VERIFY_MAX_SENDS_PER_DAY = 5;
const UNVERIFIED_ACCOUNT_TTL_MS = 7 * 24 * 60 * 60 * 1000; // stale unverified signup frees email/username

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

const issueVerificationToken = (user) => {
  const token = crypto.randomBytes(32).toString('hex');
  user.emailVerifyTokenHash = hashToken(token);
  user.emailVerifyExpire = new Date(Date.now() + VERIFY_TOKEN_TTL_MS);
  user.emailVerifySentAt = new Date();
  const windowStart = user.emailVerifyWindowStart ? new Date(user.emailVerifyWindowStart).getTime() : 0;
  if (Date.now() - windowStart > 24 * 60 * 60 * 1000) {
    user.emailVerifyWindowStart = new Date();
    user.emailVerifySendCount = 1;
  } else {
    user.emailVerifySendCount = (user.emailVerifySendCount || 0) + 1;
  }
  return token;
};

const sendVerificationEmail = async (user, token) => {
  const link = `${getFrontendUrl()}/verify-account/${token}`;
  if (process.env.LOCAL_PREVIEW === 'true' && process.env.NODE_ENV === 'development') return link;
  await sendEmail({
    email: user.email,
    subject: 'TenZora - Verify your email',
    message: `Welcome to TenZora! Confirm your email address within 24 hours to activate your account:\n\n${link}\n\nIf you did not create this account, ignore this email.`,
    html: `<div style="font-family:sans-serif;max-width:520px;margin:auto;background:#0d0d0d;color:#fff;border-radius:16px;padding:32px"><h1 style="font-size:22px">Verify your email</h1><p style="color:#aaa">Welcome to TenZora! Confirm your email within 24 hours to activate your account.</p><p style="text-align:center;margin:28px 0"><a href="${link}" style="background:#E50914;color:#fff;padding:13px 30px;border-radius:10px;text-decoration:none;font-weight:700">Verify Email</a></p><p style="color:#666;font-size:12px">If you did not create this account, ignore this email. Never share this link.</p></div>`,
  });
  return null;
};

const publicUser = (user) => ({
  id: user._id,
  username: user.username,
  profileId: user.profileId,
  email: user.email,
  role: user.role,
  avatar: user.avatar,
  userFrame: user.userFrame || null,
  userTitle: user.userTitle || null,
  frame: user.userFrame || null,
  title: user.userTitle || null,
  displayName: user.displayName,
  emailVerified: user.emailVerifiedAt !== null,
});

// ---- Signup validation (new signups + password changes only; existing
// passwords keep working at login, nobody is locked out) ----
const COMMON_PASSWORDS = new Set(['password','password1','password123','12345678','123456789','qwerty123','iloveyou','admin123','tenzora','tenzora123','anime123','letmein123','welcome123','abc12345']);
const passwordProblem = (password, username = '', email = '') => {
  if (typeof password !== 'string' || !password) return 'Please enter a password.';
  if (password.length < 8) return 'Password must be at least 8 characters.';
  if (password.length > 128) return 'Password must be 128 characters or fewer.';
  if (!/[a-z]/.test(password)) return 'Password needs a lowercase letter (a-z).';
  if (!/[A-Z]/.test(password)) return 'Password needs an uppercase letter (A-Z).';
  if (!/[0-9]/.test(password)) return 'Password needs a number (0-9).';
  if (!/[^A-Za-z0-9]/.test(password)) return 'Password needs a symbol (for example ! @ # $).';
  const lower = password.toLowerCase();
  if (COMMON_PASSWORDS.has(lower)) return 'That password is too common. Please choose a stronger one.';
  const local = String(email).split('@')[0].toLowerCase();
  if ((username && lower.includes(String(username).toLowerCase())) || (local.length >= 3 && lower.includes(local))) {
    return 'Password must not contain your username or email name.';
  }
  return null;
};
const fieldError = (res, status, field, code, message) =>
  res.status(status).json({ success: false, field, code, message });

// @desc    Register user
export const register = async (req, res) => {
  try {
    let { username, email, password, confirmPassword } = req.body || {};
    email = typeof email === 'string' ? email.trim().toLowerCase() : '';
    username = typeof username === 'string' ? username.trim().toLowerCase() : '';

    if (!username) return fieldError(res, 400, 'username', 'USERNAME_REQUIRED', 'Please enter a username.');
    if (!/^[a-zA-Z0-9_-]{3,32}$/.test(username)) {
      return fieldError(res, 400, 'username', 'USERNAME_INVALID', 'Username must be 3-32 characters: letters, numbers, underscore (_) or hyphen (-) only, no spaces.');
    }
    if (!email) return fieldError(res, 400, 'email', 'EMAIL_REQUIRED', 'Please enter your email address.');
    // Enforce Gmail only (existing TenZora rule)
    if (!/^[^\s@]+@gmail\.com$/.test(email)) {
      return fieldError(res, 400, 'email', 'EMAIL_INVALID', 'Please enter a valid Gmail address (for example name@gmail.com). Only @gmail.com accounts can register.');
    }
    const pwProblem = passwordProblem(password, username, email);
    if (pwProblem) return fieldError(res, 400, 'password', 'PASSWORD_WEAK', pwProblem);
    if (confirmPassword !== undefined && confirmPassword !== password) {
      return fieldError(res, 400, 'confirmPassword', 'PASSWORD_MISMATCH', 'Passwords do not match. Please type the same password again.');
    }

    // Free email/username held by a stale, never-verified signup (>7 days),
    // so a fake-email registration cannot squat them forever.
    const staleCutoff = new Date(Date.now() - UNVERIFIED_ACCOUNT_TTL_MS);
    // NOTE: { emailVerifiedAt: null } in MongoDB also matches documents where
    // the field is MISSING - i.e. every pre-feature (grandfathered) account,
    // including Google sign-in accounts. $type:'null' matches only an
    // explicit null, which only unverified password signups have.
    await User.deleteMany({
      emailVerifiedAt: { $type: 'null' },
      createdAt: { $lt: staleCutoff },
      $or: [{ email }, { username }],
    });

    // Duplicate email/username: clear, helpful message (user asked for this).
    // Signup sits behind Turnstile + rate limiting; the resend and
    // forgot-password endpoints stay anti-enumeration (generic response).
    const existingUser = await User.findOne({ email });
    if (existingUser) {
      if (existingUser.emailVerifiedAt === null) {
        return res.status(409).json({ success: false, field: 'email', code: 'EMAIL_NOT_VERIFIED', message: 'An account with this email is waiting for verification. Check your inbox for the verification link, or resend it below.' });
      }
      return fieldError(res, 409, 'email', 'EMAIL_ALREADY_REGISTERED', 'This email is already registered. Please sign in, or continue with Google if you signed up with Google.');
    }

    if (await User.exists({ username })) {
      return fieldError(res, 409, 'username', 'USERNAME_TAKEN', 'This username is already taken. Please choose a different username.');
    }

    // Create new user
    const profileId = crypto.randomBytes(4).toString('hex');
    
    const newUser = {
      username,
      profileId,
      email,
      password,
      role: 'user',
      avatar: '',
      displayName: username,
      emailVerifiedAt: null,
      lastActive: new Date()
    };

    const createdUser = await User.create(newUser);
    if (createdUser) {
      const verifyToken = issueVerificationToken(createdUser);
      await createdUser.save();
      let verificationUrl = null;
      try {
        verificationUrl = await sendVerificationEmail(createdUser, verifyToken);
      } catch (mailError) {
        // Do not leave a half-created account if the email cannot be sent:
        // remove it so the user can simply try again (Google sign-in still works).
        console.error('VERIFICATION EMAIL ERROR:', mailError.message);
        await User.deleteOne({ _id: createdUser._id });
        return res.status(503).json({ success: false, code: 'EMAIL_SEND_FAILED', message: 'We could not send the verification email right now. Please try again in a few minutes, or sign in with Google.' });
      }
      // No session token until the email link is confirmed.
      res.status(201).json({
        success: true,
        code: 'EMAIL_VERIFICATION_SENT',
        message: 'Account created. We sent a verification link to your email — click it within 24 hours to activate your account.',
        ...(verificationUrl ? { verificationUrl } : {}),
      });
    } else {
      return fieldError(res, 400, null, 'INVALID_USER_DATA', 'Invalid user data. Please check the form and try again.');
    }
  } catch (error) {
    console.error("REGISTER ERROR:", error);
    if (error.code === 11000) {
      // Race: two signups at the same moment - still name the exact field.
      const field = error.keyPattern?.email ? 'email' : error.keyPattern?.username ? 'username' : null;
      return res.status(409).json({
        success: false, field,
        code: field === 'email' ? 'EMAIL_ALREADY_REGISTERED' : 'USERNAME_TAKEN',
        message: field === 'email'
          ? 'This email is already registered. Please sign in, or continue with Google if you signed up with Google.'
          : field === 'username'
            ? 'This username is already taken. Please choose a different username.'
            : 'An account with these details already exists.',
      });
    }
    return res.status(error.name === 'ValidationError' ? 400 : 500).json({ success: false, message: error.message });
  }
};

// @desc    Login user
export const login = async (req, res) => {
  try {
    const { password } = req.body;
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';

    if (!email || !password) {
      res.status(400);
      throw new Error('Please add email and password');
    }

    // Check for user email
    let user = await User.findOne({ email });

    if (user && !user.isBot && typeof password === 'string' && (await bcrypt.compare(password, user.password))) {
      if (user.emailVerifiedAt === null) {
        return res.status(403).json({ success: false, code: 'EMAIL_NOT_VERIFIED', message: 'Please verify your email first. Check your inbox for the verification link, or resend it below.' });
      }
      user.lastActive = new Date();

      // Generate profileId if it's missing
      if (!user.profileId) {
        let generatedId;
        let isUnique = false;
        while (!isUnique) {
          generatedId = crypto.randomBytes(4).toString('hex');
          const checkId = await User.findOne({ profileId: generatedId });
          isUnique = !checkId;
        }
        user.profileId = generatedId;
      }

      await user.save();
      // MANA_SERVER_V2: daily-login Mana, once per Dhaka day per account
      const manaClaim = await claimDailyMana(user._id).catch(() => null);
      if (manaClaim) user.mana = manaClaim.mana;

      res.json({
        success: true,
        message: 'Login successful',
        token: generateToken(user._id, req.env, user.tokenVersion),
        user: {
          id: user._id,
          username: user.username,
          profileId: user.profileId,
          email: user.email,
          role: user.role,
          avatar: user.avatar,
          userFrame: user.userFrame || null,
          userTitle: user.userTitle || null,
          frame: user.userFrame || null,
          title: user.userTitle || null,
          displayName: user.displayName,
          mana: user.mana ?? 0 // MANA_SERVER_V2
        },
      });
    } else {
      res.status(401);
      throw new Error('Invalid email or password');
    }
  } catch (error) {
    console.error("LOGIN ERROR:", error);
    // Preserve any status code already set (e.g., 401 for invalid credentials)
    const statusCode = res.statusCode && res.statusCode !== 200 ? res.statusCode : 500;
    res.status(statusCode).json({ success: false, message: error.message });
  }
};

// @desc    Login/Register with Google
export const googleLogin = async (req, res) => {
  try {
    const { token } = req.body;
    if (!token) {
      return res.status(400).json({ success: false, message: 'Google token is missing' });
    }

    const clientId = req.env?.GOOGLE_CLIENT_ID || process.env.GOOGLE_CLIENT_ID;
    if (!clientId) {
      return res.status(500).json({ success: false, message: 'Google Client ID not configured on server' });
    }

    const googleResponse = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(15000) });
    
    if (!googleResponse.ok) {
        return res.status(400).json({ success: false, message: 'Invalid Google token' });
    }

    const payload = await googleResponse.json();
    
    const validAuds = [req.env?.VITE_GOOGLE_CLIENT_ID, req.env?.GOOGLE_CLIENT_ID, process.env.VITE_GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_ID].filter(Boolean);
    if (!validAuds.includes(payload.aud)) {
        return res.status(401).json({ success: false, message: 'Token audience mismatch' });
    }

    if (payload.email_verified !== true && payload.email_verified !== 'true') {
      return res.status(401).json({ success: false, message: 'A verified Google email is required.' });
    }
    const { name, picture } = payload;
    const email = payload.email.trim().toLowerCase();
    let user = await User.findOne({ email });

    if (!user) {
      const generatedPassword = crypto.randomBytes(16).toString('hex');
      const profileId = crypto.randomBytes(4).toString('hex');

      const cleanedName = (name || email.split('@')[0]).replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
      const baseUsername = cleanedName.length >= 3 ? cleanedName.slice(0, 24) : `user${crypto.randomBytes(4).toString('hex')}`;
      let username = baseUsername;
      let counter = 1;

      while (true) {
        const checkUsername = await User.findOne({ username });
        if (checkUsername) {
          username = `${baseUsername}${counter}`;
          counter++;
        } else {
          break;
        }
      }

      user = await User.create({
        username,
        profileId,
        email,
        password: generatedPassword,
        displayName: name || username,
        avatar: picture || '',
        role: 'user',
        emailVerifiedAt: new Date(),
        lastActive: new Date()
      });
    } else {
      if (user.isBot) return res.status(403).json({ success: false, message: 'This account cannot sign in.' });
      if (user.emailVerifiedAt === null) {
        // Google verified this email, so a pending password signup is now verified.
        user.emailVerifiedAt = new Date();
        user.emailVerifyTokenHash = undefined;
        user.emailVerifyExpire = undefined;
      }
      user.lastActive = new Date();
      
      if (!user.avatar && picture) {
        user.avatar = picture;
      }

      if (!user.profileId) {
        let generatedId;
        let isUnique = false;
        while (!isUnique) {
          generatedId = crypto.randomBytes(4).toString('hex');
          const checkId = await User.findOne({ profileId: generatedId });
          isUnique = !checkId;
        }
        user.profileId = generatedId;
      }

      await user.save();
    }

    // MANA_SERVER_V2: daily-login Mana, once per Dhaka day per account
    const manaClaim = await claimDailyMana(user._id).catch(() => null);
    if (manaClaim) user.mana = manaClaim.mana;
    res.json({
      success: true,
      message: 'Google Login successful',
      token: generateToken(user._id, req.env, user.tokenVersion),
      user: {
        id: user._id,
        username: user.username,
        profileId: user.profileId,
        email: user.email,
        role: user.role,
        avatar: user.avatar,
        userFrame: user.userFrame || null,
        userTitle: user.userTitle || null,
        frame: user.userFrame || null,
        title: user.userTitle || null,
        displayName: user.displayName,
        mana: user.mana ?? 0 // MANA_SERVER_V2
      }
    });

  } catch (error) {
    console.error("GOOGLE LOGIN ERROR:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Confirm signup email verification link (public, token in body so
// email link scanners that prefetch GET URLs cannot consume the token)
export const verifyEmail = async (req, res) => {
  try {
    const { token } = req.body || {};
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) {
      return res.status(400).json({ success: false, code: 'VERIFY_INVALID', message: 'This verification link is invalid. Please request a new one.' });
    }
    // Atomic single-use: only succeeds while token hash matches and is unexpired.
    const user = await User.findOneAndUpdate(
      { emailVerifiedAt: { $type: 'null' }, emailVerifyTokenHash: hashToken(token), emailVerifyExpire: { $gt: new Date() } },
      { $set: { emailVerifiedAt: new Date(), lastActive: new Date() }, $unset: { emailVerifyTokenHash: 1, emailVerifyExpire: 1, emailVerifySentAt: 1, emailVerifySendCount: 1, emailVerifyWindowStart: 1 } },
      { new: true }
    );
    if (!user) {
      return res.status(400).json({ success: false, code: 'VERIFY_EXPIRED_OR_USED', message: 'This verification link has expired or was already used. Sign in and resend a new link if needed.' });
    }
    return res.json({ success: true, message: 'Email verified. Welcome to TenZora!', token: generateToken(user._id, req.env, user.tokenVersion), user: publicUser(user) });
  } catch (error) {
    console.error('VERIFY EMAIL ERROR:', error);
    return res.status(500).json({ success: false, message: 'Email verification failed. Please try again.' });
  }
};

// @desc    Resend signup verification email (anti-enumeration: same response
// whether the email exists, is already verified, or is rate limited)
export const resendVerification = async (req, res) => {
  const generic = { success: true, message: 'If this email has an unverified TenZora account, a new verification link has been sent. Check your inbox and spam folder.' };
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!/^[^\s@]+@gmail\.com$/.test(email)) return res.json(generic);
    const user = await User.findOne({ email });
    if (!user || user.isBot || user.emailVerifiedAt !== null) return res.json(generic);
    const now = Date.now();
    if (user.emailVerifySentAt && now - new Date(user.emailVerifySentAt).getTime() < VERIFY_RESEND_COOLDOWN_MS) return res.json(generic);
    const windowStart = user.emailVerifyWindowStart ? new Date(user.emailVerifyWindowStart).getTime() : 0;
    if (now - windowStart <= 24 * 60 * 60 * 1000 && (user.emailVerifySendCount || 0) >= VERIFY_MAX_SENDS_PER_DAY) return res.json(generic);
    const token = issueVerificationToken(user);
    await user.save();
    const verificationUrl = await sendVerificationEmail(user, token);
    return res.json({ ...generic, ...(verificationUrl ? { verificationUrl } : {}) });
  } catch (error) {
    console.error('RESEND VERIFICATION ERROR:', error.message);
    return res.json(generic);
  }
};

// @desc    Get current user profile
export const getMe = async (req, res) => {
  try {
    let user = await User.findById(req.user.id).select('-password');
    if (!user) {
      res.status(404);
      throw new Error('User not found');
    }

    // Generate profileId if it's missing
    if (!user.profileId) {
      let generatedId;
      let isUnique = false;
      while (!isUnique) {
        generatedId = crypto.randomBytes(4).toString('hex');
        const existing = await User.findOne({ profileId: generatedId });
        isUnique = !existing;
      }
      user.profileId = generatedId;
      await user.save();
    }

    // MANA_SERVER_V2: existing sessions also claim the daily Mana here
    const manaClaim = await claimDailyMana(user._id).catch(() => null);
    if (manaClaim) { user.mana = manaClaim.mana; user.manaStreakDays = manaClaim.streakDays ?? user.manaStreakDays; }
    res.json({
      success: true,
      user: user.toJSON()
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Update current user profile and/or password
export const updateMe = async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) {
      res.status(404);
      throw new Error('User not found');
    }

    let usernameChanged = false;
    let avatarChanged = false;
    let displayNameChanged = false;
    let appearanceChanged = false;
    const oldUsername = user.username;
    let emailVerificationUrl;
    // Username editing is disabled for security/identity reasons
    // if (req.body.username && req.body.username !== user.username) {
    //   ...
    // }

    if (req.body.email !== undefined && typeof req.body.email !== 'string') return res.status(400).json({ success: false, message: 'Invalid email address.' });
    if (req.body.currentPassword !== undefined && typeof req.body.currentPassword !== 'string') return res.status(400).json({ success: false, message: 'Invalid current password.' });
    if (req.body.email && req.body.email.trim().toLowerCase() !== user.email) {
      if (!req.body.currentPassword || !(await user.matchPassword(req.body.currentPassword))) {
        return res.status(401).json({ success: false, message: 'Current password is required to change your email.' });
      }
      const email = req.body.email.trim().toLowerCase();
      if (!/^[^\s@]+@gmail\.com$/.test(email)) return res.status(400).json({ success: false, message: 'A valid Gmail address is required.' });
      if (await User.exists({ email, _id: { $ne: user._id } })) return res.status(409).json({ success: false, message: 'This email is already registered.' });
      const verificationToken = crypto.randomBytes(32).toString('hex');
      user.pendingEmail = email;
      user.emailChangeToken = crypto.createHash('sha256').update(verificationToken).digest('hex');
      user.emailChangeExpire = new Date(Date.now() + 60 * 60 * 1000);
      const link = `${getFrontendUrl()}/verify-email/${verificationToken}`;
      if (process.env.LOCAL_PREVIEW === 'true' && process.env.NODE_ENV === 'development') emailVerificationUrl = link;
      else await sendEmail({ email, subject: 'TenZora - Verify your new email', message: `Confirm your new email address within one hour: ${link}` });
    }
    if (req.body.displayName && req.body.displayName !== user.displayName) {
      user.displayName = req.body.displayName;
      displayNameChanged = true;
    }
    if (req.body.avatar !== undefined && typeof req.body.avatar !== 'string') return res.status(400).json({ success: false, message: 'Invalid avatar.' });
    if (req.body.avatar !== undefined && req.body.avatar !== user.avatar) {
      user.avatar = req.body.avatar;
      avatarChanged = true;
    }
    if (req.body.userFrame !== undefined || req.body.frame !== undefined) {
      user.userFrame = req.body.userFrame || req.body.frame || null;
      user.markModified('userFrame');
      appearanceChanged = true;
    }
    if (req.body.userTitle !== undefined || req.body.title !== undefined) {
      user.userTitle = req.body.userTitle || req.body.title || null;
      user.markModified('userTitle');
      appearanceChanged = true;
    }

    if (req.body.password) {
      const pwProblem = passwordProblem(req.body.password, user.username, user.email);
      if (pwProblem) return fieldError(res, 400, 'password', 'PASSWORD_WEAK', pwProblem);
      if (!req.body.currentPassword) {
        return res.status(400).json({ success: false, message: 'Current password is required to change password' });
      }
      const isMatch = await user.matchPassword(req.body.currentPassword);
      if (!isMatch) {
        return res.status(401).json({ success: false, message: 'Current password is incorrect' });
      }
      user.password = req.body.password;
      user.tokenVersion = (user.tokenVersion || 0) + 1;
    }

    await user.save();

    // Sync denormalized data in comments collection
    if (usernameChanged || avatarChanged || displayNameChanged || appearanceChanged) {
      try {
        await mongoose.connection.db.collection('realtimecomments').updateMany(
          { 'user.username': oldUsername },
          { $set: { 'user.username': user.username, 'user.avatar': user.avatar, 'user.displayName': user.displayName, 'user.userFrame': user.userFrame, 'user.userTitle': user.userTitle } }
        );

        await mongoose.connection.db.collection('realtimecomments').updateMany(
          { 'replies.user.username': oldUsername },
          { $set: { 'replies.$[elem].user.username': user.username, 'replies.$[elem].user.avatar': user.avatar, 'replies.$[elem].user.displayName': user.displayName, 'replies.$[elem].user.userFrame': user.userFrame, 'replies.$[elem].user.userTitle': user.userTitle } },
          { arrayFilters: [{ 'elem.user.username': oldUsername }] }
        );

        // Sync Global Live Chat messages
        await mongoose.connection.db.collection('globalchats').updateMany(
          { userId: String(user._id) },
          { $set: { username: user.username, avatar: user.avatar, displayName: user.displayName, userFrame: user.userFrame, userTitle: user.userTitle } }
        );
      } catch (updateErr) {
        console.error("Failed to sync profile updates to other collections:", updateErr);
      }
    }

    // Update user in online server (non-blocking)
    updateUserInOnlineServer({
      username: user.username,
      displayName: user.displayName,
      avatar: user.avatar,
      userFrame: user.userFrame,
      userTitle: user.userTitle,
      profileId: user.profileId
    });

    res.json({
      success: true,
      message: 'Profile updated successfully',
      user: user.toJSON(),
      ...(emailVerificationUrl ? { emailVerificationUrl } : {}),
      ...(req.body.password ? { token: generateToken(user._id, req.env, user.tokenVersion) } : {})
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Forgot Password - Generate Token
export const confirmEmailChange = async (req, res) => {
  if (typeof req.body.token !== 'string' || !/^[a-f0-9]{64}$/.test(req.body.token)) return res.status(400).json({ success: false, message: 'Invalid verification token.' });
  try {
    const token = crypto.createHash('sha256').update(req.body.token).digest('hex');
    const account = await User.findOne({ _id: req.user._id, emailChangeToken: token, emailChangeExpire: { $gt: new Date() } });
    if (!account?.pendingEmail) return res.status(400).json({ success: false, message: 'This link is invalid or expired.' });
    const user = await User.findOneAndUpdate({ _id: account._id, emailChangeToken: token, emailChangeExpire: { $gt: new Date() } }, { $set: { email: account.pendingEmail }, $unset: { pendingEmail: 1, emailChangeToken: 1, emailChangeExpire: 1 }, $inc: { tokenVersion: 1 } }, { new: true, runValidators: true });
    if (!user) return res.status(400).json({ success: false, message: 'This link has already been used.' });
    return res.json({ success: true, user: user.toJSON(), token: generateToken(user._id, req.env, user.tokenVersion) });
  } catch (error) { return res.status(error.code === 11000 ? 409 : 500).json({ success: false, message: error.code === 11000 ? 'This email is already registered.' : 'Email verification failed.' }); }
};

export const forgotPassword = async (req, res) => {
  try {
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const user = await User.findOne({ email });

    if (!user || user.isBot) {
      return res.json({ success: true, message: 'If this email is registered, a recovery link has been sent.' });
    }

    // Create reset token
    const resetToken = crypto.randomBytes(20).toString('hex');

    // Hash token and set to resetPasswordToken field
    user.resetPasswordToken = crypto
      .createHash('sha256')
      .update(resetToken)
      .digest('hex');

    // Set expire (1 hour)
    user.resetPasswordExpire = Date.now() + 3600000;

    await user.save();

    // Create reset URL
    // Strict frontend URL resolution to prevent Password Reset Poisoning (Host Header Injection)
    const frontendUrl = getFrontendUrl();
    const resetUrl = `${frontendUrl}/reset-password/${resetToken}`;
    if (process.env.LOCAL_PREVIEW === 'true' && process.env.NODE_ENV === 'development') return res.json({ success: true, message: 'Local preview recovery link generated.', resetUrl });

    const message = `You are receiving this email because you (or someone else) has requested the reset of a password. Please make a put request to: \n\n ${resetUrl}`;

    const htmlTemplate = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <style>
          .email-container {
            max-width: 600px;
            margin: 0 auto;
            background-color: #0d0d0d;
            border: 1px solid #1a1a1a;
            border-radius: 24px;
            overflow: hidden;
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
            color: #ffffff;
          }
          .header {
            padding: 40px 20px;
            text-align: center;
            background: linear-gradient(to bottom, #1a1a1a, #0d0d0d);
          }
          .logo {
            font-size: 32px;
            font-weight: 900;
            letter-spacing: -1px;
            color: #ffffff;
            text-decoration: none;
          }
          .header {
            padding: 20px 20px 0 20px;
            text-align: center;
          }
          .content {
            padding: 20px 40px 40px 40px;
            text-align: center;
          }
          .title {
            font-size: 26px;
            font-weight: 700;
            color: #fff;
            margin: 0 0 15px 0;
            text-align: center;
          }
          .message {
            color: #888;
            font-size: 15px;
            margin-bottom: 25px;
            text-align: center;
          }
          .btn-container {
            text-align: center;
            margin: 40px 0;
          }
          .btn {
            background-color: #E50914;
            color: #ffffff !important;
            padding: 14px 32px;
            text-decoration: none;
            border-radius: 10px;
            font-weight: 500;
            font-size: 13px;
            letter-spacing: 0.5px;
            display: inline-block;
          }
          .footer {
            padding: 30px;
            background-color: #080808;
            text-align: center;
            border-top: 1px solid #1a1a1a;
          }
          .security-note {
            font-size: 12px;
            color: #444;
            margin-bottom: 20px;
            max-width: 400px;
            margin-left: auto;
            margin-right: auto;
          }
          .copyright {
            font-size: 11px;
            color: #333;
            text-transform: uppercase;
            letter-spacing: 2px;
          }
        </style>
      </head>
      <body style="background-color: #050505; padding: 40px 20px;">
        <div class="email-container">
          <div class="header">
            <img 
              src="${frontendUrl.includes('localhost') ? (process.env.SITE_URL || 'https://tenzora.top') : frontendUrl}/logo.png" 
              alt="TenZora" 
              height="150" 
              style="display: block; height: 150px; width: auto; margin: 0 auto;"
            >
          </div>
          <div class="content">
            <h1 class="title">Password Recovery</h1>
            <p class="message">
              We received a request to reset the password for your TenZora account. 
              If this was you, click the button below to choose a new password.
            </p>
            <div class="btn-container">
              <a href="REPLACE_WITH_RESET_URL" class="btn">Reset Password</a>
            </div>
            <p style="text-align: center; font-size: 13px; color: #555;">
              This link will expire in 60 minutes for security reasons.
            </p>
          </div>
          <div class="footer">
            <p class="security-note">
              If you did not request this email, please ignore it or contact support if you have concerns. 
              Never share this link with anyone.
            </p>
            <p class="copyright">&copy; 2026 TENZORA.ONLINE &bull; PREMIUM STREAMING</p>
          </div>
        </div>
      </body>
      </html>
    `;
    const html = htmlTemplate.replace('REPLACE_WITH_RESET_URL', encodeURI(resetUrl));

    try {
      await sendEmail({
        email: user.email,
        subject: 'TenZora - Password Reset Request',
        message,
        html
      });

      res.json({
        success: true,
        message: 'If this email is registered, a recovery link has been sent.'
      });
    } catch (err) {
      console.error("EMAIL SEND ERROR:", err);
      user.resetPasswordToken = undefined;
      user.resetPasswordExpire = undefined;
      await user.save();

      const notConfigured = err.code === 'EMAIL_NOT_CONFIGURED';
      return res.status(notConfigured ? 503 : 502).json({
        success: false,
        message: notConfigured
          ? 'Password recovery is temporarily unavailable. Resend email delivery is not configured.'
          : 'Password recovery email could not be sent. Check the Resend configuration and backend logs.'
      });
    }

  } catch (error) {
    console.error("FORGOT PASSWORD ERROR:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Reset Password - Verify Token & Update
export const resetPassword = async (req, res) => {
  try {
    const { password } = req.body;
    const { token } = req.params;
    const pwProblem = passwordProblem(password);
    if (pwProblem) return fieldError(res, 400, 'password', 'PASSWORD_WEAK', pwProblem);

    // Get hashed token
    const resetPasswordToken = crypto
      .createHash('sha256')
      .update(token)
      .digest('hex');

    const user = await User.findOne({
      resetPasswordToken,
      resetPasswordExpire: { $gt: Date.now() },
    });

    if (!user) {
      return res.status(400).json({ success: false, message: 'Invalid or expired reset token' });
    }

    // Set new password
    user.password = password;
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    user.resetPasswordToken = undefined;
    user.resetPasswordExpire = undefined;

    await user.save();

    res.json({
      success: true,
      message: 'Password updated successfully'
    });

  } catch (error) {
    console.error("RESET PASSWORD ERROR:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Connect AniList Account (Redirect)
export const connectAnilist = async (req, res) => {
  try {
    const userId = req.user._id;

    const clientId = process.env.ANILIST_CLIENT_ID;
    const redirectUri = process.env.ANILIST_REDIRECT_URI;

    if (!clientId || !redirectUri) {
      return res.status(500).send('Server Error: AniList configuration missing in environment variables');
    }

    const state = crypto.randomBytes(32).toString('hex');
    await User.updateOne({ _id: userId }, { $set: { anilistOAuthState: crypto.createHash('sha256').update(state).digest('hex'), anilistOAuthExpire: new Date(Date.now() + 10 * 60 * 1000) } });
    const authUrl = `https://anilist.co/api/v2/oauth/authorize?client_id=${clientId}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&state=${state}`;
    res.json({ success: true, url: authUrl });
  } catch (error) {
    console.error("CONNECT ANILIST ERROR:", error);
    res.status(500).send('Authentication failed');
  }
};

// @desc    AniList Callback (Receive Code)
export const anilistCallback = async (req, res) => {
  const { code, state } = req.query;
  const clientId = process.env.ANILIST_CLIENT_ID;
  const clientSecret = process.env.ANILIST_CLIENT_SECRET;
  const redirectUri = process.env.ANILIST_REDIRECT_URI;

  const frontendUrl = getFrontendUrl();

  if (typeof code !== 'string' || typeof state !== 'string') {
    return res.redirect(302, `${frontendUrl}/settings?error=anilist_auth_failed`);
  }

  try {
    const linkingUser = await User.findOneAndUpdate({ anilistOAuthState: crypto.createHash('sha256').update(state).digest('hex'), anilistOAuthExpire: { $gt: new Date() } }, { $unset: { anilistOAuthState: 1, anilistOAuthExpire: 1 } }, { new: true });
    if (!linkingUser) return res.redirect(302, `${frontendUrl}/settings?error=anilist_invalid_state`);
    const userId = linkingUser._id;
    // 1. Exchange code for token
    const tokenResponse = await axios.post('https://anilist.co/api/v2/oauth/token', {
      grant_type: 'authorization_code',
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      code: code,
    }, {
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      }
    });


    const { access_token } = tokenResponse.data;

    // 2. Get AniList user info
    const userResponse = await axios.post('https://graphql.anilist.co', {
      query: `
        query {
          Viewer {
            id
            name
            avatar {
              large
            }
          }
        }
      `
    }, {
      headers: {
        Authorization: `Bearer ${access_token}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      }
    });

    const anilistUser = userResponse.data.data.Viewer;

    // 3. Get old user to sync comments if avatar changes
    const oldUser = await User.findById(userId);
    const newAvatar = anilistUser.avatar?.large || undefined;

    await User.findByIdAndUpdate(userId, {
      avatar: newAvatar,
      anilist: {
        id: anilistUser.id,
        username: anilistUser.name,
        accessToken: access_token
      }
    });

    // Get updated user data
    const updatedUser = await User.findById(userId);

    if (oldUser && (newAvatar || updatedUser.displayName)) {
      try {
        await mongoose.connection.db.collection('realtimecomments').updateMany(
          { 'user.username': oldUser.username },
          { $set: { 'user.avatar': newAvatar || oldUser.avatar, 'user.displayName': updatedUser.displayName || oldUser.displayName } }
        );
        await mongoose.connection.db.collection('realtimecomments').updateMany(
          { 'replies.user.username': oldUser.username },
          { $set: { 'replies.$[elem].user.avatar': newAvatar || oldUser.avatar, 'replies.$[elem].user.displayName': updatedUser.displayName || oldUser.displayName } },
          { arrayFilters: [{ 'elem.user.username': oldUser.username }] }
        );
      } catch (err) {
        console.error("Failed to sync comments avatar on AniList connect:", err);
      }
    }





    // Update user in online server (non-blocking)
    updateUserInOnlineServer({
      username: updatedUser.username,
      displayName: updatedUser.displayName,
      avatar: newAvatar || updatedUser.avatar,
      profileId: updatedUser.profileId
    });

    // 4. Redirect back to frontend
    setSessionCookie(res, generateToken(updatedUser._id, req.env, updatedUser.tokenVersion));
    res.setHeader('Cache-Control', 'no-store');
    res.redirect(302, `${frontendUrl}/settings?success=anilist_connected`);
  } catch (error) {
    console.error("ANILIST CALLBACK ERROR:", error.response?.data || error.message);
    res.redirect(302, `${frontendUrl}/settings?error=anilist_exchange_failed`);
  }
};

// @desc    Disconnect AniList Account
export const disconnectAnilist = async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    user.anilist = undefined;
    await user.save();

    res.json({ success: true, message: 'AniList disconnected successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Sync AniList Library (Import Watching list)
export const syncAnilistLibrary = async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user?.anilist?.accessToken) {
      return res.status(400).json({ success: false, message: 'AniList account not connected' });
    }

    // 1. Fetch ALL lists from AniList
    const response = await axios.post('https://graphql.anilist.co', {
      query: `
        query ($userId: Int) {
          MediaListCollection (userId: $userId, type: ANIME) {
            lists {
              status
              entries {
                status
                progress
                score (format: POINT_10)
                media {
                  id
                  title {
                    english
                    romaji
                    native
                  }
                  coverImage {
                    extraLarge
                    large
                  }
                }
              }
            }
          }
        }
      `,
      variables: {
        userId: parseInt(user.anilist.id)
      }
    }, {
      headers: {
        Authorization: `Bearer ${user.anilist.accessToken}`,
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      }
    });

    if (!response.data?.data?.MediaListCollection) {
      return res.json({ success: true, message: 'No library found on AniList.', count: 0 });
    }

    const lists = response.data.data.MediaListCollection.lists;
    let syncedProgressCount = 0;
    let syncedWatchlistCount = 0;

    // Status Mapping Helper
    const mapStatus = (anilistStatus) => {
      switch (anilistStatus) {
        case 'CURRENT': return 'Watching';
        case 'PLANNING': return 'Planning';
        case 'COMPLETED': return 'Completed';
        case 'DROPPED': return 'Dropped';
        case 'PAUSED': return 'On-Hold';
        case 'REPEATING': return 'Watching';
        default: return 'Planning';
      }
    };

    // 2. Process each entry
    for (const list of lists) {
      for (const entry of list.entries) {
        const { media, progress, score, status: anilistStatus } = entry;
        const animeId = String(media.id);
        const title = media.title.english || media.title.romaji || media.title.native;
        const coverImage = media.coverImage.extraLarge || media.coverImage.large;
        const localStatus = mapStatus(anilistStatus);

        try {
          // A. If CURRENT/REWATCHING, sync to Progress (Continue Watching)
          if (anilistStatus === 'CURRENT' || anilistStatus === 'REPEATING') {
            await Progress.findOneAndUpdate(
              { user: user._id, animeId },
              {
                episode: progress || 1,
                currentTime: 0,
                duration: 0,
                title,
                coverImage,
                updatedAt: Date.now()
              },
              { upsert: true, new: true, setDefaultsOnInsert: true }
            );
            syncedProgressCount++;
          }

          // B. Sync to User Watchlist (Bookmarks)
          const existingIdx = user.watchlist.findIndex(w => w.animeId === animeId);
          const watchlistItem = {
            animeId,
            title,
            coverImage,
            status: localStatus,
            progress: progress || 0,
            score: score || 0,
            addedAt: Date.now()
          };

          if (existingIdx > -1) {
            const existing = user.watchlist[existingIdx];
            existing.status = localStatus;
            existing.progress = progress || 0;
            existing.score = score || 0;
            existing.coverImage = coverImage;
            existing.title = title;
          } else {
            user.watchlist.push(watchlistItem);
          }
          syncedWatchlistCount++;

        } catch (err) {
          console.error(`[Sync] Error processing anime ${animeId}:`, err.message);
        }
      }
    }

    await user.save();

    res.json({
      success: true,
      message: `Sync Complete! Imported ${syncedWatchlistCount} items into your Watchlist and ${syncedProgressCount} into Continue Watching.`,
      watchlistCount: syncedWatchlistCount,
      progressCount: syncedProgressCount
    });

  } catch (error) {
    console.error("SYNC ANILIST ERROR:", error.response?.data || error.message);
    res.status(500).json({
      success: false,
      message: error.response?.data?.errors?.[0]?.message || 'Failed to sync with AniList'
    });
  }
};
