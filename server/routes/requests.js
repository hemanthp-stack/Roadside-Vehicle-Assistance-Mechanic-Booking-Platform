import express from 'express';
import { getDb } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { broadcastEvent } from '../realtime.js';
import { calculatePriceQuote, estimateEtaMinutes, haversineDistanceKm } from '../utils/geo.js';
import { hydrateRequestRow, startLiveDispatchRunner, stopLiveDispatchRunner } from '../liveDispatch.js';

const router = express.Router();

const ALLOWED_TRANSITIONS = {
  requested: ['accepted', 'cancelled'],
  accepted: ['en_route', 'cancelled'],
  en_route: ['arrived', 'cancelled'],
  arrived: ['in_progress', 'completed', 'cancelled'],
  in_progress: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
};

function hydrateRequest(db, row) {
  return hydrateRequestRow(db, row);
}

const REQUEST_SELECT = `
  SELECT
    sr.*,
    u.name AS owner_name,
    u.phone AS owner_phone,
    u.email AS owner_email,
    v.make AS vehicle_make,
    v.model AS vehicle_model,
    v.year AS vehicle_year,
    v.license_plate AS vehicle_plate,
    v.fuel_type AS vehicle_fuel,
    v.color AS vehicle_color,
    s.name AS service_name,
    s.slug AS service_slug,
    s.base_price AS service_base_price,
    s.per_km_rate AS service_per_km_rate,
    mp.business_name AS mechanic_business_name,
    mp.vehicle_unit AS mechanic_vehicle_unit,
    mp.rating_avg AS mechanic_rating,
    mp.partner_type AS mechanic_partner_type,
    mu.phone AS mechanic_phone,
    mu.name AS mechanic_contact_name
  FROM service_requests sr
  JOIN users u ON u.id = sr.user_id
  JOIN vehicles v ON v.id = sr.vehicle_id
  JOIN services s ON s.id = sr.service_id
  LEFT JOIN mechanic_profiles mp ON mp.id = sr.mechanic_id
  LEFT JOIN users mu ON mu.id = mp.user_id
`;

router.get('/', requireAuth, async (req, res) => {
  const db = await getDb();
  let rows = [];

  if (req.user.role === 'owner') {
    rows = db.all(`${REQUEST_SELECT} WHERE sr.user_id = ? ORDER BY sr.id DESC`, [req.user.id]);
  } else if (req.user.role === 'mechanic') {
    const profile = db.get('SELECT * FROM mechanic_profiles WHERE user_id = ?', [req.user.id]);
    if (!profile) return res.json({ requests: [] });

    rows = db.all(
      `${REQUEST_SELECT}
       WHERE sr.mechanic_id = ?
          OR (sr.status = 'requested' AND sr.mechanic_id IS NULL)
       ORDER BY sr.id DESC`,
      [profile.id]
    );
  } else {
    rows = db.all(`${REQUEST_SELECT} ORDER BY sr.id DESC`);
  }

  const requests = rows.map((r) => hydrateRequest(db, r));
  return res.json({ requests });
});

router.get('/:id', requireAuth, async (req, res) => {
  const db = await getDb();
  const row = db.get(`${REQUEST_SELECT} WHERE sr.id = ?`, [req.params.id]);
  if (!row) return res.status(404).json({ error: 'Service request not found.' });

  if (req.user.role === 'owner' && row.user_id !== req.user.id) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  if (req.user.role === 'mechanic') {
    const profile = db.get('SELECT id FROM mechanic_profiles WHERE user_id = ?', [req.user.id]);
    if (!profile || (row.mechanic_id && row.mechanic_id !== profile.id)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
  }

  return res.json({ request: hydrateRequest(db, row) });
});

router.post('/', requireAuth, requireRole('owner', 'admin'), async (req, res) => {
  const db = await getDb();
  const {
    vehicle_id,
    service_id,
    mechanic_id = null,
    pickup_lat,
    pickup_lng,
    pickup_address,
    dropoff_address = '',
    issue_notes = '',
  } = req.body;

  if (!vehicle_id || !service_id || pickup_lat === undefined || pickup_lng === undefined || !pickup_address) {
    return res.status(400).json({ error: 'Vehicle, service type, and breakdown location are required.' });
  }

  const vehicle = db.get('SELECT * FROM vehicles WHERE id = ? AND user_id = ?', [vehicle_id, req.user.id]);
  if (!vehicle) return res.status(404).json({ error: 'Selected vehicle not found for this user.' });

  const service = db.get('SELECT * FROM services WHERE id = ? AND is_active = 1', [service_id]);
  if (!service) return res.status(404).json({ error: 'Selected service category is unavailable.' });

  let distanceKm = 3.2;
  let etaMinutes = 14;
  let mechLat = null;
  let mechLng = null;
  let basePrice = service.base_price;
  let perKmRate = service.per_km_rate;

  if (mechanic_id) {
    const mech = db.get(
      `SELECT mp.*, l.lat, l.lng, ms.custom_base_price, ms.custom_per_km_rate
       FROM mechanic_profiles mp
       LEFT JOIN locations l ON l.entity_type = 'mechanic' AND l.entity_id = mp.id
       LEFT JOIN mechanic_services ms ON ms.mechanic_id = mp.id AND ms.service_id = ?
       WHERE mp.id = ? AND mp.verification_status = 'verified'`,
      [service.id, mechanic_id]
    );
    if (!mech) return res.status(404).json({ error: 'Selected mechanic is unavailable or unverified.' });

    mechLat = mech.lat ?? Number(pickup_lat) + 0.02;
    mechLng = mech.lng ?? Number(pickup_lng) + 0.02;
    distanceKm = haversineDistanceKm(Number(pickup_lat), Number(pickup_lng), mechLat, mechLng);
    etaMinutes = estimateEtaMinutes(distanceKm);
    basePrice = mech.custom_base_price ?? service.base_price;
    perKmRate = mech.custom_per_km_rate ?? service.per_km_rate;
  }

  const quote = calculatePriceQuote({ basePrice, perKmRate, distanceKm });
  const requestCode = `RP-${Math.floor(1050 + Math.random() * 8900)}`;

  const insertRes = db.run(
    `INSERT INTO service_requests
     (request_code, user_id, vehicle_id, service_id, mechanic_id, pickup_lat, pickup_lng, pickup_address, dropoff_address, issue_notes, status, distance_km, eta_minutes, quoted_price, final_price, mechanic_lat, mechanic_lng)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'requested', ?, ?, ?, ?, ?, ?)`,
    [
      requestCode,
      req.user.id,
      vehicle.id,
      service.id,
      mechanic_id || null,
      Number(pickup_lat),
      Number(pickup_lng),
      pickup_address.trim(),
      dropoff_address.trim(),
      issue_notes.trim(),
      distanceKm,
      etaMinutes,
      quote.total,
      quote.total,
      mechLat,
      mechLng,
    ]
  );

  const reqId = insertRes.lastInsertRowid;

  db.run(
    `INSERT INTO locations (entity_type, entity_id, lat, lng, address) VALUES ('request', ?, ?, ?, ?)`,
    [reqId, Number(pickup_lat), Number(pickup_lng), pickup_address.trim()]
  );

  db.run(
    `INSERT INTO request_events (request_id, status, note, actor_role) VALUES (?, 'requested', ?, 'owner')`,
    [
      reqId,
      mechanic_id
        ? `Emergency ${service.name} requested with preferred partner`
        : `Emergency ${service.name} broadcast to nearby verified mechanics`,
    ]
  );

  db.run(
    `INSERT INTO payments (request_id, amount, currency, payment_mode, status, invoice_number)
     VALUES (?, ?, 'INR', 'cash_on_site', 'pending_on_site', ?)`,
    [reqId, quote.total, `INV-${requestCode}`]
  );

  const created = hydrateRequest(db, db.get(`${REQUEST_SELECT} WHERE sr.id = ?`, [reqId]));
  broadcastEvent('request_created', { request: created });
  return res.status(201).json({ request: created, quote });
});

router.post('/:id/accept', requireAuth, requireRole('mechanic'), async (req, res) => {
  const db = await getDb();
  const profile = db.get(
    `SELECT mp.*, l.lat, l.lng
     FROM mechanic_profiles mp
     LEFT JOIN locations l ON l.entity_type = 'mechanic' AND l.entity_id = mp.id
     WHERE mp.user_id = ?`,
    [req.user.id]
  );
  if (!profile) return res.status(404).json({ error: 'Mechanic profile not found.' });
  if (profile.verification_status !== 'verified') {
    return res.status(403).json({ error: 'Your partner account must be verified by an admin before accepting jobs.' });
  }

  const row = db.get('SELECT * FROM service_requests WHERE id = ?', [req.params.id]);
  if (!row) return res.status(404).json({ error: 'Service request not found.' });
  if (row.status !== 'requested') {
    return res.status(409).json({ error: `Request is already ${row.status}.` });
  }
  if (row.mechanic_id && row.mechanic_id !== profile.id) {
    return res.status(409).json({ error: 'This request is currently assigned to another mechanic.' });
  }

  const mLat = profile.lat ?? row.pickup_lat + 0.015;
  const mLng = profile.lng ?? row.pickup_lng + 0.015;
  const distanceKm = haversineDistanceKm(row.pickup_lat, row.pickup_lng, mLat, mLng);
  const etaMinutes = estimateEtaMinutes(distanceKm);

  db.run(
    `UPDATE service_requests
     SET mechanic_id = ?, status = 'accepted', mechanic_lat = ?, mechanic_lng = ?, distance_km = ?, eta_minutes = ?, accepted_at = datetime('now')
     WHERE id = ?`,
    [profile.id, mLat, mLng, distanceKm, etaMinutes, row.id]
  );

  db.run(
    `INSERT INTO request_events (request_id, status, note, actor_role) VALUES (?, 'accepted', ?, 'mechanic')`,
    [row.id, `${profile.business_name} accepted the job (ETA ~${etaMinutes} mins)`]
  );

  const updated = hydrateRequest(db, db.get(`${REQUEST_SELECT} WHERE sr.id = ?`, [row.id]));
  broadcastEvent('request_updated', { request: updated });
  if (req.body?.autoStartRoute && !process.env.VERCEL) {
    startLiveDispatchRunner(row.id, { autoComplete: Boolean(req.body?.autoComplete) });
  }
  return res.json({
    request: updated,
    mode: process.env.VERCEL ? 'client-driven' : 'sse',
  });
});

router.post('/:id/decline', requireAuth, requireRole('mechanic'), async (req, res) => {
  const db = await getDb();
  const profile = db.get('SELECT * FROM mechanic_profiles WHERE user_id = ?', [req.user.id]);
  const row = db.get('SELECT * FROM service_requests WHERE id = ?', [req.params.id]);
  if (!row || !profile) return res.status(404).json({ error: 'Request or mechanic not found.' });
  if (row.status !== 'requested' || row.mechanic_id !== profile.id) {
    return res.status(400).json({ error: 'Only pending assigned requests can be declined.' });
  }

  db.run('UPDATE service_requests SET mechanic_id = NULL WHERE id = ?', [row.id]);
  db.run(
    `INSERT INTO request_events (request_id, status, note, actor_role) VALUES (?, 'requested', ?, 'mechanic')`,
    [row.id, `${profile.business_name} could not attend; request opened to nearby partners`]
  );
  const updated = hydrateRequest(db, db.get(`${REQUEST_SELECT} WHERE sr.id = ?`, [row.id]));
  broadcastEvent('request_updated', { request: updated });
  return res.json({ request: updated });
});

router.patch('/:id/status', requireAuth, async (req, res) => {
  const db = await getDb();
  const { status, note = '', final_price } = req.body;
  const row = db.get('SELECT * FROM service_requests WHERE id = ?', [req.params.id]);
  if (!row) return res.status(404).json({ error: 'Service request not found.' });

  const allowed = ALLOWED_TRANSITIONS[row.status] || [];
  if (!allowed.includes(status)) {
    return res.status(400).json({ error: `Cannot transition from '${row.status}' to '${status}'.` });
  }

  if (status === 'cancelled') {
    if (req.user.role === 'owner' && row.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Forbidden' });
    }
  } else {
    if (req.user.role !== 'mechanic' && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Only the assigned mechanic or admin can advance job status.' });
    }
    if (req.user.role === 'mechanic') {
      const profile = db.get('SELECT id FROM mechanic_profiles WHERE user_id = ?', [req.user.id]);
      if (!profile || row.mechanic_id !== profile.id) {
        return res.status(403).json({ error: 'You are not assigned to this request.' });
      }
    }
  }

  let extraSql = '';
  const params = [status];

  if (status === 'arrived') {
    extraSql += `, arrived_at = datetime('now'), mechanic_lat = pickup_lat, mechanic_lng = pickup_lng, eta_minutes = 0, distance_km = 0`;
  }
  if (status === 'completed') {
    const resolvedPrice = final_price ? Number(final_price) : row.final_price || row.quoted_price;
    extraSql += `, completed_at = datetime('now'), final_price = ?`;
    params.push(resolvedPrice);
  }

  params.push(row.id);
  db.run(`UPDATE service_requests SET status = ? ${extraSql} WHERE id = ?`, params);

  if (status === 'completed') {
    if (row.mechanic_id) {
      db.run('UPDATE mechanic_profiles SET total_jobs = total_jobs + 1 WHERE id = ?', [row.mechanic_id]);
    }
    const resolvedPrice = final_price ? Number(final_price) : row.final_price || row.quoted_price;
    db.run(
      `UPDATE payments SET status = 'settled_offline', amount = ? WHERE request_id = ?`,
      [resolvedPrice, row.id]
    );
  }

  const defaultNotes = {
    en_route: 'Mechanic has departed and is en route to your location',
    arrived: 'Mechanic has arrived at the breakdown location',
    in_progress: 'On-site inspection and repair work is in progress',
    completed: 'Service completed and settled offline (Phase 1 pay-on-site)',
    cancelled: 'Service request cancelled',
  };

  db.run(
    `INSERT INTO request_events (request_id, status, note, actor_role) VALUES (?, ?, ?, ?)`,
    [row.id, status, note.trim() || defaultNotes[status] || `Status changed to ${status}`, req.user.role]
  );

  const updated = hydrateRequest(db, db.get(`${REQUEST_SELECT} WHERE sr.id = ?`, [row.id]));
  broadcastEvent('request_updated', { request: updated });

  if (['completed', 'cancelled', 'arrived', 'in_progress'].includes(status)) {
    stopLiveDispatchRunner(row.id);
  } else if (status === 'en_route' && req.body?.autoMove !== false && !process.env.VERCEL) {
    startLiveDispatchRunner(row.id, { autoComplete: false });
  }
  return res.json({ request: updated });
});

router.post('/:id/auto-dispatch', requireAuth, async (req, res) => {
  const db = await getDb();
  const row = db.get('SELECT * FROM service_requests WHERE id = ?', [req.params.id]);
  if (!row) return res.status(404).json({ error: 'Service request not found.' });

  if (req.user.role === 'owner' && row.user_id !== req.user.id) {
    return res.status(403).json({ error: 'Forbidden' });
  }

  if (['completed', 'cancelled'].includes(row.status)) {
    return res.status(400).json({ error: 'Request is already finished.' });
  }

  if (row.status === 'requested') {
    const mech = row.mechanic_id
      ? db.get(
          `SELECT mp.*, l.lat, l.lng FROM mechanic_profiles mp LEFT JOIN locations l ON l.entity_type = 'mechanic' AND l.entity_id = mp.id WHERE mp.id = ?`,
          [row.mechanic_id]
        )
      : db.get(
          `SELECT mp.*, l.lat, l.lng FROM mechanic_profiles mp LEFT JOIN locations l ON l.entity_type = 'mechanic' AND l.entity_id = mp.id WHERE mp.verification_status = 'verified' ORDER BY mp.id ASC LIMIT 1`
        );

    if (!mech) return res.status(404).json({ error: 'No verified partner available for dispatch.' });

    const mLat = mech.lat ?? row.pickup_lat + 0.015;
    const mLng = mech.lng ?? row.pickup_lng + 0.015;
    const distanceKm = haversineDistanceKm(row.pickup_lat, row.pickup_lng, mLat, mLng);
    const etaMinutes = estimateEtaMinutes(distanceKm);

    db.run(
      `UPDATE service_requests
       SET mechanic_id = ?, status = 'accepted', mechanic_lat = ?, mechanic_lng = ?, distance_km = ?, eta_minutes = ?, accepted_at = datetime('now')
       WHERE id = ?`,
      [mech.id, mLat, mLng, distanceKm, etaMinutes, row.id]
    );
    db.run(
      `INSERT INTO request_events (request_id, status, note, actor_role) VALUES (?, 'accepted', ?, 'mechanic')`,
      [row.id, `${mech.business_name} accepted the dispatch (ETA ~${etaMinutes} mins)`]
    );
  }

  const updated = hydrateRequest(db, db.get(`${REQUEST_SELECT} WHERE sr.id = ?`, [row.id]));
  broadcastEvent('request_updated', { request: updated });
  if (process.env.VERCEL) {
    return res.json({ request: updated, started: true, mode: 'client-driven' });
  }
  startLiveDispatchRunner(row.id, { autoComplete: req.body?.autoComplete !== false });
  return res.json({ request: updated, started: true, mode: 'sse' });
});

router.patch('/:id/location', requireAuth, requireRole('mechanic', 'admin'), async (req, res) => {
  const db = await getDb();
  const { lat, lng } = req.body;
  if (lat === undefined || lng === undefined) {
    return res.status(400).json({ error: 'lat and lng are required.' });
  }
  const row = db.get('SELECT * FROM service_requests WHERE id = ?', [req.params.id]);
  if (!row) return res.status(404).json({ error: 'Request not found.' });

  const distanceKm = haversineDistanceKm(row.pickup_lat, row.pickup_lng, Number(lat), Number(lng));
  const etaMinutes = distanceKm <= 0.15 ? 1 : estimateEtaMinutes(distanceKm);

  db.run(
    `UPDATE service_requests SET mechanic_lat = ?, mechanic_lng = ?, distance_km = ?, eta_minutes = ? WHERE id = ?`,
    [Number(lat), Number(lng), distanceKm, etaMinutes, row.id]
  );

  if (row.mechanic_id) {
    db.run(
      `UPDATE locations SET lat = ?, lng = ?, updated_at = datetime('now') WHERE entity_type = 'mechanic' AND entity_id = ?`,
      [Number(lat), Number(lng), row.mechanic_id]
    );
  }

  const updated = hydrateRequest(db, db.get(`${REQUEST_SELECT} WHERE sr.id = ?`, [row.id]));
  broadcastEvent('location_updated', { request: updated });
  return res.json({ request: updated });
});

router.post('/:id/simulate-step', requireAuth, async (req, res) => {
  const db = await getDb();
  const row = db.get('SELECT * FROM service_requests WHERE id = ?', [req.params.id]);
  if (!row) return res.status(404).json({ error: 'Request not found.' });

  const advanceAll = Boolean(req.body?.advanceAll);

  if (advanceAll && row.status === 'arrived') {
    db.run(`UPDATE service_requests SET status = 'in_progress' WHERE id = ?`, [row.id]);
    db.run(
      `INSERT INTO request_events (request_id, status, note, actor_role) VALUES (?, 'in_progress', 'On-site inspection and roadside repair in progress', 'mechanic')`,
      [row.id]
    );
    const updated = hydrateRequest(db, db.get(`${REQUEST_SELECT} WHERE sr.id = ?`, [row.id]));
    broadcastEvent('request_updated', { request: updated });
    return res.json({ request: updated });
  }

  if (advanceAll && row.status === 'in_progress') {
    const finalPrice = row.final_price || row.quoted_price;
    db.run(
      `UPDATE service_requests SET status = 'completed', completed_at = datetime('now'), final_price = ? WHERE id = ?`,
      [finalPrice, row.id]
    );
    if (row.mechanic_id) {
      db.run(`UPDATE mechanic_profiles SET total_jobs = total_jobs + 1 WHERE id = ?`, [row.mechanic_id]);
    }
    db.run(`UPDATE payments SET status = 'settled_offline', amount = ? WHERE request_id = ?`, [finalPrice, row.id]);
    db.run(
      `INSERT INTO request_events (request_id, status, note, actor_role) VALUES (?, 'completed', 'Service completed and settled on-site (Phase 1)', 'mechanic')`,
      [row.id]
    );
    const updated = hydrateRequest(db, db.get(`${REQUEST_SELECT} WHERE sr.id = ?`, [row.id]));
    broadcastEvent('request_updated', { request: updated });
    return res.json({ request: updated });
  }

  if (!['accepted', 'en_route'].includes(row.status)) {
    return res.status(400).json({ error: 'Simulation step only applies while mechanic is accepted or en route.' });
  }

  const curLat = row.mechanic_lat ?? row.pickup_lat + 0.018;
  const curLng = row.mechanic_lng ?? row.pickup_lng + 0.018;
  const nextLat = curLat + (row.pickup_lat - curLat) * 0.45;
  const nextLng = curLng + (row.pickup_lng - curLng) * 0.45;
  const distanceKm = haversineDistanceKm(row.pickup_lat, row.pickup_lng, nextLat, nextLng);
  const etaMinutes = distanceKm <= 0.12 ? 1 : estimateEtaMinutes(distanceKm);
  const nextStatus = row.status === 'accepted' ? 'en_route' : distanceKm <= 0.12 ? 'arrived' : 'en_route';

  db.run(
    `UPDATE service_requests
     SET status = ?, mechanic_lat = ?, mechanic_lng = ?, distance_km = ?, eta_minutes = ?
     WHERE id = ?`,
    [
      nextStatus,
      nextStatus === 'arrived' ? row.pickup_lat : nextLat,
      nextStatus === 'arrived' ? row.pickup_lng : nextLng,
      nextStatus === 'arrived' ? 0 : distanceKm,
      nextStatus === 'arrived' ? 0 : etaMinutes,
      row.id,
    ]
  );

  if (nextStatus === 'arrived') {
    db.run(`UPDATE service_requests SET arrived_at = datetime('now') WHERE id = ?`, [row.id]);
    db.run(
      `INSERT INTO request_events (request_id, status, note, actor_role) VALUES (?, 'arrived', 'Mechanic arrived at breakdown coordinates', 'mechanic')`,
      [row.id]
    );
  } else if (row.status === 'accepted') {
    db.run(
      `INSERT INTO request_events (request_id, status, note, actor_role) VALUES (?, 'en_route', 'Mechanic unit is now moving towards breakdown site', 'mechanic')`,
      [row.id]
    );
  }

  const updated = hydrateRequest(db, db.get(`${REQUEST_SELECT} WHERE sr.id = ?`, [row.id]));
  broadcastEvent('location_updated', { request: updated });
  return res.json({ request: updated });
});

router.post('/:id/review', requireAuth, requireRole('owner'), async (req, res) => {
  const db = await getDb();
  const { rating, comment = '' } = req.body;
  const numRating = Number(rating);
  if (!numRating || numRating < 1 || numRating > 5) {
    return res.status(400).json({ error: 'Rating must be between 1 and 5.' });
  }

  const row = db.get('SELECT * FROM service_requests WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
  if (!row) return res.status(404).json({ error: 'Request not found.' });
  if (row.status !== 'completed') {
    return res.status(400).json({ error: 'Feedback can only be submitted after job completion.' });
  }
  if (!row.mechanic_id) {
    return res.status(400).json({ error: 'No mechanic associated with this request.' });
  }

  const existing = db.get('SELECT id FROM reviews WHERE request_id = ?', [row.id]);
  if (existing) {
    return res.status(409).json({ error: 'You have already reviewed this service request.' });
  }

  db.run(
    `INSERT INTO reviews (request_id, user_id, mechanic_id, rating, comment) VALUES (?, ?, ?, ?, ?)`,
    [row.id, req.user.id, row.mechanic_id, numRating, comment.trim()]
  );

  const stats = db.get(
    `SELECT ROUND(AVG(rating), 2) AS avg_rating, COUNT(*) AS cnt FROM reviews WHERE mechanic_id = ?`,
    [row.mechanic_id]
  );
  if (stats) {
    db.run(
      `UPDATE mechanic_profiles SET rating_avg = ?, rating_count = ? WHERE id = ?`,
      [stats.avg_rating || numRating, stats.cnt || 1, row.mechanic_id]
    );
  }

  const updated = hydrateRequest(db, db.get(`${REQUEST_SELECT} WHERE sr.id = ?`, [row.id]));
  broadcastEvent('request_updated', { request: updated });
  return res.status(201).json({ request: updated });
});

router.post('/:id/dispute', requireAuth, async (req, res) => {
  const db = await getDb();
  const { reason, description } = req.body;
  if (!reason || !description) {
    return res.status(400).json({ error: 'Reason and description are required.' });
  }

  const row = db.get('SELECT * FROM service_requests WHERE id = ?', [req.params.id]);
  if (!row) return res.status(404).json({ error: 'Request not found.' });

  const dRes = db.run(
    `INSERT INTO disputes (request_id, raised_by_user_id, reason, description) VALUES (?, ?, ?, ?)`,
    [row.id, req.user.id, reason.trim(), description.trim()]
  );

  const dispute = db.get('SELECT * FROM disputes WHERE id = ?', [dRes.lastInsertRowid]);
  broadcastEvent('dispute_updated', { dispute });
  return res.status(201).json({ dispute });
});

export default router;
