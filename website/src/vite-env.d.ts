/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Origin of the RideAssist backend, e.g. https://api.rideassist.in (no trailing slash). */
  readonly VITE_API_BASE_URL?: string
  /** Optional public support address shown on the Contact page. */
  readonly VITE_SUPPORT_EMAIL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
