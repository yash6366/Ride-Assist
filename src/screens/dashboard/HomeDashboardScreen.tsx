import React, { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { useTheme } from '../../context/ThemeContext';
import { useAppStore } from '../../store/useAppStore';
import { useCountdown } from '../../hooks/useCountdown';
import {
  Badge,
  Card,
  ErrorState,
  InfoBanner,
  PrimaryButton,
  RideAssistLogo,
} from '../../components/UIKit';
import { AssistantPowerButton } from '../../components/AssistantPowerButton';
import { AppIcon } from '../../components/AppIcon';
import {
  formatComparisonSymbol,
  formatCountdown,
  formatInr,
  formatShortDate,
} from '../../utils/fareFilter';
import { radius, spacing, typography } from '../../theme/theme';
import { RideAssistNative } from '../../android/RideAssistNative';

type Nav = NativeStackNavigationProp<RootStackParamList>;

export const HomeDashboardScreen: React.FC = () => {
  const navigation = useNavigation<Nav>();
  const { palette } = useTheme();
  const user = useAppStore((s) => s.user);
  const subscription = useAppStore((s) => s.subscription);
  const preferences = useAppStore((s) => s.preferences);
  const platforms = useAppStore((s) => s.platforms);
  const latestEligibleOpportunity = useAppStore((s) => s.latestEligibleOpportunity);
  const opportunityAnalytics = useAppStore((s) => s.opportunityAnalytics);
  const androidPermissions = useAppStore((s) => s.androidPermissions);
  const loadingData = useAppStore((s) => s.loadingData);
  const dataError = useAppStore((s) => s.dataError);
  const refreshAll = useAppStore((s) => s.refreshAll);
  const refreshPermissions = useAppStore((s) => s.refreshPermissions);
  const toggleAssistant = useAppStore((s) => s.toggleAssistant);
  const toggleFloatingOverlay = useAppStore((s) => s.toggleFloatingOverlay);

  const liveSeconds = useCountdown(subscription?.remainingSeconds ?? 0);
  const [stopping, setStopping] = useState(false);
  const [floatingBusy, setFloatingBusy] = useState(false);
  const [reconnectingListener, setReconnectingListener] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [floatingError, setFloatingError] = useState<string | null>(null);

  // Reflect actual Android native service state when running on Android hardware/emulator
  const isListenerDisconnected =
    RideAssistNative.isAvailable() &&
    androidPermissions.notificationListenerGranted &&
    androidPermissions.notificationListenerConnected === false;
  const isAssistantActive = RideAssistNative.isAvailable()
    ? Boolean(androidPermissions.assistantServiceActive)
    : preferences.assistantActive;
  const isFloatingRunning = RideAssistNative.isAvailable()
    ? Boolean(androidPermissions.floatingServiceRunning)
    : Boolean(preferences.floatingOverlayEnabled);

  const handleReconnectListener = async () => {
    setReconnectingListener(true);
    try {
      await RideAssistNative.requestNotificationListenerRebind();
      await refreshPermissions();
    } finally {
      setReconnectingListener(false);
    }
  };

  const handleFloatingToggle = async (next: boolean) => {
    setFloatingError(null);
    if (next && RideAssistNative.isAvailable() && !androidPermissions.overlayPermissionGranted) {
      await RideAssistNative.requestOverlayPermission();
      await refreshPermissions();
      return;
    }
    setFloatingBusy(true);
    const res = await toggleFloatingOverlay(next);
    setFloatingBusy(false);
    if (!res.ok) {
      setFloatingError(res.error ?? 'Could not update the floating window.');
      if (res.code === 'SUBSCRIPTION_REQUIRED') {
        navigation.navigate('SubscriptionPlans');
      }
    }
  };

  const enabledPlatformsCount = platforms.filter((p) => p.isEnabled).length;
  const opSymbol = formatComparisonSymbol(preferences.fareComparisonMethod);

  const handleAssistantButtonPress = async () => {
    setStatusError(null);
    if (!isAssistantActive) {
      // Requirement: When OFF, first open Ride Fare Filter configuration screen before activating
      navigation.navigate('FareFilter', { activationFlow: true });
      return;
    }

    // When ON, safely stop monitoring service and hide floating overlay
    setStopping(true);
    const res = await toggleAssistant(false);
    setStopping(false);
    if (!res.ok) {
      setStatusError(res.error ?? 'Could not stop the assistant service.');
    }
  };

  const subBadge = (() => {
    if (!subscription) return { label: 'CHECKING', tone: 'neutral' as const };
    if (subscription.status === 'trial' && subscription.hasAccess) {
      return { label: `FREE TRIAL • ${formatCountdown(liveSeconds)}`, tone: 'warning' as const };
    }
    if (subscription.status === 'active' && subscription.hasAccess) {
      return { label: `${subscription.planName.toUpperCase()} • ACTIVE`, tone: 'success' as const };
    }
    return { label: subscription.status.toUpperCase(), tone: 'danger' as const };
  })();

  const routeSummaryText = (() => {
    if (!preferences.locationFilterEnabled) {
      return 'Location filter disabled — all pickup & drop routes allowed';
    }
    const from = preferences.fromLocation?.trim() || 'Any Pickup';
    const to = preferences.toLocation?.trim() || 'Any Destination';
    return `${from}  →  ${to}`;
  })();

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: palette.background }} edges={['top']}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl refreshing={loadingData} onRefresh={refreshAll} tintColor={palette.primary} />
        }
      >
        {/* 1. Header with RideAssist Logo & Driver Greeting */}
        <Card darkNavy style={{ gap: spacing.md }}>
          <View style={styles.headerRow}>
            <View style={styles.brandGroup}>
              <RideAssistLogo size={42} />
              <View style={{ flex: 1 }}>
                <Text style={[typography.micro, { color: '#93C5FD', letterSpacing: 0.6 }]}>
                  RIDEASSIST COMPANION
                </Text>
                <Text
                  style={[typography.h2, { color: '#FFFFFF', marginTop: 1 }]}
                  numberOfLines={1}
                >
                  Hello, {user?.profile?.fullName ?? 'RideAssist Driver'}
                </Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={() => navigation.navigate('Settings')}
              style={styles.iconBtn}
              accessibilityLabel="App Settings"
            >
              <AppIcon name="settings" size={20} color="#FFFFFF" />
            </TouchableOpacity>
          </View>

          <View style={styles.headerStatusRow}>
            <Badge
              label={
                isAssistantActive
                  ? 'MONITORING ACTIVE'
                  : androidPermissions.operationalState === 'listener_reconnecting'
                    ? 'LISTENER RECONNECTING'
                    : 'MONITORING OFF'
              }
              tone={
                isAssistantActive
                  ? 'success'
                  : androidPermissions.operationalState === 'listener_reconnecting'
                    ? 'warning'
                    : 'neutral'
              }
            />
            <Text style={[typography.micro, { color: '#CBD5E1' }]}>
              {enabledPlatformsCount} ride app{enabledPlatformsCount === 1 ? '' : 's'} enabled
            </Text>
          </View>
        </Card>

        {dataError ? <ErrorState message={dataError} onRetry={refreshAll} /> : null}

        {isListenerDisconnected ? (
          <Card style={{ borderColor: palette.warning, borderWidth: 1.5, gap: spacing.sm }}>
            <InfoBanner
              tone="warning"
              title="Notification Listener Not Connected"
              description="Notification Access is enabled, but Android has not bound RideAssist's notification listener yet. Assistant stays paused until Android reconnects the listener."
            />
            <View style={styles.floatingBtnRow}>
              <PrimaryButton
                label="Reconnect Listener"
                variant="outline"
                icon="bell"
                loading={reconnectingListener}
                onPress={() => void handleReconnectListener()}
                style={{ flex: 1, paddingVertical: 10 }}
              />
              <TouchableOpacity
                onPress={() => void RideAssistNative.openNotificationListenerSettings()}
                style={[styles.editChip, { borderColor: palette.border, paddingVertical: 10 }]}
              >
                <Text style={[typography.micro, { color: palette.primary }]}>Settings</Text>
              </TouchableOpacity>
            </View>
          </Card>
        ) : null}

        {/* 2 & 3. Prominent Floating-Style ASSISTANT ACTIVE Button & Native Service Status */}
        <Card style={{ gap: spacing.sm }}>
          <View style={styles.rowBetween}>
            <View style={{ flex: 1 }}>
              <Text style={[typography.h3, { color: palette.textPrimary }]}>Smart Ride Assistant</Text>
              <Text style={[typography.caption, { color: palette.textMuted }]}>
                {isAssistantActive
                  ? 'Filtering permitted notifications in real time'
                  : 'Tap button to review fare & route filters and activate'}
              </Text>
            </View>
            <Badge
              label={isAssistantActive ? 'ON' : 'OFF'}
              tone={isAssistantActive ? 'success' : 'neutral'}
            />
          </View>

          <AssistantPowerButton
            active={isAssistantActive}
            loading={stopping}
            onPress={handleAssistantButtonPress}
            minimumFareInr={preferences.minimumFareInr}
            comparisonMethod={preferences.fareComparisonMethod}
            delaySeconds={preferences.notificationDelaySeconds}
          />

          {statusError ? (
            <Text style={[typography.caption, { color: palette.danger, textAlign: 'center' }]}>
              {statusError}
            </Text>
          ) : null}

          <View style={[styles.nativeStrip, { borderTopColor: palette.divider }]}>
            <TouchableOpacity
              onPress={() => void RideAssistNative.openNotificationListenerSettings()}
              style={styles.nativePill}
              accessibilityLabel="Open Notification Access Settings"
            >
              <View
                style={[
                  styles.dot,
                  {
                    backgroundColor: androidPermissions.notificationListenerGranted
                      ? palette.accentGreen
                      : palette.warning,
                  },
                ]}
              />
              <Text style={[typography.micro, { color: palette.textSecondary }]}>
                Notif Access: {androidPermissions.notificationListenerGranted ? 'Granted' : 'Tap to Grant'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => navigation.navigate('FloatingAssistant')}
              style={styles.nativePill}
              accessibilityLabel="Open Floating Window Controls"
            >
              <View
                style={[
                  styles.dot,
                  {
                    backgroundColor: isFloatingRunning
                      ? palette.accentGreen
                      : palette.textMuted,
                  },
                ]}
              />
              <Text style={[typography.micro, { color: palette.textSecondary }]}>
                Floating Window: {isFloatingRunning ? 'Visible' : 'Off'}
              </Text>
            </TouchableOpacity>
          </View>
        </Card>

        {/* 3B. Dedicated Floating Window Control Card */}
        <Card style={{ gap: spacing.sm }}>
          <View style={styles.rowBetween}>
            <View style={styles.cardTitleRow}>
              <View
                style={[
                  styles.iconBadge,
                  {
                    backgroundColor: isFloatingRunning
                      ? 'rgba(16, 185, 129, 0.16)'
                      : palette.primaryLight,
                  },
                ]}
              >
                <AppIcon
                  name="smartphone"
                  size={18}
                  color={isFloatingRunning ? palette.accentGreen : palette.primary}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[typography.h3, { color: palette.textPrimary }]}>Floating Window</Text>
                <Text style={[typography.micro, { color: palette.textMuted }]}>
                  {isFloatingRunning
                    ? 'Draggable bubble visible over Uber, Rapido & Namma Yatri'
                    : androidPermissions.overlayPermissionGranted
                      ? 'Turn ON to float fare & ride alerts over other apps'
                      : 'Requires Android "Display over other apps" permission'}
                </Text>
              </View>
            </View>
            <Switch
              value={isFloatingRunning}
              onValueChange={(val) => void handleFloatingToggle(val)}
              disabled={floatingBusy}
              trackColor={{ false: palette.border, true: palette.accentGreen }}
              thumbColor="#FFFFFF"
              accessibilityLabel="Toggle Floating Window"
            />
          </View>

          {floatingError ? (
            <Text style={[typography.caption, { color: palette.danger }]}>{floatingError}</Text>
          ) : null}

          <View style={styles.floatingBtnRow}>
            {RideAssistNative.isAvailable() && !androidPermissions.overlayPermissionGranted ? (
              <PrimaryButton
                label="Grant Overlay Permission"
                icon="smartphone"
                onPress={async () => {
                  await RideAssistNative.requestOverlayPermission();
                  await refreshPermissions();
                }}
                style={{ flex: 1, paddingVertical: 10 }}
              />
            ) : (
              <PrimaryButton
                label={isFloatingRunning ? 'Hide Floating Window' : 'Show Floating Window'}
                variant={isFloatingRunning ? 'outline' : 'success'}
                icon="smartphone"
                loading={floatingBusy}
                onPress={() => void handleFloatingToggle(!isFloatingRunning)}
                style={{ flex: 1, paddingVertical: 10 }}
              />
            )}
            <TouchableOpacity
              onPress={() => navigation.navigate('FloatingAssistant')}
              style={[styles.editChip, { borderColor: palette.border, paddingVertical: 10 }]}
            >
              <Text style={[typography.micro, { color: palette.primary }]}>Controls</Text>
            </TouchableOpacity>
          </View>
        </Card>

        {/* Latest Eligible Alert Banner (if received) */}
        {latestEligibleOpportunity ? (
          <Card style={{ borderColor: palette.accentGreen, borderWidth: 1.5, gap: spacing.xs }}>
            <View style={styles.rowBetween}>
              <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                <Badge
                  label={
                    latestEligibleOpportunity.classification
                      ? latestEligibleOpportunity.classification.replace(/_/g, ' ')
                      : 'ELIGIBLE RIDE DETECTED'
                  }
                  tone="success"
                />
                {typeof latestEligibleOpportunity.score === 'number' ? (
                  <Badge label={`SCORE ${latestEligibleOpportunity.score}/100`} tone="primary" />
                ) : null}
              </View>
              <Text style={[typography.h2, { color: palette.accentGreen }]}>
                {formatInr(latestEligibleOpportunity.detectedFareInr)}
              </Text>
            </View>
            <Text style={[typography.bodyMedium, { color: palette.textPrimary }]}>
              {latestEligibleOpportunity.platformName}
            </Text>
            {latestEligibleOpportunity.pickupInfo || latestEligibleOpportunity.dropInfo ? (
              <Text style={[typography.caption, { color: palette.textSecondary }]}>
                {latestEligibleOpportunity.pickupInfo ?? 'Pickup unavailable'} →{' '}
                {latestEligibleOpportunity.dropInfo ?? 'Destination unavailable'}
              </Text>
            ) : null}
            {latestEligibleOpportunity.recommendation ||
            latestEligibleOpportunity.explanation?.recommendation ? (
              <Text style={[typography.micro, { color: palette.textMuted }]}>
                {latestEligibleOpportunity.recommendation ??
                  latestEligibleOpportunity.explanation?.recommendation}
              </Text>
            ) : null}
            {latestEligibleOpportunity.packageName ? (
              <PrimaryButton
                label={`Open ${latestEligibleOpportunity.platformName}`}
                variant="success"
                icon="external-link"
                onPress={() => void RideAssistNative.openRideApp(latestEligibleOpportunity.packageName!)}
                style={{ marginTop: spacing.xs, paddingVertical: 10 }}
              />
            ) : null}
          </Card>
        ) : null}

        {opportunityAnalytics && opportunityAnalytics.totalDetected > 0 ? (
          <Card style={{ gap: spacing.sm }}>
            <View style={styles.rowBetween}>
              <Text style={[typography.h3, { color: palette.textPrimary }]}>Smart Opportunity Stats</Text>
              <Badge label={`AVG ${opportunityAnalytics.averageScore}/100`} tone="primary" />
            </View>
            <View style={styles.metricsRow}>
              <View style={[styles.metricBox, { backgroundColor: palette.background }]}>
                <Text style={[typography.micro, { color: palette.textMuted }]}>ELIGIBLE</Text>
                <Text style={[typography.h3, { color: palette.accentGreen, marginTop: 2 }]}>
                  {opportunityAnalytics.eligibleCount}
                </Text>
              </View>
              <View style={[styles.metricBox, { backgroundColor: palette.background }]}>
                <Text style={[typography.micro, { color: palette.textMuted }]}>STRONG</Text>
                <Text style={[typography.h3, { color: palette.primary, marginTop: 2 }]}>
                  {opportunityAnalytics.strongMatches}
                </Text>
              </View>
              <View style={[styles.metricBox, { backgroundColor: palette.background }]}>
                <Text style={[typography.micro, { color: palette.textMuted }]}>REJECTED</Text>
                <Text style={[typography.h3, { color: palette.textSecondary, marginTop: 2 }]}>
                  {opportunityAnalytics.rejectedCount}
                </Text>
              </View>
            </View>
          </Card>
        ) : null}

        {/* 4. Fare Filter Configuration Summary */}
        <Card style={{ gap: spacing.sm }}>
          <View style={styles.rowBetween}>
            <View style={styles.cardTitleRow}>
              <View style={[styles.iconBadge, { backgroundColor: palette.primaryLight }]}>
                <AppIcon name="filter" size={18} color={palette.primary} />
              </View>
              <View>
                <Text style={[typography.h3, { color: palette.textPrimary }]}>Fare Filter Summary</Text>
                <Text style={[typography.micro, { color: palette.textMuted }]}>
                  Threshold, comparison & alert timing
                </Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={() => navigation.navigate('FareFilter', { activationFlow: false })}
              style={[styles.editChip, { borderColor: palette.border }]}
            >
              <Text style={[typography.micro, { color: palette.primary }]}>Edit</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.metricsRow}>
            <View style={[styles.metricBox, { backgroundColor: palette.background }]}>
              <Text style={[typography.micro, { color: palette.textMuted }]}>FARE RULE</Text>
              <Text style={[typography.h3, { color: palette.primary, marginTop: 2 }]}>
                {opSymbol} {formatInr(preferences.minimumFareInr)}
              </Text>
            </View>
            <View style={[styles.metricBox, { backgroundColor: palette.background }]}>
              <Text style={[typography.micro, { color: palette.textMuted }]}>ALERT DELAY</Text>
              <Text style={[typography.h3, { color: palette.textPrimary, marginTop: 2 }]}>
                {preferences.notificationDelaySeconds} sec
              </Text>
            </View>
          </View>
        </Card>

        {/* 5. Selected Location Summary */}
        <Card style={{ gap: spacing.sm }}>
          <View style={styles.rowBetween}>
            <View style={styles.cardTitleRow}>
              <View
                style={[
                  styles.iconBadge,
                  {
                    backgroundColor: preferences.locationFilterEnabled
                      ? 'rgba(16, 185, 129, 0.14)'
                      : palette.primaryLight,
                  },
                ]}
              >
                <AppIcon
                  name="map-pin"
                  size={18}
                  color={preferences.locationFilterEnabled ? palette.accentGreen : palette.primary}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[typography.h3, { color: palette.textPrimary }]}>Ride Location Filter</Text>
                <Text style={[typography.micro, { color: palette.textMuted }]}>
                  {preferences.locationFilterEnabled ? 'Route filtering active' : 'Optional route filter'}
                </Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={() => navigation.navigate('FareFilter', { activationFlow: false })}
              style={[styles.editChip, { borderColor: palette.border }]}
            >
              <Text style={[typography.micro, { color: palette.primary }]}>Configure</Text>
            </TouchableOpacity>
          </View>

          <View style={[styles.routeBox, { backgroundColor: palette.background, borderColor: palette.border }]}>
            <Text style={[typography.bodyMedium, { color: palette.textPrimary }]}>
              {routeSummaryText}
            </Text>
          </View>
        </Card>

        {/* 6. Subscription Status Card */}
        <Card style={{ gap: spacing.sm }}>
          <View style={styles.rowBetween}>
            <View style={styles.cardTitleRow}>
              <View style={[styles.iconBadge, { backgroundColor: '#FEF3C7' }]}>
                <AppIcon name="crown" size={18} color="#D97706" />
              </View>
              <View>
                <Text style={[typography.h3, { color: palette.textPrimary }]}>Subscription Status</Text>
                <Text style={[typography.micro, { color: palette.textMuted }]}>
                  {subscription?.expiresAt
                    ? `Valid until ${formatShortDate(subscription.expiresAt)}`
                    : 'Monthly ₹199 • Yearly ₹1,999'}
                </Text>
              </View>
            </View>
            <Badge label={subBadge.label} tone={subBadge.tone} />
          </View>

          {subscription && !subscription.hasAccess ? (
            <InfoBanner
              title="Subscription Required"
              description="Activate your RideAssist subscription or redeem your 6-digit coupon code to continue."
              tone="warning"
            />
          ) : null}

          <View style={styles.floatingBtnRow}>
            <PrimaryButton
              label={subscription?.hasAccess ? 'View Plans' : 'Activate Subscription'}
              variant={subscription?.hasAccess ? 'outline' : 'success'}
              icon="crown"
              onPress={() => navigation.navigate('SubscriptionPlans')}
              style={{ flex: 1, paddingVertical: 11 }}
            />
            {subscription?.hasAccess ? null : (
              <PrimaryButton
                label="Redeem Coupon"
                variant="primary"
                icon="check-circle"
                onPress={() => navigation.navigate('RedeemCoupon')}
                style={{ flex: 1, paddingVertical: 11 }}
              />
            )}
          </View>
        </Card>

        {/* Quick Tools Row (Preserving full access to Platforms, Floating Overlay, Activity & Analytics) */}
        <View style={styles.toolsRow}>
          <TouchableOpacity
            onPress={() => navigation.navigate('PlatformManagement')}
            style={[styles.toolBtn, { backgroundColor: palette.surface, borderColor: palette.border }]}
          >
            <AppIcon name="layers" size={18} color={palette.primary} />
            <Text style={[typography.micro, { color: palette.textPrimary, marginTop: 4 }]}>Platforms</Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => navigation.navigate('FloatingAssistant')}
            style={[styles.toolBtn, { backgroundColor: palette.surface, borderColor: palette.border }]}
          >
            <AppIcon name="smartphone" size={18} color={palette.primary} />
            <Text style={[typography.micro, { color: palette.textPrimary, marginTop: 4 }]}>Overlay</Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => navigation.navigate('RideActivity')}
            style={[styles.toolBtn, { backgroundColor: palette.surface, borderColor: palette.border }]}
          >
            <AppIcon name="activity" size={18} color={palette.primary} />
            <Text style={[typography.micro, { color: palette.textPrimary, marginTop: 4 }]}>Activity</Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => navigation.navigate('Analytics')}
            style={[styles.toolBtn, { backgroundColor: palette.surface, borderColor: palette.border }]}
          >
            <AppIcon name="chart" size={18} color={palette.primary} />
            <Text style={[typography.micro, { color: palette.textPrimary, marginTop: 4 }]}>Analytics</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  brandGroup: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, flex: 1 },
  headerStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.12)',
  },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  cardTitleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flex: 1 },
  iconBadge: {
    width: 38,
    height: 38,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editChip: {
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  nativeStrip: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    paddingTop: spacing.sm,
    gap: spacing.sm,
  },
  nativePill: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  floatingBtnRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  dot: { width: 8, height: 8, borderRadius: 4 },
  metricsRow: { flexDirection: 'row', gap: spacing.sm },
  metricBox: { flex: 1, borderRadius: radius.md, padding: spacing.md },
  routeBox: {
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: 11,
  },
  toolsRow: { flexDirection: 'row', gap: spacing.sm },
  toolBtn: {
    flex: 1,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
