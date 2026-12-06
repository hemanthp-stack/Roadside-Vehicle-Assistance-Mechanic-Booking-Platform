# Technical Architecture & API Specification — RoadPulse Assist

## 1. System Architecture
RoadPulse Assist uses a decoupled full-stack web architecture packaged for single-command deployment:

```
┌──────────────────────────────────────────────────────────┐
│  React 18 + Tailwind CSS + Vite SPA (Responsive UI)      │
│  - Owner Portal  - Mechanic Console  - Admin Ops Center  │
└──────────────┬───────────────────────────┬───────────────┘
               │ REST (JSON + JWT)         │ Server-Sent Events (/api/stream)
┌──────────────▼───────────────────────────▼───────────────┐
│  Node.js + Express.js REST & Realtime Server             │
│  - Auth & RBAC Middleware (JWT + bcryptjs)               │
│  - Haversine Geo Matching & Transparent Quote Engine     │
│  - Request Lifecycle State Machine                       │
└──────────────┬───────────────────────────────────────────┘
               │ Relational SQL (sql.js / SQLite persisted)
┌──────────────▼───────────────────────────────────────────┐
│  Relational Database (data/roadpulse.sqlite)             │
│  users, vehicles, services, mechanic_profiles,           │
│  mechanic_services, locations, service_requests,         │
│  request_events, reviews, disputes, payments             │
└──────────────────────────────────────────────────────────┘
```

## 2. Database Schema (Core Entities)
1. **`users`**: `id`, `name`, `email`, `phone`, `password_hash`, `role` (`owner` | `mechanic` | `admin`), `is_active`, `created_at`
2. **`vehicles`**: `id`, `user_id`, `make`, `model`, `year`, `license_plate`, `fuel_type`, `color`, `created_at`
3. **`services`**: `id`, `slug`, `name`, `description`, `base_price`, `per_km_rate`, `estimated_duration_min`, `icon`, `is_active`
4. **`mechanic_profiles`**: `id`, `user_id`, `business_name`, `partner_type`, `bio`, `service_radius_km`, `verification_status`, `is_available`, `rating_avg`, `rating_count`, `total_jobs`, `vehicle_unit`, `license_number`
5. **`mechanic_services`**: `id`, `mechanic_id`, `service_id`, `custom_base_price`, `custom_per_km_rate`, `is_offered`
6. **`locations`**: `id`, `entity_type` (`mechanic` | `request`), `entity_id`, `lat`, `lng`, `address`, `landmark`, `updated_at`
7. **`service_requests`**: `id`, `request_code`, `user_id`, `vehicle_id`, `service_id`, `mechanic_id`, `pickup_lat`, `pickup_lng`, `pickup_address`, `dropoff_address`, `issue_notes`, `status`, `distance_km`, `eta_minutes`, `quoted_price`, `final_price`, `mechanic_lat`, `mechanic_lng`, `accepted_at`, `arrived_at`, `completed_at`, `created_at`
8. **`request_events`**: `id`, `request_id`, `status`, `note`, `actor_role`, `created_at`
9. **`reviews`**: `id`, `request_id`, `user_id`, `mechanic_id`, `rating`, `comment`, `created_at`
10. **`disputes`**: `id`, `request_id`, `raised_by_user_id`, `reason`, `description`, `status`, `resolution_notes`, `resolved_by_admin_id`, `created_at`, `resolved_at`
11. **`payments`** *(Phase 2-ready)*: `id`, `request_id`, `amount`, `currency`, `payment_mode`, `status`, `invoice_number`, `created_at`

## 3. REST API Endpoints
- **Auth**: `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, `GET /api/auth/demo-accounts`
- **Vehicles**: `GET /api/vehicles`, `POST /api/vehicles`, `PUT /api/vehicles/:id`, `DELETE /api/vehicles/:id`
- **Discovery**: `GET /api/services`, `GET /api/services/nearby-mechanics?lat=&lng=&serviceId=`
- **Service Requests & Tracking**:
  - `GET /api/requests`, `GET /api/requests/:id`, `POST /api/requests`
  - `POST /api/requests/:id/accept`, `POST /api/requests/:id/decline`
  - `PATCH /api/requests/:id/status`, `PATCH /api/requests/:id/location`, `POST /api/requests/:id/simulate-step`
  - `POST /api/requests/:id/review`, `POST /api/requests/:id/dispute`
- **Mechanic Console**: `GET /api/mechanic/profile`, `PUT /api/mechanic/profile`, `PUT /api/mechanic/services`
- **Admin Operations**: `GET /api/admin/overview`, `GET /api/admin/partners`, `PATCH /api/admin/partners/:id/verify`, `GET /api/admin/users`, `PATCH /api/admin/users/:id/status`, `POST /api/admin/services`, `PUT /api/admin/services/:id`, `GET /api/admin/disputes`, `PATCH /api/admin/disputes/:id`
- **Real-Time Stream**: `GET /api/stream` (SSE events: `request_created`, `request_updated`, `location_updated`, `partner_verified`, `dispute_updated`)

## 4. Security & Non-Functional Compliance
- **Authentication**: Password hashing via `bcryptjs` (salt rounds: 10), stateless signed JWT tokens (`24h` expiry), and role-based route guards (`requireRole`).
- **Performance**: Haversine distance + ETA calculation in O(N) over active verified partners; instant SSE push updates without heavy polling.
- **Portability**: Embedded SQLite via `sql.js` requires zero external database services during local evaluation or containerized cloud deployment.
