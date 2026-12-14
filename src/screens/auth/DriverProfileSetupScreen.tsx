import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { Card, PrimaryButton, ScreenContainer, ScreenHeader } from '../../components/UIKit';
import { useTheme } from '../../context/ThemeContext';
import { useAppStore } from '../../store/useAppStore';
import { rideAssistApi } from '../../services/api';
import { SUPPORTED_PLATFORM_CATALOG, VEHICLE_TYPE_OPTIONS } from '../../constants/config';
import { VehicleType } from '../../types';
import { radius, spacing, typography } from '../../theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'DriverProfileSetup'>;

export const DriverProfileSetupScreen: React.FC<Props> = ({ navigation, route }) => {
  const isEditing = Boolean(route.params?.isEditing);
  const { palette } = useTheme();
  const user = useAppStore((s) => s.user);
  const platforms = useAppStore((s) => s.platforms);
  const refreshAll = useAppStore((s) => s.refreshAll);

  const [fullName, setFullName] = useState(user?.profile?.fullName ?? '');
  const [city, setCity] = useState(user?.profile?.city ?? '');
  const [vehicleType, setVehicleType] = useState<VehicleType>(user?.profile?.vehicleType ?? 'auto');
  const [vehicleNumber, setVehicleNumber] = useState(user?.profile?.vehicleNumber ?? '');
  const [selectedSlugs, setSelectedSlugs] = useState<string[]>(
    platforms.length > 0
      ? platforms.filter((p) => p.isEnabled).map((p) => p.slug)
      : ['uber', 'rapido', 'namma_yatri']
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleSlug = (slug: string) => {
    setSelectedSlugs((prev) =>
      prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug]
    );
  };

  const handleSave = async () => {
    if (fullName.trim().length < 2) {
      setError('Enter your full name (at least 2 characters).');
      return;
    }
    if (city.trim().length < 2) {
      setError('Enter your primary driving city.');
      return;
    }
    if (selectedSlugs.length === 0) {
      setError('Select at least one ride platform.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const initialSlugs = platforms.filter((p) => p.isEnabled).map((p) => p.slug).sort();
      const nextSlugs = [...selectedSlugs].sort();
      const platformsChanged =
        initialSlugs.length !== nextSlugs.length ||
        initialSlugs.some((slug, idx) => slug !== nextSlugs[idx]);

      await rideAssistApi.updateProfile({
        fullName: fullName.trim(),
        city: city.trim(),
        vehicleType,
        vehicleNumber: vehicleNumber.trim() || null,
        ...(!isEditing || platformsChanged ? { preferredPlatformSlugs: selectedSlugs } : {}),
      });
      await refreshAll();
      if (isEditing) {
        navigation.goBack();
      } else {
        navigation.reset({ index: 0, routes: [{ name: 'MainTabs' }] });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save driver profile.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScreenContainer>
      <ScreenHeader
        title={isEditing ? 'Edit Driver Profile' : 'Driver Profile Setup'}
        subtitle="Personalize your RideAssist driver workspace"
        onBack={isEditing ? () => navigation.goBack() : undefined}
      />

      <Card style={{ gap: spacing.md }}>
        <View style={{ gap: 6 }}>
          <Text style={[typography.bodyMedium, { color: palette.textPrimary }]}>Full Name</Text>
          <TextInput
            value={fullName}
            onChangeText={setFullName}
            placeholder="e.g., Ramesh Kumar"
            placeholderTextColor={palette.textMuted}
            style={[
              styles.input,
              { backgroundColor: palette.background, borderColor: palette.border, color: palette.textPrimary },
            ]}
          />
        </View>

        <View style={{ gap: 6 }}>
          <Text style={[typography.bodyMedium, { color: palette.textPrimary }]}>Verified Phone</Text>
          <TextInput
            value={user?.phoneNumber ?? ''}
            editable={false}
            style={[
              styles.input,
              { backgroundColor: palette.divider, borderColor: palette.border, color: palette.textMuted },
            ]}
          />
        </View>

        <View style={{ gap: 6 }}>
          <Text style={[typography.bodyMedium, { color: palette.textPrimary }]}>City</Text>
          <TextInput
            value={city}
            onChangeText={setCity}
            placeholder="e.g., Bengaluru, Mumbai, Delhi, Hyderabad"
            placeholderTextColor={palette.textMuted}
            style={[
              styles.input,
              { backgroundColor: palette.background, borderColor: palette.border, color: palette.textPrimary },
            ]}
          />
        </View>

        <View style={{ gap: 6 }}>
          <Text style={[typography.bodyMedium, { color: palette.textPrimary }]}>
            Vehicle Registration (Optional)
          </Text>
          <TextInput
            value={vehicleNumber}
            onChangeText={(t) => setVehicleNumber(t.toUpperCase())}
            placeholder="e.g., KA01AB1234"
            placeholderTextColor={palette.textMuted}
            autoCapitalize="characters"
            style={[
              styles.input,
              { backgroundColor: palette.background, borderColor: palette.border, color: palette.textPrimary },
            ]}
          />
        </View>
      </Card>

      <Card style={{ gap: spacing.md }}>
        <Text style={[typography.h3, { color: palette.textPrimary }]}>Vehicle Type</Text>
        <View style={styles.chipGrid}>
          {VEHICLE_TYPE_OPTIONS.map((opt) => {
            const active = vehicleType === opt.value;
            return (
              <TouchableOpacity
                key={opt.value}
                onPress={() => setVehicleType(opt.value)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? palette.primary : palette.background,
                    borderColor: active ? palette.primary : palette.border,
                  },
                ]}
              >
                <Text style={[typography.caption, { color: active ? '#FFFFFF' : palette.textPrimary }]}>
                  {opt.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </Card>

      <Card style={{ gap: spacing.md }}>
        <Text style={[typography.h3, { color: palette.textPrimary }]}>Preferred Ride Platforms</Text>
        <View style={styles.chipGrid}>
          {SUPPORTED_PLATFORM_CATALOG.map((p) => {
            const selected = selectedSlugs.includes(p.slug);
            return (
              <TouchableOpacity
                key={p.slug}
                onPress={() => toggleSlug(p.slug)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: selected ? palette.navy : palette.background,
                    borderColor: selected ? palette.primary : palette.border,
                  },
                ]}
              >
                <Text style={[typography.caption, { color: selected ? '#FFFFFF' : palette.textPrimary }]}>
                  {selected ? '✓ ' : ''}
                  {p.name}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </Card>

      {error ? <Text style={[typography.caption, { color: palette.danger }]}>{error}</Text> : null}

      <PrimaryButton
        label={isEditing ? 'Save Profile Changes' : 'Save & Enter Dashboard'}
        loading={loading}
        onPress={handleSave}
      />
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  input: { borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: 12, fontSize: 15 },
  chipGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: radius.pill, borderWidth: 1 },
});
