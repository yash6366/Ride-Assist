import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import {
  Badge,
  Card,
  EmptyState,
  LoadingSkeleton,
  ScreenContainer,
  ScreenHeader,
} from '../../components/UIKit';
import { useTheme } from '../../context/ThemeContext';
import { useAppStore } from '../../store/useAppStore';
import { formatInr, formatShortDate } from '../../utils/fareFilter';
import { spacing, typography } from '../../theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'PaymentHistory'>;

export const PaymentHistoryScreen: React.FC<Props> = ({ navigation }) => {
  const { palette } = useTheme();
  const paymentHistory = useAppStore((s) => s.paymentHistory);
  const loadPaymentHistory = useAppStore((s) => s.loadPaymentHistory);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadPaymentHistory()
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, [loadPaymentHistory]);

  return (
    <ScreenContainer>
      <ScreenHeader
        title="Payment History"
        subtitle="Server-verified subscription transactions & refund status"
        onBack={() => navigation.goBack()}
      />

      {loading ? (
        <LoadingSkeleton lines={3} />
      ) : paymentHistory.length === 0 ? (
        <EmptyState
          icon="credit-card"
          title="No Payments Yet"
          description="Your website subscription payments and refund receipts will appear here."
          actionLabel="View Subscription Plans"
          onAction={() => navigation.navigate('SubscriptionPlans')}
        />
      ) : (
        paymentHistory.map((tx) => {
          const tone =
            tx.status === 'captured'
              ? 'success'
              : tx.status === 'refunded' || tx.status === 'partially_refunded'
                ? 'warning'
                : tx.status === 'failed'
                  ? 'danger'
                  : 'neutral';

          return (
            <Card key={tx.id} style={{ gap: spacing.xs }}>
              <View style={styles.rowBetween}>
                <Text style={[typography.h3, { color: palette.textPrimary }]}>{tx.planName}</Text>
                <Text style={[typography.h3, { color: palette.primary }]}>
                  {formatInr(tx.amountInr)}
                </Text>
              </View>
              <View style={styles.badges}>
                <Badge label={tx.status.toUpperCase()} tone={tone} />
                {tx.verifiedServerSide ? <Badge label="SERVER VERIFIED" tone="primary" /> : null}
                {tx.refundStatus !== 'none' ? (
                  <Badge label={`REFUND: ${tx.refundStatus.toUpperCase()}`} tone="warning" />
                ) : null}
              </View>
              <Text style={[typography.micro, { color: palette.textMuted }]}>
                Order: {tx.orderId}
                {tx.paymentId ? ` • Pay ID: ${tx.paymentId}` : ''}
              </Text>
              <Text style={[typography.micro, { color: palette.textMuted }]}>
                Date: {formatShortDate(tx.paidAt ?? tx.createdAt)}
              </Text>
              {tx.failureReason ? (
                <Text style={[typography.caption, { color: palette.danger }]}>{tx.failureReason}</Text>
              ) : null}
            </Card>
          );
        })
      )}
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginVertical: 2 },
});
