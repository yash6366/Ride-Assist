import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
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
import { formatInr, formatShortDate } from '../../utils/fareFilter';
import { formatClassificationLabel } from '../../utils/opportunityEngine';
import { radius, spacing, typography } from '../../theme/theme';
import { getLocalOfferHistory, LocalOfferEntry } from '../../services/localOfferHistory';

type Nav = NativeStackNavigationProp<RootStackParamList>;

const STATUS_FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'eligible_alerted', label: 'Eligible' },
  { key: 'filtered_below_min', label: 'Below Min' },
  { key: 'driver_marked_completed', label: 'Completed' },
] as const;

const CLASSIFICATION_FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'STRONG_MATCH', label: 'Strong' },
  { key: 'GOOD_MATCH', label: 'Good' },
  { key: 'REJECTED', label: 'Rejected' },
  { key: 'INCOMPLETE_DATA', label: 'Incomplete' },
] as const;

export const RideActivityScreen: React.FC = () => {
  const navigation = useNavigation<Nav>();
  const { palette } = useTheme();
  const subscription = useAppStore((s) => s.subscription);
  const recentActivity = useAppStore((s) => s.recentActivity);
  const opportunities = useAppStore((s) => s.opportunities);
  const markActivityStatus = useAppStore((s) => s.markActivityStatus);

  const userId = useAppStore((s) => s.user?.id);
  const [viewMode, setViewMode] = useState<'opportunities' | 'activity' | 'phone'>('opportunities');
  const [localOffers, setLocalOffers] = useState<LocalOfferEntry[]>([]);

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    void getLocalOfferHistory(userId).then((items) => {
      if (alive) setLocalOffers(items);
    });
    return () => {
      alive = false;
    };
  }, [userId, viewMode]);
  const [filter, setFilter] = useState<string>('all');
  const [classFilter, setClassFilter] = useState<string>('all');
  const [driverStatusFilter, setDriverStatusFilter] = useState<string>('all');
  const [minScoreFilter, setMinScoreFilter] = useState<string>('');
  const [minFareFilter, setMinFareFilter] = useState<string>('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const visibleItems =
    filter === 'all' ? recentActivity : recentActivity.filter((i) => i.status === filter);

  const visibleOpportunities = opportunities.filter((o) => {
    if (classFilter !== 'all' && o.classification !== classFilter) return false;
    if (driverStatusFilter !== 'all' && (o.driverStatus ?? 'DETECTED') !== driverStatusFilter) return false;
    const minScore = Number(minScoreFilter);
    if (minScoreFilter.trim() && Number.isFinite(minScore) && o.score < minScore) return false;
    const minFare = Number(minFareFilter);
    if (minFareFilter.trim() && Number.isFinite(minFare) && o.detectedFareInr < minFare) return false;
    return true;
  });

  const handleMark = async (
    id: string,
    status: 'opened_in_app' | 'driver_marked_completed' | 'driver_dismissed'
  ) => {
    setBusyId(id);
    setActionError(null);
    try {
      await markActivityStatus(id, status);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update ride activity.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <ScreenContainer>
      <ScreenHeader
        title="Ride Activity"
        subtitle="Filtered ride opportunities & manual confirmations"
        onBack={navigation.canGoBack() ? () => navigation.goBack() : undefined}
        rightElement={
          <TouchableOpacity onPress={() => navigation.navigate('Analytics')}>
            <Text style={[typography.bodyMedium, { color: palette.primary }]}>Analytics</Text>
          </TouchableOpacity>
        }
      />

      {actionError ? <InfoBanner title="Update Failed" description={actionError} tone="warning" /> : null}

      {!subscription?.hasAccess ? (
        <EmptyState
          icon="crown"
          title="Subscription Required"
          description="Activate a Monthly (₹199) or Yearly (₹1,999) plan to view ride activity history and analytics."
          actionLabel="View Subscription Plans"
          onAction={() => navigation.navigate('SubscriptionPlans')}
        />
      ) : (
        <>
          <View style={styles.filterRow}>
            {(
              [
                { key: 'opportunities', label: `Scored Opportunities (${opportunities.length})` },
                { key: 'activity', label: `Activity Log (${recentActivity.length})` },
                { key: 'phone', label: `On This Phone (${localOffers.length})` },
              ] as const
            ).map((tab) => {
              const active = viewMode === tab.key;
              return (
                <TouchableOpacity
                  key={tab.key}
                  onPress={() => setViewMode(tab.key)}
                  style={[
                    styles.filterChip,
                    {
                      backgroundColor: active ? palette.primary : palette.surface,
                      borderColor: active ? palette.primary : palette.border,
                    },
                  ]}
                >
                  <Text style={[typography.caption, { color: active ? '#FFFFFF' : palette.textPrimary }]}>
                    {tab.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {viewMode === 'phone' ? (
            <>
              <Text style={[typography.caption, { color: palette.textMuted }]}>
                Last {localOffers.length} offers detected on this phone, newest first. Works offline. These are
                detected offers, not accepted or completed rides.
              </Text>
              {localOffers.length === 0 ? (
                <EmptyState
                  icon="activity"
                  title="No Offers On This Phone Yet"
                  description="Offers detected while RideAssist is active are listed here, even without internet."
                />
              ) : (
                localOffers.map((o) => (
                  <Card key={o.key} style={{ gap: 4 }}>
                    <View style={styles.rowBetween}>
                      <View style={{ flex: 1 }}>
                        <Text style={[typography.h3, { color: palette.textPrimary }]}>{o.platformName}</Text>
                        <Text style={[typography.micro, { color: palette.textMuted }]}>{formatShortDate(o.receivedAt)}</Text>
                      </View>
                      <Text style={[typography.h2, { color: palette.primary }]}>{formatInr(o.fareInr)}</Text>
                    </View>
                    {o.matchDecision ? (
                      <Badge
                        label={o.matchDecision.replace(/_/g, ' ')}
                        tone={o.matchDecision === 'MATCHED' ? 'success' : 'neutral'}
                      />
                    ) : null}
                    {o.decisionReason ? (
                      <Text style={[typography.caption, { color: palette.textSecondary }]}>{o.decisionReason}</Text>
                    ) : null}
                    <Text style={[typography.micro, { color: palette.textMuted }]}>
                      {[
                        o.rideCategory ? o.rideCategory.toUpperCase() : null,
                        o.pickupDistanceKm !== undefined ? `Pickup ${o.pickupDistanceKm} km` : null,
                        o.tripDistanceKm !== undefined ? `Trip ${o.tripDistanceKm} km` : null,
                        o.farePerKmInr !== undefined ? `₹${o.farePerKmInr}/km` : null,
                        o.estimatedEarningsPerHourInr !== undefined ? `~₹${Math.round(o.estimatedEarningsPerHourInr)}/hr` : null,
                      ]
                        .filter(Boolean)
                        .join(' • ') || 'Details not shown in the offer'}
                    </Text>
                    {o.pickupInfo || o.dropInfo ? (
                      <Text style={[typography.caption, { color: palette.textSecondary }]}>
                        {o.pickupInfo ?? 'Pickup in app'} → {o.dropInfo ?? 'Drop in app'}
                      </Text>
                    ) : null}
                  </Card>
                ))
              )}
            </>
          ) : viewMode === 'opportunities' ? (
            <>
              <View style={styles.filterRow}>
                {CLASSIFICATION_FILTERS.map((f) => {
                  const active = classFilter === f.key;
                  return (
                    <TouchableOpacity
                      key={f.key}
                      onPress={() => setClassFilter(f.key)}
                      style={[
                        styles.filterChip,
                        {
                          backgroundColor: active ? palette.primary : palette.surface,
                          borderColor: active ? palette.primary : palette.border,
                        },
                      ]}
                    >
                      <Text style={[typography.caption, { color: active ? '#FFFFFF' : palette.textPrimary }]}>
                        {f.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <View style={styles.filterRow}>
                {[
                  { key: 'all', label: 'All Statuses' },
                  { key: 'ALERTED', label: 'Alerted' },
                  { key: 'OPENED_PARTNER_APP', label: 'Opened App' },
                  { key: 'ACCEPTED_CONFIRMED', label: 'Accepted' },
                  { key: 'DISMISSED', label: 'Dismissed' },
                ].map((s) => {
                  const active = driverStatusFilter === s.key;
                  return (
                    <TouchableOpacity
                      key={s.key}
                      onPress={() => setDriverStatusFilter(s.key)}
                      style={[
                        styles.filterChip,
                        {
                          backgroundColor: active ? palette.primary : palette.surface,
                          borderColor: active ? palette.primary : palette.border,
                        },
                      ]}
                    >
                      <Text style={[typography.caption, { color: active ? '#FFFFFF' : palette.textPrimary }]}>
                        {s.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <View style={styles.actionRow}>
                <TextInput
                  value={minScoreFilter}
                  onChangeText={(t) => setMinScoreFilter(t.replace(/\D/g, '').slice(0, 3))}
                  keyboardType="number-pad"
                  placeholder="Min Score (0-100)"
                  placeholderTextColor={palette.textMuted}
                  style={[styles.rangeInput, { backgroundColor: palette.surface, borderColor: palette.border, color: palette.textPrimary }]}
                />
                <TextInput
                  value={minFareFilter}
                  onChangeText={(t) => setMinFareFilter(t.replace(/\D/g, '').slice(0, 5))}
                  keyboardType="number-pad"
                  placeholder="Min Fare ₹"
                  placeholderTextColor={palette.textMuted}
                  style={[styles.rangeInput, { backgroundColor: palette.surface, borderColor: palette.border, color: palette.textPrimary }]}
                />
              </View>

              {visibleOpportunities.length === 0 ? (
                <EmptyState
                  icon="activity"
                  title="No Scored Opportunities Yet"
                  description="Permitted ride notifications evaluated by the Phase 3 Scoring Engine will appear here with explanations."
                  actionLabel="Open Ride Assistant"
                  onAction={() => navigation.navigate('RideAssistant')}
                />
              ) : (
                visibleOpportunities.map((opp) => {
                  const tone =
                    opp.classification === 'STRONG_MATCH' || opp.classification === 'GOOD_MATCH'
                      ? 'success'
                      : opp.classification === 'LOW_MATCH'
                        ? 'primary'
                        : opp.classification === 'INCOMPLETE_DATA' || opp.classification === 'NEEDS_REVIEW'
                          ? 'warning'
                          : 'neutral';
                  return (
                    <Card key={opp.id} style={{ gap: spacing.xs }}>
                      <TouchableOpacity
                        activeOpacity={0.75}
                        onPress={() => navigation.navigate('OpportunityDetail', { opportunityId: opp.id })}
                        style={{ gap: spacing.xs }}
                      >
                        <View style={styles.rowBetween}>
                          <View style={{ flex: 1 }}>
                            <Text style={[typography.h3, { color: palette.textPrimary }]}>{opp.platformName}</Text>
                            <Text style={[typography.micro, { color: palette.textMuted }]}>
                              {formatShortDate(opp.detectedAt)} • {opp.algorithmVersion}
                            </Text>
                          </View>
                          <Text style={[typography.h2, { color: palette.primary }]}>
                            {formatInr(opp.detectedFareInr)}
                          </Text>
                        </View>
                        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                          <Badge label={formatClassificationLabel(opp.classification)} tone={tone} />
                          <Badge label={`SCORE ${opp.score}/100`} tone="primary" />
                          {opp.driverStatus ? (
                            <Badge label={opp.driverStatus} tone="neutral" />
                          ) : null}
                          {opp.farePerKmInr !== null ? (
                            <Badge label={`₹${opp.farePerKmInr}/km`} tone="neutral" />
                          ) : null}
                        </View>
                        <Text style={[typography.caption, { color: palette.textSecondary }]}>
                          {opp.pickupLocation ?? 'Pickup unavailable'} → {opp.destinationLocation ?? 'Destination unavailable'}
                          {opp.distanceKm !== null ? ` • ${opp.distanceKm} km` : ''}
                          {opp.durationMin !== null ? ` • ${opp.durationMin} min` : ''}
                        </Text>
                        {opp.explanation?.recommendation ? (
                          <Text style={[typography.micro, { color: palette.textMuted }]}>
                            {opp.explanation.recommendation}
                          </Text>
                        ) : null}
                        <Text style={[typography.micro, { color: palette.primary, fontWeight: '700' }]}>
                          Tap to view details & manual actions →
                        </Text>
                      </TouchableOpacity>
                    </Card>
                  );
                })
              )}
            </>
          ) : (
            <>
              <View style={styles.filterRow}>
                {STATUS_FILTERS.map((f) => {
                  const active = filter === f.key;
                  return (
                    <TouchableOpacity
                      key={f.key}
                      onPress={() => setFilter(f.key)}
                      style={[
                        styles.filterChip,
                        {
                          backgroundColor: active ? palette.primary : palette.surface,
                          borderColor: active ? palette.primary : palette.border,
                        },
                      ]}
                    >
                      <Text style={[typography.caption, { color: active ? '#FFFFFF' : palette.textPrimary }]}>
                        {f.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {visibleItems.length === 0 ? (
                <EmptyState
                  icon="activity"
                  title="No Ride Opportunities Yet"
                  description="When RideAssist is active and receives permitted notifications, filtered opportunities will appear here."
                  actionLabel="Open Ride Assistant"
                  onAction={() => navigation.navigate('RideAssistant')}
                />
              ) : (
                visibleItems.map((item) => {
                  const tone =
                    item.status === 'driver_marked_completed' || item.status === 'eligible_alerted'
                      ? 'success'
                      : item.status === 'opened_in_app'
                        ? 'primary'
                        : 'neutral';

                  return (
                    <Card key={item.id} style={{ gap: spacing.sm }}>
                      <View style={styles.rowBetween}>
                        <View>
                          <Text style={[typography.h3, { color: palette.textPrimary }]}>
                            {item.platformName}
                          </Text>
                          <Text style={[typography.micro, { color: palette.textMuted }]}>
                            {item.activityDateIst || formatShortDate(item.createdAt)}
                          </Text>
                        </View>
                        <Text style={[typography.h2, { color: palette.primary }]}>
                          {formatInr(item.fareInr)}
                        </Text>
                      </View>

                      <Badge label={item.status.replace(/_/g, ' ').toUpperCase()} tone={tone} />

                      {item.pickupInfo || item.dropInfo ? (
                        <Text style={[typography.caption, { color: palette.textSecondary }]}>
                          {item.pickupInfo ?? 'Pickup in app'} → {item.dropInfo ?? 'Drop in app'}
                        </Text>
                      ) : null}

                      {item.status === 'eligible_alerted' || item.status === 'opened_in_app' ? (
                        <View style={styles.actionRow}>
                          <PrimaryButton
                            label="Mark Completed"
                            variant="success"
                            loading={busyId === item.id}
                            onPress={() => handleMark(item.id, 'driver_marked_completed')}
                            style={{ flex: 1, paddingVertical: 10 }}
                          />
                          <PrimaryButton
                            label="Dismiss"
                            variant="outline"
                            disabled={busyId === item.id}
                            onPress={() => handleMark(item.id, 'driver_dismissed')}
                            style={{ flex: 1, paddingVertical: 10 }}
                          />
                        </View>
                      ) : null}
                    </Card>
                  );
                })
              )}
            </>
          )}
        </>
      )}
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  filterChip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.pill, borderWidth: 1 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  actionRow: { flexDirection: 'row', gap: spacing.sm, marginTop: 4 },
  rangeInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: 8,
    fontSize: 13,
  },
});
