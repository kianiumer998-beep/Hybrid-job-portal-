import React, { useState } from 'react';
import {
  ArrowRight,
  Briefcase,
  ChevronDown,
  Crown,
  Megaphone,
  Plus,
  Receipt,
  RotateCcw,
  ShieldCheck,
  Wallet
} from 'lucide-react';
import { UserDashboardFinancialSummary } from '../../utils/dashboardFinance';

export type DashboardSummaryCardId =
  | 'deposited'
  | 'wallet'
  | 'escrow'
  | 'spent'
  | 'refunded'
  | 'jobs'
  | 'campaigns'
  | 'subscription';

interface DashboardSummaryCardsProps {
  summary: UserDashboardFinancialSummary;
  planDisplayName: string;
  membershipStatusLabel: string;
  daysRemaining: number | null;
  expiryTimeStr: string;
  activeFeatureCount: number;
  autoRenew: boolean;
  variant?: 'overview' | 'wallet';
  onAddFunds: () => void;
  onViewWallet: () => void;
  onOpenEscrowDetails: () => void;
  onViewHistory: () => void;
  onViewJobs: () => void;
  onPostJob: () => void;
  onViewCampaigns: () => void;
  onLaunchCampaign: () => void;
  onOpenPackages: () => void;
  onUpgradeMembership?: () => void;
  onRenewSubscription: () => void;
}

interface BreakdownStat {
  label: string;
  value: string;
  subtext?: string;
  tone?: 'emerald' | 'amber' | 'rose' | 'sky' | 'neutral';
}

interface CardConfig {
  id: DashboardSummaryCardId;
  title: string;
  shortTitle: string;
  value: string;
  valueTone: string;
  icon: React.ComponentType<{ className?: string }>;
  iconTone: string;
  actionLabel: string;
  onAction: () => void;
  actionPrefixPlus?: boolean;
  dropdownTitle: string;
  dropdownNote: string;
  stats: BreakdownStat[];
  footerCtaLabel: string;
  onFooterCta: () => void;
  secondaryCtaLabel?: string;
  onSecondaryCta?: () => void;
}

const formatPkr = (amount: number): string => `PKR ${Math.round(amount).toLocaleString()}`;

const toneTextClass = (tone: BreakdownStat['tone']): string => {
  switch (tone) {
    case 'emerald':
      return 'text-emerald-400';
    case 'amber':
      return 'text-amber-300';
    case 'rose':
      return 'text-rose-300';
    case 'sky':
      return 'text-sky-300';
    default:
      return 'text-white';
  }
};

export const DashboardSummaryCards: React.FC<DashboardSummaryCardsProps> = ({
  summary,
  planDisplayName,
  membershipStatusLabel,
  daysRemaining,
  expiryTimeStr,
  activeFeatureCount,
  autoRenew,
  variant = 'overview',
  onAddFunds,
  onViewWallet,
  onOpenEscrowDetails,
  onViewHistory,
  onViewJobs,
  onPostJob,
  onViewCampaigns,
  onLaunchCampaign,
  onOpenPackages,
  onUpgradeMembership,
  onRenewSubscription
}) => {
  const [expandedCardId, setExpandedCardId] = useState<DashboardSummaryCardId | null>(null);

  const toggleCard = (id: DashboardSummaryCardId) => {
    setExpandedCardId((prev) => (prev === id ? null : id));
  };

  const subscriptionValue =
    planDisplayName && planDisplayName !== 'Not recorded' ? planDisplayName : 'Free';

  const financialCards: CardConfig[] = [
    {
      id: 'deposited',
      title: 'Total Deposited',
      shortTitle: 'Deposited',
      value: formatPkr(summary.totalDeposited),
      valueTone: 'text-emerald-400',
      icon: Plus,
      iconTone: 'text-emerald-400',
      actionLabel: 'Add Funds',
      actionPrefixPlus: true,
      onAction: onAddFunds,
      dropdownTitle: 'Deposit Breakdown',
      dropdownNote: 'Only verified and approved deposits are counted in Total Deposited. Pending or rejected requests are excluded.',
      stats: [
        {
          label: 'Approved Deposits',
          value: formatPkr(summary.totalDeposited),
          subtext: `${summary.approvedDepositCount} verified`,
          tone: 'emerald'
        },
        {
          label: 'Pending Verification',
          value: formatPkr(summary.pendingDepositAmount),
          subtext: `${summary.pendingDepositCount} excluded`,
          tone: 'amber'
        },
        {
          label: 'Rejected / Failed',
          value: formatPkr(summary.rejectedDepositAmount),
          subtext: `${summary.rejectedDepositCount} excluded`,
          tone: 'rose'
        }
      ],
      footerCtaLabel: 'Add Funds / Deposit',
      onFooterCta: onAddFunds,
      secondaryCtaLabel: 'Payment History',
      onSecondaryCta: onViewHistory
    },
    {
      id: 'wallet',
      title: 'Available Wallet',
      shortTitle: 'Wallet',
      value: formatPkr(summary.availableWallet),
      valueTone: 'text-emerald-400',
      icon: Wallet,
      iconTone: 'text-emerald-400',
      actionLabel: variant === 'wallet' ? 'Add Funds' : 'View Wallet',
      actionPrefixPlus: variant === 'wallet',
      onAction: variant === 'wallet' ? onAddFunds : onViewWallet,
      dropdownTitle: 'Wallet Balance Breakdown',
      dropdownNote: 'Available cash ready to spend on subscriptions, job postings, and ad campaigns.',
      stats: [
        {
          label: 'Available to Use',
          value: formatPkr(summary.availableWallet),
          subtext: 'Instant checkout',
          tone: 'emerald'
        },
        {
          label: 'Held in Escrow',
          value: formatPkr(summary.escrowHeld),
          subtext: 'Reserved funds',
          tone: 'amber'
        },
        {
          label: 'Total Account Value',
          value: formatPkr(summary.totalAccountValue),
          subtext: 'Wallet + Escrow',
          tone: 'neutral'
        }
      ],
      footerCtaLabel: 'Manage Wallet',
      onFooterCta: onViewWallet,
      secondaryCtaLabel: 'Add Funds',
      onSecondaryCta: onAddFunds
    },
    {
      id: 'escrow',
      title: 'Escrow Held',
      shortTitle: 'Escrow',
      value: formatPkr(summary.escrowHeld),
      valueTone: 'text-amber-300',
      icon: ShieldCheck,
      iconTone: 'text-amber-300',
      actionLabel: 'Details',
      onAction: onOpenEscrowDetails,
      dropdownTitle: 'Escrow Reserved Funds',
      dropdownNote: 'Reserved for pending or ready-to-launch ads and jobs. Captured on approval or released back to wallet if rejected.',
      stats: [
        {
          label: 'Campaigns in Escrow',
          value: formatPkr(summary.campaignsInEscrowAmount),
          subtext: `${summary.campaignsInEscrowCount} campaign${summary.campaignsInEscrowCount === 1 ? '' : 's'}`,
          tone: 'amber'
        },
        {
          label: 'Jobs in Escrow',
          value: formatPkr(summary.jobsInEscrowAmount),
          subtext: `${summary.jobsInEscrowCount} job${summary.jobsInEscrowCount === 1 ? '' : 's'}`,
          tone: 'sky'
        },
        {
          label: 'Top-Up Needed',
          value: `${summary.topUpNeededCount}`,
          subtext: summary.topUpNeededCount > 0 ? 'Partial packages' : 'All covered',
          tone: summary.topUpNeededCount > 0 ? 'amber' : 'neutral'
        }
      ],
      footerCtaLabel: 'Open Escrow Details',
      onFooterCta: onOpenEscrowDetails
    },
    {
      id: 'spent',
      title: 'Total Spent',
      shortTitle: 'Spent',
      value: formatPkr(summary.totalSpent),
      valueTone: 'text-white',
      icon: Receipt,
      iconTone: 'text-sky-400',
      actionLabel: 'History',
      onAction: onViewHistory,
      dropdownTitle: 'Completed Spend Breakdown',
      dropdownNote: `Total confirmed & captured spend across ${summary.totalSpentCount} transaction${summary.totalSpentCount === 1 ? '' : 's'} (excludes pending, held escrow, and refunded items).`,
      stats: [
        {
          label: 'Subscriptions',
          value: formatPkr(summary.subscriptionsSpent),
          subtext: `${summary.subscriptionsSpentCount} paid`,
          tone: 'emerald'
        },
        {
          label: 'Ad Campaigns',
          value: formatPkr(summary.campaignsSpent),
          subtext: `${summary.campaignsSpentCount} captured`,
          tone: 'sky'
        },
        {
          label: 'Job Postings',
          value: formatPkr(summary.jobsSpent),
          subtext: `${summary.jobsSpentCount} captured`,
          tone: 'neutral'
        },
        {
          label: 'CV & Other',
          value: formatPkr(summary.cvSpent + summary.otherSpent),
          subtext: `${summary.cvSpentCount + summary.otherSpentCount} items`,
          tone: 'neutral'
        }
      ],
      footerCtaLabel: 'View Payment History',
      onFooterCta: onViewHistory
    },
    {
      id: 'refunded',
      title: 'Refunded',
      shortTitle: 'Refunded',
      value: formatPkr(summary.totalRefunded),
      valueTone: 'text-sky-300',
      icon: RotateCcw,
      iconTone: 'text-sky-400',
      actionLabel: 'History',
      onAction: onViewHistory,
      dropdownTitle: 'Refunded & Released to Wallet',
      dropdownNote: `${summary.refundedCount} refunded or released transaction${summary.refundedCount === 1 ? '' : 's'} returned to your wallet balance.`,
      stats: [
        {
          label: 'Campaign Refunds',
          value: formatPkr(summary.refundedAdsAmount),
          subtext: `${summary.refundedAdsCount} released`,
          tone: 'sky'
        },
        {
          label: 'Job Post Refunds',
          value: formatPkr(summary.refundedJobsAmount),
          subtext: `${summary.refundedJobsCount} released`,
          tone: 'sky'
        },
        {
          label: 'Other Refunds',
          value: formatPkr(summary.refundedOtherAmount),
          subtext: `${summary.refundedOtherCount} credited`,
          tone: 'neutral'
        }
      ],
      footerCtaLabel: 'View All Refunds in History',
      onFooterCta: onViewHistory
    }
  ];

  const activityCards: CardConfig[] = [
    {
      id: 'jobs',
      title: 'Posted Jobs',
      shortTitle: 'Posted Jobs',
      value: `${summary.postedJobsTotal}`,
      valueTone: 'text-white',
      icon: Briefcase,
      iconTone: 'text-emerald-400',
      actionLabel: 'Post Job',
      actionPrefixPlus: true,
      onAction: onPostJob,
      dropdownTitle: 'Job Listings Breakdown',
      dropdownNote: 'Status summary of jobs submitted from your account and paid job packages waiting to be posted.',
      stats: [
        {
          label: 'Approved Live',
          value: `${summary.approvedJobsCount}`,
          subtext: 'Visible on portal',
          tone: 'emerald'
        },
        {
          label: 'Pending Review',
          value: `${summary.pendingJobsCount}`,
          subtext: 'Awaiting approval',
          tone: 'amber'
        },
        {
          label: 'Ready Escrow Slots',
          value: `${summary.readyJobPackagesCount}`,
          subtext: 'Paid & ready to post',
          tone: 'sky'
        },
        {
          label: 'Other / Closed',
          value: `${summary.otherJobsCount}`,
          subtext: 'Rejected or expired',
          tone: 'neutral'
        }
      ],
      footerCtaLabel: 'View My Listings',
      onFooterCta: onViewJobs,
      secondaryCtaLabel: 'Post New Job',
      onSecondaryCta: onPostJob
    },
    {
      id: 'campaigns',
      title: 'Campaigns',
      shortTitle: 'Campaigns',
      value: `${summary.campaignsTotal}`,
      valueTone: 'text-white',
      icon: Megaphone,
      iconTone: 'text-teal-400',
      actionLabel: 'My Ads',
      onAction: onViewCampaigns,
      dropdownTitle: 'Ad Campaigns Breakdown',
      dropdownNote: 'Track live campaigns, ads under moderation review, and reserved campaign packages ready to configure.',
      stats: [
        {
          label: 'Active / Scheduled',
          value: `${summary.activeAdsCount}`,
          subtext: 'Running or queued',
          tone: 'emerald'
        },
        {
          label: 'Pending Approval',
          value: `${summary.pendingAdsCount}`,
          subtext: 'In admin review',
          tone: 'amber'
        },
        {
          label: 'Escrow Ready',
          value: `${summary.readyCampaignPackagesCount}`,
          subtext: 'Awaiting creative',
          tone: 'sky'
        },
        {
          label: 'Ended / Rejected',
          value: `${summary.otherAdsCount}`,
          subtext: 'Completed or paused',
          tone: 'neutral'
        }
      ],
      footerCtaLabel: 'Open My Campaigns',
      onFooterCta: onViewCampaigns,
      secondaryCtaLabel: 'Launch Campaign',
      onSecondaryCta: onLaunchCampaign
    },
    {
      id: 'subscription',
      title: 'Subscription',
      shortTitle: 'Subscription',
      value: subscriptionValue,
      valueTone: membershipStatusLabel === 'Active & Verified' ? 'text-emerald-400' : 'text-amber-300',
      icon: Crown,
      iconTone: 'text-amber-400',
      actionLabel: membershipStatusLabel === 'Active & Verified' ? 'Membership' : 'Upgrade',
      onAction: onUpgradeMembership || onOpenPackages,
      dropdownTitle: 'Subscription & Membership Details',
      dropdownNote: 'Active membership tier, expiration schedule, and included feature entitlements.',
      stats: [
        {
          label: 'Status',
          value: membershipStatusLabel,
          subtext: daysRemaining !== null && daysRemaining > 0 ? `${daysRemaining} days left` : expiryTimeStr,
          tone: membershipStatusLabel === 'Active & Verified' ? 'emerald' : 'amber'
        },
        {
          label: 'Expiry Date',
          value: expiryTimeStr,
          subtext: autoRenew ? 'Auto-renew ON' : 'Manual renewal',
          tone: 'neutral'
        },
        {
          label: 'Active Features',
          value: `${activeFeatureCount}`,
          subtext: 'Included entitlements',
          tone: 'sky'
        }
      ],
      footerCtaLabel: 'Upgrade Membership Plan',
      onFooterCta: onUpgradeMembership || onOpenPackages,
      secondaryCtaLabel: membershipStatusLabel === 'Active & Verified' ? 'Renew Now' : 'All Packages',
      onSecondaryCta: membershipStatusLabel === 'Active & Verified' ? onRenewSubscription : onOpenPackages
    }
  ];

  const cards = variant === 'wallet' ? financialCards : [...financialCards, ...activityCards];
  const expandedIndex = expandedCardId ? cards.findIndex((c) => c.id === expandedCardId) : -1;
  const expandedCard = expandedIndex >= 0 ? cards[expandedIndex] : null;

  const getOverviewOrderClass = (index: number): string => {
    if (variant !== 'overview') return '';
    if (index <= 2) return 'order-1 md:order-1';
    if (index === 3) return 'order-3 md:order-1';
    if (index <= 5) return 'order-3 md:order-3';
    return 'order-5 md:order-3';
  };

  const getExpandedPanelOrderClass = (index: number): string => {
    if (variant !== 'overview') return '';
    if (index <= 2) return 'order-2 md:order-2';
    if (index === 3) return 'order-4 md:order-2';
    if (index <= 5) return 'order-4 md:order-4';
    return 'order-6 md:order-4';
  };

  const gridClassName =
    variant === 'wallet'
      ? 'grid grid-cols-3 lg:grid-cols-5 gap-2 sm:gap-3'
      : 'grid grid-cols-3 md:grid-cols-4 gap-2 sm:gap-3';

  return (
    <div className={gridClassName}>
      {cards.map((card, idx) => {
        const Icon = card.icon;
        const isExpanded = expandedCardId === card.id;
        const isFullRowFillOnMobile =
          (variant === 'overview' && idx === cards.length - 1) ||
          (variant === 'wallet' && idx === cards.length - 1);

        return (
          <div
            key={card.id}
            className={`${getOverviewOrderClass(idx)} ${
              isFullRowFillOnMobile
                ? variant === 'wallet'
                  ? 'col-span-2 lg:col-span-1'
                  : 'col-span-2 md:col-span-1'
                : 'col-span-1'
            } p-2.5 sm:p-3.5 rounded-xl bg-slate-900 border transition-colors flex flex-col justify-between gap-2 min-w-0 ${
              isExpanded
                ? 'border-emerald-500/70 bg-slate-900/95'
                : 'border-slate-800 hover:border-slate-700'
            }`}
          >
            {/* Header & Metric (clickable to toggle dropdown breakdown) */}
            <button
              type="button"
              onClick={() => toggleCard(card.id)}
              aria-expanded={isExpanded}
              aria-label={`Toggle ${card.title} breakdown`}
              className="w-full text-left space-y-1 cursor-pointer min-w-0 group"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[9px] sm:text-[11px] font-bold uppercase tracking-wide text-slate-400 truncate">
                  <span className="sm:hidden">{card.shortTitle}</span>
                  <span className="hidden sm:inline">{card.title}</span>
                </span>
                <Icon className={`w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 ${card.iconTone}`} />
              </div>

              <div
                className={`text-xs sm:text-lg lg:text-xl font-black font-mono tabular-nums leading-tight truncate ${card.valueTone}`}
                title={card.value}
              >
                {card.value}
              </div>
            </button>

            {/* Bottom Controls: Action Button + Dropdown Arrow */}
            <div className="pt-1.5 border-t border-slate-800/80 flex items-center justify-between gap-1">
              <button
                type="button"
                onClick={card.onAction}
                className="text-[10px] sm:text-xs font-bold text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-0.5 sm:gap-1 cursor-pointer truncate min-w-0 py-1"
              >
                {card.actionPrefixPlus && <Plus className="w-3 h-3 shrink-0" />}
                <span className="truncate">{card.actionLabel}</span>
              </button>

              <button
                type="button"
                onClick={() => toggleCard(card.id)}
                aria-expanded={isExpanded}
                aria-label={`${isExpanded ? 'Collapse' : 'Expand'} ${card.title} details`}
                className={`w-7 h-7 sm:w-7 sm:h-7 rounded-lg border flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                  isExpanded
                    ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
                    : 'bg-slate-950 border-slate-800 hover:border-slate-700 text-slate-400 hover:text-white'
                }`}
              >
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform duration-150 ${
                    isExpanded ? 'rotate-180' : ''
                  }`}
                />
              </button>
            </div>
          </div>
        );
      })}

      {/* Full-width Expanded Dropdown Breakdown Panel */}
      {expandedCard && (
        <div
          className={`${
            variant === 'wallet'
              ? 'col-span-3 lg:col-span-5'
              : `col-span-3 md:col-span-4 ${getExpandedPanelOrderClass(expandedIndex)}`
          } p-3 sm:p-4 rounded-xl bg-slate-950 border border-emerald-500/40 space-y-3`}
          role="region"
          aria-label={`${expandedCard.title} details`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800/90 pb-2.5">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs sm:text-sm font-black text-white">
                <span>{expandedCard.dropdownTitle}</span>
                <span className="text-slate-500" aria-hidden="true">·</span>
                <span className={`font-mono tabular-nums ${expandedCard.valueTone}`}>
                  {expandedCard.value}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                {expandedCard.dropdownNote}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setExpandedCardId(null)}
              className="text-[11px] font-bold text-slate-400 hover:text-white cursor-pointer self-start sm:self-auto shrink-0"
            >
              Close
            </button>
          </div>

          <div
            className={`grid gap-2 sm:gap-3 ${
              expandedCard.stats.length >= 4
                ? 'grid-cols-2 sm:grid-cols-4'
                : 'grid-cols-1 sm:grid-cols-3'
            }`}
          >
            {expandedCard.stats.map((stat) => (
              <div
                key={`${expandedCard.id}-${stat.label}`}
                className="p-2.5 sm:p-3 rounded-lg bg-slate-900 border border-slate-800 space-y-0.5 min-w-0"
              >
                <div className="text-[10px] uppercase font-bold text-slate-400 truncate">
                  {stat.label}
                </div>
                <div
                  className={`text-xs sm:text-sm font-black font-mono tabular-nums truncate ${toneTextClass(
                    stat.tone
                  )}`}
                >
                  {stat.value}
                </div>
                {stat.subtext && (
                  <div className="text-[10px] text-slate-400 truncate">{stat.subtext}</div>
                )}
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            {expandedCard.secondaryCtaLabel && expandedCard.onSecondaryCta && (
              <button
                type="button"
                onClick={expandedCard.onSecondaryCta}
                className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 font-bold text-xs cursor-pointer"
              >
                {expandedCard.secondaryCtaLabel}
              </button>
            )}
            <button
              type="button"
              onClick={expandedCard.onFooterCta}
              className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs inline-flex items-center gap-1 cursor-pointer"
            >
              <span>{expandedCard.footerCtaLabel}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
