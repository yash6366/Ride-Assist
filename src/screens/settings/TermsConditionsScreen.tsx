import React from 'react';
import { Text } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { Card, ScreenContainer, ScreenHeader } from '../../components/UIKit';
import { useTheme } from '../../context/ThemeContext';
import { spacing, typography } from '../../theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'TermsConditions'>;

export const TermsConditionsScreen: React.FC<Props> = ({ navigation }) => {
  const { palette } = useTheme();
  return (
    <ScreenContainer>
      <ScreenHeader
        title="Terms & Conditions"
        subtitle="Independent companion platform agreement"
        onBack={() => navigation.goBack()}
      />
      <Card style={{ gap: spacing.md }}>
        <Text style={[typography.h3, { color: palette.textPrimary }]}>1. Independent Companion Notice</Text>
        <Text style={[typography.body, { color: palette.textSecondary }]}>
          RideAssist is an independent driver utility and is NOT affiliated with, endorsed by, or an
          official API partner of Uber, Rapido, Namma Yatri, Ola, or inDrive. RideAssist never
          automatically accepts rides or simulates taps inside third-party apps. Drivers manually
          review and accept all trips in each official app.
        </Text>

        <Text style={[typography.h3, { color: palette.textPrimary }]}>2. Free Trial & Subscriptions</Text>
        <Text style={[typography.body, { color: palette.textSecondary }]}>
          New drivers receive a one-time 24-hour free trial upon registration. Paid plans are
          purchased at ₹199/month or ₹1,999/year on the RideAssist subscription website and
          activated in-app using a one-time 6-digit coupon code. Subscriptions are verified
          server-side and may be cancelled anytime without automatic hidden renewals.
        </Text>

        <Text style={[typography.h3, { color: palette.textPrimary }]}>3. Safe Driving Responsibility</Text>
        <Text style={[typography.body, { color: palette.textSecondary }]}>
          Always follow local traffic laws and interact with your phone only when safely parked.
          RideAssist is provided as a decision-support notification filter only.
        </Text>
      </Card>
    </ScreenContainer>
  );
};
