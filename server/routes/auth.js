import express from 'express';
import bcrypt from 'bcryptjs';
import { getDb } from '../db.js';
import { requireAuth, signToken } from '../middleware/auth.js';

const router = express.Router();

router.get('/demo-accounts', async (_req, res) => {
  res.json({
    accounts: [
      { label: 'Vehicle Owner (Aarav)', email: 'owner@roadpulse.demo', role: 'owner' },
      { label: 'Verified Mechanic & Tow (Rajesh)', email: 'mechanic@roadpulse.demo', role: 'mechanic' },
      { label: 'Verified Mechanic (QuickFix)', email: 'karthik@roadpulse.demo', role: 'mechanic' },
      { label: 'Pending Partner (Suresh)', email: 'pending@roadpulse.demo', role: 'mechanic' },
      { label: 'Platform Admin (Vikram)', email: 'admin@roadpulse.demo', role: 'admin' },
    ],
  });
});

router.post('/register', async (req, res) => {
  try {
    const db = await getDb();
    const {
      name,
      email,
      phone,
      password,
      role = 'owner',
      businessName,
      partnerType = 'mechanic',
      licenseNumber = '',
      address = 'Bengaluru City Center',
      lat = 12.9716,
      lng = 77.5946,
    } = req.body;

    if (!name || !email || !phone || !password) {
      return res.status(400).json({ error: 'Name, email, phone, and password are required.' });
    }
    if (!['owner', 'mechanic'].includes(role)) {
      return res.status(400).json({ error: 'Self-registration is allowed for owner or mechanic roles.' });
    }

    const existing = db.get('SELECT id FROM users WHERE lower(email) = lower(?)', [email.trim()]);
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const passwordHash = bcrypt.hashSync(password, 10);
    const userRes = db.run(
      `INSERT INTO users (name, email, phone, password_hash, role) VALUES (?, ?, ?, ?, ?)`,
      [name.trim(), email.trim().toLowerCase(), phone.trim(), passwordHash, role]
    );
    const userId = userRes.lastInsertRowid;

    if (role === 'mechanic') {
      const pRes = db.run(
        `INSERT INTO mechanic_profiles (user_id, business_name, partner_type, verification_status, license_number)
         VALUES (?, ?, ?, 'pending', ?)`,
        [userId, (businessName || `${name}'s Roadside Unit`).trim(), partnerType, licenseNumber.trim()]
      );
      const mechId = pRes.lastInsertRowid;
      db.run(
        `INSERT INTO locations (entity_type, entity_id, lat, lng, address) VALUES ('mechanic', ?, ?, ?, ?)`,
        [mechId, Number(lat) || 12.9716, Number(lng) || 77.5946, address]
      );
      const services = db.all('SELECT * FROM services WHERE is_active = 1');
      for (const s of services) {
        const offered =
          partnerType === 'both' ||
          (partnerType === 'towing' && s.slug === 'towing') ||
          (partnerType === 'mechanic' && s.slug !== 'towing');
        db.run(
          `INSERT INTO mechanic_services (mechanic_id, service_id, custom_base_price, custom_per_km_rate, is_offered)
           VALUES (?, ?, ?, ?, ?)`,
          [mechId, s.id, s.base_price, s.per_km_rate, offered ? 1 : 0]
        );
      }
    }

    const user = db.get('SELECT id, name, email, phone, role, is_active, created_at FROM users WHERE id = ?', [userId]);
    const token = signToken(user);
    return res.status(201).json({ token, user });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/login', async (req, res) => {
  try {
    const db = await getDb();
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }
    const userRow = db.get('SELECT * FROM users WHERE lower(email) = lower(?)', [email.trim()]);
    if (!userRow || !bcrypt.compareSync(password, userRow.password_hash)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }
    if (!userRow.is_active) {
      return res.status(403).json({ error: 'This account has been deactivated by an administrator.' });
    }
    const user = {
      id: userRow.id,
      name: userRow.name,
      email: userRow.email,
      phone: userRow.phone,
      role: userRow.role,
      is_active: userRow.is_active,
      created_at: userRow.created_at,
    };
    const token = signToken(user);
    return res.json({ token, user });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.get('/me', requireAuth, async (req, res) => {
  const db = await getDb();
  let user = db.get(
    'SELECT id, name, email, phone, role, is_active, created_at FROM users WHERE id = ?',
    [req.user.id]
  );
  // If a newly registered user hits a cold serverless container, re-hydrate from verified JWT
  if (!user && req.user.email) {
    const placeholderHash = bcrypt.hashSync(String(req.user.id), 6);
    db.run(
      `INSERT OR IGNORE INTO users (id, name, email, phone, password_hash, role) VALUES (?, ?, ?, ?, ?, ?)`,
      [req.user.id, req.user.name || 'User', req.user.email, '+91 90000 00000', placeholderHash, req.user.role || 'owner']
    );
    user = db.get(
      'SELECT id, name, email, phone, role, is_active, created_at FROM users WHERE id = ?',
      [req.user.id]
    );
  }
  if (!user) return res.status(404).json({ error: 'User not found.' });
  let mechanicProfile = null;
  if (user.role === 'mechanic') {
    mechanicProfile = db.get('SELECT * FROM mechanic_profiles WHERE user_id = ?', [user.id]);
  }
  return res.json({ user, mechanicProfile });
});

export default router;
