import { RideAssistNative } from '../android/RideAssistNative';
import { SECURE_VAULT_KEYS } from '../constants/config';

/**
 * Hardware-backed Android Keystore AES-256-GCM token vault.
 * Never persists JWT access or refresh tokens in plaintext AsyncStorage.
 * Falls back to in-memory-only Map during Jest tests or non-Android environments.
 */
const memoryFallback = new Map<string, string>();

export const SecureTokenVault = {
  async saveTokens(accessToken: string, refreshToken: string): Promise<void> {
    memoryFallback.set(SECURE_VAULT_KEYS.ACCESS_TOKEN, accessToken);
    memoryFallback.set(SECURE_VAULT_KEYS.REFRESH_TOKEN, refreshToken);
    if (RideAssistNative.isAvailable()) {
      await Promise.all([
        RideAssistNative.saveSecureItem(SECURE_VAULT_KEYS.ACCESS_TOKEN, accessToken),
        RideAssistNative.saveSecureItem(SECURE_VAULT_KEYS.REFRESH_TOKEN, refreshToken),
      ]);
    }
  },

  async loadTokens(): Promise<{ accessToken: string | null; refreshToken: string | null }> {
    if (RideAssistNative.isAvailable()) {
      const [accessToken, refreshToken] = await Promise.all([
        RideAssistNative.getSecureItem(SECURE_VAULT_KEYS.ACCESS_TOKEN),
        RideAssistNative.getSecureItem(SECURE_VAULT_KEYS.REFRESH_TOKEN),
      ]);
      if (accessToken) memoryFallback.set(SECURE_VAULT_KEYS.ACCESS_TOKEN, accessToken);
      if (refreshToken) memoryFallback.set(SECURE_VAULT_KEYS.REFRESH_TOKEN, refreshToken);
      return { accessToken, refreshToken };
    }
    return {
      accessToken: memoryFallback.get(SECURE_VAULT_KEYS.ACCESS_TOKEN) ?? null,
      refreshToken: memoryFallback.get(SECURE_VAULT_KEYS.REFRESH_TOKEN) ?? null,
    };
  },

  async clearTokens(): Promise<void> {
    memoryFallback.clear();
    if (RideAssistNative.isAvailable()) {
      await RideAssistNative.clearSecureVault().catch(() => undefined);
    }
  },
};
