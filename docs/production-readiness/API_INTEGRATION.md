# RideAssist API Integration & Contract Mapping

Base URL (Production): `https://ride-assist-dz9a.onrender.com/api/v1`

All authenticated endpoints require `Authorization: Bearer <accessToken>` and return `{ success: true, data: ... }` or `{ success: false, error: { code, message, details? } }`.

## 1. Authentication (`/api/v1/auth`)
| Method | Endpoint | Android Caller (`src/services/api.ts`) | Auth | Backend Validation |
|---|---|---|---|---|
| POST | `/auth/register` | `registerWithPin` | Public | `driverPinRegisterSchema` |
| POST | `/auth/login` | `loginWithPin` | Public | `driverPinLoginSchema` |
| POST | `/auth/guest` | `guestLogin` | Public | `guestLoginSchema` |
| POST | `/auth/refresh` | `refreshAccessTokenSingleFlight` | Public | `refreshSessionSchema` |
| POST | `/auth/change-pin` | `changePin` | `requireAuth`, `driver` | `driverChangePinSchema` |
| POST | `/auth/logout` | `logout` | `requireAuth` | `logoutSchema` |
| POST | `/auth/logout-all` | `logoutAll` | `requireAuth` | - |
| GET | `/auth/me` | `getMe` | `requireAuth` | - |
| PUT | `/auth/profile` | `updateProfile` | `requireAuth` | `driverProfileSchema` |
| DELETE | `/auth/account` | `deleteAccount` | `requireAuth`, `driver` | - |

## 2. Subscriptions (`/api/v1/subscriptions`)
| Method | Endpoint | Android Caller | Auth | Notes |
|---|---|---|---|---|
| GET | `/subscriptions/plans` | `getSubscriptionPlans` | Public | Returns trial, monthly_199, yearly_1999 |
| GET | `/subscriptions/current` | `getCurrentSubscription` | `requireAuth` | Returns authoritative status + ES256 signed lease |
| GET | `/subscriptions/history` | `getSubscriptionHistory` | `requireAuth` | - |
| POST | `/subscriptions/cancel` | `cancelSubscription` | `requireRegisteredDriver` | `cancelSubscriptionSchema` |
| POST | `/subscriptions/redeem-coupon` | `redeemCoupon` | `requireRegisteredDriver` | `redeemCouponSchema` |

## 3. Rides & Preferences (`/api/v1/rides`)
| Method | Endpoint | Android Caller | Auth | Subscription Gate |
|---|---|---|---|---|
| GET | `/rides/preferences` | `getPreferences` | `requireAuth` | No |
| PATCH | `/rides/preferences` | `updatePreferences` | `requireAuth` | `requireActiveSubscriptionForPremiumPreferences` |
| GET | `/rides/platforms` | `getPlatforms` | `requireAuth` | No |
| GET | `/rides/platforms/capabilities` | `getPlatformCapabilities` | `requireAuth` | No |
| PATCH | `/rides/platforms/:platformId` | `updatePlatformPreference` | `requireAuth` | `requireActiveSubscription` |
| POST | `/rides/notifications` | `ingestRideNotification` | `requireAuth` | `requireActiveSubscription` |
| POST | `/rides/notifications/batch` | `ingestRideNotificationBatch` | `requireAuth` | `requireActiveSubscription` |
| GET | `/rides/activity` | `getRideActivity` | `requireAuth` | `requireActiveSubscription` |
| PATCH | `/rides/activity/:activityId` | `updateRideActivityStatus` | `requireAuth` | `requireActiveSubscription` |
| GET | `/rides/analytics` | `getAnalytics` | `requireAuth` | `requireActiveSubscription` |
| POST | `/rides/alerts/snooze` | `snoozeAlerts` | `requireAuth` | `requireActiveSubscription` |
| GET | `/rides/diagnostics/export` | `getOperationalDiagnosticsExport` | `requireAuth` | No |

## 4. Vehicles, Payments & Support
- **Vehicles**: `GET /vehicles`, `POST /vehicles`, `PATCH /vehicles/:vehicleId`, `DELETE /vehicles/:vehicleId` (mutations require `requireRegisteredDriver`).
- **Payments**: `GET /payments/history`, `GET /payments/orders/:orderId/status`.
- **Support**: `GET /support/tickets`, `POST /support/tickets` (`requireRegisteredDriver`).
- **Health**: `GET /health`, `GET /health/live`, `GET /health/ready`.
