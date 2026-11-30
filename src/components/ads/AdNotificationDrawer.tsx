import React, { useEffect, useMemo, useState } from 'react';
import { Advertisement, AdTargetPage, isAdCurrentlyRunning } from '../../types/ad';
import {
  X,
  Bell,
  Sparkles,
  ArrowRight,
  Check,
  RefreshCw,
  LogIn
} from 'lucide-react';

interface AdNotificationDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  ads: Advertisement[];
  currentPage: AdTargetPage;
  onAdClick: (ad: Advertisement) => void;
  onNavigateTab?: (tab: 'jobs' | 'cv' | 'alerts' | 'dashboard') => void;
  notifications?: any[];
  unreadCount?: number;
  isLoadingNotifications?: boolean;
  isAuthenticated?: boolean;
  onMarkAsRead?: (id: string) => Promise<void> | void;
  onMarkAllAsRead?: () => Promise<void> | void;
  onNotificationAction?: (notif: any) => void;
  onOpenAuthModal?: () => void;
}

export const AdNotificationDrawer: React.FC<AdNotificationDrawerProps> = ({
  isOpen,
  onClose,
  ads,
  currentPage,
  onAdClick,
  onNavigateTab,
  notifications = [],
  unreadCount = 0,
  isLoadingNotifications = false,
  isAuthenticated = false,
  onMarkAsRead,
  onMarkAllAsRead,
  onNotificationAction,
  onOpenAuthModal
}) => {
  const [drawerTab, setDrawerTab] = useState<'notifications' | 'announcements'>(
    isAuthenticated ? 'notifications' : 'announcements'
  );
  const [notifFilter, setNotifFilter] = useState<'all' | 'unread'>('all');

  useEffect(() => {
    if (!isOpen) return;
    if (isAuthenticated && (unreadCount > 0 || notifications.length > 0)) {
      setDrawerTab('notifications');
    } else if (!isAuthenticated) {
      setDrawerTab('announcements');
    }
  }, [isOpen, isAuthenticated, unreadCount, notifications.length]);

  const activeAds = useMemo(
    () =>
      ads.filter(
        (a) =>
          isAdCurrentlyRunning(a) &&
          (a.targetPages.includes('all') || a.targetPages.includes(currentPage))
      ),
    [ads, currentPage]
  );

  const visibleNotifications = useMemo(() => {
    if (notifFilter === 'unread') {
      return notifications.filter((n) => !(n.read === true || n.isRead === true));
    }
    return notifications;
  }, [notifications, notifFilter]);

  if (!isOpen) return null;

  const handleAction = (ad: Advertisement) => {
    onAdClick(ad);
    onClose();

    if (ad.ctaUrl) {
      if (ad.ctaUrl.startsWith('#') && onNavigateTab) {
        const tab = ad.ctaUrl.replace('#', '') as 'jobs' | 'cv' | 'alerts' | 'dashboard';
        if (['jobs', 'cv', 'alerts', 'dashboard'].includes(tab)) {
          onNavigateTab(tab);
          return;
        }
      }

      if (ad.ctaUrl.startsWith('http')) {
        window.open(ad.ctaUrl, '_blank', 'noopener,noreferrer');
      }
    }
  };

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

  return (
    <div className="fixed inset-0 z-50 overflow-hidden animate-fadeIn" role="dialog" aria-modal="true" aria-label="Notifications and Live Announcements">
      <div
        onClick={onClose}
        className="absolute inset-0 bg-slate-950/75 backdrop-blur-sm transition-opacity"
      />

      <div className="fixed inset-y-0 right-0 max-w-full flex pl-6 sm:pl-10">
        <div className="w-screen max-w-md bg-slate-900 border-l border-slate-800 shadow-2xl flex flex-col justify-between text-white animate-slideInRight">
          {/* Header */}
          <div className="p-4 sm:p-5 border-b border-slate-800 bg-slate-950/85 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center space-x-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center border border-amber-500/30 shrink-0">
                  <Bell className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-extrabold text-base text-white truncate">Notifications &amp; Updates</h3>
                  <p className="text-xs text-slate-400 truncate">
                    Account alerts, approvals, and live announcements
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
                aria-label="Close notifications"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Interactive Drawer Tabs */}
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-900 border border-slate-800">
              <button
                type="button"
                onClick={() => setDrawerTab('notifications')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
                  drawerTab === 'notifications'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <span>My Notifications</span>
                {unreadCount > 0 && (
                  <span
                    className={`font-mono tabular-nums text-[11px] px-1.5 py-0.2 rounded-full ${
                      drawerTab === 'notifications'
                        ? 'bg-slate-950 text-emerald-300'
                        : 'bg-rose-500 text-white'
                    }`}
                  >
                    {unreadCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setDrawerTab('announcements')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
                  drawerTab === 'announcements'
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <span>Live Announcements</span>
                <span
                  className={`font-mono tabular-nums text-[11px] ${
                    drawerTab === 'announcements' ? 'text-slate-900' : 'text-slate-400'
                  }`}
                >
                  {activeAds.length}
                </span>
              </button>
            </div>
          </div>

          {/* Drawer Content */}
          {drawerTab === 'notifications' ? (
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3">
              {!isAuthenticated ? (
                <div className="py-10 px-4 text-center border border-slate-800 rounded-2xl bg-slate-950/60 space-y-3">
                  <Bell className="w-9 h-9 text-slate-600 mx-auto" />
                  <h4 className="text-sm font-bold text-white">Sign in to view account notifications</h4>
                  <p className="text-xs text-slate-400">
                    Track deposit approvals, paid campaign/job completions, application updates, and support replies.
                  </p>
                  {onOpenAuthModal && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenAuthModal();
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black cursor-pointer"
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      <span>Login / Register</span>
                    </button>
                  )}
                </div>
              ) : (
                <>
                  {/* Sub-controls: Filter + Mark all read */}
                  <div className="flex items-center justify-between gap-2 pb-1">
                    <div className="flex items-center gap-1 bg-slate-950 border border-slate-800 p-0.5 rounded-lg">
                      <button
                        type="button"
                        onClick={() => setNotifFilter('all')}
                        className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                          notifFilter === 'all' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        All (<span className="font-mono tabular-nums">{notifications.length}</span>)
                      </button>
                      <button
                        type="button"
                        onClick={() => setNotifFilter('unread')}
                        className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                          notifFilter === 'unread' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        Unread (<span className="font-mono tabular-nums">{unreadCount}</span>)
                      </button>
                    </div>

                    {unreadCount > 0 && onMarkAllAsRead && (
                      <button
                        type="button"
                        onClick={() => onMarkAllAsRead()}
                        className="text-xs font-bold text-emerald-400 hover:text-emerald-300 whitespace-nowrap cursor-pointer"
                      >
                        Mark all read
                      </button>
                    )}
                  </div>

                  {isLoadingNotifications && notifications.length === 0 ? (
                    <div className="py-10 text-center text-slate-400 text-xs flex items-center justify-center gap-2">
                      <RefreshCw className="w-4 h-4 animate-spin text-emerald-400" />
                      <span>Loading notifications...</span>
                    </div>
                  ) : visibleNotifications.length === 0 ? (
                    <div className="py-10 px-4 text-center border border-slate-800/80 rounded-2xl bg-slate-950/50 space-y-2">
                      <Bell className="w-9 h-9 text-slate-600 mx-auto" />
                      <p className="text-sm font-semibold text-slate-300">
                        {notifFilter === 'unread' ? 'You are all caught up' : 'No notifications yet'}
                      </p>
                      <p className="text-xs text-slate-500">
                        Updates on your payments, campaigns, job postings, KYC verification, and inbox will appear here.
                      </p>
                    </div>
                  ) : (
                    visibleNotifications.map((n) => {
                      const isUnread = !(n.read === true || n.isRead === true);
                      const actionLabel = n.metadata?.actionLabel || (n.forAdmin ? 'Open Admin Panel' : 'Open Dashboard');
                      return (
                        <div
                          key={n.id}
                          className={`rounded-2xl border p-3.5 space-y-2 transition-colors ${
                            isUnread
                              ? 'bg-slate-950 border-emerald-500/40'
                              : 'bg-slate-950/45 border-slate-800/80 text-slate-300'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                            <span className={isUnread ? 'text-emerald-300 font-semibold' : 'text-slate-500'}>
                              {isUnread ? 'Unread' : 'Read'}
                            </span>
                            <span className="font-mono tabular-nums text-[11px] shrink-0">
                              {formatTimestamp(n.createdAt)}
                            </span>
                          </div>

                          <div className="space-y-1">
                            <h4 className="text-sm font-bold text-white leading-snug">{n.title}</h4>
                            <p className="text-xs text-slate-300 leading-relaxed">{n.message}</p>
                          </div>

                          <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
                            {onNotificationAction ? (
                              <button
                                type="button"
                                onClick={() => onNotificationAction(n)}
                                className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                              >
                                <span>{actionLabel}</span>
                                <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                              </button>
                            ) : (
                              <span />
                            )}

                            {isUnread && onMarkAsRead && (
                              <button
                                type="button"
                                onClick={() => onMarkAsRead(n.id)}
                                className="px-2 py-1 rounded-md text-xs font-semibold text-emerald-400 hover:text-emerald-300 hover:bg-emerald-500/10 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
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
                </>
              )}
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              {activeAds.length === 0 ? (
                <div className="p-8 text-center text-slate-500 text-sm">
                  <Bell className="w-10 h-10 mx-auto mb-2 opacity-30" />
                  No active announcements right now. Check back soon!
                </div>
              ) : (
                activeAds.map((ad) => (
                  <div
                    key={ad.id}
                    onClick={() => handleAction(ad)}
                    className="group relative bg-slate-950/90 border border-slate-800 hover:border-emerald-500/50 rounded-2xl p-4 shadow-lg hover:shadow-emerald-500/10 transition-all duration-200 cursor-pointer space-y-2.5"
                  >
                    <div className="flex items-center justify-between text-xs text-slate-400">
                      <span className="text-emerald-300 font-semibold flex items-center gap-1">
                        <Sparkles className="w-3 h-3" />
                        <span>{ad.badgeText || 'Announcement'}</span>
                      </span>
                      <span className="text-[11px] text-slate-500 capitalize">{ad.type} format</span>
                    </div>

                    {ad.imageUrl && (
                      <div className="w-full h-28 rounded-xl overflow-hidden border border-white/10">
                        <img
                          src={ad.imageUrl}
                          alt={ad.title}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          referrerPolicy="no-referrer"
                        />
                      </div>
                    )}

                    <h4 className="text-sm font-bold text-white group-hover:text-emerald-400 transition-colors leading-snug">
                      {ad.headline}
                    </h4>

                    <p className="text-xs text-slate-300 line-clamp-3 leading-relaxed">
                      {ad.bodyText}
                    </p>

                    <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between text-xs">
                      <span className="text-[11px] text-slate-400 font-medium">
                        {ad.targetPages.includes('all') ? 'All Pages' : ad.targetPages.join(', ')}
                      </span>

                      <span className="font-extrabold text-emerald-400 flex items-center space-x-1 group-hover:underline">
                        <span>{ad.ctaText || 'View Details'}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* Footer */}
          <div className="p-3.5 border-t border-slate-800 bg-slate-950/90 text-center text-xs text-slate-400">
            <span>HybridJobs.pk Notification Center</span>
          </div>
        </div>
      </div>
    </div>
  );
};
