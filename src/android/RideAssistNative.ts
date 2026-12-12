import { NativeEventEmitter, NativeModules, Platform } from 'react-native';
import {
  AndroidPermissionStatus,
  RideOpportunityEvent,
  SignedEntitlementLease,
} from '../types';
import AsyncStorage from '@react-native-async-storage/async-storage';

const INSTALL_ID_KEY = 'rideassist.installId';

export async function getOrCreateInstallId(): Promise<string> {
  const existing = await AsyncStorage.getItem(INSTALL_ID_KEY).catch(() => null);
  if (existing && existing.length >= 8) return existing;
  const id = 'install-' + 'xxxxxxxxxxxx4xxxyxxxxxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
  await AsyncStorage.setItem(INSTALL_ID_KEY, id).catch(() => undefined);
  return id;
}

interface RideAssistNativeModuleSpec {
  getAppConfig(): Promise<{ apiBaseUrl: string; appEnv: string }>;
  getDeviceId?(): Promise<string>;
  getPermissionStatus(): Promise<AndroidPermissionStatus>;
  getDiagnosticSummary?(): Promise<{
    validCount: number;
    incompleteCount: number;
    unsupportedCount: number;
    promotionalCount: number;
    invalidFareCount: number;
    duplicateCount: number;
    lastStatus: string | null;
    lastPlatformSlug: string | null;
    lastTimestampMs: number;
  }>;
  requestOverlayPermission(): Promise<boolean>;
  openNotificationListenerSettings(): Promise<boolean>;
  requestNotificationListenerRebind?(): Promise<boolean>;
  requestPostNotificationsPermission(): Promise<boolean>;
  requestLocationPermission(): Promise<boolean>;
  getCurrentLocationName(): Promise<string>;
  syncAssistantConfig(config: {
    minimumFareInr: number;
    maximumFareInr?: number | null;
    fareComparisonMethod: 'gte' | 'gt' | 'eq';
    notificationDelaySeconds: number;
    locationFilterEnabled: boolean;
    fromLocation: string | null;
    toLocation: string | null;
    minimumFarePerKmInr?: number | null;
    maxDistanceKm?: number | null;
    maxPickupDistanceKm?: number | null;
    minTripDistanceKm?: number | null;
    minEarningsPerHourInr?: number | null;
    preferredRideCategories?: string[];
    maxDurationMin?: number | null;
    minimumOpportunityScore?: number;
    filterConfigured: boolean;
    assistantActive: boolean;
    floatingOverlayEnabled: boolean;
    enabledPackages: string[];
    soundAlertsEnabled: boolean;
    vibrationAlertsEnabled: boolean;
    quietHoursEnabled?: boolean;
    quietHoursStart?: string | null;
    quietHoursEnd?: string | null;
    alertSnoozeMinutes?: number;
    lockscreenPrivacyMode?: boolean;
    diagnosticModeEnabled?: boolean;
    autoAcceptAuthorized?: boolean;
    voiceAnnouncementsEnabled?: boolean;
    voiceConfirmationEnabled?: boolean;
    accessibilityConsentAccepted?: boolean;
  }): Promise<boolean>;
  openAccessibilitySettings?(): Promise<boolean>;
  requestAudioPermission?(): Promise<boolean>;
  triggerEmergencyStop?(): Promise<boolean>;
  clearEmergencyStop?(): Promise<boolean>;
  speakAnnouncement?(text: string): Promise<boolean>;
  getCurrentRideState?(): Promise<{
    emergencyStopped: boolean;
    state: string;
    requestId?: string;
    platformName?: string;
    packageName?: string;
    fareInr?: number;
    stateReason?: string;
    source?: string;
    screenType?: string;
    hasAcceptAction?: boolean;
  }>;
  openPartnerApp?(packageName: string): Promise<boolean>;
  snoozeAlerts?(minutes: number): Promise<number>;
  clearAlertSnooze?(): Promise<boolean>;
  getPlatformCapabilities?(): Promise<Array<{ platformSlug: string; displayName: string; packageNames: string[]; supportsNotificationDetection: boolean; supportsOfficialApi: boolean; supportsAuthorizedAcceptance: boolean; integrationMode: string; integrationStatus: string; parserVersion: string; limitations: string }>>;
  getInstalledPlatformStatuses?(): Promise<Array<{ platformSlug: string; installed: boolean; installedPackageName: string | null }>>;
  getDiagnosticExport?(): Promise<Record<string, unknown>>;
  setActiveUserId(userId: string | null): Promise<boolean>;
  syncEntitlementLease(lease: {
    version: number;
    algorithm: string;
    leaseId: string;
    userId: string;
    subscriptionId: string | null;
    hasAccess: boolean;
    issuedAtMs: number;
    serverNowMs: number;
    expiresAtMs: number;
    remainingSeconds: number;
    maxOfflineGraceSeconds: number;
    planCode: string;
    status: string;
    signature: string;
    expectedUserId?: string | null;
  }): Promise<boolean>;
  clearEntitlementLease(): Promise<boolean>;
  startFloatingAssistant(): Promise<boolean>;
  stopFloatingAssistant(): Promise<boolean>;
  openRideApp(packageName: string): Promise<boolean>;
  triggerLocalAlertPreview(payload: {
    platformName: string;
    packageName: string;
    fareInr: number;
    pickupInfo: string;
    dropInfo: string;
  }): Promise<boolean>;
  saveSecureItem(key: string, value: string): Promise<boolean>;
  getSecureItem(key: string): Promise<string | null>;
  removeSecureItem(key: string): Promise<boolean>;
  clearSecureVault(): Promise<boolean>;
  addListener?(eventName: string): void;
  removeListeners?(count: number): void;
}

const nativeModule: RideAssistNativeModuleSpec | undefined =
  Platform.OS === 'android' ? NativeModules.RideAssistModule : undefined;

const emitter = nativeModule ? new NativeEventEmitter(NativeModules.RideAssistModule) : null;

export const RideAssistNative = {
  isAvailable(): boolean {
    return Platform.OS === 'android' && Boolean(nativeModule);
  },

  async getAppConfig(): Promise<{ apiBaseUrl: string; appEnv: string } | null> {
    if (!nativeModule) return null;
    try {
      return await nativeModule.getAppConfig();
    } catch {
      return null;
    }
  },

  async getDeviceId(): Promise<string> {
    if (nativeModule?.getDeviceId) {
      try {
        const id = await nativeModule.getDeviceId();
        if (id && id.trim().length >= 8) {
          return id.trim();
        }
      } catch {
        // fallback below
      }
    }
    // Never a shared constant (that merged every such device into one guest account): per-install random ID.
    return getOrCreateInstallId();
  },

  async getPermissionStatus(): Promise<AndroidPermissionStatus> {
    if (!nativeModule) {
      return {
        overlayPermissionGranted: false,
        notificationListenerGranted: false,
        notificationListenerConnected: false,
        postNotificationsGranted: false,
        floatingServiceRunning: false,
        operationalState: 'off',
        entitlementValid: false,
      };
    }
    try {
      return await nativeModule.getPermissionStatus();
    } catch {
      return {
        overlayPermissionGranted: false,
        notificationListenerGranted: false,
        notificationListenerConnected: false,
        postNotificationsGranted: false,
        floatingServiceRunning: false,
        operationalState: 'off',
        entitlementValid: false,
      };
    }
  },

  async getDiagnosticSummary() {
    if (!nativeModule || !nativeModule.getDiagnosticSummary) return null;
    try {
      return await nativeModule.getDiagnosticSummary();
    } catch {
      return null;
    }
  },

  async requestOverlayPermission(): Promise<boolean> {
    if (!nativeModule) return false;
    return nativeModule.requestOverlayPermission();
  },

  async openNotificationListenerSettings(): Promise<boolean> {
    if (!nativeModule) return false;
    return nativeModule.openNotificationListenerSettings();
  },

  async requestNotificationListenerRebind(): Promise<boolean> {
    if (!nativeModule || !nativeModule.requestNotificationListenerRebind) return false;
    try {
      return await nativeModule.requestNotificationListenerRebind();
    } catch {
      return false;
    }
  },

  async requestPostNotificationsPermission(): Promise<boolean> {
    if (!nativeModule) return false;
    return nativeModule.requestPostNotificationsPermission();
  },

  async requestLocationPermission(): Promise<boolean> {
    if (!nativeModule) return false;
    return nativeModule.requestLocationPermission();
  },

  async getCurrentLocationName(): Promise<string> {
    if (!nativeModule) {
      throw new Error('Current location lookup requires an Android device.');
    }
    return nativeModule.getCurrentLocationName();
  },

  async syncAssistantConfig(config: {
    minimumFareInr: number;
    maximumFareInr?: number | null;
    fareComparisonMethod: 'gte' | 'gt' | 'eq';
    notificationDelaySeconds: number;
    locationFilterEnabled: boolean;
    fromLocation: string | null;
    toLocation: string | null;
    minimumFarePerKmInr?: number | null;
    maxDistanceKm?: number | null;
    maxPickupDistanceKm?: number | null;
    minTripDistanceKm?: number | null;
    minEarningsPerHourInr?: number | null;
    preferredRideCategories?: string[];
    maxDurationMin?: number | null;
    minimumOpportunityScore?: number;
    filterConfigured: boolean;
    assistantActive: boolean;
    floatingOverlayEnabled: boolean;
    enabledPackages: string[];
    soundAlertsEnabled: boolean;
    vibrationAlertsEnabled: boolean;
    quietHoursEnabled?: boolean;
    quietHoursStart?: string | null;
    quietHoursEnd?: string | null;
    alertSnoozeMinutes?: number;
    lockscreenPrivacyMode?: boolean;
    diagnosticModeEnabled?: boolean;
    autoAcceptAuthorized?: boolean;
    voiceAnnouncementsEnabled?: boolean;
    voiceConfirmationEnabled?: boolean;
    accessibilityConsentAccepted?: boolean;
  }): Promise<boolean> {
    if (!nativeModule) return false;
    return nativeModule.syncAssistantConfig(config);
  },

  async openAccessibilitySettings(): Promise<boolean> {
    if (!nativeModule || !nativeModule.openAccessibilitySettings) return false;
    return nativeModule.openAccessibilitySettings();
  },

  async requestAudioPermission(): Promise<boolean> {
    if (!nativeModule || !nativeModule.requestAudioPermission) return false;
    return nativeModule.requestAudioPermission();
  },

  async triggerEmergencyStop(): Promise<boolean> {
    if (!nativeModule || !nativeModule.triggerEmergencyStop) return false;
    return nativeModule.triggerEmergencyStop();
  },

  async clearEmergencyStop(): Promise<boolean> {
    if (!nativeModule || !nativeModule.clearEmergencyStop) return false;
    return nativeModule.clearEmergencyStop();
  },

  async speakAnnouncement(text: string): Promise<boolean> {
    if (!nativeModule || !nativeModule.speakAnnouncement) return false;
    return nativeModule.speakAnnouncement(text);
  },

  async getCurrentRideState(): Promise<{
    emergencyStopped: boolean;
    state: string;
    requestId?: string;
    platformName?: string;
    packageName?: string;
    fareInr?: number;
    stateReason?: string;
    source?: string;
    screenType?: string;
    hasAcceptAction?: boolean;
  } | null> {
    if (!nativeModule || !nativeModule.getCurrentRideState) return null;
    try {
      return await nativeModule.getCurrentRideState();
    } catch {
      return null;
    }
  },

  async setActiveUserId(userId: string | null): Promise<boolean> {
    if (!nativeModule) return false;
    return nativeModule.setActiveUserId(userId);
  },

  async syncEntitlementLease(
    lease: SignedEntitlementLease | null,
    expectedUserId?: string | null
  ): Promise<boolean> {
    if (!nativeModule) return false;
    if (!lease || !lease.hasAccess || !lease.signature) {
      return nativeModule.clearEntitlementLease();
    }
    return nativeModule.syncEntitlementLease({
      version: lease.version,
      algorithm: lease.algorithm,
      leaseId: lease.leaseId,
      userId: lease.userId,
      subscriptionId: lease.subscriptionId,
      hasAccess: lease.hasAccess,
      issuedAtMs: lease.issuedAtMs,
      serverNowMs: lease.serverNowMs,
      expiresAtMs: lease.expiresAtMs,
      remainingSeconds: lease.remainingSeconds,
      maxOfflineGraceSeconds: lease.maxOfflineGraceSeconds,
      planCode: lease.planCode,
      status: lease.status,
      signature: lease.signature,
      expectedUserId: expectedUserId ?? lease.userId,
    });
  },

  async clearEntitlementLease(): Promise<boolean> {
    if (!nativeModule) return false;
    return nativeModule.clearEntitlementLease();
  },

  async startFloatingAssistant(): Promise<boolean> {
    if (!nativeModule) return false;
    return nativeModule.startFloatingAssistant();
  },

  async stopFloatingAssistant(): Promise<boolean> {
    if (!nativeModule) return false;
    return nativeModule.stopFloatingAssistant();
  },

  async openRideApp(packageName: string): Promise<boolean> {
    if (!nativeModule) return false;
    return nativeModule.openRideApp(packageName);
  },

  async openPartnerApp(packageName: string): Promise<boolean> {
    if (!nativeModule) return false;
    if (nativeModule.openPartnerApp) {
      return nativeModule.openPartnerApp(packageName);
    }
    return nativeModule.openRideApp(packageName);
  },

  async snoozeAlerts(minutes: number): Promise<number> {
    if (!nativeModule?.snoozeAlerts) return 0;
    return nativeModule.snoozeAlerts(minutes);
  },

  async clearAlertSnooze(): Promise<boolean> {
    if (!nativeModule?.clearAlertSnooze) return false;
    return nativeModule.clearAlertSnooze();
  },

  async getPlatformCapabilities() {
    if (!nativeModule?.getPlatformCapabilities) return [];
    return nativeModule.getPlatformCapabilities();
  },

  async getInstalledPlatformStatuses() {
    if (!nativeModule?.getInstalledPlatformStatuses) return [];
    return nativeModule.getInstalledPlatformStatuses();
  },

  async getDiagnosticExport(): Promise<Record<string, unknown> | null> {
    if (!nativeModule?.getDiagnosticExport) return null;
    return nativeModule.getDiagnosticExport();
  },

  async triggerLocalAlertPreview(payload: {
    platformName: string;
    packageName: string;
    fareInr: number;
    pickupInfo: string;
    dropInfo: string;
  }): Promise<boolean> {
    if (!nativeModule) return false;
    return nativeModule.triggerLocalAlertPreview(payload);
  },

  async saveSecureItem(key: string, value: string): Promise<boolean> {
    if (!nativeModule) return false;
    return nativeModule.saveSecureItem(key, value);
  },

  async getSecureItem(key: string): Promise<string | null> {
    if (!nativeModule) return null;
    return nativeModule.getSecureItem(key);
  },

  async removeSecureItem(key: string): Promise<boolean> {
    if (!nativeModule) return false;
    return nativeModule.removeSecureItem(key);
  },

  async clearSecureVault(): Promise<boolean> {
    if (!nativeModule) return false;
    return nativeModule.clearSecureVault();
  },

  subscribeToRideNotifications(cb: (event: RideOpportunityEvent) => void): () => void {
    if (!emitter) return () => undefined;
    const sub = emitter.addListener('RideAssistNotificationDetected', cb);
    return () => sub.remove();
  },

  subscribeToAssistantToggle(
    cb: (payload: { active: boolean; keepOverlayOpen?: boolean }) => void
  ): () => void {
    if (!emitter) return () => undefined;
    const sub = emitter.addListener('RideAssistOverlayToggled', cb);
    return () => sub.remove();
  },

  subscribeToOverlayStateChanged(
    cb: (payload: { running: boolean; active?: boolean }) => void
  ): () => void {
    if (!emitter) return () => undefined;
    const sub = emitter.addListener('RideAssistOverlayStateChanged', cb);
    return () => sub.remove();
  },

  subscribeToFareUpdated(cb: (payload: { minimumFareInr: number }) => void): () => void {
    if (!emitter) return () => undefined;
    const sub = emitter.addListener('RideAssistFareUpdated', cb);
    return () => sub.remove();
  },

  subscribeToListenerState(cb: (payload: { connected: boolean }) => void): () => void {
    if (!emitter) return () => undefined;
    const sub = emitter.addListener('RideAssistListenerStateChanged', cb);
    return () => sub.remove();
  },
};
