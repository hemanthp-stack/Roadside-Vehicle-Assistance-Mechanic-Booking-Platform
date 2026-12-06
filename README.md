# RoadPulse Assist — Roadside Vehicle Assistance & Mechanic Booking Platform

A full-stack, deployment-ready web application connecting vehicle owners experiencing breakdowns with nearby verified mechanics and towing services, featuring transparent upfront pricing, real-time tracking, and dedicated Owner, Partner, and Admin dashboards.

## Key Features
- **Vehicle Owner Portal**: Register/login, manage vehicles, request 5 roadside assistance services (`Breakdown Repair`, `Towing Service`, `Battery Jump-Start`, `Flat Tire Repair`, `Fuel Delivery`), discover nearby verified mechanics with distance/ETA/ratings/pricing, track arrival live on an interactive map, view/print itemized invoices, submit ratings, and raise disputes.
- **Mechanic & Towing Partner Console**: Manage service profile & coverage radius, customize per-service pricing, toggle availability, accept/decline incoming requests, simulate/update GPS location & job status (`accepted` → `en_route` → `arrived` → `in_progress` → `completed`), and track earnings.
- **Admin Operations Dashboard**: Real-time KPIs (Requests, Avg Response Time, Completion Rate, Satisfaction Rating, Acceptance Rate, Revenue), partner verification queue, live request monitor, manual dispute resolution, user & service category management, and CSV report export.

## Demo Accounts (Password: `Demo@123`)
| Role | Email | Notes |
|---|---|---|
| Vehicle Owner | `owner@roadpulse.demo` | 2 seeded vehicles + historical request |
| Verified Mechanic & Tow | `mechanic@roadpulse.demo` | Rajesh Rapid Roadside & Towing |
| Verified Mechanic | `karthik@roadpulse.demo` | QuickFix Highway Rescue |
| Pending Partner | `pending@roadpulse.demo` | Awaiting Admin verification |
| Platform Admin | `admin@roadpulse.demo` | Full KPIs, Verification & Disputes |

## Quick Start
```bash
npm install
npm run dev       # Starts Express API (:4000) + Vite React UI (:5173)
```

## Production Build & Deployment
```bash
npm run build     # Builds React SPA into dist/
npm start         # Serves API + built SPA on PORT (default 4000)
```

### Run Automated Tests
```bash
npm test          # Runs end-to-end API integration test suite
```

## Documentation
- [Product Requirements Document (PRD)](docs/PRD.md)
- [Technical Architecture & API Specification](docs/TECHNICAL_ARCHITECTURE.md)
