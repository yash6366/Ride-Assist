import React, { useEffect } from 'react';
import { AppState } from 'react-native';
import {
  DarkTheme,
  DefaultTheme,
  NavigationContainer,
  createNavigationContainerRef,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { RootStackParamList } from './types';
import { useTheme } from '../context/ThemeContext';
import { useAppStore } from '../store/useAppStore';
import { recordLocalOffer } from '../services/localOfferHistory';
import { RideAssistNative } from '../android/RideAssistNative';
import { MainTabNavigator } from './MainTabNavigator';
import { startEntitlementKeepAlive } from '../services/entitlementKeepAlive';

import { SplashScreen } from '../screens/onboarding/SplashScreen';
import { WelcomeScreen } from '../screens/onboarding/WelcomeScreen';
import { OnboardingScreen } from '../screens/onboarding/OnboardingScreen';
import { LoginScreen } from '../screens/auth/LoginScreen';
import { RegisterScreen } from '../screens/auth/RegisterScreen';
import { DriverProfileSetupScreen } from '../screens/auth/DriverProfileSetupScreen';
import { RideAssistantScreen } from '../screens/rides/RideAssistantScreen';
import { FareFilterScreen } from '../screens/rides/FareFilterScreen';
import { FloatingAssistantScreen } from '../screens/rides/FloatingAssistantScreen';
import { PlatformManagementScreen } from '../screens/platforms/PlatformManagementScreen';
import { RideActivityScreen } from '../screens/rides/RideActivityScreen';
import { OpportunityDetailScreen } from '../screens/rides/OpportunityDetailScreen';
import { AnalyticsScreen } from '../screens/rides/AnalyticsScreen';
import { SubscriptionPlansScreen } from '../screens/subscriptions/SubscriptionPlansScreen';
import { RedeemCouponScreen } from '../screens/subscriptions/RedeemCouponScreen';
import { SubscriptionSuccessScreen } from '../screens/subscriptions/SubscriptionSuccessScreen';
import { PaymentHistoryScreen } from '../screens/payments/PaymentHistoryScreen';
import { SettingsScreen } from '../screens/settings/SettingsScreen';
import { HelpSupportScreen } from '../screens/settings/HelpSupportScreen';
import { PrivacyPolicyScreen } from '../screens/settings/PrivacyPolicyScreen';
import { TermsConditionsScreen } from '../screens/settings/TermsConditionsScreen';

const Stack = createNativeStackNavigator<RootStackParamList>();
export const navigationRef = createNavigationContainerRef<RootStackParamList>();

export const AppNavigator: React.FC = () => {
  const { isDark, palette } = useTheme();
  const bootstrap = useAppStore((s) => s.bootstrap);
  const bootstrapping = useAppStore((s) => s.bootstrapping);
  const isAuthenticated = useAppStore((s) => s.isAuthenticated);
  const refreshPermissions = useAppStore((s) => s.refreshPermissions);
  const refreshSubscription = useAppStore((s) => s.refreshSubscription);
  const assistantActive = useAppStore((s) => s.preferences.assistantActive);
  const ingestRideNotification = useAppStore((s) => s.ingestRideNotification);
  const setLatestOpportunity = useAppStore((s) => s.setLatestOpportunity);
  const toggleAssistant = useAppStore((s) => s.toggleAssistant);
  const syncOverlayStateFromNative = useAppStore((s) => s.syncOverlayStateFromNative);
  const updateMinimumFare = useAppStore((s) => s.updateMinimumFare);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  // Enforce mandatory authentication gate if session expires/revokes while on protected screens
  useEffect(() => {
    if (bootstrapping || isAuthenticated || !navigationRef.isReady()) return;
    const current = navigationRef.getCurrentRoute()?.name;
    const publicRoutes = new Set(['Splash', 'Welcome', 'Onboarding', 'Login', 'Register']);
    if (current && !publicRoutes.has(current)) {
      navigationRef.reset({ index: 0, routes: [{ name: 'Login' }] });
    }
  }, [bootstrapping, isAuthenticated]);

  useEffect(() => {
    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void refreshPermissions();
        void useAppStore.getState().flushOfferBuffer().catch(() => undefined);
      }
    });

    const unsubNotif = RideAssistNative.subscribeToRideNotifications((event) => {
      if (event.isEligible) {
        setLatestOpportunity(event);
      }
      const ownerId = useAppStore.getState().user?.id;
      if (ownerId) {
        // On-phone last-50 list: works without network.
        void recordLocalOffer(ownerId, event).catch(() => undefined);
      }
      void ingestRideNotification({
        platformSlug: event.platformSlug ?? undefined,
        platformName: event.platformName,
        packageName: event.packageName,
        sourceType: 'notification_listener',
        detectedFareInr: event.detectedFareInr,
        pickupInfo: event.pickupInfo ?? undefined,
        dropInfo: event.dropInfo ?? undefined,
        estimatedDistanceKm: event.estimatedDistanceKm ?? undefined,
        estimatedDurationMin: event.estimatedDurationMin ?? undefined,
        rawTitle: event.rawTitle ?? undefined,
        rawBody: event.rawBody ?? undefined,
        notificationTimestamp: event.receivedAt,
        dedupeKey: event.dedupeKey ?? undefined,
        matchDecision: event.matchDecision,
        decisionReason: event.decisionReason,
        autoAcceptStatus: event.autoAcceptStatus,
        rideCategory: event.rideCategory,
        pickupDistanceKm: event.pickupDistanceKm,
        offerExpiresInSec: event.offerExpiresInSec,
        pickupEtaMin: event.pickupEtaMin,
      }).catch(() => undefined);
    });

    const unsubToggle = RideAssistNative.subscribeToAssistantToggle(({ active, keepOverlayOpen }) => {
      void toggleAssistant(active, { keepOverlayOpen }).catch(() => undefined);
    });

    const unsubOverlayState = RideAssistNative.subscribeToOverlayStateChanged(({ running, active }) => {
      syncOverlayStateFromNative(running, active);
    });

    const unsubFare = RideAssistNative.subscribeToFareUpdated(({ minimumFareInr }) => {
      if (Number.isFinite(minimumFareInr) && minimumFareInr >= 1) {
        void updateMinimumFare(minimumFareInr).catch(() => undefined);
      }
    });

    const unsubListenerState = RideAssistNative.subscribeToListenerState(() => {
      void refreshPermissions();
    });

    return () => {
      appStateSub.remove();
      unsubNotif();
      unsubToggle();
      unsubOverlayState();
      unsubFare();
      unsubListenerState();
    };
  }, [
    ingestRideNotification,
    refreshPermissions,
    setLatestOpportunity,
    syncOverlayStateFromNative,
    toggleAssistant,
    updateMinimumFare,
  ]);

  // Keep the signed entitlement lease fresh while the assistant runs; otherwise the native layer
  // fails closed after the offline grace window (~30 min) and turns the assistant off mid-shift.
  useEffect(() => {
    if (!isAuthenticated || !assistantActive) return;
    return startEntitlementKeepAlive(() => refreshSubscription());
  }, [isAuthenticated, assistantActive, refreshSubscription]);

  const navTheme = isDark
    ? {
        ...DarkTheme,
        colors: {
          ...DarkTheme.colors,
          background: palette.background,
          card: palette.surface,
          text: palette.textPrimary,
          border: palette.border,
          primary: palette.primary,
        },
      }
    : {
        ...DefaultTheme,
        colors: {
          ...DefaultTheme.colors,
          background: palette.background,
          card: palette.surface,
          text: palette.textPrimary,
          border: palette.border,
          primary: palette.primary,
        },
      };

  return (
    <NavigationContainer ref={navigationRef} theme={navTheme}>
      <Stack.Navigator initialRouteName="Splash" screenOptions={{ headerShown: false }}>
        <Stack.Screen name="Splash" component={SplashScreen} />
        <Stack.Screen name="Welcome" component={WelcomeScreen} />
        <Stack.Screen name="Onboarding" component={OnboardingScreen} />
        <Stack.Screen name="Login" component={LoginScreen} />
        <Stack.Screen name="Register" component={RegisterScreen} />
        <Stack.Screen name="DriverProfileSetup" component={DriverProfileSetupScreen} />
        <Stack.Screen name="MainTabs" component={MainTabNavigator} />
        <Stack.Screen name="RideAssistant" component={RideAssistantScreen} />
        <Stack.Screen name="FareFilter" component={FareFilterScreen} />
        <Stack.Screen name="FloatingAssistant" component={FloatingAssistantScreen} />
        <Stack.Screen name="PlatformManagement" component={PlatformManagementScreen} />
        <Stack.Screen name="RideActivity" component={RideActivityScreen} />
        <Stack.Screen name="OpportunityDetail" component={OpportunityDetailScreen} />
        <Stack.Screen name="Analytics" component={AnalyticsScreen} />
        <Stack.Screen name="SubscriptionPlans" component={SubscriptionPlansScreen} />
        <Stack.Screen name="RedeemCoupon" component={RedeemCouponScreen} />
        <Stack.Screen name="SubscriptionSuccess" component={SubscriptionSuccessScreen} />
        <Stack.Screen name="PaymentHistory" component={PaymentHistoryScreen} />
        <Stack.Screen name="Settings" component={SettingsScreen} />
        <Stack.Screen name="HelpSupport" component={HelpSupportScreen} />
        <Stack.Screen name="PrivacyPolicy" component={PrivacyPolicyScreen} />
        <Stack.Screen name="TermsConditions" component={TermsConditionsScreen} />
      </Stack.Navigator>
    </NavigationContainer>
  );
};
