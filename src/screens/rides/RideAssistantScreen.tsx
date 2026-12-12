import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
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
        subtitle="Permission-first companion filtering & manual handoff"
        onBack={() => navigation.goBack()}
      />

      {toggleError ? <InfoBanner title="Assistant Error" description={toggleError} tone="warning" /> : null}

      <Card style={{ alignItems: 'center', gap: spacing.sm }}>
        <AssistantPowerButton
          active={preferences.assistantActive}
          loading={toggling}
          onPress={handleToggle}
          minimumFareInr={preferences.minimumFareInr}
        />
        <Text style={[typography.caption, { color: palette.textSecondary, textAlign: 'center' }]}>
          RideAssist reads only permitted notifications and never simulates taps or auto-accepts
          rides.
        </Text>
      </Card>

      <Card style={{ gap: spacing.md }}>
        <Text style={[typography.h3, { color: palette.textPrimary }]}>Android Permissions</Text>

        <View style={styles.permRow}>
          <View style={{ flex: 1 }}>
            <Text style={[typography.bodyMedium, { color: palette.textPrimary }]}>
              Notification Listener Access
            </Text>
            <Text style={[typography.caption, { color: palette.textMuted }]}>
              Required to evaluate incoming ride notifications
            </Text>
          </View>
          <Badge
            label={androidPermissions.notificationListenerGranted ? 'GRANTED' : 'REQUIRED'}
            tone={androidPermissions.notificationListenerGranted ? 'success' : 'warning'}
          />
        </View>
        {!androidPermissions.notificationListenerGranted ? (
          <PrimaryButton
            label="Grant Notification Access"
            variant="outline"
            icon="bell"
            onPress={async () => {
              await RideAssistNative.openNotificationListenerSettings();
              await refreshPermissions();
            }}
          />
        ) : null}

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

        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          {['uber', 'rapido', 'namma_yatri'].map((slug) => {
            const active = testSlug === slug;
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
                  {slug === 'uber' ? 'Uber' : slug === 'rapido' ? 'Rapido' : 'Namma Yatri'}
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
