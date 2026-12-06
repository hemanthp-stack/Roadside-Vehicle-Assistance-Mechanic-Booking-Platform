import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

process.env.DB_PATH = ':memory:';

import { createApp } from '../index.js';
import { resetDbInstance } from '../db.js';

let server;
let baseUrl;

async function reqJson(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json();
  return { status: res.status, data };
}

test.before(async () => {
  resetDbInstance();
  const app = await createApp();
  await new Promise((resolve) => {
    server = http.createServer(app);
    server.listen(0, () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

test('Full Roadside Assistance Lifecycle: Auth -> Vehicle -> Nearby Mechanics -> Request -> Accept -> Track -> Complete -> Review -> Admin KPIs', async () => {
  // 1. Health check
  const health = await reqJson('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.status, 'ok');

  // 2. Login owner, mechanic, admin
  const ownerLogin = await reqJson('/api/auth/login', {
    method: 'POST',
    body: { email: 'owner@roadpulse.demo', password: 'Demo@123' },
  });
  assert.equal(ownerLogin.status, 200);
  const ownerToken = ownerLogin.data.token;

  const mechLogin = await reqJson('/api/auth/login', {
    method: 'POST',
    body: { email: 'mechanic@roadpulse.demo', password: 'Demo@123' },
  });
  assert.equal(mechLogin.status, 200);
  const mechToken = mechLogin.data.token;

  const adminLogin = await reqJson('/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@roadpulse.demo', password: 'Demo@123' },
  });
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.data.token;

  // 3. Add vehicle
  const vehCreate = await reqJson('/api/vehicles', {
    method: 'POST',
    token: ownerToken,
    body: { make: 'Maruti', model: 'Swift ZXi', year: 2024, license_plate: 'KA-02-AB-1122', fuel_type: 'Petrol', color: 'Red' },
  });
  assert.equal(vehCreate.status, 201);
  const vehicleId = vehCreate.data.vehicle.id;

  // 4. Fetch services & nearby verified mechanics
  const servicesRes = await reqJson('/api/services');
  assert.equal(servicesRes.status, 200);
  assert.ok(servicesRes.data.services.length >= 5);
  const batterySrv = servicesRes.data.services.find((s) => s.slug === 'battery_jump');
  assert.ok(batterySrv);

  const nearbyRes = await reqJson(`/api/services/nearby-mechanics?lat=12.972&lng=77.595&serviceId=${batterySrv.id}`);
  assert.equal(nearbyRes.status, 200);
  assert.ok(nearbyRes.data.mechanics.length >= 1);
  const chosenMech = nearbyRes.data.mechanics[0];
  assert.ok(chosenMech.distance_km >= 0);
  assert.ok(chosenMech.quote.total > 0);

  // 5. Owner creates roadside assistance request
  const createReq = await reqJson('/api/requests', {
    method: 'POST',
    token: ownerToken,
    body: {
      vehicle_id: vehicleId,
      service_id: batterySrv.id,
      mechanic_id: chosenMech.id,
      pickup_lat: 12.972,
      pickup_lng: 77.595,
      pickup_address: 'Vittal Mallya Road, Bengaluru',
      issue_notes: 'Won’t crank after parking',
    },
  });
  assert.equal(createReq.status, 201);
  const requestId = createReq.data.request.id;
  assert.equal(createReq.data.request.status, 'requested');

  // 6. Mechanic accepts request
  const acceptRes = await reqJson(`/api/requests/${requestId}/accept`, {
    method: 'POST',
    token: mechToken,
  });
  assert.equal(acceptRes.status, 200);
  assert.equal(acceptRes.data.request.status, 'accepted');

  // 7. Live GPS simulation step -> en_route
  const simRes = await reqJson(`/api/requests/${requestId}/simulate-step`, {
    method: 'POST',
    token: ownerToken,
  });
  assert.equal(simRes.status, 200);
  assert.ok(['en_route', 'arrived'].includes(simRes.data.request.status));

  // 8. Mechanic completes job
  const arrivedRes = await reqJson(`/api/requests/${requestId}/status`, {
    method: 'PATCH',
    token: mechToken,
    body: { status: 'arrived' },
  });
  assert.equal(arrivedRes.status, 200);

  const completeRes = await reqJson(`/api/requests/${requestId}/status`, {
    method: 'PATCH',
    token: mechToken,
    body: { status: 'completed' },
  });
  assert.equal(completeRes.status, 200);
  assert.equal(completeRes.data.request.status, 'completed');
  assert.equal(completeRes.data.request.payment.status, 'settled_offline');

  // 9. Owner submits review
  const reviewRes = await reqJson(`/api/requests/${requestId}/review`, {
    method: 'POST',
    token: ownerToken,
    body: { rating: 5, comment: 'Super fast arrival!' },
  });
  assert.equal(reviewRes.status, 201);
  assert.equal(reviewRes.data.request.review.rating, 5);

  // 10. Admin checks KPIs & verifies pending partner
  const kpiRes = await reqJson('/api/admin/overview', { token: adminToken });
  assert.equal(kpiRes.status, 200);
  assert.ok(kpiRes.data.kpis.total_requests >= 4);
  assert.ok(kpiRes.data.kpis.completion_rate_pct > 0);

  const partnersRes = await reqJson('/api/admin/partners', { token: adminToken });
  const pending = partnersRes.data.partners.find((p) => p.verification_status === 'pending');
  assert.ok(pending);

  const verifyRes = await reqJson(`/api/admin/partners/${pending.id}/verify`, {
    method: 'PATCH',
    token: adminToken,
    body: { verification_status: 'verified' },
  });
  assert.equal(verifyRes.status, 200);
  assert.equal(verifyRes.data.partner.verification_status, 'verified');

  // 11. Verify Data Entities & Sample Service Request endpoint
  const entitiesRes = await reqJson('/api/admin/data-entities', { token: adminToken });
  assert.equal(entitiesRes.status, 200);
  assert.ok(entitiesRes.data.entities.users.count >= 1);
  assert.ok(entitiesRes.data.entities.vehicles.count >= 1);
  assert.ok(entitiesRes.data.entities.service_requests.count >= 1);
  assert.ok(entitiesRes.data.entities.services.count >= 5);
  assert.ok(entitiesRes.data.entities.locations.count >= 1);
  assert.ok(entitiesRes.data.entities.payments.count >= 1);
  assert.ok(entitiesRes.data.sample_service_request.user_id);
  assert.ok(entitiesRes.data.sample_service_request.vehicle_details.license_plate);
  assert.ok(entitiesRes.data.sample_service_request.service_type);
  assert.ok(entitiesRes.data.sample_service_request.breakdown_location.address);
  assert.ok(entitiesRes.data.sample_service_request.job_status);
});
