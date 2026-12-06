import express from 'express';
import { getDb } from '../db.js';
import { calculatePriceQuote, estimateEtaMinutes, haversineDistanceKm } from '../utils/geo.js';

const router = express.Router();

router.get('/', async (req, res) => {
  const db = await getDb();
  const includeInactive = req.query.all === '1';
  const services = includeInactive
    ? db.all('SELECT * FROM services ORDER BY id ASC')
    : db.all('SELECT * FROM services WHERE is_active = 1 ORDER BY id ASC');
  res.json({ services });
});

router.get('/nearby-mechanics', async (req, res) => {
  const db = await getDb();
  const lat = Number(req.query.lat) || 12.9716;
  const lng = Number(req.query.lng) || 77.5946;
  const serviceId = req.query.serviceId ? Number(req.query.serviceId) : null;

  const service = serviceId
    ? db.get('SELECT * FROM services WHERE id = ?', [serviceId])
    : db.get('SELECT * FROM services WHERE is_active = 1 ORDER BY id ASC LIMIT 1');

  if (!service) {
    return res.status(404).json({ error: 'Service category not found.' });
  }

  const mechanics = db.all(
    `SELECT
       mp.*,
       u.name AS owner_name,
       u.phone AS phone,
       l.lat,
       l.lng,
       l.address,
       l.landmark,
       ms.custom_base_price,
       ms.custom_per_km_rate,
       ms.is_offered
     FROM mechanic_profiles mp
     JOIN users u ON u.id = mp.user_id
     LEFT JOIN locations l ON l.entity_type = 'mechanic' AND l.entity_id = mp.id
     LEFT JOIN mechanic_services ms ON ms.mechanic_id = mp.id AND ms.service_id = ?
     WHERE mp.verification_status = 'verified' AND u.is_active = 1`,
    [service.id]
  );

  const enriched = mechanics
    .filter((m) => (m.is_offered === null ? true : m.is_offered === 1))
    .map((m) => {
      const mLat = m.lat ?? 12.9716;
      const mLng = m.lng ?? 77.5946;
      const distanceKm = haversineDistanceKm(lat, lng, mLat, mLng);
      const etaMinutes = estimateEtaMinutes(distanceKm);
      const quote = calculatePriceQuote({
        basePrice: m.custom_base_price ?? service.base_price,
        perKmRate: m.custom_per_km_rate ?? service.per_km_rate,
        distanceKm,
      });
      return {
        id: m.id,
        business_name: m.business_name,
        partner_type: m.partner_type,
        bio: m.bio,
        vehicle_unit: m.vehicle_unit,
        phone: m.phone,
        is_available: Boolean(m.is_available),
        rating_avg: Number(m.rating_avg),
        rating_count: Number(m.rating_count),
        total_jobs: Number(m.total_jobs),
        service_radius_km: Number(m.service_radius_km),
        within_radius: distanceKm <= Number(m.service_radius_km),
        lat: mLat,
        lng: mLng,
        address: m.address || 'City Zone',
        landmark: m.landmark || '',
        distance_km: distanceKm,
        eta_minutes: etaMinutes,
        quote,
        service_name: service.name,
      };
    })
    .filter((m) => m.within_radius && m.is_available)
    .sort((a, b) => a.distance_km - b.distance_km);

  res.json({ service, mechanics: enriched });
});

export default router;
