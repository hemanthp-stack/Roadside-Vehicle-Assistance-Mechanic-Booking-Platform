import fs from 'fs';
import os from 'os';
import path from 'path';
import { createRequire } from 'node:module';
import initSqlJs from 'sql.js';
import bcrypt from 'bcryptjs';

const require = createRequire(import.meta.url);
const DATA_DIR = path.resolve(process.cwd(), 'data');

function getDbFile() {
  if (process.env.DB_PATH) return process.env.DB_PATH;
  if (process.env.VERCEL) return path.join(os.tmpdir(), 'roadpulse.sqlite');
  return path.join(DATA_DIR, 'roadpulse.sqlite');
}

let dbInstance = null;
let persistTimer = null;

function flushPersistDb(db, sync = false) {
  const dbFile = getDbFile();
  if (dbFile === ':memory:') return;
  const dir = path.dirname(dbFile);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const binary = db.export();
  if (sync) {
    fs.writeFileSync(dbFile, Buffer.from(binary));
  } else {
    fs.writeFile(dbFile, Buffer.from(binary), () => {});
  }
}

function persistDb(db) {
  const dbFile = getDbFile();
  if (dbFile === ':memory:') return;
  if (process.env.VERCEL) {
    flushPersistDb(db, true);
    return;
  }
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    persistTimer = null;
    flushPersistDb(db, false);
  }, 450);
}

export class DatabaseWrapper {
  constructor(sqlDb) {
    this.sqlDb = sqlDb;
  }

  run(sql, params = []) {
    const stmt = this.sqlDb.prepare(sql);
    stmt.bind(params);
    stmt.step();
    stmt.free();
    const lastIdRow = this.get('SELECT last_insert_rowid() AS id');
    const changesRow = this.get('SELECT changes() AS changes');
    persistDb(this.sqlDb);
    return {
      lastInsertRowid: lastIdRow ? lastIdRow.id : null,
      changes: changesRow ? changesRow.changes : 0,
    };
  }

  get(sql, params = []) {
    const stmt = this.sqlDb.prepare(sql);
    stmt.bind(params);
    let row = null;
    if (stmt.step()) {
      row = stmt.getAsObject();
    }
    stmt.free();
    return row;
  }

  all(sql, params = []) {
    const stmt = this.sqlDb.prepare(sql);
    stmt.bind(params);
    const rows = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject());
    }
    stmt.free();
    return rows;
  }

  exec(sql) {
    this.sqlDb.run(sql);
    persistDb(this.sqlDb);
  }
}

export async function getDb() {
  if (dbInstance) return dbInstance;

  const wasmPath = require.resolve('sql.js/dist/sql-wasm.wasm');
  const SQL = await initSqlJs({
    locateFile: () => wasmPath,
  });
  const dbFile = getDbFile();
  let sqlDb;
  if (dbFile !== ':memory:' && fs.existsSync(dbFile)) {
    const fileBuffer = fs.readFileSync(dbFile);
    sqlDb = new SQL.Database(fileBuffer);
  } else {
    sqlDb = new SQL.Database();
  }

  const db = new DatabaseWrapper(sqlDb);
  initializeSchema(db);
  seedInitialData(db);
  flushPersistDb(sqlDb, true);
  dbInstance = db;
  return dbInstance;
}

export function resetDbInstance() {
  dbInstance = null;
}

function initializeSchema(db) {
  db.exec(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      phone TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('owner', 'mechanic', 'admin')),
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS vehicles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      make TEXT NOT NULL,
      model TEXT NOT NULL,
      year INTEGER NOT NULL,
      license_plate TEXT NOT NULL,
      fuel_type TEXT NOT NULL DEFAULT 'Petrol',
      color TEXT NOT NULL DEFAULT 'Silver',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS services (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      base_price REAL NOT NULL,
      per_km_rate REAL NOT NULL,
      estimated_duration_min INTEGER NOT NULL DEFAULT 30,
      icon TEXT NOT NULL DEFAULT 'wrench',
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS mechanic_profiles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER UNIQUE NOT NULL,
      business_name TEXT NOT NULL,
      partner_type TEXT NOT NULL CHECK(partner_type IN ('mechanic', 'towing', 'both')),
      bio TEXT NOT NULL DEFAULT '',
      service_radius_km REAL NOT NULL DEFAULT 25,
      verification_status TEXT NOT NULL DEFAULT 'pending' CHECK(verification_status IN ('pending', 'verified', 'rejected')),
      is_available INTEGER NOT NULL DEFAULT 1,
      rating_avg REAL NOT NULL DEFAULT 4.8,
      rating_count INTEGER NOT NULL DEFAULT 0,
      total_jobs INTEGER NOT NULL DEFAULT 0,
      vehicle_unit TEXT NOT NULL DEFAULT 'Mobile Service Van',
      license_number TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS mechanic_services (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      mechanic_id INTEGER NOT NULL,
      service_id INTEGER NOT NULL,
      custom_base_price REAL NOT NULL,
      custom_per_km_rate REAL NOT NULL,
      is_offered INTEGER NOT NULL DEFAULT 1,
      UNIQUE(mechanic_id, service_id),
      FOREIGN KEY (mechanic_id) REFERENCES mechanic_profiles(id) ON DELETE CASCADE,
      FOREIGN KEY (service_id) REFERENCES services(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS locations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity_type TEXT NOT NULL CHECK(entity_type IN ('mechanic', 'request')),
      entity_id INTEGER NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      address TEXT NOT NULL,
      landmark TEXT DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(entity_type, entity_id)
    );

    CREATE TABLE IF NOT EXISTS service_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_code TEXT UNIQUE NOT NULL,
      user_id INTEGER NOT NULL,
      vehicle_id INTEGER NOT NULL,
      service_id INTEGER NOT NULL,
      mechanic_id INTEGER,
      pickup_lat REAL NOT NULL,
      pickup_lng REAL NOT NULL,
      pickup_address TEXT NOT NULL,
      dropoff_address TEXT DEFAULT '',
      issue_notes TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'requested' CHECK(
        status IN ('requested', 'accepted', 'en_route', 'arrived', 'in_progress', 'completed', 'cancelled')
      ),
      distance_km REAL NOT NULL DEFAULT 0,
      eta_minutes INTEGER NOT NULL DEFAULT 15,
      quoted_price REAL NOT NULL DEFAULT 0,
      final_price REAL NOT NULL DEFAULT 0,
      mechanic_lat REAL,
      mechanic_lng REAL,
      accepted_at TEXT,
      arrived_at TEXT,
      completed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (vehicle_id) REFERENCES vehicles(id),
      FOREIGN KEY (service_id) REFERENCES services(id),
      FOREIGN KEY (mechanic_id) REFERENCES mechanic_profiles(id)
    );

    CREATE TABLE IF NOT EXISTS request_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER NOT NULL,
      status TEXT NOT NULL,
      note TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (request_id) REFERENCES service_requests(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER UNIQUE NOT NULL,
      user_id INTEGER NOT NULL,
      mechanic_id INTEGER NOT NULL,
      rating INTEGER NOT NULL CHECK(rating >= 1 AND rating <= 5),
      comment TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (request_id) REFERENCES service_requests(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS disputes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER NOT NULL,
      raised_by_user_id INTEGER NOT NULL,
      reason TEXT NOT NULL,
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'investigating', 'resolved', 'dismissed')),
      resolution_notes TEXT DEFAULT '',
      resolved_by_admin_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      resolved_at TEXT,
      FOREIGN KEY (request_id) REFERENCES service_requests(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER UNIQUE NOT NULL,
      amount REAL NOT NULL,
      currency TEXT NOT NULL DEFAULT 'INR',
      payment_mode TEXT NOT NULL DEFAULT 'cash_on_site' CHECK(
        payment_mode IN ('cash_on_site', 'upi_on_site', 'online_phase2_placeholder')
      ),
      status TEXT NOT NULL DEFAULT 'pending_on_site' CHECK(
        status IN ('pending_on_site', 'settled_offline', 'phase2_disabled')
      ),
      invoice_number TEXT UNIQUE NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (request_id) REFERENCES service_requests(id) ON DELETE CASCADE
    );
  `);
}

function seedInitialData(db) {
  const existingUser = db.get('SELECT id FROM users LIMIT 1');
  if (existingUser) return;

  const passwordHash = bcrypt.hashSync('Demo@123', 10);

  // 1. Seed Services (5 mandatory categories)
  const servicesSeed = [
    ['breakdown_repair', 'Breakdown Repair', 'On-site engine diagnostics, alternator, belt, or starter troubleshooting.', 499, 25, 45, 'wrench'],
    ['towing', 'Towing Service', 'Flatbed and wheel-lift emergency towing to the nearest certified workshop or drop-off.', 1199, 45, 50, 'truck'],
    ['battery_jump', 'Battery Jump-Start', '12V/24V heavy-duty jump start and battery health voltage check.', 349, 20, 20, 'battery-charging'],
    ['flat_tire', 'Flat Tire Repair', 'Punctured tube/tubeless plug repair or spare wheel swap on highway or city roads.', 299, 20, 25, 'disc'],
    ['fuel_delivery', 'Fuel Delivery', 'Emergency petrol or diesel delivery (up to 5L) when stranded out of fuel.', 249, 25, 25, 'fuel'],
  ];

  for (const s of servicesSeed) {
    db.run(
      `INSERT INTO services (slug, name, description, base_price, per_km_rate, estimated_duration_min, icon)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      s
    );
  }

  // 2. Seed Users (Owner, Verified Mechanics, Pending Mechanic, Admin)
  const ownerRes = db.run(
    `INSERT INTO users (name, email, phone, password_hash, role) VALUES (?, ?, ?, ?, ?)`,
    ['Aarav Sharma', 'owner@roadpulse.demo', '+91 98765 43210', passwordHash, 'owner']
  );
  const ownerId = ownerRes.lastInsertRowid;

  const owner2Res = db.run(
    `INSERT INTO users (name, email, phone, password_hash, role) VALUES (?, ?, ?, ?, ?)`,
    ['Priya Nair', 'priya@roadpulse.demo', '+91 98111 22334', passwordHash, 'owner']
  );
  const owner2Id = owner2Res.lastInsertRowid;

  const adminRes = db.run(
    `INSERT INTO users (name, email, phone, password_hash, role) VALUES (?, ?, ?, ?, ?)`,
    ['Vikram Ops (Admin)', 'admin@roadpulse.demo', '+91 99000 11223', passwordHash, 'admin']
  );
  const adminId = adminRes.lastInsertRowid;

  const mechanicsSeed = [
    {
      name: 'Rajesh Motors & Recovery',
      email: 'mechanic@roadpulse.demo',
      phone: '+91 98220 55441',
      business_name: 'Rajesh Rapid Roadside & Towing',
      partner_type: 'both',
      bio: '24/7 highway breakdown specialists with flatbed tow truck and OBD-II scanner.',
      radius: 30,
      status: 'verified',
      available: 1,
      rating_avg: 4.9,
      rating_count: 42,
      total_jobs: 118,
      unit: 'Flatbed Tow Truck + Van #KA01-R-882',
      license: 'KA-AUTO-2024-8821',
      lat: 12.9766,
      lng: 77.6012,
      address: 'MG Road & Indiranagar Corridor, Bengaluru',
      landmark: 'Near Trinity Metro Station',
    },
    {
      name: 'Karthik QuickFix Crew',
      email: 'karthik@roadpulse.demo',
      phone: '+91 98450 66772',
      business_name: 'QuickFix Highway Rescue',
      partner_type: 'mechanic',
      bio: 'Fast two-wheeler & sedan battery jump-starts, tire swaps, and electrical fixes.',
      radius: 20,
      status: 'verified',
      available: 1,
      rating_avg: 4.7,
      rating_count: 29,
      total_jobs: 84,
      unit: 'Rapid Bike & Tool Pod #KA03-Q-412',
      license: 'KA-MECH-2024-4120',
      lat: 12.9611,
      lng: 77.6387,
      address: 'Domlur Outer Ring Road Junction, Bengaluru',
      landmark: 'Opposite EGL Tech Park',
    },
    {
      name: 'Highway Hawk Towing',
      email: 'hawk@roadpulse.demo',
      phone: '+91 97400 99881',
      business_name: 'Highway Hawk Heavy Towing',
      partner_type: 'towing',
      bio: 'Dedicated hydraulic wheel-lift and flatbed towing for SUVs, EVs, and sedans.',
      radius: 40,
      status: 'verified',
      available: 1,
      rating_avg: 4.8,
      rating_count: 35,
      total_jobs: 97,
      unit: 'Hydraulic Flatbed #KA05-H-904',
      license: 'KA-TOW-2023-9044',
      lat: 12.9352,
      lng: 77.6245,
      address: 'Koramangala Silk Board Flyover, Bengaluru',
      landmark: 'Near Madiwala Checkpost',
    },
    {
      name: 'Suresh Express Auto',
      email: 'pending@roadpulse.demo',
      phone: '+91 96111 33445',
      business_name: 'Suresh Express Auto Care',
      partner_type: 'mechanic',
      bio: 'Newly onboarded roadside mechanic unit awaiting admin verification.',
      radius: 15,
      status: 'pending',
      available: 1,
      rating_avg: 4.5,
      rating_count: 0,
      total_jobs: 0,
      unit: 'Service Van #KA04-S-119',
      license: 'KA-MECH-2026-1190',
      lat: 12.9915,
      lng: 77.5712,
      address: 'Malleshwaram 18th Cross, Bengaluru',
      landmark: 'Near Sankey Tank',
    },
  ];

  const allServices = db.all('SELECT * FROM services');
  const mechanicProfileIds = [];

  for (const m of mechanicsSeed) {
    const uRes = db.run(
      `INSERT INTO users (name, email, phone, password_hash, role) VALUES (?, ?, ?, ?, ?)`,
      [m.name, m.email, m.phone, passwordHash, 'mechanic']
    );
    const pRes = db.run(
      `INSERT INTO mechanic_profiles
       (user_id, business_name, partner_type, bio, service_radius_km, verification_status, is_available, rating_avg, rating_count, total_jobs, vehicle_unit, license_number)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        uRes.lastInsertRowid,
        m.business_name,
        m.partner_type,
        m.bio,
        m.radius,
        m.status,
        m.available,
        m.rating_avg,
        m.rating_count,
        m.total_jobs,
        m.unit,
        m.license,
      ]
    );
    const mechId = pRes.lastInsertRowid;
    mechanicProfileIds.push(mechId);

    db.run(
      `INSERT INTO locations (entity_type, entity_id, lat, lng, address, landmark) VALUES ('mechanic', ?, ?, ?, ?, ?)`,
      [mechId, m.lat, m.lng, m.address, m.landmark]
    );

    for (const srv of allServices) {
      const offered =
        m.partner_type === 'both' ||
        (m.partner_type === 'towing' && srv.slug === 'towing') ||
        (m.partner_type === 'mechanic' && srv.slug !== 'towing');
      const priceFactor = mechId === 1 ? 1.0 : mechId === 2 ? 0.92 : 1.05;
      db.run(
        `INSERT INTO mechanic_services (mechanic_id, service_id, custom_base_price, custom_per_km_rate, is_offered)
         VALUES (?, ?, ?, ?, ?)`,
        [
          mechId,
          srv.id,
          Math.round(srv.base_price * priceFactor),
          srv.per_km_rate,
          offered ? 1 : 0,
        ]
      );
    }
  }

  // 3. Seed Vehicles for owners
  const v1 = db.run(
    `INSERT INTO vehicles (user_id, make, model, year, license_plate, fuel_type, color) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [ownerId, 'Hyundai', 'Creta SX', 2023, 'KA-01-MJ-4821', 'Petrol', 'Titan Grey']
  );
  db.run(
    `INSERT INTO vehicles (user_id, make, model, year, license_plate, fuel_type, color) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [ownerId, 'Tata', 'Nexon EV', 2024, 'KA-03-EL-9012', 'Electric', 'Intensi Teal']
  );
  const v3 = db.run(
    `INSERT INTO vehicles (user_id, make, model, year, license_plate, fuel_type, color) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [owner2Id, 'Honda', 'City ZX', 2022, 'KA-05-NB-3341', 'Petrol', 'Pearl White']
  );

  // 4. Seed Historical & Active Service Requests for rich analytics and instant testing
  const completed1 = db.run(
    `INSERT INTO service_requests
     (request_code, user_id, vehicle_id, service_id, mechanic_id, pickup_lat, pickup_lng, pickup_address, dropoff_address, issue_notes, status, distance_km, eta_minutes, quoted_price, final_price, mechanic_lat, mechanic_lng, accepted_at, arrived_at, completed_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?, ?, ?, ?, ?, datetime('now', '-2 days', '+4 minutes'), datetime('now', '-2 days', '+18 minutes'), datetime('now', '-2 days', '+45 minutes'), datetime('now', '-2 days'))`,
    [
      'RP-1041',
      ownerId,
      v1.lastInsertRowid,
      3, // Battery Jump-Start
      mechanicProfileIds[0],
      12.9716,
      77.5946,
      'Cubbon Park Gate 2, Kasturba Road, Bengaluru',
      '',
      'Car battery drained after headlights stayed on.',
      1.2,
      8,
      448,
      448,
      12.9716,
      77.5946,
    ]
  );

  db.run(
    `INSERT INTO request_events (request_id, status, note, actor_role, created_at) VALUES
     (?, 'requested', 'Emergency battery jump-start request created', 'owner', datetime('now', '-2 days')),
     (?, 'accepted', 'Rajesh Rapid Roadside accepted the dispatch', 'mechanic', datetime('now', '-2 days', '+4 minutes')),
     (?, 'en_route', 'Unit dispatched from MG Road corridor', 'mechanic', datetime('now', '-2 days', '+6 minutes')),
     (?, 'arrived', 'Mechanic arrived at Cubbon Park Gate 2', 'mechanic', datetime('now', '-2 days', '+18 minutes')),
     (?, 'completed', 'Battery jump-started and alternator voltage verified at 14.1V', 'mechanic', datetime('now', '-2 days', '+45 minutes'))`,
    [
      completed1.lastInsertRowid,
      completed1.lastInsertRowid,
      completed1.lastInsertRowid,
      completed1.lastInsertRowid,
      completed1.lastInsertRowid,
    ]
  );

  db.run(
    `INSERT INTO reviews (request_id, user_id, mechanic_id, rating, comment) VALUES (?, ?, ?, ?, ?)`,
    [completed1.lastInsertRowid, ownerId, mechanicProfileIds[0], 5, 'Reached in 14 minutes and checked alternator output too. Very transparent pricing!']
  );

  db.run(
    `INSERT INTO payments (request_id, amount, currency, payment_mode, status, invoice_number) VALUES (?, ?, 'INR', 'upi_on_site', 'settled_offline', 'INV-RP-1041')`,
    [completed1.lastInsertRowid, 448]
  );

  const completed2 = db.run(
    `INSERT INTO service_requests
     (request_code, user_id, vehicle_id, service_id, mechanic_id, pickup_lat, pickup_lng, pickup_address, dropoff_address, issue_notes, status, distance_km, eta_minutes, quoted_price, final_price, mechanic_lat, mechanic_lng, accepted_at, arrived_at, completed_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?, ?, ?, ?, ?, datetime('now', '-1 days', '+6 minutes'), datetime('now', '-1 days', '+24 minutes'), datetime('now', '-1 days', '+75 minutes'), datetime('now', '-1 days'))`,
    [
      'RP-1042',
      owner2Id,
      v3.lastInsertRowid,
      2, // Towing
      mechanicProfileIds[2],
      12.9279,
      77.6271,
      'Hosur Road Elevated Flyover Exit, Bengaluru',
      'Honda Service Center, Koramangala',
      'Coolant leak and engine overheating warning.',
      1.8,
      11,
      1389,
      1389,
      12.9279,
      77.6271,
    ]
  );

  db.run(
    `INSERT INTO request_events (request_id, status, note, actor_role, created_at) VALUES
     (?, 'requested', 'Flatbed towing requested on Hosur Road', 'owner', datetime('now', '-1 days')),
     (?, 'accepted', 'Highway Hawk Heavy Towing accepted', 'mechanic', datetime('now', '-1 days', '+6 minutes')),
     (?, 'completed', 'Vehicle safely dropped off at Honda Service Center', 'mechanic', datetime('now', '-1 days', '+75 minutes'))`,
    [completed2.lastInsertRowid, completed2.lastInsertRowid, completed2.lastInsertRowid]
  );

  db.run(
    `INSERT INTO reviews (request_id, user_id, mechanic_id, rating, comment) VALUES (?, ?, ?, ?, ?)`,
    [completed2.lastInsertRowid, owner2Id, mechanicProfileIds[2], 5, 'Smooth flatbed loading without scratching the front bumper.']
  );

  db.run(
    `INSERT INTO payments (request_id, amount, currency, payment_mode, status, invoice_number) VALUES (?, ?, 'INR', 'cash_on_site', 'settled_offline', 'INV-RP-1042')`,
    [completed2.lastInsertRowid, 1389]
  );

  // Seed 1 active dispute for Admin review
  db.run(
    `INSERT INTO disputes (request_id, raised_by_user_id, reason, description, status) VALUES (?, ?, ?, ?, 'open')`,
    [
      completed2.lastInsertRowid,
      owner2Id,
      'Toll / Drop-off fee clarification',
      'Customer asked for clarification on ₹100 elevated expressway toll included in drop-off.',
    ]
  );

  // Seed 1 live active en-route request so Admin & Mechanic & Owner can see real-time telemetry right away
  const activeReq = db.run(
    `INSERT INTO service_requests
     (request_code, user_id, vehicle_id, service_id, mechanic_id, pickup_lat, pickup_lng, pickup_address, dropoff_address, issue_notes, status, distance_km, eta_minutes, quoted_price, final_price, mechanic_lat, mechanic_lng, accepted_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'en_route', ?, ?, ?, ?, ?, ?, datetime('now', '-5 minutes'), datetime('now', '-8 minutes'))`,
    [
      'RP-1043',
      owner2Id,
      v3.lastInsertRowid,
      4, // Flat Tire
      mechanicProfileIds[1],
      12.9562,
      77.6495,
      'HAL Old Airport Road, Near Wind Tunnel Junction',
      '',
      'Rear left tubeless tire sidewall puncture.',
      1.9,
      9,
      364,
      364,
      12.9591,
      77.6425,
    ]
  );

  db.run(
    `INSERT INTO request_events (request_id, status, note, actor_role, created_at) VALUES
     (?, 'requested', 'Flat tire assistance requested at HAL Old Airport Road', 'owner', datetime('now', '-8 minutes')),
     (?, 'accepted', 'QuickFix Highway Rescue accepted the request', 'mechanic', datetime('now', '-5 minutes')),
     (?, 'en_route', 'Mechanic en route via Domlur service lane', 'mechanic', datetime('now', '-3 minutes'))`,
    [activeReq.lastInsertRowid, activeReq.lastInsertRowid, activeReq.lastInsertRowid]
  );

  db.run(
    `INSERT INTO payments (request_id, amount, currency, payment_mode, status, invoice_number) VALUES (?, ?, 'INR', 'cash_on_site', 'pending_on_site', 'INV-RP-1043')`,
    [activeReq.lastInsertRowid, 364]
  );

  // Keep adminId referenced cleanly
  void adminId;
}
