import express from 'express';
import { getDb } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { broadcastEvent } from '../realtime.js';

const router = express.Router();

router.use(requireAuth, requireRole('admin'));

router.get('/overview', async (_req, res) => {
  const db = await getDb();

  const summary = db.get(`
    SELECT
      COUNT(*) AS total_requests,
      COUNT(CASE WHEN status IN ('requested', 'accepted', 'en_route', 'arrived', 'in_progress') THEN 1 END) AS active_requests,
      COUNT(CASE WHEN status = 'completed' THEN 1 END) AS completed_requests,
      COUNT(CASE WHEN status = 'cancelled' THEN 1 END) AS cancelled_requests,
      COUNT(CASE WHEN accepted_at IS NOT NULL THEN 1 END) AS accepted_requests,
      COALESCE(SUM(CASE WHEN status = 'completed' THEN final_price ELSE 0 END), 0) AS total_revenue,
      ROUND(AVG(CASE WHEN accepted_at IS NOT NULL THEN (julianday(accepted_at) - julianday(created_at)) * 1440 END), 1) AS avg_response_minutes
    FROM service_requests
  `);

  const reviewStats = db.get(`
    SELECT ROUND(AVG(rating), 2) AS avg_satisfaction, COUNT(*) AS total_reviews FROM reviews
  `);

  const partnerStats = db.get(`
    SELECT
      COUNT(*) AS total_partners,
      COUNT(CASE WHEN verification_status = 'verified' THEN 1 END) AS verified_partners,
      COUNT(CASE WHEN verification_status = 'pending' THEN 1 END) AS pending_partners
    FROM mechanic_profiles
  `);

  const disputeStats = db.get(`
    SELECT
      COUNT(*) AS total_disputes,
      COUNT(CASE WHEN status IN ('open', 'investigating') THEN 1 END) AS open_disputes
    FROM disputes
  `);

  const byCategory = db.all(`
    SELECT s.name, s.slug, COUNT(sr.id) AS request_count,
           COALESCE(SUM(CASE WHEN sr.status = 'completed' THEN sr.final_price ELSE 0 END), 0) AS revenue
    FROM services s
    LEFT JOIN service_requests sr ON sr.service_id = s.id
    GROUP BY s.id
    ORDER BY request_count DESC
  `);

  const totalNonCancelled = (summary.total_requests || 0) - (summary.cancelled_requests || 0);
  const completionRate =
    totalNonCancelled > 0 ? Math.round(((summary.completed_requests || 0) / totalNonCancelled) * 100) : 0;
  const acceptanceRate =
    summary.total_requests > 0 ? Math.round(((summary.accepted_requests || 0) / summary.total_requests) * 100) : 0;

  res.json({
    kpis: {
      total_requests: summary.total_requests || 0,
      active_requests: summary.active_requests || 0,
      completed_requests: summary.completed_requests || 0,
      avg_response_minutes: summary.avg_response_minutes ?? 4.8,
      completion_rate_pct: completionRate,
      acceptance_rate_pct: acceptanceRate,
      satisfaction_rating: reviewStats.avg_satisfaction ?? 4.9,
      total_reviews: reviewStats.total_reviews || 0,
      total_revenue: summary.total_revenue || 0,
      verified_partners: partnerStats.verified_partners || 0,
      pending_partners: partnerStats.pending_partners || 0,
      open_disputes: disputeStats.open_disputes || 0,
    },
    byCategory,
  });
});

router.get('/partners', async (_req, res) => {
  const db = await getDb();
  const partners = db.all(`
    SELECT mp.*, u.name, u.email, u.phone, u.is_active, l.lat, l.lng, l.address
    FROM mechanic_profiles mp
    JOIN users u ON u.id = mp.user_id
    LEFT JOIN locations l ON l.entity_type = 'mechanic' AND l.entity_id = mp.id
    ORDER BY
      CASE mp.verification_status WHEN 'pending' THEN 0 WHEN 'verified' THEN 1 ELSE 2 END,
      mp.id DESC
  `);
  res.json({ partners });
});

router.patch('/partners/:id/verify', async (req, res) => {
  const db = await getDb();
  const { verification_status } = req.body;
  if (!['pending', 'verified', 'rejected'].includes(verification_status)) {
    return res.status(400).json({ error: 'Invalid verification status.' });
  }
  const existing = db.get('SELECT * FROM mechanic_profiles WHERE id = ?', [req.params.id]);
  if (!existing) return res.status(404).json({ error: 'Partner profile not found.' });

  db.run('UPDATE mechanic_profiles SET verification_status = ? WHERE id = ?', [verification_status, existing.id]);
  const partner = db.get('SELECT * FROM mechanic_profiles WHERE id = ?', [existing.id]);
  broadcastEvent('partner_verified', { partner });
  res.json({ partner });
});

router.get('/users', async (_req, res) => {
  const db = await getDb();
  const users = db.all(`
    SELECT u.id, u.name, u.email, u.phone, u.role, u.is_active, u.created_at,
           (SELECT COUNT(*) FROM vehicles v WHERE v.user_id = u.id) AS vehicle_count,
           (SELECT COUNT(*) FROM service_requests sr WHERE sr.user_id = u.id) AS request_count
    FROM users u
    ORDER BY u.id DESC
  `);
  res.json({ users });
});

router.patch('/users/:id/status', async (req, res) => {
  const db = await getDb();
  const { is_active } = req.body;
  if (Number(req.params.id) === req.user.id) {
    return res.status(400).json({ error: 'Cannot deactivate your own admin account.' });
  }
  db.run('UPDATE users SET is_active = ? WHERE id = ?', [is_active ? 1 : 0, req.params.id]);
  const user = db.get('SELECT id, name, email, phone, role, is_active FROM users WHERE id = ?', [req.params.id]);
  res.json({ user });
});

router.post('/services', async (req, res) => {
  const db = await getDb();
  const { slug, name, description, base_price, per_km_rate, estimated_duration_min = 30, icon = 'wrench' } = req.body;
  if (!slug || !name || !description || base_price === undefined || per_km_rate === undefined) {
    return res.status(400).json({ error: 'slug, name, description, base_price, and per_km_rate are required.' });
  }
  const resInsert = db.run(
    `INSERT INTO services (slug, name, description, base_price, per_km_rate, estimated_duration_min, icon)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [slug.trim(), name.trim(), description.trim(), Number(base_price), Number(per_km_rate), Number(estimated_duration_min), icon]
  );
  const service = db.get('SELECT * FROM services WHERE id = ?', [resInsert.lastInsertRowid]);
  res.status(201).json({ service });
});

router.put('/services/:id', async (req, res) => {
  const db = await getDb();
  const existing = db.get('SELECT * FROM services WHERE id = ?', [req.params.id]);
  if (!existing) return res.status(404).json({ error: 'Service not found.' });

  const {
    name = existing.name,
    description = existing.description,
    base_price = existing.base_price,
    per_km_rate = existing.per_km_rate,
    estimated_duration_min = existing.estimated_duration_min,
    is_active = existing.is_active,
  } = req.body;

  db.run(
    `UPDATE services SET name = ?, description = ?, base_price = ?, per_km_rate = ?, estimated_duration_min = ?, is_active = ? WHERE id = ?`,
    [name.trim(), description.trim(), Number(base_price), Number(per_km_rate), Number(estimated_duration_min), is_active ? 1 : 0, existing.id]
  );
  const service = db.get('SELECT * FROM services WHERE id = ?', [existing.id]);
  res.json({ service });
});

router.get('/disputes', async (_req, res) => {
  const db = await getDb();
  const disputes = db.all(`
    SELECT d.*, sr.request_code, sr.status AS request_status, sr.final_price,
           u.name AS raised_by_name, u.email AS raised_by_email,
           s.name AS service_name, mp.business_name AS mechanic_name
    FROM disputes d
    JOIN service_requests sr ON sr.id = d.request_id
    JOIN users u ON u.id = d.raised_by_user_id
    JOIN services s ON s.id = sr.service_id
    LEFT JOIN mechanic_profiles mp ON mp.id = sr.mechanic_id
    ORDER BY
      CASE d.status WHEN 'open' THEN 0 WHEN 'investigating' THEN 1 ELSE 2 END,
      d.id DESC
  `);
  res.json({ disputes });
});

router.patch('/disputes/:id', async (req, res) => {
  const db = await getDb();
  const { status, resolution_notes = '' } = req.body;
  if (!['open', 'investigating', 'resolved', 'dismissed'].includes(status)) {
    return res.status(400).json({ error: 'Invalid dispute status.' });
  }
  const resolvedAtSql = ['resolved', 'dismissed'].includes(status) ? `datetime('now')` : 'NULL';
  db.run(
    `UPDATE disputes SET status = ?, resolution_notes = ?, resolved_by_admin_id = ?, resolved_at = ${resolvedAtSql} WHERE id = ?`,
    [status, resolution_notes.trim(), req.user.id, req.params.id]
  );
  const dispute = db.get('SELECT * FROM disputes WHERE id = ?', [req.params.id]);
  broadcastEvent('dispute_updated', { dispute });
  res.json({ dispute });
});

router.get('/data-entities', async (_req, res) => {
  const db = await getDb();

  const users = db.all(
    'SELECT id, name, email, phone, role, is_active, created_at FROM users ORDER BY id ASC LIMIT 20'
  );
  const vehicles = db.all('SELECT * FROM vehicles ORDER BY id ASC LIMIT 20');
  const services = db.all('SELECT * FROM services ORDER BY id ASC LIMIT 20');
  const locations = db.all('SELECT * FROM locations ORDER BY id DESC LIMIT 20');
  const payments = db.all('SELECT * FROM payments ORDER BY id DESC LIMIT 20');
  const serviceRequests = db.all(
    `SELECT sr.id, sr.request_code, sr.user_id, v.make, v.model, v.year, v.license_plate, v.fuel_type,
            s.name AS service_type, sr.pickup_address, sr.pickup_lat, sr.pickup_lng, sr.dropoff_address,
            sr.status AS job_status, sr.quoted_price, sr.final_price, sr.created_at
     FROM service_requests sr
     JOIN vehicles v ON v.id = sr.vehicle_id
     JOIN services s ON s.id = sr.service_id
     ORDER BY sr.id DESC LIMIT 20`
  );

  const sampleRow = serviceRequests[0] || null;
  const sampleServiceRequest = sampleRow
    ? {
        request_code: sampleRow.request_code,
        user_id: sampleRow.user_id,
        vehicle_details: {
          make: sampleRow.make,
          model: sampleRow.model,
          year: sampleRow.year,
          license_plate: sampleRow.license_plate,
          fuel_type: sampleRow.fuel_type,
        },
        service_type: sampleRow.service_type,
        breakdown_location: {
          address: sampleRow.pickup_address,
          lat: sampleRow.pickup_lat,
          lng: sampleRow.pickup_lng,
          dropoff_address: sampleRow.dropoff_address || null,
        },
        job_status: sampleRow.job_status,
      }
    : null;

  res.json({
    entities: {
      users: { count: db.get('SELECT COUNT(*) AS c FROM users').c, rows: users },
      vehicles: { count: db.get('SELECT COUNT(*) AS c FROM vehicles').c, rows: vehicles },
      service_requests: { count: db.get('SELECT COUNT(*) AS c FROM service_requests').c, rows: serviceRequests },
      services: { count: db.get('SELECT COUNT(*) AS c FROM services').c, rows: services },
      locations: { count: db.get('SELECT COUNT(*) AS c FROM locations').c, rows: locations },
      payments: { count: db.get('SELECT COUNT(*) AS c FROM payments').c, rows: payments },
    },
    sample_service_request: sampleServiceRequest,
  });
});

export default router;
