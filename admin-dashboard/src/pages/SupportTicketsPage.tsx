import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Globe, Mail, MessageSquare, Send, Smartphone } from 'lucide-react';
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  StatusBadge,
} from '../components/UiKit';
import { useToast } from '../context/ToastContext';
import { adminApi, extractApiErrorMessage } from '../services/adminApi';
import type { AdminSupportTicketItem } from '../types/admin';
import { formatDateTimeIst } from '../utils/format';

export const SupportTicketsPage: React.FC = () => {
  const { showToast } = useToast();
  const [tickets, setTickets] = useState<AdminSupportTicketItem[]>([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'app' | 'website'>('all');
  const [selected, setSelected] = useState<AdminSupportTicketItem | null>(null);
  const [replyStatus, setReplyStatus] = useState<'open' | 'in_progress' | 'resolved' | 'closed'>('in_progress');
  const [replyText, setReplyText] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const loadSeqRef = useRef(0);

  const loadTickets = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const list = await adminApi.listSupportTickets(statusFilter);
      if (seq !== loadSeqRef.current) return;
      setTickets(list);
      setSelected((prev) => (prev ? (list.find((t) => t.id === prev.id) ?? null) : null));
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setError(extractApiErrorMessage(err, 'Failed to load support tickets.'));
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [statusFilter]);

  useEffect(() => {
    void loadTickets();
  }, [loadTickets]);

  const selectTicket = (ticket: AdminSupportTicketItem) => {
    setSelected(ticket);
    setReplyStatus(ticket.status === 'open' ? 'in_progress' : ticket.status);
    setReplyText(ticket.adminResponse ?? '');
  };

  const handleRespond = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    if (replyText.trim().length < 2) {
      showToast('Please enter a response of at least 2 characters.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      await adminApi.respondSupportTicket(selected.id, {
        status: replyStatus,
        adminResponse: replyText.trim(),
      });
      showToast('Support ticket updated and response saved.', 'success');
      await loadTickets();
    } catch (err) {
      showToast(extractApiErrorMessage(err, 'Failed to save ticket response.'), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const isWebsite = (t: AdminSupportTicketItem) => t.source === 'website' || t.userId === null;
  const visibleTickets = tickets.filter((t) =>
    sourceFilter === 'all' ? true : sourceFilter === 'website' ? isWebsite(t) : !isWebsite(t)
  );
  const websiteOpenCount = tickets.filter((t) => isWebsite(t) && t.status === 'open').length;
  const emailReplyHref = (t: AdminSupportTicketItem) => {
    const subject = `Re: ${t.subject} [RideAssist #${t.id.slice(0, 8).toUpperCase()}]`;
    const body = `Hi ${t.driverName.replace(/ \(website\)$/, '')},\n\n${replyText.trim() || ''}\n\n— RideAssist Support`;
    return `mailto:${t.contactEmail ?? ''}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  };

  return (
    <div>
      <PageHeader
        title="Support Tickets"
        subtitle="Driver requests from the Android app and contact-form messages from the RideAssist website."
        actions={
          <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter support tickets by source"
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value as 'all' | 'app' | 'website')}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-navy-700 dark:bg-navy-900 dark:text-white"
          >
            <option value="all">All Sources</option>
            <option value="app">Android App</option>
            <option value="website">Website Contact{websiteOpenCount ? ` (${websiteOpenCount} open)` : ''}</option>
          </select>
          <select
            aria-label="Filter support tickets by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-navy-700 dark:bg-navy-900 dark:text-white"
          >
            <option value="all">All Statuses</option>
            <option value="open">Open</option>
            <option value="in_progress">In Progress</option>
            <option value="resolved">Resolved</option>
            <option value="closed">Closed</option>
          </select>
          </div>
        }
      />

      {loading && <LoadingSkeleton rows={6} />}
      {!loading && error && <ErrorState message={error} onRetry={() => void loadTickets()} />}
      {!loading && !error && visibleTickets.length === 0 && (
        <EmptyState
          title="No support tickets found"
          description="Support requests from the Android app and the website contact form will appear here."
        />
      )}

      {!loading && !error && visibleTickets.length > 0 && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Ticket List */}
          <div className="space-y-3 lg:col-span-5">
            {visibleTickets.map((t) => {
              const active = selected?.id === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => selectTicket(t)}
                  className={`w-full rounded-2xl border p-4 text-left transition ${
                    active
                      ? 'border-blue-600 bg-blue-50/50 shadow-card dark:border-blue-500 dark:bg-navy-800'
                      : 'border-slate-200/80 bg-white hover:border-slate-300 dark:border-navy-800 dark:bg-navy-900'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-semibold text-navy-900 dark:text-white">{t.subject}</p>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <SourceBadge website={isWebsite(t)} />
                      <StatusBadge status={t.status} />
                    </div>
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs text-slate-600 dark:text-slate-300">
                    {t.description}
                  </p>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span>
                      {t.driverName} • {t.phoneNumber}
                    </span>
                    <span className="uppercase">{t.category.replace(/_/g, ' ')}</span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-400">
                    Created: {formatDateTimeIst(t.createdAt)}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Ticket Details & Response Panel */}
          <div className="lg:col-span-7">
            {!selected ? (
              <div className="flex h-full min-h-[320px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-navy-700 dark:bg-navy-900/50">
                <MessageSquare className="h-8 w-8 text-slate-400" />
                <p className="mt-3 text-sm font-semibold text-navy-900 dark:text-white">
                  Select a ticket to view details and respond
                </p>
              </div>
            ) : (
              <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-card dark:border-navy-800 dark:bg-navy-900">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4 dark:border-navy-800">
                  <div>
                    <h2 className="text-lg font-bold text-navy-900 dark:text-white">
                      {selected.subject}
                    </h2>
                    <div className="mt-1.5">
                      <SourceBadge website={isWebsite(selected)} />
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {isWebsite(selected) ? 'Visitor' : 'Driver'}:{' '}
                      <strong className="text-slate-700 dark:text-slate-200">{selected.driverName}</strong>{' '}
                      {isWebsite(selected) && selected.contactEmail ? (
                        <a href={`mailto:${selected.contactEmail}`} className="text-blue-600 hover:underline dark:text-blue-400">
                          ({selected.contactEmail})
                        </a>
                      ) : (
                        <>({selected.phoneNumber})</>
                      )}{' '}
                      • Category:{' '}
                      <span className="uppercase">{selected.category.replace(/_/g, ' ')}</span> • Priority:{' '}
                      <span className="uppercase">{selected.priority}</span>
                    </p>
                  </div>
                  <StatusBadge status={selected.status} />
                </div>

                <div className="mt-4 rounded-xl bg-slate-50 p-4 text-sm leading-relaxed text-slate-700 dark:bg-navy-950 dark:text-slate-200">
                  {selected.description}
                </div>

                {isWebsite(selected) && (
                  <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                    This message came from the website contact form. The visitor has no app account, so a saved
                    response is not shown to them: reply by email, then save the response here to keep a record.
                  </div>
                )}

                <form onSubmit={handleRespond} className="mt-5 space-y-4">
                  <div>
                    <label
                      htmlFor="ticket-status"
                      className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300"
                    >
                      Update Ticket Status
                    </label>
                    <select
                      id="ticket-status"
                      value={replyStatus}
                      onChange={(e) =>
                        setReplyStatus(
                          e.target.value as 'open' | 'in_progress' | 'resolved' | 'closed'
                        )
                      }
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-navy-700 dark:bg-navy-950 dark:text-white"
                    >
                      <option value="open">Open</option>
                      <option value="in_progress">In Progress</option>
                      <option value="resolved">Resolved</option>
                      <option value="closed">Closed</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="ticket-reply"
                      className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300"
                    >
                      Admin Response
                    </label>
                    <textarea
                      id="ticket-reply"
                      rows={4}
                      maxLength={2000}
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder="Write a clear, helpful response for the driver..."
                      className="w-full rounded-xl border border-slate-300 bg-white p-3 text-sm outline-none focus:border-blue-600 dark:border-navy-700 dark:bg-navy-950 dark:text-white"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex items-center gap-2 rounded-xl bg-navy-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-50 dark:bg-blue-600 dark:hover:bg-blue-500"
                  >
                    <Send className="h-4 w-4" />
                    {submitting ? 'Saving...' : 'Save Response & Status'}
                  </button>
                  {isWebsite(selected) && selected.contactEmail && (
                    <a
                      href={emailReplyHref(selected)}
                      className="ml-2 inline-flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm font-semibold text-blue-700 hover:bg-blue-100 dark:border-blue-900 dark:bg-blue-950/50 dark:text-blue-300"
                    >
                      <Mail className="h-4 w-4" />
                      Reply by Email
                    </a>
                  )}
                </form>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

const SourceBadge: React.FC<{ website: boolean }> = ({ website }) =>
  website ? (
    <span className="inline-flex items-center gap-1 rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-violet-700 dark:bg-violet-950 dark:text-violet-300">
      <Globe className="h-3 w-3" /> Website
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-600 dark:bg-navy-800 dark:text-slate-300">
      <Smartphone className="h-3 w-3" /> App
    </span>
  );
