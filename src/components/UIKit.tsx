import React from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleProp,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import { useTheme } from '../context/ThemeContext';
import { radius, spacing, typography } from '../theme/theme';
import { AppIcon, IconName } from './AppIcon';

export const RideAssistLogo: React.FC<{ size?: number }> = ({ size = 64 }) => (
  <Svg width={size} height={size} viewBox="0 0 64 64">
    <Defs>
      <LinearGradient id="raGrad" x1="0" y1="0" x2="1" y2="1">
        <Stop offset="0" stopColor="#2563EB" />
        <Stop offset="1" stopColor="#10B981" />
      </LinearGradient>
    </Defs>
    <Circle cx="32" cy="32" r="30" fill="#0B1A33" />
    <Circle cx="32" cy="32" r="24" fill="url(#raGrad)" opacity={0.2} />
    <Path
      d="M20 42V22h13c5 0 8 2.8 8 7.2 0 3.4-2 5.9-5.2 6.8L42 42h-6.6l-5.4-5.4H26V42h-6zm6-10h6.6c2.2 0 3.6-1.1 3.6-2.9 0-1.8-1.4-2.9-3.6-2.9H26V32z"
      fill="#FFFFFF"
    />
    <Circle cx="46" cy="18" r="5" fill="#10B981" />
  </Svg>
);

export const ScreenContainer: React.FC<{
  children: React.ReactNode;
  scroll?: boolean;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  edges?: Array<'top' | 'bottom' | 'left' | 'right'>;
}> = ({ children, scroll = true, style, contentStyle, edges = ['top', 'bottom'] }) => {
  const { palette } = useTheme();
  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: palette.background }, style]} edges={edges}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {scroll ? (
          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={[styles.scrollContent, contentStyle]}
          >
            {children}
          </ScrollView>
        ) : (
          <View style={[styles.flex, contentStyle]}>{children}</View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

export const ScreenHeader: React.FC<{
  title: string;
  subtitle?: string;
  onBack?: () => void;
  rightElement?: React.ReactNode;
}> = ({ title, subtitle, onBack, rightElement }) => {
  const { palette } = useTheme();
  return (
    <View style={styles.headerRow}>
      <View style={styles.headerLeft}>
        {onBack && (
          <TouchableOpacity
            onPress={onBack}
            style={[styles.backBtn, { backgroundColor: palette.surface, borderColor: palette.border }]}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <AppIcon name="arrow-left" size={18} color={palette.textPrimary} />
          </TouchableOpacity>
        )}
        <View style={styles.flex}>
          <Text style={[typography.h2, { color: palette.textPrimary }]}>{title}</Text>
          {subtitle ? (
            <Text style={[typography.caption, { color: palette.textMuted, marginTop: 2 }]}>
              {subtitle}
            </Text>
          ) : null}
        </View>
      </View>
      {rightElement}
    </View>
  );
};

export const Card: React.FC<{
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  darkNavy?: boolean;
}> = ({ children, style, darkNavy }) => {
  const { palette } = useTheme();
  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: darkNavy ? palette.navy : palette.surface,
          borderColor: darkNavy ? '#1E3A5F' : palette.border,
          shadowColor: palette.shadow,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
};

export const PrimaryButton: React.FC<{
  label: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  variant?: 'primary' | 'success' | 'danger' | 'outline' | 'navy';
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
}> = ({ label, onPress, loading, disabled, variant = 'primary', icon, style }) => {
  const { palette } = useTheme();

  const bgColor =
    variant === 'success'
      ? palette.accentGreen
      : variant === 'danger'
        ? palette.danger
        : variant === 'navy'
          ? palette.navy
          : variant === 'outline'
            ? 'transparent'
            : palette.primary;

  const textColor = variant === 'outline' ? palette.primary : '#FFFFFF';
  const borderColor = variant === 'outline' ? palette.primary : 'transparent';

  return (
    <TouchableOpacity
      activeOpacity={0.82}
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[
        styles.button,
        {
          backgroundColor: bgColor,
          borderColor,
          borderWidth: variant === 'outline' ? 1.5 : 0,
          opacity: disabled ? 0.55 : 1,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={textColor} size="small" />
      ) : (
        <View style={styles.buttonInner}>
          {icon ? <AppIcon name={icon} size={18} color={textColor} /> : null}
          <Text style={[styles.buttonText, { color: textColor }]}>{label}</Text>
        </View>
      )}
    </TouchableOpacity>
  );
};

export const Badge: React.FC<{
  label: string;
  tone?: 'primary' | 'success' | 'warning' | 'danger' | 'neutral';
}> = ({ label, tone = 'primary' }) => {
  const { palette } = useTheme();
  const colors = {
    primary: { bg: palette.primaryLight, fg: palette.primary },
    success: { bg: palette.accentGreenSoft, fg: palette.accentGreen },
    warning: { bg: palette.warningSoft, fg: palette.warning },
    danger: { bg: palette.dangerSoft, fg: palette.danger },
    neutral: { bg: palette.divider, fg: palette.textSecondary },
  }[tone];

  return (
    <View style={[styles.badge, { backgroundColor: colors.bg }]}>
      <Text style={[typography.micro, { color: colors.fg }]}>{label}</Text>
    </View>
  );
};

export const SectionHeader: React.FC<{
  title: string;
  actionLabel?: string;
  onAction?: () => void;
}> = ({ title, actionLabel, onAction }) => {
  const { palette } = useTheme();
  return (
    <View style={styles.sectionHeader}>
      <Text style={[typography.h3, { color: palette.textPrimary }]}>{title}</Text>
      {actionLabel && onAction ? (
        <TouchableOpacity onPress={onAction}>
          <Text style={[typography.bodyMedium, { color: palette.primary }]}>{actionLabel}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
};

export const StatTile: React.FC<{
  label: string;
  value: string;
  caption?: string;
  accent?: string;
  style?: StyleProp<ViewStyle>;
}> = ({ label, value, caption, accent, style }) => {
  const { palette } = useTheme();
  return (
    <View
      style={[
        styles.statTile,
        { backgroundColor: palette.surface, borderColor: palette.border },
        style,
      ]}
    >
      <Text style={[typography.caption, { color: palette.textMuted }]}>{label}</Text>
      <Text style={[typography.h2, { color: accent ?? palette.textPrimary, marginTop: 4 }]}>
        {value}
      </Text>
      {caption ? (
        <Text style={[typography.micro, { color: palette.textSecondary, marginTop: 4 }]}>
          {caption}
        </Text>
      ) : null}
    </View>
  );
};

export const LoadingSkeleton: React.FC<{ lines?: number }> = ({ lines = 3 }) => {
  const { palette } = useTheme();
  return (
    <View style={{ gap: spacing.md }}>
      {Array.from({ length: lines }).map((_, idx) => (
        <View
          key={idx}
          style={[
            styles.skeletonBar,
            { backgroundColor: palette.skeleton, height: idx === 0 ? 110 : 68 },
          ]}
        />
      ))}
    </View>
  );
};

export const EmptyState: React.FC<{
  icon?: IconName;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}> = ({ icon = 'activity', title, description, actionLabel, onAction }) => {
  const { palette } = useTheme();
  return (
    <Card style={styles.centerBox}>
      <View style={[styles.iconCircle, { backgroundColor: palette.primaryLight }]}>
        <AppIcon name={icon} size={26} color={palette.primary} />
      </View>
      <Text style={[typography.h3, { color: palette.textPrimary, marginTop: spacing.md, textAlign: 'center' }]}>
        {title}
      </Text>
      <Text style={[typography.body, { color: palette.textSecondary, marginTop: spacing.xs, textAlign: 'center' }]}>
        {description}
      </Text>
      {actionLabel && onAction ? (
        <PrimaryButton
          label={actionLabel}
          onPress={onAction}
          style={{ marginTop: spacing.lg, width: '100%' }}
        />
      ) : null}
    </Card>
  );
};

export const ErrorState: React.FC<{ message: string; onRetry?: () => void }> = ({
  message,
  onRetry,
}) => {
  const { palette } = useTheme();
  return (
    <Card style={[styles.centerBox, { borderColor: palette.danger }]}>
      <View style={[styles.iconCircle, { backgroundColor: palette.dangerSoft }]}>
        <AppIcon name="alert" size={26} color={palette.danger} />
      </View>
      <Text style={[typography.h3, { color: palette.textPrimary, marginTop: spacing.md }]}>
        Something went wrong
      </Text>
      <Text style={[typography.body, { color: palette.textSecondary, marginTop: spacing.xs, textAlign: 'center' }]}>
        {message}
      </Text>
      {onRetry ? (
        <PrimaryButton label="Try Again" onPress={onRetry} style={{ marginTop: spacing.lg, width: '100%' }} />
      ) : null}
    </Card>
  );
};

export const InfoBanner: React.FC<{
  title: string;
  description: string;
  tone?: 'info' | 'warning' | 'success';
}> = ({ title, description, tone = 'info' }) => {
  const { palette } = useTheme();
  const colors = {
    info: { bg: palette.primaryLight, border: palette.primary },
    warning: { bg: palette.warningSoft, border: palette.warning },
    success: { bg: palette.accentGreenSoft, border: palette.accentGreen },
  }[tone];

  return (
    <View style={[styles.banner, { backgroundColor: colors.bg, borderColor: colors.border }]}>
      <Text style={[typography.bodyMedium, { color: palette.textPrimary }]}>{title}</Text>
      <Text style={[typography.caption, { color: palette.textSecondary, marginTop: 3 }]}>
        {description}
      </Text>
    </View>
  );
};

export const ConfirmDialog: React.FC<{
  visible: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}> = ({
  visible,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger,
  onConfirm,
  onCancel,
}) => {
  const { palette } = useTheme();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <Pressable style={styles.modalBackdrop} onPress={onCancel}>
        <Pressable
          style={[styles.modalCard, { backgroundColor: palette.surface, borderColor: palette.border }]}
          onPress={() => undefined}
        >
          <Text style={[typography.h3, { color: palette.textPrimary }]}>{title}</Text>
          <Text style={[typography.body, { color: palette.textSecondary, marginTop: spacing.sm }]}>
            {message}
          </Text>
          <View style={styles.modalActions}>
            <TouchableOpacity
              onPress={onCancel}
              style={[styles.modalCancelBtn, { borderColor: palette.border }]}
            >
              <Text style={[typography.bodyMedium, { color: palette.textSecondary }]}>
                {cancelLabel}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={onConfirm}
              style={[
                styles.modalConfirmBtn,
                { backgroundColor: danger ? palette.danger : palette.primary },
              ]}
            >
              <Text style={[typography.bodyMedium, { color: '#FFFFFF' }]}>{confirmLabel}</Text>
            </TouchableOpacity>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
};

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  flex: { flex: 1 },
  scrollContent: {
    padding: spacing.lg,
    paddingBottom: spacing.xxxl + 16,
    gap: spacing.lg,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  headerLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: spacing.lg,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.06,
    shadowRadius: 12,
    elevation: 2,
  },
  button: {
    borderRadius: radius.md,
    paddingVertical: 14,
    paddingHorizontal: spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  buttonText: {
    fontSize: 15,
    fontWeight: '700',
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
    alignSelf: 'flex-start',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  statTile: {
    flex: 1,
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: spacing.md,
  },
  skeletonBar: {
    borderRadius: radius.lg,
    width: '100%',
  },
  centerBox: {
    alignItems: 'center',
    paddingVertical: spacing.xxl,
  },
  iconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  banner: {
    borderRadius: radius.md,
    borderWidth: 1,
    padding: spacing.md,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(6, 16, 33, 0.65)',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  modalCard: {
    borderRadius: radius.xl,
    borderWidth: 1,
    padding: spacing.xl,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.md,
    marginTop: spacing.xl,
  },
  modalCancelBtn: {
    paddingHorizontal: spacing.lg,
    paddingVertical: 11,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  modalConfirmBtn: {
    paddingHorizontal: spacing.lg,
    paddingVertical: 11,
    borderRadius: radius.md,
  },
});
