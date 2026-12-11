import { query } from '../config/database';
import { AppError } from '../utils/errors';
import { env } from '../config/env';
import { logger } from '../utils/logger';
import { normalizeWhatsappNumber, sendWhatsappMessage } from './whatsappService';

export async function createSupportTicket(
  userId: string,
  input: {
    category: 'billing' | 'permissions' | 'platforms' | 'bug_report' | 'account' | 'general';
    subject: string;
    description: string;
    priority?: 'low' | 'normal' | 'high' | 'urgent';
  }
) {
  const res = await query<{
    id: string;
    category: string;
    subject: string;
    description: string;
    status: string;
    priority: string;
    created_at: Date;
  }>(
    `INSERT INTO support_tickets (user_id, category, subject, description, priority, status)
     VALUES ($1, $2, $3, $4, $5, 'open')
     RETURNING id, category, subject, description, status, priority, created_at`,
    [userId, input.category, input.subject, input.description, input.priority ?? 'normal']
  );

  const row = res.rows[0];
  return {
    id: row.id,
    category: row.category,
    subject: row.subject,
    description: row.description,
    status: row.status,
    priority: row.priority,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

const WEBSITE_TOPIC_CATEGORY = {
  'Subscription support': 'billing',
  'Installation support': 'permissions',
  'Account support': 'account',
} as const;

export type WebsiteSupportTopic = keyof typeof WEBSITE_TOPIC_CATEGORY;

/** Public contact form on the website: no user account, reply goes to contact_email. */
export async function createWebsiteSupportRequest(input: {
  name: string;
  email: string;
  topic: WebsiteSupportTopic;
  message: string;
}) {
  const res = await query<{ id: string; created_at: Date }>(
    `INSERT INTO support_tickets
       (user_id, source, contact_name, contact_email, category, subject, description, priority, status)
     VALUES (NULL, 'website', $1, $2, $3, $4, $5, 'normal', 'open')
     RETURNING id, created_at`,
    [
      input.name.trim(),
      input.email.trim().toLowerCase(),
      WEBSITE_TOPIC_CATEGORY[input.topic],
      `Website: ${input.topic}`,
      input.message.trim(),
    ],
    { role: 'system_auth' }
  );

  const row = res.rows[0];
  const ticketId = row.id.slice(0, 8).toUpperCase();
  notifyAdminsOfWebsiteRequest({ ...input, ticketId });
  return {
    ticketId,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export async function listDriverSupportTickets(userId: string) {
  const res = await query<{
    id: string;
    category: string;
    subject: string;
    description: string;
    status: string;
    priority: string;
    admin_response: string | null;
    resolved_at: Date | null;
    created_at: Date;
  }>(
    `SELECT id, category, subject, description, status, priority, admin_response, resolved_at, created_at
     FROM support_tickets
     WHERE user_id = $1
     ORDER BY created_at DESC
     LIMIT 50`,
    [userId]
  );

  return res.rows.map((r) => ({
    id: r.id,
    category: r.category,
    subject: r.subject,
    description: r.description,
    status: r.status,
    priority: r.priority,
    adminResponse: r.admin_response,
    resolvedAt: r.resolved_at ? new Date(r.resolved_at).toISOString() : null,
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

export async function getDriverSupportTicket(userId: string, ticketId: string) {
  const res = await query<{
    id: string;
    category: string;
    subject: string;
    description: string;
    status: string;
    priority: string;
    admin_response: string | null;
    resolved_at: Date | null;
    created_at: Date;
  }>(
    `SELECT id, category, subject, description, status, priority, admin_response, resolved_at, created_at
     FROM support_tickets
     WHERE id = $1 AND user_id = $2
     LIMIT 1`,
    [ticketId, userId]
  );

  const r = res.rows[0];
  if (!r) {
    throw new AppError('Support ticket not found.', 404, 'TICKET_NOT_FOUND');
  }

  return {
    id: r.id,
    category: r.category,
    subject: r.subject,
    description: r.description,
    status: r.status,
    priority: r.priority,
    adminResponse: r.admin_response,
    resolvedAt: r.resolved_at ? new Date(r.resolved_at).toISOString() : null,
    createdAt: new Date(r.created_at).toISOString(),
  };
}

export async function listAllSupportTicketsForAdmin(statusFilter?: string) {
  const params: unknown[] = [];
  let where = '';
  if (statusFilter && statusFilter !== 'all') {
    params.push(statusFilter);
    where = 'WHERE st.status = $1';
  }

  const res = await query<{
    id: string;
    user_id: string | null;
    phone_number: string | null;
    full_name: string | null;
    source: string;
    contact_name: string | null;
    contact_email: string | null;
    category: string;
    subject: string;
    description: string;
    status: string;
    priority: string;
    admin_response: string | null;
    resolved_at: Date | null;
    created_at: Date;
  }>(
    `SELECT st.id, st.user_id, u.phone_number, dp.full_name,
            st.source, st.contact_name, st.contact_email,
            st.category, st.subject, st.description, st.status, st.priority,
            st.admin_response, st.resolved_at, st.created_at
     FROM support_tickets st
     LEFT JOIN users u ON u.id = st.user_id
     LEFT JOIN driver_profiles dp ON dp.user_id = st.user_id
     ${where}
     ORDER BY st.created_at DESC
     LIMIT 200`,
    params
  );

  return res.rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    source: r.source,
    contactEmail: r.contact_email,
    // Website tickets have no driver account: show the visitor's name and reply-to email instead
    phoneNumber: r.phone_number ?? r.contact_email ?? '',
    driverName:
      r.source === 'website'
        ? `${r.contact_name ?? 'Website visitor'} (website)`
        : r.full_name ?? 'Profile Incomplete',
    category: r.category,
    subject: r.subject,
    description: r.description,
    status: r.status,
    priority: r.priority,
    adminResponse: r.admin_response,
    resolvedAt: r.resolved_at ? new Date(r.resolved_at).toISOString() : null,
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

export async function respondToSupportTicket(
  ticketId: string,
  input: { status: 'open' | 'in_progress' | 'resolved' | 'closed'; adminResponse: string }
) {
  const isResolved = input.status === 'resolved' || input.status === 'closed';
  const res = await query<{ id: string; status: string }>(
    `UPDATE support_tickets
     SET status = $1,
         admin_response = $2,
         resolved_at = CASE WHEN $3 THEN NOW() ELSE resolved_at END,
         updated_at = NOW()
     WHERE id = $4
     RETURNING id, status`,
    [input.status, input.adminResponse, isResolved, ticketId]
  );

  if (res.rows.length === 0) {
    throw new AppError('Support ticket not found.', 404, 'TICKET_NOT_FOUND');
  }

  return {
    id: res.rows[0].id,
    status: res.rows[0].status,
    adminResponse: input.adminResponse,
  };
}

/** Fire-and-forget WhatsApp alert to every ADMIN_WHATSAPP_NUMBERS entry; never fails the request. */
function notifyAdminsOfWebsiteRequest(input: {
  name: string;
  email: string;
  topic: string;
  message: string;
  ticketId: string;
}) {
  const recipients = env.ADMIN_WHATSAPP_NUMBERS.map((n) => normalizeWhatsappNumber(n)).filter(
    (n): n is string => Boolean(n)
  );
  if (recipients.length === 0) return;
  const preview = input.message.trim().replace(/\s+/g, ' ');
  const text = [
    `New website support request #${input.ticketId}`,
    `Topic: ${input.topic}`,
    `From: ${input.name.trim()} <${input.email.trim().toLowerCase()}>`,
    `Message: ${preview.length > 400 ? preview.slice(0, 400) + '…' : preview}`,
    'Reply from the admin dashboard → Support Tickets.',
  ].join('\n');
  setImmediate(() => {
    void Promise.all(recipients.map((to) => sendWhatsappMessage({ to, text })))
      .then((results) =>
        logger.info('Website support request admin alert', {
          ticketId: input.ticketId,
          statuses: results.map((r) => r.status),
        })
      )
      .catch((err) => logger.warn('Website support admin alert failed', { error: String(err) }));
  });
}
