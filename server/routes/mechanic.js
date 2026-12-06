import express from 'express';
import { getDb } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const router = express.Router();

router.use(requireAuth, requireRole('mechanic'));

router.get('/profile', async (req, res) => {
  const db = await getDb();
  const profile = db.get(
    `SELECT mp.*, l.lat, l.lng, l.address, l.landmark
     FROM mechanic_profiles mp
     LEFT JOIN locations l ON l.entity_type = 'mechanic' AND l.entity_id = mp.id
     WHERE mp.user_id = ?`,
    [req.user.id]
  );
  if (!profile) return res.status(404).json({ error: 'Mechanic profile not found.' });

  const services = db.all(
    `SELECT s.id AS service_id, s.slug, s.name, s.description, s.base_price AS default_base_price, s.per_km_rate AS default_per_km_rate,
            COALESCE(ms.custom_base_price, s.base_price) AS custom_base_price,
            COALESCE(ms.custom_per_km_rate, s.per_km_rate) AS custom_per_km_rate,
            COALESCE(ms.is_offered, 0) AS is_offered
     FROM services s
     LEFT JOIN mechanic_services ms ON ms.service_id = s.id AND ms.mechanic_id = ?
     WHERE s.is_active = 1
     ORDER BY s.id ASC`,
    [profile.id]
  );

  const earnings = db.get(
    `SELECT
       COUNT(CASE WHEN status = 'completed' THEN 1 END) AS completed_jobs,
       COALESCE(SUM(CASE WHEN status = 'completed' THEN final_price ELSE 0 END), 0) AS total_earnings,
       COUNT(CASE WHEN status IN ('accepted', 'en_route', 'arrived', 'in_progress') THEN 1 END) AS active_jobs
     FROM service_requests
     WHERE mechanic_id = ?`,
    [profile.id]
  );

  res.json({ profile, services, earnings });
});

router.put('/profile', async (req, res) => {
  const db = await getDb();
  const profile = db.get('SELECT * FROM mechanic_profiles WHERE user_id = ?', [req.user.id]);
  if (!profile) return res.status(404).json({ error: 'Mechanic profile not found.' });

  const {
    business_name = profile.business_name,
    partner_type = profile.partner_type,
    bio = profile.bio,
    service_radius_km = profile.service_radius_km,
    is_available = profile.is_available,
    vehicle_unit = profile.vehicle_unit,
    license_number = profile.license_number,
    lat,
    lng,
    address,
    landmark = '',
  } = req.body;

  db.run(
    `UPDATE mechanic_profiles
     SET business_name = ?, partner_type = ?, bio = ?, service_radius_km = ?, is_available = ?, vehicle_unit = ?, license_number = ?
     WHERE id = ?`,
    [
      business_name.trim(),
      partner_type,
      bio.trim(),
      Number(service_radius_km),
      is_available ? 1 : 0,
      vehicle_unit.trim(),
      license_number.trim(),
      profile.id,
    ]
  );

  if (lat !== undefined && lng !== undefined && address) {
    const existingLoc = db.get(
      `SELECT id FROM locations WHERE entity_type = 'mechanic' AND entity_id = ?`,
      [profile.id]
    );
    if (existingLoc) {
      db.run(
        `UPDATE locations SET lat = ?, lng = ?, address = ?, landmark = ?, updated_at = datetime('now') WHERE id = ?`,
        [Number(lat), Number(lng), address.trim(), landmark.trim(), existingLoc.id]
      );
    } else {
      db.run(
        `INSERT INTO locations (entity_type, entity_id, lat, lng, address, landmark) VALUES ('mechanic', ?, ?, ?, ?, ?)`,
        [profile.id, Number(lat), Number(lng), address.trim(), landmark.trim()]
      );
    }
  }

  const updated = db.get(
    `SELECT mp.*, l.lat, l.lng, l.address, l.landmark
     FROM mechanic_profiles mp
     LEFT JOIN locations l ON l.entity_type = 'mechanic' AND l.entity_id = mp.id
     WHERE mp.id = ?`,
    [profile.id]
  );
  res.json({ profile: updated });
});

router.put('/services', async (req, res) => {
  const db = await getDb();
  const profile = db.get('SELECT * FROM mechanic_profiles WHERE user_id = ?', [req.user.id]);
  if (!profile) return res.status(404).json({ error: 'Mechanic profile not found.' });

  const { offerings } = req.body;
  if (!Array.isArray(offerings)) {
    return res.status(400).json({ error: 'offerings array is required.' });
  }

  for (const item of offerings) {
    const existing = db.get(
      'SELECT id FROM mechanic_services WHERE mechanic_id = ? AND service_id = ?',
      [profile.id, item.service_id]
    );
    if (existing) {
      db.run(
        `UPDATE mechanic_services SET custom_base_price = ?, custom_per_km_rate = ?, is_offered = ? WHERE id = ?`,
        [Number(item.custom_base_price), Number(item.custom_per_km_rate), item.is_offered ? 1 : 0, existing.id]
      );
    } else {
      db.run(
        `INSERT INTO mechanic_services (mechanic_id, service_id, custom_base_price, custom_per_km_rate, is_offered)
         VALUES (?, ?, ?, ?, ?)`,
        [profile.id, item.service_id, Number(item.custom_base_price), Number(item.custom_per_km_rate), item.is_offered ? 1 : 0]
      );
    }
  }

  res.json({ updated: true });
});

export default router;
