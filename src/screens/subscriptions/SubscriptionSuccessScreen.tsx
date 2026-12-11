import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { Badge, Card, InfoBanner, PrimaryButton, ScreenContainer } from '../../components/UIKit';
import { useAppStore } from '../../store/useAppStore';
import { AppIcon } from '../../components/AppIcon';
import { useTheme } from '../../context/ThemeContext';
import { formatShortDate } from '../../utils/fareFilter';
import { spacing, typography } from '../../theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'SubscriptionSuccess'>;

export const SubscriptionSuccessScreen: React.FC<Props> = ({ navigation, route }) => {
  const { subscription } = route.params;
  const { palette } = useTheme();
  const refreshSubscription = useAppStore((s) => s.refreshSubscription);
  const [deviceEntitlement, setDeviceEntitlement] = useState(route.params.deviceEntitlement ?? 'not_applicable');
  const [retrying, setRetrying] = useState(false);
  const deviceFailed = deviceEntitlement === 'failed';

  const retryDeviceVerification = async () => {
    setRetrying(true);
    try {
      await refreshSubscription();
      setDeviceEntitlement(useAppStore.getState().deviceEntitlement ?? 'failed');
    } finally {
      setRetrying(false);
    }
  };
  const planLabel =
    subscription.billingCycle === 'yearly'
      ? 'Yearly'
      : subscription.billingCycle === 'monthly'
        ? 'Monthly'
        : subscription.planName;

  return (
    <ScreenContainer contentStyle={{ justifyContent: 'center', flexGrow: 1 }}>
      <Card style={{ alignItems: 'center', gap: spacing.md, paddingVertical: spacing.xxl }}>
        <View style={[styles.circle, { backgroundColor: palette.accentGreenSoft }]}>
          <AppIcon name="check-circle" size={44} color={palette.accentGreen} />
        </View>
        <Text style={[typography.h1, { color: palette.textPrimary, textAlign: 'center' }]}>
          {deviceFailed ? 'Subscription Activated on Your Account' : 'Subscription Activated Successfully!'}
        </Text>
        <Text style={[typography.body, { color: palette.textSecondary, textAlign: 'center' }]}>
          {deviceFailed
            ? `Your ${subscription.planName} subscription is active on RideAssist servers, but this device has not verified it yet.`
            : deviceEntitlement === 'verified'
              ? `Your ${subscription.planName} subscription is active and verified on this device.`
              : `Your ${subscription.planName} subscription is now active on RideAssist servers.`}
        </Text>
        {deviceFailed ? (
          <InfoBanner
            title="Device verification failed"
            description="Ride assistance stays locked on this phone until it verifies the signed subscription from RideAssist. Your coupon has been used and your plan is safe: retry below, or update the app if this keeps happening."
            tone="warning"
          />
        ) : null}

        <View style={[styles.receiptBox, { backgroundColor: palette.background, borderColor: palette.border }]}>
          <View style={styles.row}>
            <Text style={[typography.caption, { color: palette.textMuted }]}>Plan</Text>
            <Text style={[typography.bodyMedium, { color: palette.textPrimary }]}>{planLabel}</Text>
          </View>
          <View style={styles.row}>
            <Text style={[typography.caption, { color: palette.textMuted }]}>Status</Text>
            <Badge label="ACTIVE" tone="success" />
          </View>
          <View style={styles.row}>
            <Text style={[typography.caption, { color: palette.textMuted }]}>This device</Text>
            <Badge
              label={deviceFailed ? 'NOT VERIFIED' : deviceEntitlement === 'verified' ? 'VERIFIED' : 'N/A'}
              tone={deviceFailed ? 'warning' : deviceEntitlement === 'verified' ? 'success' : 'neutral'}
            />
          </View>
          {subscription.startsAt ? (
            <View style={styles.row}>
              <Text style={[typography.caption, { color: palette.textMuted }]}>Start Date</Text>
              <Text style={[typography.caption, { color: palette.textPrimary }]}>
                {formatShortDate(subscription.startsAt)}
              </Text>
            </View>
          ) : null}
          <View style={styles.row}>
            <Text style={[typography.caption, { color: palette.textMuted }]}>Valid Until</Text>
            <Text style={[typography.bodyMedium, { color: palette.accentGreen }]}>
              {subscription.expiresAt ? formatShortDate(subscription.expiresAt) : 'Active'}
            </Text>
          </View>
        </View>

        {deviceFailed ? (
          <PrimaryButton
            label="Retry verification"
            variant="primary"
            loading={retrying}
            onPress={() => {
              void retryDeviceVerification();
            }}
            style={{ width: '100%' }}
          />
        ) : null}
        <PrimaryButton
          label="Go to Driver Dashboard"
          variant="success"
          onPress={() => navigation.reset({ index: 0, routes: [{ name: 'MainTabs' }] })}
          style={{ width: '100%' }}
        />
        <PrimaryButton
          label="View Subscription Details"
          variant="outline"
          onPress={() => navigation.replace('SubscriptionPlans')}
          style={{ width: '100%' }}
        />
      </Card>
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  circle: {
    width: 84,
    height: 84,
    borderRadius: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  receiptBox: {
    width: '100%',
    padding: spacing.md,
    borderRadius: 12,
    borderWidth: 1,
    gap: spacing.sm,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
});
