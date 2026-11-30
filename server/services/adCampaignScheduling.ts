export interface CampaignScheduleRecord {
  id?: string;
  placement?: string;
  status?: string;
  approvalStatus?: string;
  paymentStatus?: string;
  scheduledStartAt?: string;
  scheduledEndAt?: string;
  startDate?: string;
  endDate?: string;
}

export interface ResolveCampaignScheduleInput {
  ads: CampaignScheduleRecord[];
  campaign: CampaignScheduleRecord & { durationUnit?: string; durationValue?: number };
  maxConcurrentSlots: number;
  now?: Date;
}

export interface ResolvedCampaignSchedule {
  startAt: string;
  endAt: string;
  wasRescheduled: boolean;
}

function parseScheduleDate(value: unknown): number | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const parsed = new Date(value.trim().replace(' ', 'T')).getTime();
  return Number.isFinite(parsed) ? parsed : null;
}

function addCampaignDuration(startMs: number, unit: string, value: number): number {
  const date = new Date(startMs);
  switch (unit.toLowerCase()) {
    case 'hours':
      date.setTime(startMs + value * 60 * 60 * 1000);
      break;
    case 'weeks':
      date.setTime(startMs + value * 7 * 24 * 60 * 60 * 1000);
      break;
    case 'months':
      date.setUTCMonth(date.getUTCMonth() + value);
      break;
    default:
      date.setTime(startMs + value * 24 * 60 * 60 * 1000);
      break;
  }
  return date.getTime();
}

function intervalFits(
  startMs: number,
  endMs: number,
  occupied: Array<{ startMs: number; endMs: number }>,
  capacity: number
): boolean {
  const events: Array<{ at: number; delta: number }> = [
    { at: startMs, delta: 1 },
    { at: endMs, delta: -1 }
  ];
  for (const interval of occupied) {
    const overlapStart = Math.max(startMs, interval.startMs);
    const overlapEnd = Math.min(endMs, interval.endMs);
    if (overlapStart < overlapEnd) {
      events.push({ at: overlapStart, delta: 1 }, { at: overlapEnd, delta: -1 });
    }
  }
  // End events are processed before start events at the same instant (half-open ranges).
  events.sort((a, b) => a.at - b.at || a.delta - b.delta);
  let concurrent = 0;
  for (const event of events) {
    concurrent += event.delta;
    if (concurrent > capacity) return false;
  }
  return true;
}

/** Resolve a requested campaign window against admin-configured placement capacity. */
export function resolveCampaignSchedule(input: ResolveCampaignScheduleInput): ResolvedCampaignSchedule {
  const nowMs = (input.now || new Date()).getTime();
  if (!Number.isFinite(nowMs)) throw new Error('A valid current time is required.');

  const capacityValue = Number(input.maxConcurrentSlots);
  const capacity = Number.isInteger(capacityValue) && capacityValue > 0
    ? Math.min(50, capacityValue)
    : 1;

  const preferredMs = input.campaign.scheduledStartAt
    ? parseScheduleDate(input.campaign.scheduledStartAt)
    : nowMs;
  let candidateStart = preferredMs !== null && preferredMs > nowMs ? preferredMs : nowMs;

  const rawDuration = Number(input.campaign.durationValue || 1);
  const duration = Number.isFinite(rawDuration) && rawDuration > 0 ? rawDuration : 1;
  const durationUnit = String(input.campaign.durationUnit || 'days');
  const durationMs = addCampaignDuration(0, durationUnit, duration);
  if (!Number.isFinite(durationMs) || durationMs <= 0) throw new Error('Campaign duration is invalid.');

  const occupied = (Array.isArray(input.ads) ? input.ads : [])
    .filter((ad) =>
      ad &&
      String(ad.id || '') !== String(input.campaign.id || '') &&
      String(ad.placement || '') === String(input.campaign.placement || '') &&
      ['active', 'pending', 'pending_approval'].includes(String(ad.status || '').toLowerCase()) &&
      String(ad.approvalStatus || '').toLowerCase() !== 'rejected' &&
      String(ad.paymentStatus || '').toLowerCase() !== 'refunded'
    )
    .map((ad) => {
      const isActive = String(ad.status || '').toLowerCase() === 'active';
      const startValue = ad.scheduledStartAt || ad.startDate;
      const endValue = ad.scheduledEndAt || ad.endDate;
      return {
        startMs: parseScheduleDate(startValue) ?? (isActive ? Number.NEGATIVE_INFINITY : null),
        endMs: parseScheduleDate(endValue) ?? (isActive ? Number.POSITIVE_INFINITY : null)
      };
    })
    .filter((range): range is { startMs: number; endMs: number } =>
      range.startMs !== null && range.endMs !== null && range.startMs < range.endMs
    );

  let candidateEnd = addCampaignDuration(candidateStart, durationUnit, duration);
  if (!Number.isFinite(candidateEnd) || candidateEnd <= candidateStart) {
    throw new Error('Campaign duration could not be converted into a valid schedule.');
  }

  let attempts = 0;
  while (!intervalFits(candidateStart, candidateEnd, occupied, capacity)) {
    const overlapping = occupied.filter((range) =>
      candidateStart < range.endMs && candidateEnd > range.startMs
    );
    if (overlapping.length === 0) throw new Error('Campaign slot capacity could not be resolved safely.');
    const nextStart = Math.min(...overlapping.map((range) => range.endMs));
    if (nextStart === Number.POSITIVE_INFINITY) {
      throw new Error('This placement has an active campaign without a scheduled end date. Set its end date or pause it before approving another campaign.');
    }
    if (!Number.isFinite(nextStart) || nextStart <= candidateStart) {
      throw new Error('Campaign slot schedule did not advance safely.');
    }
    candidateStart = nextStart;
    candidateEnd = addCampaignDuration(candidateStart, durationUnit, duration);
    attempts += 1;
    if (attempts > occupied.length + 1) throw new Error('No safe campaign slot could be allocated.');
  }

  return {
    startAt: new Date(candidateStart).toISOString(),
    endAt: new Date(candidateEnd).toISOString(),
    wasRescheduled: candidateStart > (preferredMs !== null ? Math.max(preferredMs, nowMs) : nowMs)
  };
}
