import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';

const userSchema = new mongoose.Schema({
  username: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    lowercase: true,
    minlength: 3,
    maxlength: 32,
    match: /^[a-zA-Z0-9_-]+$/,
  },
  profileId: {
    type: String,
    unique: true,
    sparse: true
  },
  displayName: {
    type: String,
  },
  role: {
    type: String,
    enum: ['user', 'moderator', 'admin'],
    default: 'user'
  },
  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true,
  },
  password: {
    type: String,
    required: true,
    minlength: 6,
  },
  tokenVersion: { type: Number, default: 0 },
  isBot: { type: Boolean, default: false },
  anilistOAuthState: String,
  anilistOAuthExpire: Date,
  // Email verification (new password signups only).
  // IMPORTANT grandfather rule: accounts created before this feature have NO
  // emailVerifiedAt field (undefined) and are treated as verified, so no
  // existing user is ever locked out. Only new registrations explicitly set
  // emailVerifiedAt: null until the emailed link is confirmed.
  emailVerifiedAt: { type: Date },
  emailVerifyTokenHash: String,
  emailVerifyExpire: Date,
  emailVerifySentAt: Date,
  emailVerifySendCount: { type: Number, default: 0 },
  emailVerifyWindowStart: Date,
  pendingEmail: String,
  emailChangeToken: String,
  emailChangeExpire: Date,
  avatar: {
    type: String,
  },
  userFrame: {
    type: mongoose.Schema.Types.Mixed,
    default: null,
  },
  userTitle: {
    type: mongoose.Schema.Types.Mixed,
    default: null,
  },
  resetPasswordToken: String,
  resetPasswordExpire: Date,
  watchlist: [{
    animeId: { type: String, required: true },
    idMal: { type: Number },
    title: { type: String, required: true },
    coverImage: { type: String },
    status: { type: String, enum: ['Watching', 'Completed', 'On-Hold', 'Paused', 'Dropped', 'Planning'], default: 'Planning' },
    progress: { type: Number, default: 0, min: 0 },
    score: { type: Number, default: 0, min: 0, max: 10 },
    addedAt: { type: Date, default: Date.now }
  }],
  continueWatching: [{
    animeId: { type: String, required: true },
    episode: { type: Number, required: true },
    time: { type: Number, required: true },
    totalTime: { type: Number },
    title: { type: String },
    coverImage: { type: String },
    lastUpdated: { type: Date, default: Date.now }
  }],
  lastActive: {
    type: Date,
    default: Date.now
  },
  anilist: {
    id: Number,
    username: String,
    accessToken: String
  },
  banUntil: {
    type: Date,
    default: null
  },
  bannedByRole: {
    type: String,
    default: null
  },
  // MANA_SERVER_V2: server-stored Mana balance (MongoDB, follows the account
  // to every device). Legacy accounts have no field -> read as 0.
  mana: { type: Number, default: 0, min: 0 },
  manaStreakDays: { type: Number, default: 0, min: 0 },
  manaLastLoginDay: { type: String, default: null },
  aiInsultStrikes: {
    type: Number,
    default: 0
  },
  aiBanUntil: {
    type: Date,
    default: null
  }
}, { timestamps: true });

// Hash password before saving
userSchema.pre('save', async function() {
  // Generate profileId if it's missing
  if (!this.profileId) {
    let generatedId;
    let isUnique = false;
    while (!isUnique) {
      generatedId = crypto.randomBytes(4).toString('hex');
      const existing = await mongoose.models.User.findOne({ profileId: generatedId });
      isUnique = !existing;
    }
    this.profileId = generatedId;
  }
  
  if (!this.isModified('password')) {
    return;
  }
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
});

userSchema.set('toJSON', {
  virtuals: true,
  transform(_doc, user) {
    user.id = String(user._id);
    delete user.password;
    delete user.resetPasswordToken;
    delete user.resetPasswordExpire;
    delete user.anilistOAuthState;
    delete user.anilistOAuthExpire;
    delete user.emailVerifyTokenHash;
    delete user.emailVerifyExpire;
    delete user.emailVerifySentAt;
    delete user.emailVerifySendCount;
    delete user.emailVerifyWindowStart;
    delete user.emailChangeToken;
    delete user.emailChangeExpire;
    delete user.tokenVersion;
    if (user.anilist) delete user.anilist.accessToken;
    return user;
  }
});

// Match password method
userSchema.methods.matchPassword = async function(enteredPassword) {
  return await bcrypt.compare(enteredPassword, this.password);
};

const User = mongoose.model('User', userSchema);
export default User;
