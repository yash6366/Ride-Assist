import React from 'react';
import { Text } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { Card, ScreenContainer, ScreenHeader } from '../../components/UIKit';
import { useTheme } from '../../context/ThemeContext';
import { spacing, typography } from '../../theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'PrivacyPolicy'>;

export const PrivacyPolicyScreen: React.FC<Props> = ({ navigation }) => {
  const { palette } = useTheme();
  return (
    <ScreenContainer>
      <ScreenHeader
        title="Privacy Policy"
        subtitle="How RideAssist protects driver data"
        onBack={() => navigation.goBack()}
      />
      <Card style={{ gap: spacing.md }}>
        <Text style={[typography.h3, { color: palette.textPrimary }]}>1. Data We Collect</Text>
        <Text style={[typography.body, { color: palette.textSecondary }]}>
          RideAssist collects only the driver profile details you provide (full name, verified
          mobile number, city, vehicle type, and preferred platforms), minimum fare rules, and
          permitted ride notification fares processed while the assistant is active.
        </Text>

        <Text style={[typography.h3, { color: palette.textPrimary }]}>2. Notification & Overlay Permissions</Text>
        <Text style={[typography.body, { color: palette.textSecondary }]}>
          Android Notification Listener access is strictly limited to ride-hailing apps you enable.
          RideAssist never reads personal messages, OTPs, banking alerts, or unrelated notifications.
          Optional location permission is used only for route matching, optional microphone permission
          only for spoken ride-alert confirmation, and any optional Accessibility alerts strictly
          announce eligible rides without simulating taps. You can revoke permissions anytime in
          Android System Settings.
        </Text>

        <Text style={[typography.h3, { color: palette.textPrimary }]}>3. Security & Account Deletion</Text>
        <Text style={[typography.body, { color: palette.textSecondary }]}>
          Authentication tokens are encrypted via Android Keystore (AES-256-GCM). Database rows are
          isolated per driver via PostgreSQL Row Level Security. You may delete your account anytime
          from Profile, immediately revoking all sessions and scrubbing personal profile fields
          (statutory billing records are retained solely as required by tax regulations).
        </Text>
      </Card>
    </ScreenContainer>
  );
};
