import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { useTheme } from '../../context/ThemeContext';
import { useAppStore } from '../../store/useAppStore';
import { rideAssistApi } from '../../services/api';
import { RideAssistNative } from '../../android/RideAssistNative';
import { Badge, Card, PrimaryButton, ScreenContainer, ScreenHeader } from '../../components/UIKit';
import { RideOpportunityItem } from '../../types';

const PACKAGE_BY_SLUG: Record<string, string> = {
  uber: 'com.ubercab.driver',
  rapido: 'com.rapido.rider',
  ola: 'com.olacabs.oladriver',
  namma_yatri: 'in.juspay.nammayatripartner',
  indrive: 'sinet.startup.inDriver',
  porter: 'com.theporter.android.driverapp',
};

export const OpportunityDetailScreen: React.FC = () => {
  const { palette } = useTheme();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, 'OpportunityDetail'>>();
  const { opportunityId } = route.params;

  const applyOpportunityDecision = useAppStore((s) => s.applyOpportunityDecision);
  const preferences = useAppStore((s) => s.preferences);

  const [item, setItem] = useState<RideOpportunityItem | null>(null);
  const [similar, setSimilar] = useState<
    Array<{
      id: string;
      platformName: string;
      detectedFareInr: number;
      pickupLocation: string | null;
      destinationLocation: string | null;
      score: number;
      classification: string;
      driverStatus: string;
      detectedAt: string;
    }>
  >([]);
  const [showSimilar, setShowSimilar] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const detail = await rideAssistApi.getOpportunityDetail(opportunityId);
      setItem(detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load opportunity details.');
    } finally {
      setLoading(false);
    }
  }, [opportunityId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const handleAction = async (
    action:
      | 'view'
      | 'open_partner_app'
      | 'dismiss'
      | 'snooze'
      | 'confirm_accepted'
      | 'confirm_rejected'
  ) => {
    if (!item) return;
    setBusyAction(action);
    try {
      const updated = await applyOpportunityDecision(item.id, action, {
        snoozeMinutes: preferences.alertSnoozeMinutes ?? 15,
      });
      setItem(updated);

      if (action === 'open_partner_app') {
        const pkg = PACKAGE_BY_SLUG[item.platformSlug] ?? '';
        if (pkg && RideAssistNative.isAvailable()) {
          const launched = await RideAssistNative.openPartnerApp(pkg);
          if (!launched) {
            Alert.alert(
              'Partner App Not Found',
              `${item.platformName} is not installed on this device. Status was recorded as OPENED_PARTNER_APP.`
            );
          }
        }
      }
    } catch (err) {
      Alert.alert('Action Failed', err instanceof Error ? err.message : 'Unable to update opportunity status.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleLoadSimilar = async () => {
    if (!item) return;
    if (showSimilar) {
      setShowSimilar(false);
      return;
    }
    setBusyAction('similar');
    try {
      const res = await rideAssistApi.getSimilarOpportunities(item.id);
      setSimilar(res.items);
      setShowSimilar(true);
    } catch (err) {
      Alert.alert('Unable to Load', err instanceof Error ? err.message : 'Could not load similar opportunities.');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <ScreenContainer>
      <ScreenHeader
        title="Opportunity Details"
        subtitle="Review fare, route & choose your action manually"
        onBack={() => navigation.goBack()}
      />

      {loading ? (
        <Card>
          <ActivityIndicator size="large" color={palette.primary} />
        </Card>
      ) : error || !item ? (
        <Card>
          <Text style={[styles.errorText, { color: palette.danger }]}>
            {error ?? 'Opportunity unavailable.'}
          </Text>
          <PrimaryButton label="Retry" onPress={() => void loadDetail()} />
        </Card>
      ) : (
        <>
          <Card>
            <View style={styles.rowBetween}>
              <Text style={[styles.platformTitle, { color: palette.textPrimary }]}>{item.platformName}</Text>
              <Badge
                label={item.driverStatus ?? 'DETECTED'}
                tone={item.driverStatus === 'ACCEPTED_CONFIRMED' ? 'success' : item.driverStatus === 'DISMISSED' ? 'danger' : 'primary'}
              />
            </View>

            <Text style={[styles.fareValue, { color: palette.primary }]}>
              ₹{item.detectedFareInr}
            </Text>
            <Text style={[styles.metaText, { color: palette.textSecondary }]}>
              Score: {item.score}/100 • {item.classification} • Detected {new Date(item.detectedAt).toLocaleString()}
            </Text>

            <View style={styles.detailBlock}>
              <Text style={[styles.label, { color: palette.textSecondary }]}>Pickup</Text>
              <Text style={[styles.value, { color: palette.textPrimary }]}>
                {item.pickupLocation ?? 'Unavailable in notification'}
              </Text>
            </View>

            <View style={styles.detailBlock}>
              <Text style={[styles.label, { color: palette.textSecondary }]}>Destination</Text>
              <Text style={[styles.value, { color: palette.textPrimary }]}>
                {item.destinationLocation ?? 'Unavailable in notification'}
              </Text>
            </View>

            <View style={styles.detailBlock}>
              <Text style={[styles.label, { color: palette.textSecondary }]}>Trip Metrics</Text>
              <Text style={[styles.value, { color: palette.textPrimary }]}>
                Distance: {item.distanceKm !== null ? `${item.distanceKm} km` : 'Unavailable'} • Duration:{' '}
                {item.durationMin !== null ? `${item.durationMin} min` : 'Unavailable'} • Rate:{' '}
                {item.farePerKmInr !== null ? `₹${item.farePerKmInr}/km` : 'Unavailable'}
              </Text>
            </View>
          </Card>

          <Card>
            <Text style={[styles.sectionTitle, { color: palette.textPrimary }]}>Why It Matched & Missing Data</Text>
            <Text style={[styles.metaText, { color: palette.textSecondary }]}>
              {item.explanation?.recommendation ?? 'Evaluated against your saved preferences.'}
            </Text>
            {(item.explanation?.reasons ?? []).map((reason, idx) => (
              <Text key={idx} style={[styles.bulletText, { color: palette.textPrimary }]}>
                • {reason}
              </Text>
            ))}
            {(item.explanation?.missingFields ?? []).length > 0 && (
              <Text style={[styles.metaText, { color: palette.warning, marginTop: 6 }]}>
                Missing fields: {(item.explanation.missingFields ?? []).join(', ')}
              </Text>
            )}
          </Card>

          <Card>
            <Text style={[styles.sectionTitle, { color: palette.textPrimary }]}>Driver Actions (Manual Only)</Text>
            <Text style={[styles.disclaimer, { color: palette.textSecondary }]}>
              Opening the partner app launches it for your review only — RideAssist never auto-accepts rides or marks a ride accepted automatically.
            </Text>

            <View style={styles.actionStack}>
              <PrimaryButton
                label={busyAction === 'open_partner_app' ? 'Opening...' : `Open ${item.platformName}`}
                onPress={() => void handleAction('open_partner_app')}
                disabled={busyAction !== null}
              />
              <View style={styles.actionRow}>
                <TouchableOpacity
                  style={[styles.secondaryBtn, { borderColor: palette.border }]}
                  onPress={() => void handleAction('view')}
                  disabled={busyAction !== null}
                >
                  <Text style={[styles.secondaryBtnText, { color: palette.textPrimary }]}>Mark Reviewed</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.secondaryBtn, { borderColor: palette.border }]}
                  onPress={() => void handleAction('dismiss')}
                  disabled={busyAction !== null}
                >
                  <Text style={[styles.secondaryBtnText, { color: palette.danger }]}>Dismiss</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.actionRow}>
                <TouchableOpacity
                  style={[styles.secondaryBtn, { borderColor: palette.border }]}
                  onPress={() => void handleAction('confirm_accepted')}
                  disabled={busyAction !== null}
                >
                  <Text style={[styles.secondaryBtnText, { color: palette.accentGreen }]}>Confirm Accepted</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.secondaryBtn, { borderColor: palette.border }]}
                  onPress={() => void handleAction('confirm_rejected')}
                  disabled={busyAction !== null}
                >
                  <Text style={[styles.secondaryBtnText, { color: palette.textSecondary }]}>Confirm Rejected</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.actionRow}>
                <TouchableOpacity
                  style={[styles.secondaryBtn, { borderColor: palette.border }]}
                  onPress={() => void handleAction('snooze')}
                  disabled={busyAction !== null}
                >
                  <Text style={[styles.secondaryBtnText, { color: palette.warning }]}>
                    Snooze Alerts ({preferences.alertSnoozeMinutes ?? 15}m)
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.secondaryBtn, { borderColor: palette.border }]}
                  onPress={() => void handleLoadSimilar()}
                  disabled={busyAction !== null}
                >
                  <Text style={[styles.secondaryBtnText, { color: palette.primary }]}>
                    {showSimilar ? 'Hide Similar' : 'View Similar'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </Card>

          {showSimilar && (
            <Card>
              <Text style={[styles.sectionTitle, { color: palette.textPrimary }]}>Similar Opportunities</Text>
              {similar.length === 0 ? (
                <Text style={[styles.metaText, { color: palette.textSecondary }]}>
                  No similar opportunities recorded yet.
                </Text>
              ) : (
                similar.map((s) => (
                  <TouchableOpacity
                    key={s.id}
                    style={[styles.historyRow, { borderBottomColor: palette.border }]}
                    onPress={() => navigation.push('OpportunityDetail', { opportunityId: s.id })}
                  >
                    <Text style={[styles.value, { color: palette.textPrimary }]}>
                      {s.platformName} • ₹{s.detectedFareInr} • Score {s.score}/100
                    </Text>
                    <Text style={[styles.metaText, { color: palette.textSecondary }]}>
                      {s.pickupLocation ?? 'Pickup N/A'} → {s.destinationLocation ?? 'Drop N/A'} ({s.driverStatus})
                    </Text>
                  </TouchableOpacity>
                ))
              )}
            </Card>
          )}

          <Card>
            <Text style={[styles.sectionTitle, { color: palette.textPrimary }]}>Decision History</Text>
            {(item.decisionHistory ?? []).length === 0 ? (
              <Text style={[styles.metaText, { color: palette.textSecondary }]}>No decision events recorded yet.</Text>
            ) : (
              (item.decisionHistory ?? []).map((ev) => (
                <View key={ev.id} style={[styles.historyRow, { borderBottomColor: palette.border }]}>
                  <Text style={[styles.value, { color: palette.textPrimary }]}>
                    {ev.previousStatus} → {ev.newStatus}
                  </Text>
                  <Text style={[styles.metaText, { color: palette.textSecondary }]}>
                    {ev.actionSource} • {new Date(ev.createdAt).toLocaleString()}
                  </Text>
                </View>
              ))
            )}
          </Card>
        </>
      )}
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  platformTitle: { fontSize: 18, fontWeight: '800' },
  fareValue: { fontSize: 28, fontWeight: '800', marginTop: 6 },
  metaText: { fontSize: 12, marginTop: 4 },
  detailBlock: { marginTop: 10 },
  label: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase' },
  value: { fontSize: 14, fontWeight: '600', marginTop: 2 },
  sectionTitle: { fontSize: 15, fontWeight: '800', marginBottom: 6 },
  bulletText: { fontSize: 13, marginTop: 4 },
  disclaimer: { fontSize: 12, marginBottom: 10 },
  actionStack: { gap: 10 },
  actionRow: { flexDirection: 'row', gap: 10 },
  secondaryBtn: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 8,
    alignItems: 'center',
  },
  secondaryBtnText: { fontSize: 12, fontWeight: '700' },
  historyRow: { paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  errorText: { fontSize: 14, marginBottom: 10 },
});
