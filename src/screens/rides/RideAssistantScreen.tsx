import React, { useState } from 'react';
import { StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import {
  Badge,
  Card,
  InfoBanner,
  PrimaryButton,
  ScreenContainer,
  ScreenHeader,
} from '../../components/UIKit';
import { AssistantPowerButton } from '../../components/AssistantPowerButton';
import { AppIcon } from '../../components/AppIcon';
import { useTheme } from '../../context/ThemeContext';
import { useAppStore } from '../../store/useAppStore';
import { RideAssistNative } from '../../android/RideAssistNative';
import { formatComparisonSymbol, formatInr, isFareEligible } from '../../utils/fareFilter';
import { radius, spacing, typography } from '../../theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'RideAssistant'>;

export const RideAssistantScreen: React.FC<Props> = ({ navigation }) => {
  const { palette } = useTheme();
  const preferences = useAppStore((s) => s.preferences);
  const platforms = useAppStore((s) => s.platforms);
  const androidPermissions = useAppStore((s) => s.androidPermissions);
  const toggleAssistant = useAppStore((s) => s.toggleAssistant);
  const refreshPermissions = useAppStore((s) => s.refreshPermissions);
  const ingestRideNotification = useAppStore((s) => s.ingestRideNotification);

  const [toggling, setToggling] = useState(false);
  const [toggleError, setToggleError] = useState<string | null>(null);
  const [testFare, setTestFare] = useState('350');
  const [testSlug, setTestSlug] = useState('uber');
  const [testing, setTesting] = useState(false);
  const [testOutcome, setTestOutcome] = useState<{
    eligible: boolean;
    message: string;
    packageName?: string;
    platformName?: string;
  } | null>(null);

  const handleToggle = async () => {
    setToggleError(null);
    setToggling(true);
    const res = await toggleAssistant(!preferences.assistantActive);
    setToggling(false);
    if (!res.ok) {
      if (res.code === 'SUBSCRIPTION_REQUIRED') {
        navigation.navigate('SubscriptionPlans');
      } else {
        setToggleError(res.error ?? 'Unable to update assistant state.');
      }
    }
  };

  const handleTestNotification = async () => {
    const fare = Number(testFare);
    if (!Number.isFinite(fare) || fare <= 0) {
      setTestOutcome({
        eligible: false,
        message: 'Enter a valid positive fare amount in ₹ to run a test alert.',
      });
      return;
    }

    const selected = platforms.find((p) => p.slug === testSlug) ?? platforms[0];
    const platformName = selected?.name ?? 'Uber Driver';
    const packageName = selected?.androidPackageName ?? 'com.ubercab.driver';

    const previewPickup = preferences.locationFilterEnabled
      ? preferences.fromLocation?.trim() || 'Pickup Sample'
      : 'Pickup Sample';
    const previewDrop = preferences.locationFilterEnabled
      ? preferences.toLocation?.trim() || 'Destination Sample'
      : 'Destination Sample';

    setTesting(true);
    try {
      const res = await ingestRideNotification({
        platformSlug: selected?.slug ?? 'uber',
        platformName,
        packageName,
        sourceType: 'manual_entry',
        detectedFareInr: fare,
        pickupInfo: previewPickup,
        dropInfo: previewDrop,
        estimatedDistanceKm: 18.2,
        estimatedDurationMin: 38,
      });

      if (res.isEligible && RideAssistNative.isAvailable()) {
        await RideAssistNative.triggerLocalAlertPreview({
          platformName,
          packageName,
          fareInr: fare,
          pickupInfo: previewPickup,
          dropInfo: previewDrop,
        }).catch(() => undefined);
      }

      const op = formatComparisonSymbol(preferences.fareComparisonMethod);
      setTestOutcome({
        eligible: Boolean(res.isEligible),
        platformName,
        packageName,
        message: res.isEligible
          ? `ELIGIBLE: ₹${fare} satisfies ${op} ₹${preferences.minimumFareInr}. Alert triggered — open ${platformName} manually to review.`
          : `REJECTED: ₹${fare} did not satisfy ${op} ₹${preferences.minimumFareInr}${
              res.routeMatchStatus === 'mismatch' ? ' or route filter' : ''
            }. Logged quietly without alerting.`,
      });
    } catch (err) {
      setTestOutcome({
        eligible: false,
        message: err instanceof Error ? err.message : 'Unable to evaluate test opportunity.',
      });
    } finally {
      setTesting(false);
    }
  };

  const previewOk = isFareEligible(
    Number(testFare) || 0,
    preferences.minimumFareInr,
    preferences.fareComparisonMethod
  );

  return (
    <ScreenContainer>
      <ScreenHeader
        title="Ride Assistant"
        subtitle="Permissions & auto-accept controls"
        onBack={navigation.canGoBack() ? () => navigation.goBack() : undefined}
      />

      {toggleError ? <InfoBanner title="Assistant Error" description={toggleError} tone="warning" /> : null}

      <Card style={{ alignItems: 'center', gap: spacing.sm }}>
        <AssistantPowerButton
          active={preferences.assistantActive}
          loading={toggling}
          onPress={handleToggle}
          minimumFareInr={preferences.minimumFareInr}
        />
      </Card>

      <Card style={{ gap: spacing.md }}>
        <View style={styles.rowBetween}>
          <Text style={[typography.h3, { color: palette.textPrimary }]}>Android Permissions</Text>
          <Badge
            label={`${
              [
                androidPermissions.notificationListenerGranted,
                androidPermissions.overlayPermissionGranted,
                androidPermissions.accessibilityServiceGranted,
              ].filter(Boolean).length
            }/3 READY`}
            tone={
              androidPermissions.notificationListenerGranted &&
              androidPermissions.overlayPermissionGranted &&
              androidPermissions.accessibilityServiceGranted
                ? 'success'
                : 'primary'
            }
          />
        </View>

        <View style={styles.permRow}>
          <View style={{ flex: 1 }}>
            <Text style={[typography.bodyMedium, { color: palette.textPrimary }]}>
              Notification Listener Access
            </Text>
            <Text style={[typography.caption, { color: palette.textMuted }]}>
              Enables RideNotificationListenerService to detect incoming ride alerts
            </Text>
          </View>
          <Badge
            label={
              androidPermissions.notificationListenerConnected
                ? 'CONNECTED'
                : androidPermissions.notificationListenerGranted
                  ? 'GRANTED'
                  : 'REQUIRED'
            }
            tone={
              androidPermissions.notificationListenerConnected || androidPermissions.notificationListenerGranted
                ? 'success'
                : 'warning'
            }
          />
        </View>
        <PrimaryButton
          label={
            androidPermissions.notificationListenerGranted
              ? 'Open Notification Listener Settings'
              : 'Enable Notification Listener Access'
          }
          variant={androidPermissions.notificationListenerGranted ? 'outline' : 'primary'}
          icon="bell"
          onPress={async () => {
            await RideAssistNative.openNotificationListenerSettings();
            await refreshPermissions();
          }}
        />
        {androidPermissions.notificationListenerGranted && !androidPermissions.notificationListenerConnected ? (
          <PrimaryButton
            label="Reconnect Notification Listener"
            variant="outline"
            icon="bell"
            onPress={async () => {
              await RideAssistNative.requestNotificationListenerRebind();
              await refreshPermissions();
            }}
          />
        ) : null}

        <View style={[styles.permRow, { borderTopWidth: 1, borderTopColor: palette.divider, paddingTop: spacing.md }]}>
          <View style={{ flex: 1 }}>
            <Text style={[typography.bodyMedium, { color: palette.textPrimary }]}>
              Display Over Other Apps
            </Text>
            <Text style={[typography.caption, { color: palette.textMuted }]}>
              Enables the floating bubble (RideAssistForegroundService)
            </Text>
          </View>
          <Badge
            label={androidPermissions.overlayPermissionGranted ? 'GRANTED' : 'REQUIRED'}
            tone={androidPermissions.overlayPermissionGranted ? 'success' : 'warning'}
          />
        </View>
        <PrimaryButton
          label={
            androidPermissions.overlayPermissionGranted
              ? 'Open Display Over Apps Settings'
              : 'Enable Display Over Other Apps'
          }
          variant={androidPermissions.overlayPermissionGranted ? 'outline' : 'primary'}
          icon="smartphone"
          onPress={async () => {
            await RideAssistNative.requestOverlayPermission();
            await refreshPermissions();
          }}
        />

        <View style={[styles.permRow, { borderTopWidth: 1, borderTopColor: palette.divider, paddingTop: spacing.md }]}>
          <View style={{ flex: 1 }}>
            <Text style={[typography.bodyMedium, { color: palette.textPrimary }]}>
              Post Notifications (Android 13+)
            </Text>
            <Text style={[typography.caption, { color: palette.textMuted }]}>
              Allows eligible-ride alerts to appear cleanly
            </Text>
          </View>
          <Badge
            label={androidPermissions.postNotificationsGranted ? 'GRANTED' : 'REQUEST'}
            tone={androidPermissions.postNotificationsGranted ? 'success' : 'neutral'}
          />
        </View>
        {!androidPermissions.postNotificationsGranted ? (
          <PrimaryButton
            label="Allow RideAssist Notifications"
            variant="outline"
            onPress={async () => {
              await RideAssistNative.requestPostNotificationsPermission();
              await refreshPermissions();
            }}
          />
        ) : null}

        <View style={[styles.permRow, { borderTopWidth: 1, borderTopColor: palette.divider, paddingTop: spacing.md }]}>
          <View style={{ flex: 1 }}>
            <Text style={[typography.bodyMedium, { color: palette.textPrimary }]}>
              Accessibility Assistant
            </Text>
            <Text style={[typography.caption, { color: palette.textMuted }]}>
              {androidPermissions.accessibilityServiceConnected
                ? 'Linked & reading enabled ride apps (Uber, Ola, Rapido, Namma Yatri).'
                : androidPermissions.accessibilityServiceGranted
                  ? 'Enabled in Android Settings — waiting for service bind.'
                  : 'Links RideAssistAccessibilityService & enables screen inspection.'}
            </Text>
          </View>
          <Badge
            label={
              androidPermissions.accessibilityServiceConnected
                ? 'CONNECTED'
                : androidPermissions.accessibilityServiceGranted
                  ? 'ENABLED'
                  : 'NOT LINKED'
            }
            tone={
              androidPermissions.accessibilityServiceConnected
                ? 'success'
                : androidPermissions.accessibilityServiceGranted
                  ? 'primary'
                  : 'warning'
            }
          />
        </View>
        <PrimaryButton
          label={
            androidPermissions.accessibilityServiceGranted
              ? 'Open Accessibility Settings'
              : 'Enable Accessibility Assistant'
          }
          variant={androidPermissions.accessibilityServiceGranted ? 'outline' : 'primary'}
          icon="shield"
          onPress={async () => {
            await RideAssistNative.setAccessibilityConsentAccepted(true);
            await RideAssistNative.openAccessibilitySettings();
            await refreshPermissions();
          }}
        />
        {!androidPermissions.accessibilityServiceGranted ? (
          <Text style={[typography.micro, { color: palette.textMuted }]}>
            Sideloaded APK on Android 13+? If Accessibility is greyed out, open Phone Settings → Apps → RideAssist → ⋮ menu → Allow restricted settings.
          </Text>
        ) : null}

        <View style={[styles.permRow, { borderTopWidth: 1, borderTopColor: palette.divider, paddingTop: spacing.md }]}>
          <View style={{ flex: 1 }}>
            <Text style={[typography.bodyMedium, { color: palette.textPrimary }]}>
              Auto-Accept Tap Override
            </Text>
            <Text style={[typography.caption, { color: palette.textMuted }]}>
              Sets accessibilityConsentAccepted + autoAcceptAuthorized for automatic Accept taps
            </Text>
          </View>
          <Switch
            value={Boolean(androidPermissions.autoAcceptAuthorized)}
            onValueChange={async (val) => {
              if (val) {
                await RideAssistNative.setAccessibilityConsentAccepted(true);
              }
              await RideAssistNative.setAutoAcceptAuthorized(val);
              await refreshPermissions();
            }}
            trackColor={{ false: palette.border, true: palette.primary }}
            thumbColor="#FFFFFF"
          />
        </View>
        {!androidPermissions.autoAcceptAuthorized || !androidPermissions.accessibilityConsentAccepted ? (
          <PrimaryButton
            label="Enable Auto-Accept Tap Override"
            variant="outline"
            icon="check-circle"
            onPress={async () => {
              await RideAssistNative.setAccessibilityConsentAccepted(true);
              await RideAssistNative.setAutoAcceptAuthorized(true);
              if (!androidPermissions.accessibilityServiceGranted) {
                await RideAssistNative.openAccessibilitySettings();
              }
              await refreshPermissions();
            }}
          />
        ) : null}

        <PrimaryButton
          label="Configure Floating Overlay"
          variant="navy"
          icon="layers"
          onPress={() => navigation.navigate('FloatingAssistant')}
        />
      </Card>

      <Card style={{ gap: spacing.md }}>
        <View style={styles.rowBetween}>
          <Text style={[typography.h3, { color: palette.textPrimary }]}>Test Fare Filter Rule</Text>
          <Badge label={`MIN ${formatInr(preferences.minimumFareInr)}`} tone="primary" />
        </View>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          {['uber', 'ola', 'rapido', 'namma_yatri'].map((slug) => {
            const active = testSlug === slug;
            const label =
              slug === 'uber'
                ? 'Uber'
                : slug === 'ola'
                  ? 'Ola'
                  : slug === 'rapido'
                    ? 'Rapido'
                    : 'Namma Yatri';
            return (
              <TouchableOpacity
                key={slug}
                onPress={() => setTestSlug(slug)}
                style={[
                  styles.platChip,
                  {
                    backgroundColor: active ? palette.primary : palette.background,
                    borderColor: active ? palette.primary : palette.border,
                  },
                ]}
              >
                <Text style={[typography.caption, { color: active ? '#FFFFFF' : palette.textPrimary }]}>
                  {label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <TextInput
            value={testFare}
            onChangeText={(t) => setTestFare(t.replace(/\D/g, '').slice(0, 5))}
            keyboardType="number-pad"
            placeholder="Fare ₹"
            placeholderTextColor={palette.textMuted}
            style={[
              styles.fareInput,
              { backgroundColor: palette.background, borderColor: palette.border, color: palette.textPrimary },
            ]}
          />
          <Badge label={previewOk ? 'WILL ALERT' : 'WILL REJECT'} tone={previewOk ? 'success' : 'neutral'} />
        </View>

        <PrimaryButton label="Evaluate Fare Now" loading={testing} onPress={handleTestNotification} />

        {testOutcome ? (
          <View style={{ gap: spacing.sm }}>
            <InfoBanner
              title={testOutcome.eligible ? 'Eligible Ride Triggered' : 'Filtered Out'}
              description={testOutcome.message}
              tone={testOutcome.eligible ? 'success' : 'warning'}
            />
            {testOutcome.eligible && testOutcome.packageName ? (
              <PrimaryButton
                label={`Open ${testOutcome.platformName ?? 'Ride App'}`}
                variant="success"
                icon="external-link"
                onPress={() => RideAssistNative.openRideApp(testOutcome.packageName!)}
              />
            ) : null}
          </View>
        ) : null}
      </Card>

      <TouchableOpacity
        style={[styles.linkRow, { backgroundColor: palette.surface, borderColor: palette.border }]}
        onPress={() => navigation.navigate('FareFilter')}
      >
        <AppIcon name="filter" size={20} color={palette.primary} />
        <Text style={[typography.bodyMedium, { color: palette.textPrimary, flex: 1 }]}>
          Update Minimum Fare (Current: ₹{preferences.minimumFareInr})
        </Text>
        <AppIcon name="chevron-right" size={18} color={palette.textMuted} />
      </TouchableOpacity>
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  permRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  platChip: { flex: 1, paddingVertical: 10, borderRadius: radius.md, borderWidth: 1, alignItems: 'center' },
  fareInput: { flex: 1, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: 12, fontSize: 16, fontWeight: '700' },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg, borderRadius: radius.lg, borderWidth: 1 },
});
