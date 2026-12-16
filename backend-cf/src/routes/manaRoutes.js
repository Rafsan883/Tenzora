import express from 'express';
import { protect } from '../middleware/authMiddleware.js';
import { claimDailyMana, getManaSummary } from '../services/manaService.js';

const router = express.Router();
router.use(protect);

// GET /mana/me — the signed-in account's server-stored Mana, rank, streak,
// today's earnings and the rules. Same answer on every device.
router.get('/me', async (req, res) => {
  try {
    res.json({ success: true, mana: await getManaSummary(req.user._id) });
  } catch (err) {
    console.error('MANA ME ERROR:', err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// POST /mana/claim-daily — idempotent daily-login award (once per Dhaka day
// per account). Frontend calls this once after login/app load; extra calls
// and other devices the same day return alreadyClaimed with awarded 0.
router.post('/claim-daily', async (req, res) => {
  try {
    res.json({ success: true, mana: await claimDailyMana(req.user._id) });
  } catch (err) {
    console.error('MANA CLAIM ERROR:', err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

export default router;
