import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import {
  Card,
  EmptyState,
  InfoBanner,
  ScreenContainer,
  ScreenHeader,
  StatTile,
} from '../../components/UIKit';
import { useTheme } from '../../context/ThemeContext';
import { useAppStore } from '../../store/useAppStore';
import { formatInr } from '../../utils/fareFilter';
import { spacing, typography } from '../../theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Analytics'>;

export const AnalyticsScreen: React.FC<Props> = ({ navigation }) => {
  const { palette } = useTheme();
  const subscription = useAppStore((s) => s.subscription);
  const analytics = useAppStore((s) => s.analytics);

  return (
    <ScreenContainer>
      <ScreenHeader
        title="Ride Analytics"
        subtitle={analytics ? `Timezone: ${analytics.timezone} (${analytics.todayDateIst})` : 'Daily, weekly & monthly stats'}
        onBack={() => navigation.goBack()}
      />

      {!subscription?.hasAccess ? (
        <EmptyState
          icon="chart"
          title="Subscription Required"
          description="Upgrade to Monthly or Yearly Pro to unlock IST daily, weekly, and monthly analytics."
          actionLabel="View Plans"
          onAction={() => navigation.navigate('SubscriptionPlans')}
        />
      ) : !analytics ? (
        <EmptyState
          icon="chart"
          title="No Analytics Yet"
          description="Filtered ride opportunities will populate daily, 7-day, and 30-day insights automatically."
        />
      ) : (
        <>
          <InfoBanner
            title="Verified Earnings Integrity"
            description={analytics.earningsDisclaimer}
            tone="info"
          />

          <Text style={[typography.h3, { color: palette.textPrimary }]}>Daily Summary (Today IST)</Text>
          <View style={styles.row}>
            <StatTile
              label="Total Alerts"
              value={String(analytics.daily.totalOpportunities)}
              caption={`${analytics.daily.eligibleCount} eligible`}
              accent={palette.primary}
            />
            <StatTile
              label="Confirmed Earnings"
              value={
                analytics.daily.earningsDataAvailable
                  ? formatInr(analytics.daily.verifiedEarningsInr)
                  : 'N/A'
              }
              caption={`${analytics.daily.completedConfirmedCount} completed`}
              accent={palette.accentGreen}
            />
          </View>

          <Text style={[typography.h3, { color: palette.textPrimary }]}>Weekly Summary (7 Days)</Text>
          <View style={styles.row}>
            <StatTile
              label="Eligible Rides"
              value={String(analytics.weekly.eligibleCount)}
              caption={`Avg ${formatInr(analytics.weekly.avgEligibleFareInr)}`}
            />
            <StatTile
              label="Filtered Below Min"
              value={String(analytics.weekly.filteredOutCount)}
              caption={`${analytics.weekly.totalOpportunities} total`}
            />
          </View>

          <Text style={[typography.h3, { color: palette.textPrimary }]}>Monthly Summary (30 Days)</Text>
          <View style={styles.row}>
            <StatTile
              label="30-Day Eligible"
              value={String(analytics.monthly.eligibleCount)}
              caption={`Avg ${formatInr(analytics.monthly.avgEligibleFareInr)}`}
            />
            <StatTile
              label="30-Day Earnings"
              value={
                analytics.monthly.earningsDataAvailable
                  ? formatInr(analytics.monthly.verifiedEarningsInr)
                  : 'N/A'
              }
              caption={`${analytics.monthly.completedConfirmedCount} confirmed`}
              accent={palette.accentGreen}
            />
          </View>

          <Card style={{ gap: spacing.sm }}>
            <Text style={[typography.h3, { color: palette.textPrimary }]}>Platform Breakdown (30d)</Text>
            {analytics.platformBreakdown.length === 0 ? (
              <Text style={[typography.caption, { color: palette.textMuted }]}>
                No platform opportunities logged in the past 30 days.
              </Text>
            ) : (
              analytics.platformBreakdown.map((row) => (
                <View key={row.platformName} style={[styles.platRow, { borderTopColor: palette.divider }]}>
                  <View>
                    <Text style={[typography.bodyMedium, { color: palette.textPrimary }]}>
                      {row.platformName}
                    </Text>
                    <Text style={[typography.micro, { color: palette.textMuted }]}>
                      {row.eligible} eligible / {row.total} total
                    </Text>
                  </View>
                  <Text style={[typography.bodyMedium, { color: palette.primary }]}>
                    Avg {formatInr(row.avgFareInr)}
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
  row: { flexDirection: 'row', gap: spacing.md },
  platRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10, borderTopWidth: 1 },
});
