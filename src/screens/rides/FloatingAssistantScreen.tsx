import React, { useEffect, useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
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
import { AppIcon } from '../../components/AppIcon';
import { useTheme } from '../../context/ThemeContext';
import { useAppStore } from '../../store/useAppStore';
import { RideAssistNative } from '../../android/RideAssistNative';
import { formatInr } from '../../utils/fareFilter';
import { spacing, typography } from '../../theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'FloatingAssistant'>;

export const FloatingAssistantScreen: React.FC<Props> = ({ navigation }) => {
  const { palette } = useTheme();
  const preferences = useAppStore((s) => s.preferences);
  const androidPermissions = useAppStore((s) => s.androidPermissions);
  const platforms = useAppStore((s) => s.platforms);
  const refreshPermissions = useAppStore((s) => s.refreshPermissions);
  const toggleFloatingOverlay = useAppStore((s) => s.toggleFloatingOverlay);

  const [busy, setBusy] = useState(false);
  const [previewSent, setPreviewSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void refreshPermissions();
  }, [refreshPermissions]);

  const isOverlayRunning = Boolean(
    androidPermissions.floatingServiceRunning || preferences.floatingOverlayEnabled
  );

  const handleTestFloatingAlert = async () => {
    setError(null);
    const sampleFare = Math.max(preferences.minimumFareInr + 50, 350);
    await RideAssistNative.triggerLocalAlertPreview({
      platformName: 'Uber Driver',
      packageName: 'com.ubercab.driver',
      fareInr: sampleFare,
      pickupInfo: preferences.fromLocation?.trim() || 'Bengaluru Majestic',
      dropInfo: preferences.toLocation?.trim() || 'Electronic City',
    });
    setPreviewSent(true);
  };

  const handleToggle = async (next: boolean) => {
    setBusy(true);
    setError(null);
    const res = await toggleFloatingOverlay(next);
    setBusy(false);
    if (!res.ok) {
      setError(res.error ?? 'Could not change floating overlay.');
      if (res.code === 'SUBSCRIPTION_REQUIRED') {
        navigation.navigate('SubscriptionPlans');
      }
    }
  };

  const enabledApps = platforms.filter((p) => p.isEnabled);

  return (
    <ScreenContainer>
      <ScreenHeader
        title="Floating Assistant"
        subtitle="Draggable Android overlay with compact ride panel"
        onBack={() => navigation.goBack()}
      />

      <Card darkNavy style={{ gap: spacing.md }}>
        <View style={styles.rowBetween}>
          <Badge
            label={androidPermissions.floatingServiceRunning ? 'OVERLAY RUNNING' : 'OVERLAY STOPPED'}
            tone={androidPermissions.floatingServiceRunning ? 'success' : 'neutral'}
          />
          <Text style={[typography.bodyMedium, { color: '#93C5FD' }]}>
            Min {formatInr(preferences.minimumFareInr)}
          </Text>
        </View>
        <Text style={[typography.h2, { color: '#FFFFFF' }]}>Quick Control Over Every App</Text>
        <Text style={[typography.body, { color: '#CBD5E1' }]}>
          When you explicitly grant Android&apos;s &ldquo;Display over other apps&rdquo; permission,
          RideAssist runs a compliant foreground service with a draggable bubble and compact ride
          alert panel.
        </Text>
      </Card>

      <Card style={{ gap: spacing.md }}>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1, paddingRight: spacing.md }}>
            <Text style={[typography.h3, { color: palette.textPrimary }]}>
              Step 1: Overlay Permission
            </Text>
            <Text style={[typography.caption, { color: palette.textSecondary, marginTop: 2 }]}>
              SYSTEM_ALERT_WINDOW — revocable anytime in Android Settings
            </Text>
          </View>
          <Badge
            label={androidPermissions.overlayPermissionGranted ? 'GRANTED' : 'NOT GRANTED'}
            tone={androidPermissions.overlayPermissionGranted ? 'success' : 'warning'}
          />
        </View>

        {!androidPermissions.overlayPermissionGranted ? (
          <PrimaryButton
            label="Grant Display Over Other Apps"
            icon="smartphone"
            onPress={async () => {
              await RideAssistNative.requestOverlayPermission();
              await refreshPermissions();
            }}
          />
        ) : null}

        <View style={[styles.dividerRow, { borderTopColor: palette.divider }]}>
          <View style={{ flex: 1 }}>
            <Text style={[typography.h3, { color: palette.textPrimary }]}>
              Step 2: Floating Window Service
            </Text>
            <Text style={[typography.caption, { color: palette.textSecondary, marginTop: 2 }]}>
              Shows draggable edge-snapping bubble & expandable panel over every app
            </Text>
          </View>
          <Switch
            value={isOverlayRunning}
            onValueChange={handleToggle}
            disabled={busy}
            trackColor={{ false: palette.border, true: palette.accentGreen }}
            thumbColor="#FFFFFF"
          />
        </View>

        {isOverlayRunning ? (
          <PrimaryButton
            label="Test Floating Window Alert Preview"
            variant="success"
            icon="bell"
            onPress={() => void handleTestFloatingAlert()}
          />
        ) : null}

        {previewSent ? (
          <InfoBanner
            title="Preview Sent to Floating Window"
            description="Check the expanded floating window card on screen to test quick -₹50/+₹50 fare controls, dragging, and Open Ride App."
            tone="success"
          />
        ) : null}

        {error ? <Text style={[typography.caption, { color: palette.danger }]}>{error}</Text> : null}
      </Card>

      <InfoBanner
        title="Xiaomi / POCO HyperOS Tip"
        description="On POCO/Xiaomi devices, also enable 'Display pop-up windows while running in the background' under Settings → Apps → RideAssist → Other permissions so the floating window stays visible over Uber, Rapido & Namma Yatri."
        tone="warning"
      />

      <Card style={{ gap: spacing.md }}>
        <Text style={[typography.h3, { color: palette.textPrimary }]}>Overlay Capabilities</Text>
        {[
          'Smoothly draggable bubble snapped to screen edges',
          `Live ON/OFF toggle and minimum fare (${formatInr(preferences.minimumFareInr)}) readout`,
          'Displays latest eligible ride fare & platform alert',
          'Opens original ride app via official Android launch Intent',
          'Close panel & stop foreground service cleanly with zero WindowManager leaks',
        ].map((line) => (
          <View key={line} style={styles.bullet}>
            <AppIcon name="check-circle" size={18} color={palette.accentGreen} />
            <Text style={[typography.body, { color: palette.textSecondary, flex: 1 }]}>{line}</Text>
          </View>
        ))}
      </Card>

      {enabledApps.length > 0 ? (
        <Card style={{ gap: spacing.sm }}>
          <Text style={[typography.h3, { color: palette.textPrimary }]}>Open Enabled Ride Apps</Text>
          {enabledApps.map((p) => (
            <PrimaryButton
              key={p.platformId}
              label={`Launch ${p.name}`}
              variant="outline"
              icon="external-link"
              onPress={() => RideAssistNative.openRideApp(p.androidPackageName)}
            />
          ))}
        </Card>
      ) : null}

      <InfoBanner
        title="No Accessibility Automation"
        description="RideAssist never uses Accessibility Services or simulated taps. You always confirm rides manually inside each ride-hailing app."
        tone="info"
      />
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    paddingTop: spacing.md,
    gap: spacing.md,
  },
  bullet: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
});
