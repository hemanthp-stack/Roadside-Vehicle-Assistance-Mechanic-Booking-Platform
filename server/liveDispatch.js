import { getDb } from './db.js';
import { broadcastEvent } from './realtime.js';
import { estimateEtaMinutes, haversineDistanceKm } from './utils/geo.js';

const activeRunners = new Map();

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

export function hydrateRequestRow(db, row) {
  if (!row) return null;
  const events = db.all('SELECT * FROM request_events WHERE request_id = ? ORDER BY id ASC', [row.id]);
  const review = db.get('SELECT * FROM reviews WHERE request_id = ?', [row.id]);
  const payment = db.get('SELECT * FROM payments WHERE request_id = ?', [row.id]);
  const dispute = db.get('SELECT * FROM disputes WHERE request_id = ? ORDER BY id DESC LIMIT 1', [row.id]);
  return { ...row, events, review, payment, dispute };
}

export function stopLiveDispatchRunner(requestId) {
  const timer = activeRunners.get(Number(requestId));
  if (timer) {
    clearTimeout(timer);
    activeRunners.delete(Number(requestId));
  }
}

/**
 * Runs smooth step-by-step GPS movement & lifecycle slot transitions for a request.
 */
export function startLiveDispatchRunner(requestId, { autoComplete = false } = {}) {
  const id = Number(requestId);
  stopLiveDispatchRunner(id);

  const tick = async () => {
    try {
      const db = await getDb();
      const row = db.get('SELECT * FROM service_requests WHERE id = ?', [id]);
      if (!row || ['completed', 'cancelled'].includes(row.status)) {
        activeRunners.delete(id);
        return;
      }

      if (row.status === 'accepted') {
        db.run(`UPDATE service_requests SET status = 'en_route' WHERE id = ?`, [id]);
        db.run(
          `INSERT INTO request_events (request_id, status, note, actor_role) VALUES (?, 'en_route', 'Partner unit departed and is moving along route', 'mechanic')`,
          [id]
        );
        const updated = hydrateRequestRow(db, db.get(`${REQUEST_SELECT} WHERE sr.id = ?`, [id]));
        broadcastEvent('request_updated', { request: updated });
        activeRunners.set(id, setTimeout(tick, 1100));
        return;
      }

      if (row.status === 'en_route') {
        const curLat = row.mechanic_lat ?? row.pickup_lat + 0.015;
        const curLng = row.mechanic_lng ?? row.pickup_lng + 0.015;
        const stepLat = curLat + (row.pickup_lat - curLat) * 0.28;
        const stepLng = curLng + (row.pickup_lng - curLng) * 0.28;
        const remainingKm = haversineDistanceKm(row.pickup_lat, row.pickup_lng, stepLat, stepLng);

        if (remainingKm <= 0.1) {
          db.run(
            `UPDATE service_requests
             SET status = 'arrived', mechanic_lat = pickup_lat, mechanic_lng = pickup_lng, distance_km = 0, eta_minutes = 0, arrived_at = datetime('now')
             WHERE id = ?`,
            [id]
          );
          db.run(
            `INSERT INTO request_events (request_id, status, note, actor_role) VALUES (?, 'arrived', 'Mechanic arrived at breakdown location', 'mechanic')`,
            [id]
          );
          const updated = hydrateRequestRow(db, db.get(`${REQUEST_SELECT} WHERE sr.id = ?`, [id]));
          broadcastEvent('request_updated', { request: updated });
          if (autoComplete) {
            activeRunners.set(id, setTimeout(tick, 1800));
          } else {
            activeRunners.delete(id);
          }
          return;
        }

        const etaMinutes = estimateEtaMinutes(remainingKm);
        db.run(
          `UPDATE service_requests SET mechanic_lat = ?, mechanic_lng = ?, distance_km = ?, eta_minutes = ? WHERE id = ?`,
          [stepLat, stepLng, remainingKm, etaMinutes, id]
        );
        const updated = hydrateRequestRow(db, db.get(`${REQUEST_SELECT} WHERE sr.id = ?`, [id]));
        broadcastEvent('location_updated', { request: updated });
        activeRunners.set(id, setTimeout(tick, 1250));
        return;
      }

      if (row.status === 'arrived' && autoComplete) {
        db.run(`UPDATE service_requests SET status = 'in_progress' WHERE id = ?`, [id]);
        db.run(
          `INSERT INTO request_events (request_id, status, note, actor_role) VALUES (?, 'in_progress', 'On-site inspection and roadside repair in progress', 'mechanic')`,
          [id]
        );
        const updated = hydrateRequestRow(db, db.get(`${REQUEST_SELECT} WHERE sr.id = ?`, [id]));
        broadcastEvent('request_updated', { request: updated });
        activeRunners.set(id, setTimeout(tick, 2400));
        return;
      }

      if (row.status === 'in_progress' && autoComplete) {
        const finalPrice = row.final_price || row.quoted_price;
        db.run(
          `UPDATE service_requests SET status = 'completed', completed_at = datetime('now'), final_price = ? WHERE id = ?`,
          [finalPrice, id]
        );
        if (row.mechanic_id) {
          db.run(`UPDATE mechanic_profiles SET total_jobs = total_jobs + 1 WHERE id = ?`, [row.mechanic_id]);
        }
        db.run(`UPDATE payments SET status = 'settled_offline', amount = ? WHERE request_id = ?`, [finalPrice, id]);
        db.run(
          `INSERT INTO request_events (request_id, status, note, actor_role) VALUES (?, 'completed', 'Service completed and settled on-site (Phase 1)', 'mechanic')`,
          [id]
        );
        const updated = hydrateRequestRow(db, db.get(`${REQUEST_SELECT} WHERE sr.id = ?`, [id]));
        broadcastEvent('request_updated', { request: updated });
        activeRunners.delete(id);
        return;
      }

      activeRunners.delete(id);
    } catch {
      activeRunners.delete(id);
    }
  };

  activeRunners.set(id, setTimeout(tick, 900));
}
