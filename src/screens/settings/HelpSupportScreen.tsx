import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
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
import { rideAssistApi } from '../../services/api';
import { SupportTicket } from '../../types';
import { formatShortDate } from '../../utils/fareFilter';
import { radius, spacing, typography } from '../../theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'HelpSupport'>;

const CATEGORIES: Array<{ key: SupportTicket['category']; label: string }> = [
  { key: 'permissions', label: 'Permissions' },
  { key: 'billing', label: 'Billing' },
  { key: 'platforms', label: 'Platforms' },
  { key: 'bug_report', label: 'Bug Report' },
  { key: 'general', label: 'General' },
];

export const HelpSupportScreen: React.FC<Props> = ({ navigation }) => {
  const { palette } = useTheme();
  const tickets = useAppStore((s) => s.supportTickets);
  const loadSupportTickets = useAppStore((s) => s.loadSupportTickets);

  const [category, setCategory] = useState<SupportTicket['category']>('permissions');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void loadSupportTickets().catch(() => undefined);
  }, [loadSupportTickets]);

  const handleSubmit = async () => {
    if (subject.trim().length < 4 || description.trim().length < 10) {
      setError('Enter a subject (4+ chars) and description (10+ chars).');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await rideAssistApi.createSupportTicket({
        category,
        subject: subject.trim(),
        description: description.trim(),
      });
      setSubject('');
      setDescription('');
      setSubmitted(true);
      await loadSupportTickets();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit support ticket.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ScreenContainer>
      <ScreenHeader
        title="Help & Support"
        subtitle="Contact RideAssist driver support"
        onBack={() => navigation.goBack()}
      />

      <Card style={{ gap: spacing.md }}>
        <Text style={[typography.h3, { color: palette.textPrimary }]}>Create Support Ticket</Text>
        <View style={styles.chipRow}>
          {CATEGORIES.map((c) => {
            const active = category === c.key;
            return (
              <TouchableOpacity
                key={c.key}
                onPress={() => setCategory(c.key)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? palette.primary : palette.background,
                    borderColor: active ? palette.primary : palette.border,
                  },
                ]}
              >
                <Text style={[typography.caption, { color: active ? '#FFFFFF' : palette.textPrimary }]}>
                  {c.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <TextInput
          value={subject}
          onChangeText={(t) => {
            setSubject(t);
            setSubmitted(false);
            setError(null);
          }}
          placeholder="Short subject"
          placeholderTextColor={palette.textMuted}
          style={[
            styles.input,
            { backgroundColor: palette.background, borderColor: palette.border, color: palette.textPrimary },
          ]}
        />

        <TextInput
          value={description}
          onChangeText={(t) => {
            setDescription(t);
            setSubmitted(false);
            setError(null);
          }}
          placeholder="Describe your question or issue..."
          placeholderTextColor={palette.textMuted}
          multiline
          numberOfLines={4}
          textAlignVertical="top"
          style={[
            styles.textArea,
            { backgroundColor: palette.background, borderColor: palette.border, color: palette.textPrimary },
          ]}
        />

        {error ? <Text style={[typography.caption, { color: palette.danger }]}>{error}</Text> : null}
        {submitted ? (
          <InfoBanner
            title="Ticket Submitted"
            description="Our support team has received your request and will reply shortly."
            tone="success"
          />
        ) : null}

        <PrimaryButton label="Submit Support Ticket" loading={submitting} onPress={handleSubmit} />
      </Card>

      <Text style={[typography.h3, { color: palette.textPrimary }]}>Your Tickets</Text>
      {tickets.length === 0 ? (
        <EmptyState
          icon="help"
          title="No Support Tickets"
          description="Submit a ticket above whenever you need help with permissions, billing, or platforms."
        />
      ) : (
        tickets.map((t) => (
          <Card key={t.id} style={{ gap: spacing.xs }}>
            <View style={styles.rowBetween}>
              <Text style={[typography.bodyMedium, { color: palette.textPrimary, flex: 1 }]}>
                {t.subject}
              </Text>
              <Badge
                label={t.status.toUpperCase()}
                tone={t.status === 'resolved' || t.status === 'closed' ? 'success' : 'warning'}
              />
            </View>
            <Text style={[typography.caption, { color: palette.textSecondary }]}>{t.description}</Text>
            {t.adminResponse ? (
              <InfoBanner title="Support Reply" description={t.adminResponse} tone="info" />
            ) : null}
            <Text style={[typography.micro, { color: palette.textMuted }]}>
              Created {formatShortDate(t.createdAt)}
            </Text>
          </Card>
        ))
      )}
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.pill, borderWidth: 1 },
  input: { borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: 11, fontSize: 14 },
  textArea: { borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: 11, fontSize: 14, minHeight: 96 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm },
});
