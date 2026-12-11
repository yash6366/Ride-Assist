import React, { useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import {
  Badge,
  Card,
  EmptyState,
  InfoBanner,
  PrimaryButton,
  ScreenContainer,
  ScreenHeader,
} from '../../components/UIKit';
import { useTheme } from '../../context/ThemeContext';
import { useAppStore } from '../../store/useAppStore';
import { RideAssistNative } from '../../android/RideAssistNative';
import { spacing, typography } from '../../theme/theme';

type Nav = NativeStackNavigationProp<RootStackParamList>;

export const PlatformManagementScreen: React.FC = () => {
  const navigation = useNavigation<Nav>();
  const { palette } = useTheme();
  const platforms = useAppStore((s) => s.platforms);
  const androidPermissions = useAppStore((s) => s.androidPermissions);
  const togglePlatform = useAppStore((s) => s.togglePlatform);
  const refreshPermissions = useAppStore((s) => s.refreshPermissions);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleToggle = async (platformId: string, nextVal: boolean) => {
    setBusyId(platformId);
    setError(null);
    try {
      await togglePlatform(platformId, nextVal);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update platform setting.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <ScreenContainer>
      <ScreenHeader
        title="Ride Platforms"
        subtitle="Manage companion notification monitoring per app"
        onBack={navigation.canGoBack() ? () => navigation.goBack() : undefined}
      />

      <InfoBanner
        title="Companion Mode Disclosure"
        description="RideAssist has no official dispatch API integration with Uber, Rapido, Namma Yatri, Ola, or inDrive. Monitoring relies strictly on Android Notification Access that you grant, and live third-party notification formats require physical-device verification."
        tone="info"
      />

      {!androidPermissions.notificationListenerGranted ? (
        <PrimaryButton
          label="Grant Android Notification Listener Access"
          icon="bell"
          onPress={async () => {
            await RideAssistNative.openNotificationListenerSettings();
            await refreshPermissions();
          }}
        />
      ) : null}

      {error ? <Text style={[typography.caption, { color: palette.danger }]}>{error}</Text> : null}

      {platforms.length === 0 ? (
        <EmptyState
          icon="layers"
          title="No Platforms Loaded"
          description="Pull to refresh on Home or sign in to load supported ride platforms."
        />
      ) : (
        platforms.map((p) => (
          <Card key={p.platformId} style={{ gap: spacing.sm }}>
            <View style={styles.rowBetween}>
              <View style={styles.titleRow}>
                <View style={[styles.colorLogo, { backgroundColor: p.brandColor }]}>
                  <Text style={styles.logoLetter}>{p.name.charAt(0)}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[typography.h3, { color: palette.textPrimary }]}>{p.name}</Text>
                  <Text style={[typography.micro, { color: palette.textMuted }]}>
                    {p.androidPackageName}
                  </Text>
                </View>
              </View>
              <Switch
                value={p.isEnabled}
                disabled={busyId === p.platformId}
                onValueChange={(val) => handleToggle(p.platformId, val)}
                trackColor={{ false: palette.border, true: palette.accentGreen }}
                thumbColor="#FFFFFF"
              />
            </View>

            <View style={styles.badges}>
              <Badge
                label={
                  !p.isEnabled
                    ? 'DISABLED'
                    : androidPermissions.notificationListenerGranted
                      ? 'NOTIFICATION READY'
                      : 'PERMISSION NEEDED'
                }
                tone={
                  !p.isEnabled
                    ? 'neutral'
                    : androidPermissions.notificationListenerGranted
                      ? 'success'
                      : 'warning'
                }
              />
              <Badge
                label={p.notificationFormatVerified ? 'FORMAT VERIFIED' : 'COMPANION MODE'}
                tone={p.notificationFormatVerified ? 'success' : 'primary'}
              />
            </View>

            <Text style={[typography.caption, { color: palette.textSecondary }]}>
              {p.integrationDisclosure}
            </Text>

            <PrimaryButton
              label={`Open ${p.name}`}
              variant="outline"
              icon="external-link"
              onPress={() => RideAssistNative.openRideApp(p.androidPackageName)}
              style={{ paddingVertical: 10 }}
            />
          </Card>
        ))
      )}
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, flex: 1 },
  colorLogo: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  logoLetter: { color: '#FFFFFF', fontSize: 18, fontWeight: '800' },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
