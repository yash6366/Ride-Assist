/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
  /** 'true' = call a cross-origin VITE_API_BASE_URL directly instead of the same-origin /api/v1 proxy */
  readonly VITE_API_DIRECT?: string;
  readonly VITE_APP_NAME?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
