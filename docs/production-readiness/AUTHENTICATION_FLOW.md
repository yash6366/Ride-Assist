# RideAssist Authentication Flow

## 1. Registration Flow (4-Digit PIN)
1. Driver enters 10-digit Indian mobile number (`[6-9]\d{9}`), 4-digit PIN, and confirms PIN in `RegisterScreen.tsx`.
2. `rideAssistApi.registerWithPin()` sends `POST /api/v1/auth/register`.
3. Backend validates payload via `driverPinRegisterSchema` (Zod) and rate-limits by IP and phone (`authRateLimiter`, `authAccountRateLimiter`).
4. `authService.registerWithPin()` acquires a per-phone lock (`withKeyLock`), normalizes phone to `+91XXXXXXXXXX`, hashes the PIN with `scrypt`, and executes a transaction (`withTransaction`):
   - Rejects duplicate active accounts with `409 ACCOUNT_ALREADY_EXISTS`.
   - Inserts into `users` (`role = 'driver'`, `is_phone_verified = TRUE`).
   - Provisions one-time 24h free trial via `provisionOneTimeFreeTrial` (subject to `trial_redemptions` phone-hash and per-network daily cap).
   - Seeds `ride_preferences` and `user_platform_preferences`.
   - Creates `user_sessions` row with SHA-256 HMAC hash of refresh token.
5. Android receives `{ accessToken, refreshToken, sessionId, trialGranted, user, subscription }`, saves tokens in `SecureTokenVault` (AndroidKeyStore AES-256-GCM), persists non-secret session snapshot in `AsyncStorage`, and navigates to `DriverProfileSetup` (or `MainTabs` if `profileCompleted`).

## 2. Login Flow
1. Driver enters mobile number + 4-digit PIN in `LoginScreen.tsx` (or taps Guest Login).
2. `POST /api/v1/auth/login` verifies PIN via `scrypt` + `timingSafeEqual`.
3. Failed attempts increment `pin_failed_attempts` and persist via `commitThenThrow`; 5 failures lock the account for 15 minutes (`429 PIN_ACCOUNT_LOCKED`).
4. On success, `pin_failed_attempts` resets to `0`, a new session is created in `user_sessions`, and tokens + user + authoritative subscription are returned.

## 3. Token Lifecycle & Refresh Rotation
- **Access Token**: HS256 JWT (`JWT_ACCESS_TTL=15m`) carrying `sub`, `sid`, `phoneNumber`, `role`, `tokenType: 'access'`.
- **Refresh Token**: HS256 JWT (`JWT_REFRESH_TTL=30d`) carrying `sub`, `sid`, `role`, `tokenType: 'refresh'`.
- **Single-Flight Refresh**: On `401`, `src/services/api.ts` calls `refreshAccessTokenSingleFlight()` (`POST /api/v1/auth/refresh`).
- **Rotation & Reuse Detection**: Backend `refreshSession()` issues a new session ID and tokens, marks the old session `revoked_at = NOW(), replaced_by_session_id = newSid`, and if an already-rotated token is replayed, revokes all active sessions for that user (`401 REFRESH_TOKEN_REUSED`).

## 4. Session Restoration (`bootstrap()`)
1. `SplashScreen` waits for `useAppStore.getState().bootstrap()`.
2. `initializeApiClient()` loads `accessToken` and `refreshToken` from `SecureTokenVault`.
3. If tokens exist:
   - `refreshAll()` calls `ensureValidAccessToken()` (recovering missing access token via `refreshToken` if needed) and fetches `/auth/me`, `/subscriptions/current`, `/rides/preferences`, `/rides/platforms`, `/vehicles`, `/subscriptions/history`.
   - On `401`/`403`, tokens and cached snapshot are cleared and the user is routed to `Login`.
   - On network/timeout error (`status === 0`), the cached snapshot (`@rideassist/ui/cached_session_v1`) is restored so the app remains usable offline.
4. Protected routes are additionally guarded by `AppNavigator.tsx`'s `useEffect` on `[bootstrapping, isAuthenticated]`.

## 5. Logout Flow
1. `ProfileScreen.tsx` triggers `useAppStore.getState().logout()`.
2. Calls `POST /api/v1/auth/logout` to revoke the current `user_sessions` row.
3. Stops `RideAssistForegroundService`, clears active user ID and entitlement lease in native Android, wipes `SecureTokenVault` and `AsyncStorage` user caches, resets Zustand state, and resets navigation to `Login`.
