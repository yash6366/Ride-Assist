import React, { useEffect, useState } from 'react';
import { StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { Card, InfoBanner, PrimaryButton, ScreenContainer, ScreenHeader } from '../../components/UIKit';
import { useTheme } from '../../context/ThemeContext';
import { useAppStore } from '../../store/useAppStore';
import { getApiBaseUrl, rideAssistApi, setApiBaseUrl } from '../../services/api';
import { ThemeMode } from '../../types';
import { radius, spacing, typography } from '../../theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Settings'>;

export const SettingsScreen: React.FC<Props> = ({ navigation }) => {
  const { palette, themeMode, setThemeMode } = useTheme();
  const preferences = useAppStore((s) => s.preferences);
  const updatePreferences = useAppStore((s) => s.updatePreferences);
  const snoozeAlerts = useAppStore((s) => s.snoozeAlerts);

  const [apiUrl, setApiUrl] = useState(getApiBaseUrl());
  const [savedUrl, setSavedUrl] = useState(false);
  const [quietStart, setQuietStart] = useState(preferences.quietHoursStart ?? '23:00');
  const [quietEnd, setQuietEnd] = useState(preferences.quietHoursEnd ?? '06:00');
  const [diagExportMessage, setDiagExportMessage] = useState<string | null>(null);
  const [settingsError, setSettingsError] = useState<string | null>(null);

  useEffect(() => {
    setQuietStart(preferences.quietHoursStart ?? '23:00');
    setQuietEnd(preferences.quietHoursEnd ?? '06:00');
  }, [preferences.quietHoursStart, preferences.quietHoursEnd]);

  const safeUpdate = async (updates: Parameters<typeof updatePreferences>[0]) => {
    setSettingsError(null);
    try {
      await updatePreferences(updates);
    } catch (err) {
      setSettingsError(err instanceof Error ? err.message : 'Unable to save settings.');
    }
  };

  const safeSnooze = async (mins: number) => {
    setSettingsError(null);
    try {
      await snoozeAlerts(mins);
    } catch (err) {
      setSettingsError(err instanceof Error ? err.message : 'Unable to update alert snooze.');
    }
  };

  const handleSaveApi = async () => {
    const trimmed = apiUrl.trim();
    if (!/^https?:\/\/.+/i.test(trimmed)) {
      setSettingsError('Enter a valid http:// or https:// backend API URL.');
      return;
    }
    setSettingsError(null);
    await setApiBaseUrl(trimmed);
    setSavedUrl(true);
  };

  return (
    <ScreenContainer>
      <ScreenHeader
        title="Settings"
        subtitle="Appearance, alert behavior & backend endpoint"
        onBack={() => navigation.goBack()}
      />

      {settingsError ? <InfoBanner title="Settings Error" description={settingsError} tone="warning" /> : null}

      <Card style={{ gap: spacing.md }}>
        <Text style={[typography.h3, { color: palette.textPrimary }]}>Theme Appearance</Text>
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          {(['light', 'dark', 'system'] as ThemeMode[]).map((mode) => {
            const active = themeMode === mode;
            return (
              <TouchableOpacity
                key={mode}
                onPress={async () => {
                  await setThemeMode(mode);
                  await updatePreferences({ themeMode: mode }).catch(() => undefined);
                }}
                style={[
                  styles.modeChip,
                  {
                    backgroundColor: active ? palette.primary : palette.background,
                    borderColor: active ? palette.primary : palette.border,
                  },
                ]}
              >
                <Text style={[typography.caption, { color: active ? '#FFFFFF' : palette.textPrimary }]}>
                  {mode.toUpperCase()}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </Card>

      <Card style={{ gap: spacing.md }}>
        <Text style={[typography.h3, { color: palette.textPrimary }]}>Eligible-Ride Alerts</Text>
        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={[typography.bodyMedium, { color: palette.textPrimary }]}>Sound Alerts</Text>
            <Text style={[typography.caption, { color: palette.textMuted }]}>
              Play notification chime for eligible fares
            </Text>
          </View>
          <Switch
            value={preferences.soundAlertsEnabled}
            onValueChange={(v) => void safeUpdate({ soundAlertsEnabled: v })}
            trackColor={{ false: palette.border, true: palette.accentGreen }}
            thumbColor="#FFFFFF"
          />
        </View>
        <View style={[styles.switchRow, { borderTopWidth: 1, borderTopColor: palette.divider, paddingTop: spacing.md }]}>
          <View style={{ flex: 1 }}>
            <Text style={[typography.bodyMedium, { color: palette.textPrimary }]}>Vibration Alerts</Text>
            <Text style={[typography.caption, { color: palette.textMuted }]}>
              Vibrate when an eligible opportunity arrives
            </Text>
          </View>
          <Switch
            value={preferences.vibrationAlertsEnabled}
            onValueChange={(v) => void safeUpdate({ vibrationAlertsEnabled: v })}
            trackColor={{ false: palette.border, true: palette.accentGreen }}
            thumbColor="#FFFFFF"
          />
        </View>
        <View style={[styles.switchRow, { borderTopWidth: 1, borderTopColor: palette.divider, paddingTop: spacing.md }]}>
          <View style={{ flex: 1 }}>
            <Text style={[typography.bodyMedium, { color: palette.textPrimary }]}>Lockscreen Privacy Mode</Text>
            <Text style={[typography.caption, { color: palette.textMuted }]}>
              Hide fare & route details on locked screen
            </Text>
          </View>
          <Switch
            value={preferences.lockscreenPrivacyMode !== false}
            onValueChange={(v) => void safeUpdate({ lockscreenPrivacyMode: v })}
            trackColor={{ false: palette.border, true: palette.accentGreen }}
            thumbColor="#FFFFFF"
          />
        </View>
        <View style={[styles.switchRow, { borderTopWidth: 1, borderTopColor: palette.divider, paddingTop: spacing.md }]}>
          <View style={{ flex: 1 }}>
            <Text style={[typography.bodyMedium, { color: palette.textPrimary }]}>Quiet Hours</Text>
            <Text style={[typography.caption, { color: palette.textMuted }]}>
              Suppress alerts during {quietStart} – {quietEnd}
            </Text>
          </View>
          <Switch
            value={preferences.quietHoursEnabled}
            onValueChange={(v) =>
              void safeUpdate({
                quietHoursEnabled: v,
                quietHoursStart: quietStart,
                quietHoursEnd: quietEnd,
              })
            }
            trackColor={{ false: palette.border, true: palette.accentGreen }}
            thumbColor="#FFFFFF"
          />
        </View>
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          <TextInput
            value={quietStart}
            onChangeText={setQuietStart}
            placeholder="23:00"
            style={[
              styles.input,
              { flex: 1, backgroundColor: palette.background, borderColor: palette.border, color: palette.textPrimary },
            ]}
          />
          <TextInput
            value={quietEnd}
            onChangeText={setQuietEnd}
            placeholder="06:00"
            style={[
              styles.input,
              { flex: 1, backgroundColor: palette.background, borderColor: palette.border, color: palette.textPrimary },
            ]}
          />
        </View>
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          {[15, 30, 0].map((mins) => (
            <TouchableOpacity
              key={mins}
              onPress={() => void safeSnooze(mins)}
              style={[
                styles.modeChip,
                { backgroundColor: palette.background, borderColor: palette.border },
              ]}
            >
              <Text style={[typography.caption, { color: palette.textPrimary }]}>
                {mins > 0 ? `Snooze ${mins}m` : 'Resume Alerts'}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </Card>

      <Card style={{ gap: spacing.md }}>
        <Text style={[typography.h3, { color: palette.textPrimary }]}>Pilot Diagnostics (Redacted)</Text>
        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={[typography.bodyMedium, { color: palette.textPrimary }]}>Diagnostic Mode</Text>
            <Text style={[typography.caption, { color: palette.textMuted }]}>
              Record latency & delivery health without PII
            </Text>
          </View>
          <Switch
            value={Boolean(preferences.diagnosticModeEnabled)}
            onValueChange={(v) => void safeUpdate({ diagnosticModeEnabled: v })}
            trackColor={{ false: palette.border, true: palette.accentGreen }}
            thumbColor="#FFFFFF"
          />
        </View>
        <PrimaryButton
          label="Export Redacted Diagnostics"
          variant="outline"
          onPress={async () => {
            try {
              const report = await rideAssistApi.getOperationalDiagnosticsExport();
              setDiagExportMessage(
                `Exported at ${String(report.exportedAt ?? 'now')} (PII redacted: ${String(report.redactionApplied)})`
              );
            } catch (err) {
              setDiagExportMessage(err instanceof Error ? err.message : 'Unable to export diagnostics.');
            }
          }}
        />
        {diagExportMessage ? (
          <InfoBanner title="Diagnostic Report" description={diagExportMessage} tone="info" />
        ) : null}
      </Card>

      {typeof __DEV__ !== 'undefined' && __DEV__ ? (
        <Card style={{ gap: spacing.md }}>
          <Text style={[typography.h3, { color: palette.textPrimary }]}>API Server Endpoint (Dev Only)</Text>
          <Text style={[typography.caption, { color: palette.textMuted }]}>
            Android emulator default is http://10.0.2.2:4000/api/v1. Release builds always enforce HTTPS.
          </Text>
          <TextInput
            value={apiUrl}
            onChangeText={(t) => {
              setApiUrl(t);
              setSavedUrl(false);
            }}
            autoCapitalize="none"
            autoCorrect={false}
            style={[
              styles.input,
              { backgroundColor: palette.background, borderColor: palette.border, color: palette.textPrimary },
            ]}
          />
          <PrimaryButton label="Save Server Endpoint" variant="outline" onPress={handleSaveApi} />
          {savedUrl ? (
            <InfoBanner
              title="Endpoint Saved"
              description={`API requests will now target ${apiUrl}`}
              tone="success"
            />
          ) : null}
        </Card>
      ) : null}
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  modeChip: { flex: 1, paddingVertical: 11, borderRadius: radius.md, borderWidth: 1, alignItems: 'center' },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  input: { borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: 11, fontSize: 13 },
});
