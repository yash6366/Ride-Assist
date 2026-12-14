export const PRESET_MINIMUM_FARES = [100, 150, 200, 250, 300, 350, 400, 500] as const;

export const NOTIFICATION_DELAY_OPTIONS = [1, 2, 3, 4, 5] as const;

export const FARE_COMPARISON_OPTIONS = [
  {
    value: 'gte' as const,
    symbol: '≥',
    title: 'Greater than or equal to (≥)',
    shortLabel: '≥ Min Fare',
  },
  {
    value: 'gt' as const,
    symbol: '>',
    title: 'Greater than (>)',
    shortLabel: '> Min Fare',
  },
  {
    value: 'eq' as const,
    symbol: '=',
    title: 'Equal to (=)',
    shortLabel: '= Exact Fare',
  },
] as const;

export const VEHICLE_TYPE_OPTIONS = [
  { value: 'auto', label: 'Auto Rickshaw' },
  { value: 'bike', label: 'Bike / Scooter' },
  { value: 'cab_mini', label: 'Mini Cab' },
  { value: 'cab_sedan', label: 'Sedan Cab' },
  { value: 'cab_suv', label: 'SUV / XL' },
  { value: 'ev', label: 'Electric Vehicle (EV)' },
  { value: 'other', label: 'Other Commercial' },
] as const;

export const SUPPORTED_PLATFORM_CATALOG = [
  {
    slug: 'uber',
    name: 'Uber Driver',
    androidPackageName: 'com.ubercab.driver',
    brandColor: '#111827',
  },
  {
    slug: 'rapido',
    name: 'Rapido Captain',
    androidPackageName: 'com.rapido.rider',
    brandColor: '#F59E0B',
  },
  {
    slug: 'namma_yatri',
    name: 'Namma Yatri Driver',
    androidPackageName: 'in.juspay.nammayatripartner',
    brandColor: '#10B981',
  },
  {
    slug: 'ola',
    name: 'Ola Driver',
    androidPackageName: 'com.olacabs.oladriver',
    brandColor: '#65A30D',
  },
  {
    slug: 'indrive',
    name: 'inDrive Driver',
    androidPackageName: 'sinet.startup.inDriver',
    brandColor: '#16A34A',
  },
  {
    slug: 'porter',
    name: 'Porter Partner',
    androidPackageName: 'com.theporter.android.driverapp',
    brandColor: '#1D4ED8',
  },
] as const;

/**
 * Beta release flag: when true, all RideAssist features are unlocked for free until the next update
 * while keeping all subscription & entitlement code intact. Set to false in the next release to
 * re-enable subscription gating.
 */
export const FREE_BETA_MODE = true;

export const DEFAULT_API_BASE_URL = 'https://ride-assist-dz9a.onrender.com/api/v1';

/**
 * Public website where drivers buy a Monthly/Yearly plan and receive a 6-digit activation code.
 * Leave empty to hide the "Open Subscription Website" button.
 */
export const SUBSCRIPTION_WEBSITE_URL = 'https://rideassist-theta.vercel.app';

export const UI_PREF_KEYS = {
  ONBOARDING_DONE: '@rideassist/ui/onboarding_done',
  THEME_MODE: '@rideassist/ui/theme_mode',
  API_BASE_URL: '@rideassist/ui/api_base_url',
  FILTER_CONFIG: '@rideassist/ui/fare_location_filter_v1',
  LOCAL_VEHICLES: '@rideassist/ui/local_vehicles_v1',
} as const;

export const SECURE_VAULT_KEYS = {
  ACCESS_TOKEN: 'auth_access_token',
  REFRESH_TOKEN: 'auth_refresh_token',
} as const;
