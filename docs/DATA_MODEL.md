# Data Requirements & Entity-Relationship Model — RoadPulse Assist

## 1. Core Entities

| Entity | Table Name | Key Columns | Purpose |
|---|---|---|---|
| **Users** | `users` | `id`, `name`, `email`, `phone`, `password_hash`, `role`, `is_active`, `created_at` | Stores Vehicle Owners (`owner`), Mechanic/Towing Partners (`mechanic`), and Platform Admins (`admin`). |
| **Vehicles** | `vehicles` | `id`, `user_id`, `make`, `model`, `year`, `license_plate`, `fuel_type`, `color`, `created_at` | Stores registered vehicles owned by users for fast emergency dispatch. |
| **Service Requests** | `service_requests` | `id`, `request_code`, `user_id`, `vehicle_id`, `service_id`, `mechanic_id`, `pickup_lat`, `pickup_lng`, `pickup_address`, `dropoff_address`, `issue_notes`, `status`, `distance_km`, `eta_minutes`, `quoted_price`, `final_price`, `mechanic_lat`, `mechanic_lng`, `accepted_at`, `arrived_at`, `completed_at`, `created_at` | Core transactional record tracking every roadside breakdown, towing, jump-start, flat tire, or fuel request and its live job status. |
| **Services** | `services` | `id`, `slug`, `name`, `description`, `base_price`, `per_km_rate`, `estimated_duration_min`, `icon`, `is_active` | Catalog of roadside assistance categories and transparent base/per-km rates. |
| **Locations** | `locations` | `id`, `entity_type`, `entity_id`, `lat`, `lng`, `address`, `landmark`, `updated_at` | Geospatial coordinates and street landmarks for partner base hubs, live mechanic units, and breakdown sites. |
| **Payments (future-ready)** | `payments` | `id`, `request_id`, `amount`, `currency`, `payment_mode`, `status`, `invoice_number`, `created_at` | Phase 1 settles offline (`cash_on_site` / `upi_on_site`); schema supports Phase 2 online gateway fields (`online_phase2_placeholder`) without breaking migrations. |

Supporting operational tables: `mechanic_profiles`, `mechanic_services`, `request_events`, `reviews`, and `disputes`.

## 2. Entity-Relationship Diagram

```mermaid
erDiagram
    USERS ||--o{ VEHICLES : owns
    USERS ||--o{ SERVICE_REQUESTS : submits
    USERS ||--o| MECHANIC_PROFILES : operates
    VEHICLES ||--o{ SERVICE_REQUESTS : involves
    SERVICES ||--o{ SERVICE_REQUESTS : categorizes
    MECHANIC_PROFILES ||--o{ SERVICE_REQUESTS : fulfills
    SERVICE_REQUESTS ||--o| PAYMENTS : generates
    SERVICE_REQUESTS ||--o{ REQUEST_EVENTS : logs
    SERVICE_REQUESTS ||--o| REVIEWS : receives
    SERVICE_REQUESTS ||--o{ DISPUTES : flags
```

## 3. Sample Service Request Data

```json
{
  "request_code": "RP-1043",
  "user_id": 2,
  "vehicle_details": {
    "make": "Honda",
    "model": "City ZX",
    "year": 2022,
    "license_plate": "KA-05-NB-3341",
    "fuel_type": "Petrol"
  },
  "service_type": "Flat Tire Repair",
  "breakdown_location": {
    "address": "HAL Old Airport Road, Near Wind Tunnel Junction",
    "lat": 12.9562,
    "lng": 77.6495,
    "dropoff_address": null
  },
  "job_status": "en_route"
}
```

### Valid `job_status` Lifecycle Transitions
1. `requested` — User submitted emergency request
2. `accepted` — Verified mechanic/towing unit accepted dispatch
3. `en_route` — Partner unit driving to breakdown coordinates
4. `arrived` — Partner arrived on site (`distance_km = 0`, `eta_minutes = 0`)
5. `in_progress` — On-site repair or vehicle loading underway
6. `completed` — Job finished, offline settlement recorded, ready for review
7. `cancelled` — Request cancelled prior to completion
