import React, { useMemo, useState } from 'react';
import {
  Bell,
  X,
  CheckCircle2,
  ArrowRight,
  RefreshCw,
  Receipt,
  Briefcase,
  Megaphone,
  MessageSquare,
  ShieldCheck,
  User,
  Search,
  Check,
  AlertCircle
} from 'lucide-react';
import { Advertisement } from '../../types/ad';
import { Job, PaymentTransaction, UserAccount } from '../../types/job';

export interface AdminNotificationItem {
  id: string;
  userId?: string;
  forAdmin?: boolean;
  recipientRole?: string;
  title: string;
  message: string;
  type: 'info' | 'success' | 'warning' | 'error';
  read?: boolean;
  isRead?: boolean;
  createdAt?: string;
  metadata?: {
    actionType?: string;
    actionLabel?: string;
    actionTab?: string;
    targetId?: string;
    transactionId?: string;
    jobId?: string;
    adId?: string;
    chatUserId?: string;
    userId?: string;
    applicantId?: string;
    kycRequestId?: string;
    subscriberId?: string;
    applicationId?: string;
    [key: string]: any;
  };
}

interface AdminNotificationDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  notifications: AdminNotificationItem[];
  unreadCount: number;
  isLoading: boolean;
  onRefresh: () => void;
  onMarkAsRead: (id: string) => Promise<void> | void;
  onMarkAllAsRead: () => Promise<void> | void;
  onNavigateTab: (tabId: string) => boolean;
  onOpenChatWithUser?: (userId: string) => void;
  onInspectUser?: (user: UserAccount) => void;
  onInspectJob?: (job: Job) => void;
  onQuickApproveTx?: (txId: string, note?: string) => Promise<{ success?: boolean; message?: string } | any>;
  onQuickApproveJob?: (jobId: string) => Promise<any> | void;
  onQuickApproveAd?: (adId: string) => Promise<any> | void;
  pendingTransactions?: PaymentTransaction[];
  pendingJobs?: Job[];
  liveJobs?: Job[];
  ads?: Advertisement[];
  users?: UserAccount[];
}

type AdminNotifFilter = 'all' | 'unread' | 'payments' | 'jobs' | 'campaigns' | 'users';

export const resolveCanonicalAdminNotificationTab = (rawTab?: string): string => {
  const key = String(rawTab || '').trim().toLowerCase();
  if (!key) return 'analytics';
  const legacyAliases: Record<string, string> = {
    'jobs-approval': 'pending',
    'financial-analytics': 'payment-proofs',
    'kyc-management': 'employer-kyc',
    'users': 'user-audit',
    'applications': 'analytics',
    'chat': 'chat-hub'
  };
  return legacyAliases[key] || key;
};

const classifyAdminNotification = (n: AdminNotificationItem): Exclude<AdminNotifFilter, 'all' | 'unread'> => {
  const meta = n.metadata || {};
  const tab = resolveCanonicalAdminNotificationTab(meta.actionTab);
  const actionType = String(meta.actionType || '').toLowerCase();

  if (
    meta.transactionId ||
    tab === 'payment-proofs' ||
    actionType.includes('payment') ||
    actionType.includes('tx')
  ) {
    return 'payments';
  }
  if (
    meta.jobId ||
    tab === 'pending' ||
    tab === 'jobs' ||
    actionType.includes('job')
  ) {
    return 'jobs';
  }
  if (
    meta.adId ||
    tab === 'campaign-center' ||
    tab === 'advertisements' ||
    actionType.includes('ad') ||
    actionType.includes('campaign')
  ) {
    return 'campaigns';
  }
  if (
    meta.chatUserId ||
    meta.kycRequestId ||
    meta.subscriberId ||
    meta.userId ||
    meta.applicantId ||
    tab === 'chat-hub' ||
    tab === 'employer-kyc' ||
    tab === 'user-audit' ||
    tab === 'subscribers'
  ) {
    return 'users';
  }
  const text = `${n.title || ''} ${n.message || ''}`.toLowerCase();
  if (text.includes('payment') || text.includes('deposit') || text.includes('proof')) return 'payments';
  if (text.includes('campaign') || text.includes('ad ')) return 'campaigns';
  if (text.includes('job') || text.includes('slot')) return 'jobs';
  return 'users';
};

export const AdminNotificationDrawer: React.FC<AdminNotificationDrawerProps> = ({
  isOpen,
  onClose,
  notifications,
  unreadCount,
  isLoading,
  onRefresh,
  onMarkAsRead,
  onMarkAllAsRead,
  onNavigateTab,
  onOpenChatWithUser,
  onInspectUser,
  onInspectJob,
  onQuickApproveTx,
  onQuickApproveJob,
  onQuickApproveAd,
  pendingTransactions = [],
  pendingJobs = [],
  liveJobs = [],
  ads = [],
  users = []
}) => {
  const [filter, setFilter] = useState<AdminNotifFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [busyActionKey, setBusyActionKey] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const isUnread = (n: AdminNotificationItem) => !(n.read === true || n.isRead === true);

  const categoryCounts = useMemo(() => {
    const counts = {
      all: notifications.length,
      unread: 0,
      payments: 0,
      jobs: 0,
      campaigns: 0,
      users: 0
    };
    for (const item of notifications) {
      if (isUnread(item)) counts.unread += 1;
      const cat = classifyAdminNotification(item);
      counts[cat] += 1;
    }
    return counts;
  }, [notifications]);

  const filteredNotifications = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return notifications.filter((item) => {
      if (filter === 'unread' && !isUnread(item)) return false;
      if (filter !== 'all' && filter !== 'unread' && classifyAdminNotification(item) !== filter) return false;
      if (q) {
        const hay = `${item.title || ''} ${item.message || ''} ${item.metadata?.actionLabel || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [notifications, filter, searchQuery]);

  if (!isOpen) return null;

  const formatTimestamp = (iso?: string) => {
    if (!iso) return 'Just now';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return 'Recent';
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  const navigateFromNotification = async (n: AdminNotificationItem, targetTabRaw?: string) => {
    if (isUnread(n)) {
      await Promise.resolve(onMarkAsRead(n.id));
    }
    const targetTab = resolveCanonicalAdminNotificationTab(targetTabRaw || n.metadata?.actionTab);
    if (targetTab === 'chat-hub' && n.metadata?.chatUserId && onOpenChatWithUser) {
      onOpenChatWithUser(String(n.metadata.chatUserId));
    }
    onNavigateTab(targetTab);
    onClose();
  };

  const handleQuickAction = async (
    key: string,
    n: AdminNotificationItem,
    fn: () => Promise<any>,
    successMsg: string
  ) => {
    if (busyActionKey) return;
    setBusyActionKey(key);
    setActionFeedback(null);
    try {
      const res = await fn();
      if (res && typeof res === 'object' && res.success === false) {
        setActionFeedback({ type: 'error', message: res.message || 'Action could not be completed.' });
      } else {
        if (isUnread(n)) {
          await Promise.resolve(onMarkAsRead(n.id));
        }
        setActionFeedback({ type: 'success', message: successMsg });
      }
    } catch (err: any) {
      setActionFeedback({ type: 'error', message: err?.message || 'Unexpected error completing action.' });
    } finally {
      setBusyActionKey(null);
    }
  };

  const filterTabs: Array<{ id: AdminNotifFilter; label: string; count: number }> = [
    { id: 'all', label: 'All', count: categoryCounts.all },
    { id: 'unread', label: 'Unread', count: categoryCounts.unread },
    { id: 'payments', label: 'Payments', count: categoryCounts.payments },
    { id: 'jobs', label: 'Jobs', count: categoryCounts.jobs },
    { id: 'campaigns', label: 'Campaigns', count: categoryCounts.campaigns },
    { id: 'users', label: 'Users & Support', count: categoryCounts.users }
  ];

  return (
    <div className="fixed inset-0 z-50 overflow-hidden" role="dialog" aria-modal="true" aria-label="Admin Notifications Center">
      <div
        onClick={onClose}
        className="absolute inset-0 bg-slate-950/75 backdrop-blur-sm transition-opacity"
      />

      <div className="fixed inset-y-0 right-0 max-w-full flex pl-4 sm:pl-10">
        <div className="w-screen max-w-xl bg-slate-900 border-l border-slate-800 shadow-2xl flex flex-col text-slate-100">
          {/* Header */}
          <div className="px-4 sm:px-5 py-4 border-b border-slate-800 bg-slate-950/90 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-400 border border-amber-500/30 flex items-center justify-center shrink-0">
                <Bell className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="font-bold text-sm sm:text-base text-white truncate">Admin Action &amp; Alert Center</h3>
                  <span className="text-xs font-mono tabular-nums text-amber-300 shrink-0">
                    {unreadCount} unread
                  </span>
                </div>
                <p className="text-xs text-slate-400 truncate">
                  User deposits, job submissions, KYC checks, campaigns, and support activity
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onRefresh}
                disabled={isLoading}
                className="p-2 rounded-lg border border-slate-800 bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white transition-colors cursor-pointer"
                title="Refresh notifications"
                aria-label="Refresh notifications"
              >
                <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin text-amber-400' : ''}`} />
              </button>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => onMarkAllAsRead()}
                  className="px-2.5 py-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Mark all read
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
                aria-label="Close notifications drawer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Search & Segmented Category Filters */}
          <div className="px-4 sm:px-5 py-3 border-b border-slate-800 bg-slate-950/50 space-y-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search alerts, users, jobs, transactions..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 focus:border-amber-500/50 focus:outline-none text-xs text-slate-100 placeholder-slate-500"
              />
            </div>

            <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
              {filterTabs.map((tab) => {
                const active = filter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilter(tab.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer flex items-center gap-1.5 ${
                      active
                        ? 'bg-amber-500 text-slate-950 font-bold'
                        : 'bg-slate-900 text-slate-300 hover:text-white hover:bg-slate-800 border border-slate-800'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span className={`font-mono tabular-nums text-[11px] ${active ? 'text-slate-900' : 'text-slate-400'}`}>
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Inline Action Feedback */}
          {actionFeedback && (
            <div
              className={`mx-4 sm:mx-5 mt-3 px-3 py-2 rounded-lg border text-xs flex items-center justify-between gap-2 ${
                actionFeedback.type === 'success'
                  ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-200'
                  : 'bg-rose-950/50 border-rose-500/40 text-rose-200'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                {actionFeedback.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                )}
                <span className="truncate">{actionFeedback.message}</span>
              </div>
              <button
                type="button"
                onClick={() => setActionFeedback(null)}
                className="text-slate-400 hover:text-white shrink-0 cursor-pointer"
                aria-label="Dismiss message"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Notifications List */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3">
            {isLoading && notifications.length === 0 ? (
              <div className="space-y-3">
                {[0, 1, 2, 3].map((idx) => (
                  <div key={idx} className="p-4 rounded-xl border border-slate-800 bg-slate-950/60 space-y-2 animate-pulse">
                    <div className="h-3.5 w-2/3 bg-slate-800 rounded" />
                    <div className="h-3 w-full bg-slate-800/80 rounded" />
                    <div className="h-7 w-1/2 bg-slate-800/60 rounded" />
                  </div>
                ))}
              </div>
            ) : filteredNotifications.length === 0 ? (
              <div className="py-12 px-4 text-center border border-slate-800/80 rounded-xl bg-slate-950/40 space-y-2">
                <Bell className="w-9 h-9 text-slate-600 mx-auto" />
                <h4 className="text-sm font-bold text-slate-200">
                  {notifications.length === 0 ? 'No admin activity notifications yet' : 'No matching notifications'}
                </h4>
                <p className="text-xs text-slate-400 max-w-sm mx-auto">
                  {notifications.length === 0
                    ? 'When users submit payments, jobs, ad campaigns, KYC requests, applications, or support messages, actionable alerts will appear here.'
                    : 'Adjust your category filter or search query to inspect other notifications.'}
                </p>
                {filter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => {
                      setFilter('all');
                      setSearchQuery('');
                    }}
                    className="mt-2 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white cursor-pointer"
                  >
                    Show All Alerts
                  </button>
                )}
              </div>
            ) : (
              filteredNotifications.map((n) => {
                const unread = isUnread(n);
                const meta = n.metadata || {};
                const category = classifyAdminNotification(n);
                const resolvedTab = resolveCanonicalAdminNotificationTab(meta.actionTab);

                // Resolve matching entities for inline 1-click quick actions
                const pendingTx = meta.transactionId
                  ? pendingTransactions.find(
                      (t) =>
                        (String(t.id) === String(meta.transactionId) ||
                          String(t.transactionId) === String(meta.transactionId)) &&
                        String(t.status) === 'Pending'
                    )
                  : undefined;

                const pendingJob = meta.jobId
                  ? pendingJobs.find((j) => String(j.id) === String(meta.jobId))
                  : undefined;

                const inspectableJob = meta.jobId
                  ? pendingJob || liveJobs.find((j) => String(j.id) === String(meta.jobId))
                  : undefined;

                const pendingAd = meta.adId
                  ? ads.find(
                      (a) =>
                        String(a.id) === String(meta.adId) &&
                        (a.status === 'pending_approval' ||
                          (a.status as string) === 'pending' ||
                          a.approvalStatus === 'Pending')
                    )
                  : undefined;

                const targetUserId = meta.chatUserId || meta.userId || meta.applicantId;
                const matchedUser = targetUserId
                  ? users.find((u) => String(u.id) === String(targetUserId))
                  : undefined;

                const CategoryIcon =
                  category === 'payments'
                    ? Receipt
                    : category === 'jobs'
                      ? Briefcase
                      : category === 'campaigns'
                        ? Megaphone
                        : resolvedTab === 'chat-hub'
                          ? MessageSquare
                          : resolvedTab === 'employer-kyc'
                            ? ShieldCheck
                            : User;

                const categoryLabel =
                  category === 'payments'
                    ? 'Payment'
                    : category === 'jobs'
                      ? 'Job'
                      : category === 'campaigns'
                        ? 'Campaign'
                        : resolvedTab === 'chat-hub'
                          ? 'Support Chat'
                          : resolvedTab === 'employer-kyc'
                            ? 'KYC Verification'
                            : 'User Activity';

                const primaryLabel = meta.actionLabel || (
                  resolvedTab === 'payment-proofs'
                    ? 'Review Payment'
                    : resolvedTab === 'pending'
                      ? 'Open Approval Queue'
                      : resolvedTab === 'campaign-center'
                        ? 'Open Campaigns'
                        : resolvedTab === 'chat-hub'
                          ? 'Open Chat Hub'
                          : resolvedTab === 'employer-kyc'
                            ? 'Review KYC'
                            : resolvedTab === 'subscribers'
                              ? 'Manage Subscribers'
                              : resolvedTab === 'user-audit'
                                ? 'Inspect Users'
                                : 'Open Module'
                );

                return (
                  <div
                    key={n.id}
                    className={`rounded-xl border p-3.5 transition-colors space-y-2.5 ${
                      unread
                        ? 'bg-slate-950 border-amber-500/40'
                        : 'bg-slate-950/45 border-slate-800/80 text-slate-300'
                    }`}
                  >
                    {/* Metadata Row — clean unboxed typography */}
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                      <div className="flex items-center gap-1.5 min-w-0 truncate">
                        <CategoryIcon className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        <span className="font-semibold text-slate-300">{categoryLabel}</span>
                        <span aria-hidden="true">·</span>
                        <span className={unread ? 'text-amber-300 font-semibold' : 'text-slate-500'}>
                          {unread ? 'Unread' : 'Read'}
                        </span>
                      </div>
                      <span className="font-mono tabular-nums text-[11px] text-slate-400 shrink-0">
                        {formatTimestamp(n.createdAt)}
                      </span>
                    </div>

                    {/* Title & Body */}
                    <div className="space-y-1">
                      <h4 className="text-sm font-bold text-white leading-snug">{n.title}</h4>
                      <p className="text-xs text-slate-300 leading-relaxed">{n.message}</p>
                    </div>

                    {/* Action Bar — Maximum Relevant Direct & Navigation Actions */}
                    <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {/* Primary Navigation / Chat Action */}
                        <button
                          type="button"
                          onClick={() => navigateFromNotification(n, resolvedTab)}
                          className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <span>{primaryLabel}</span>
                          <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                        </button>

                        {/* 1-Click Payment Approval */}
                        {pendingTx && onQuickApproveTx && (
                          <button
                            type="button"
                            disabled={busyActionKey !== null}
                            onClick={() =>
                              handleQuickAction(
                                `tx-${n.id}`,
                                n,
                                () => onQuickApproveTx(pendingTx.id, 'Approved from Admin Notification Center'),
                                `Approved payment ${pendingTx.transactionId || pendingTx.id}.`
                              )
                            }
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>{busyActionKey === `tx-${n.id}` ? 'Approving...' : 'Quick Approve Payment'}</span>
                          </button>
                        )}

                        {/* 1-Click Job Approval */}
                        {pendingJob && onQuickApproveJob && (
                          <button
                            type="button"
                            disabled={busyActionKey !== null}
                            onClick={() =>
                              handleQuickAction(
                                `job-${n.id}`,
                                n,
                                async () => onQuickApproveJob(pendingJob.id),
                                `Published job "${pendingJob.title}".`
                              )
                            }
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>{busyActionKey === `job-${n.id}` ? 'Publishing...' : 'Approve Live'}</span>
                          </button>
                        )}

                        {/* Inspect Job Modal */}
                        {inspectableJob && onInspectJob && (
                          <button
                            type="button"
                            onClick={async () => {
                              if (unread) await Promise.resolve(onMarkAsRead(n.id));
                              onInspectJob(inspectableJob);
                              onClose();
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 font-semibold text-xs whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            Inspect Job
                          </button>
                        )}

                        {/* 1-Click Ad / Campaign Approval */}
                        {pendingAd && onQuickApproveAd && (
                          <button
                            type="button"
                            disabled={busyActionKey !== null}
                            onClick={() =>
                              handleQuickAction(
                                `ad-${n.id}`,
                                n,
                                async () => onQuickApproveAd(pendingAd.id),
                                `Approved campaign "${pendingAd.title || pendingAd.headline}".`
                              )
                            }
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>{busyActionKey === `ad-${n.id}` ? 'Approving...' : 'Approve Campaign'}</span>
                          </button>
                        )}

                        {/* Open User Chat Shortcut (when primary action was something else, or extra chat shortcut) */}
                        {meta.chatUserId && resolvedTab !== 'chat-hub' && onOpenChatWithUser && (
                          <button
                            type="button"
                            onClick={() => navigateFromNotification(n, 'chat-hub')}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 font-semibold text-xs inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                            <span>Open Chat</span>
                          </button>
                        )}

                        {/* Inspect User Modal Shortcut */}
                        {matchedUser && onInspectUser && (
                          <button
                            type="button"
                            onClick={async () => {
                              if (unread) await Promise.resolve(onMarkAsRead(n.id));
                              onInspectUser(matchedUser);
                              onClose();
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 font-semibold text-xs whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            Inspect User
                          </button>
                        )}
                      </div>

                      {unread && (
                        <button
                          type="button"
                          onClick={() => onMarkAsRead(n.id)}
                          className="px-2 py-1 rounded-md text-xs font-semibold text-emerald-400 hover:text-emerald-300 hover:bg-emerald-500/10 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Mark read</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
