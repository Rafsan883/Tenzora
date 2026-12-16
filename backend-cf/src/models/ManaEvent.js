import mongoose from 'mongoose';

// One document per Mana award. The unique `key` is the idempotency guard:
// the same award (same user + action + day/bucket/comment) can never be
// inserted twice, so retries, double-clicks, two devices, or replayed
// requests can never double-award. Mana itself lives on the user document
// (`users.mana`) in MongoDB — never in localStorage — so it follows the
// account to every device.
const manaEventSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  key: { type: String, required: true, unique: true },
  reason: { type: String, required: true, enum: ['watch', 'comment', 'daily-login'] },
  amount: { type: Number, required: true, min: 1 },
  day: { type: String, required: true }, // Asia/Dhaka calendar day, YYYY-MM-DD
  animeId: String,
  episode: Number,
  bucket: Number,
  commentId: String,
}, { timestamps: true });

manaEventSchema.index({ user: 1, day: 1, reason: 1 });

const ManaEvent = mongoose.models.ManaEvent || mongoose.model('ManaEvent', manaEventSchema);
export default ManaEvent;
