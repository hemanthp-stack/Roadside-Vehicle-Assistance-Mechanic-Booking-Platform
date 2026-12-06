import express from 'express';
import { getDb } from '../db.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();

router.get('/', requireAuth, async (req, res) => {
  const db = await getDb();
  const vehicles = db.all(
    'SELECT * FROM vehicles WHERE user_id = ? ORDER BY created_at DESC, id DESC',
    [req.user.id]
  );
  res.json({ vehicles });
});

router.post('/', requireAuth, async (req, res) => {
  const db = await getDb();
  const { make, model, year, license_plate, fuel_type = 'Petrol', color = 'Silver' } = req.body;
  if (!make || !model || !year || !license_plate) {
    return res.status(400).json({ error: 'Make, model, year, and license plate are required.' });
  }
  const result = db.run(
    `INSERT INTO vehicles (user_id, make, model, year, license_plate, fuel_type, color)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [req.user.id, make.trim(), model.trim(), Number(year), license_plate.trim().toUpperCase(), fuel_type, color]
  );
  const vehicle = db.get('SELECT * FROM vehicles WHERE id = ?', [result.lastInsertRowid]);
  res.status(201).json({ vehicle });
});

router.put('/:id', requireAuth, async (req, res) => {
  const db = await getDb();
  const existing = db.get('SELECT * FROM vehicles WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
  if (!existing) {
    return res.status(404).json({ error: 'Vehicle not found.' });
  }
  const {
    make = existing.make,
    model = existing.model,
    year = existing.year,
    license_plate = existing.license_plate,
    fuel_type = existing.fuel_type,
    color = existing.color,
  } = req.body;

  db.run(
    `UPDATE vehicles SET make = ?, model = ?, year = ?, license_plate = ?, fuel_type = ?, color = ? WHERE id = ?`,
    [make.trim(), model.trim(), Number(year), license_plate.trim().toUpperCase(), fuel_type, color, existing.id]
  );
  const vehicle = db.get('SELECT * FROM vehicles WHERE id = ?', [existing.id]);
  res.json({ vehicle });
});

router.delete('/:id', requireAuth, async (req, res) => {
  const db = await getDb();
  const existing = db.get('SELECT * FROM vehicles WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
  if (!existing) {
    return res.status(404).json({ error: 'Vehicle not found.' });
  }
  const activeReq = db.get(
    `SELECT id FROM service_requests WHERE vehicle_id = ? AND status NOT IN ('completed', 'cancelled')`,
    [existing.id]
  );
  if (activeReq) {
    return res.status(409).json({ error: 'Cannot delete a vehicle with an active roadside request.' });
  }
  db.run('DELETE FROM vehicles WHERE id = ?', [existing.id]);
  res.json({ deleted: true });
});

export default router;
