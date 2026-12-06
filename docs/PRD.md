# Product Requirements Document (PRD): RoadPulse Assist
## Roadside Vehicle Assistance & Mechanic Booking Platform

### 1. Executive Summary & Context
RoadPulse Assist is a real-time, on-demand roadside assistance and mechanic booking platform designed to connect stranded vehicle owners with nearby verified mechanics and towing fleets. The platform replaces manual phone calls and opaque roadside pricing with upfront price estimates, verified partner profiles, live GPS arrival tracking, and end-to-end service history.

### 2. Problem Statement
Vehicle breakdowns—especially on highways or unfamiliar urban corridors—create stress and costly delays due to:
- Difficulty locating nearby trustworthy mechanics and tow units.
- Unclear service scope and surprise pricing after arrival.
- Delayed towing dispatch and zero visibility into ETA.
- Lack of real-time tracking, service history, and accountability.

### 3. Objectives
- **Primary Objectives:**
  1. Deliver rapid roadside assistance during breakdowns via instant nearby partner matching.
  2. Connect vehicle owners strictly with admin-verified mechanics and towing partners.
  3. Guarantee transparent itemized pricing before dispatch confirmation.
  4. Reduce vehicle downtime and user stress via live status milestones and arrival tracking.
- **Secondary Objectives:**
  1. Build trust through ratings, reviews, and itemized digital invoices.
  2. Maintain auditable service history and dispute resolution workflows.
  3. Support multi-city and highway corridor expansion via modular geospatial radius matching.

### 4. Scope of Work
- **In-Scope (Phase 1):**
  - Desktop & mobile responsive web application (`Owner`, `Mechanic/Towing Partner`, and `Admin` portals).
  - Real-time nearby mechanic discovery using Haversine distance and service radius filtering.
  - Five core emergency categories: Breakdown Repair, Towing Service, Battery Jump-Start, Flat Tire Repair, Fuel Delivery.
  - Real-time request status updates (`requested` → `accepted` → `en_route` → `arrived` → `in_progress` → `completed`).
  - Phase 1 offline settlement (`cash_on_site` / `upi_on_site`) with future-ready `payments` schema and printable invoices.
  - Manual admin dispute resolution and partner verification workflows.
- **Out of Scope (Phase 1 / Future Enhancements):**
  - Native iOS/Android mobile apps with hardware SOS button.
  - Automated online payment gateway checkout (Phase 2).
  - Vehicle insurance claim processing and spare parts inventory management.
  - AI-based traffic ETA and dynamic repair cost estimation.

### 5. Functional Requirements
#### 5.1 Vehicle Owner Features
- Secure registration & login (`JWT` + `bcryptjs`).
- Vehicle Garage CRUD (make, model, year, license plate, fuel type, color).
- Emergency SOS request creation with map pin / GPS detection / highway presets.
- Discovery of nearby verified mechanics showing distance (km), star rating, ETA (mins), and transparent price quote.
- Live GPS route tracking & milestone timeline.
- Printable itemized invoices, post-completion 1–5 star ratings, and dispute submission.

#### 5.2 Mechanic / Towing Partner Features
- Partner registration with trade license & service type (`mechanic`, `towing`, `both`).
- Verification status tracking (`pending`, `verified`, `rejected`) and online/offline availability toggle.
- Custom service catalog & transparent per-km/base pricing matrix.
- Incoming request feed with Accept / Decline actions.
- Live navigation map, GPS progress updates, and step-by-step job status transitions.
- Earnings summary and completed job history ledger.

#### 5.3 Admin Operations Features
- Verification queue to approve, suspend, or reject mechanics and towing partners.
- Live dispatch monitor across all active and historical service requests.
- Service category management (create, edit pricing, enable/disable) and user account management.
- Manual dispute resolution center with resolution notes.
- Real-time KPI reporting & CSV export.

### 6. Key Performance Indicators (KPIs)
| KPI | Definition | Target |
|---|---|---|
| Number of Service Requests | Total SOS requests created across all corridors | Growth MoM |
| Average Response Time | Mean minutes from `created_at` to `accepted_at` | < 5 minutes |
| Service Completion Rate | `completed / (total - cancelled) * 100` | > 92% |
| User Satisfaction Rating | Mean 1–5 star score across submitted reviews | >= 4.7 ★ |
| Partner Acceptance Rate | `accepted / total_requests * 100` | >= 85% |

### 7. Assumptions & Constraints
- **Assumptions:** Partners undergo off-platform KYC/trade license checks before admin approval; users have mobile/browser internet access during breakdowns.
- **Constraints:** No online payment gateway in Phase 1 (settlement occurs on-site via cash/UPI); dispute resolution is handled manually by Admin; fixed Phase 1 delivery timeline.
