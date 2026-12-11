# RideAssist — Smart Driver Companion & Ride Filtering Platform

RideAssist is an independent companion platform for multi-app ride-hailing drivers (Uber, Rapido, Namma Yatri, Ola, inDrive). It filters permitted ride notifications against a driver's configured minimum fare and never auto-accepts rides or simulates unauthorized interactions inside third-party apps.

## Current Development Status

- **Phase 1 (Complete — Awaiting Review):** Project structure, Git setup, PostgreSQL/Supabase schema & `FORCE ROW LEVEL SECURITY` migrations (`001`–`003`), Express.js TypeScript backend architecture, stateful JWT authentication with refresh rotation & immediate revocation, OTP security (cooldown, lockout, purpose binding, admin OTP block), one-time 24-hour free trial anti-abuse guard, driver profile APIs, and automated Phase 1 tests.
- **Phase 2 (Upcoming):** Subscription enforcement middleware, Razorpay order/verify/webhook idempotency & refund handling, fare filtering engine, ride activity/analytics APIs.
- **Phase 3 (Upcoming):** React Native Android application & all 24 screens.
- **Phase 4 (Upcoming):** Native Android Kotlin Foreground Service, Notification Listener Service, Floating Assistant, Android Keystore, and React Native bridge.
- **Phase 5 (Upcoming):** Responsive Vite + React + TypeScript Admin Dashboard.
- **Phase 6 (Upcoming):** End-to-end verification, Android APK release build, and emulator/device validation.

## Workspace Layout

```text
Rideassist/
├── .env.example
├── .gitignore
├── README.md
├── backend/
│   ├── .env.example
│   ├── package.json
│   ├── tsconfig.json
│   ├── vitest.config.ts
│   ├── migrations/
│   │   ├── 001_initial_schema.sql
│   │   ├── 002_rls_policies.sql
│   │   └── 003_seed_data.sql
│   ├── src/
│   │   ├── app.ts
│   │   ├── index.ts
│   │   ├── config/
│   │   ├── controllers/
│   │   ├── middleware/
│   │   ├── models/
│   │   ├── routes/
│   │   ├── services/
│   │   └── utils/
│   └── tests/
│       └── phase1.auth.test.ts
└── admin-dashboard/
    └── .env.example
```

## Phase 1 Backend Quick Start

```powershell
cd backend
Copy-Item .env.example .env
npm install
npm run typecheck
npm run build
npm test
```

### Applying Migrations to Live PostgreSQL / Supabase

```powershell
cd backend
# Configure DATABASE_URL in backend/.env first
npm run migrate
```
