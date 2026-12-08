export const STATUS_COLORS = {
  new: '#2563eb',
  replied: '#7c3aed',
  talking: '#d97706',
  meeting: '#0891b2',
  won: '#16a34a',
  lost: '#6b7280',
};

/** Recomputes the time-based flags in the browser so they stay fresh without reloading. */
export function leadFlags(lead, slaMinutes, now = Date.now() / 1000) {
  const closed = lead.status === 'won' || lead.status === 'lost';
  const waitingSince =
    !closed && lead.lastIncomingAt && (!lead.lastOutgoingAt || lead.lastOutgoingAt < lead.lastIncomingAt)
      ? lead.lastIncomingAt
      : null;
  return {
    waitingSince,
    overdue: Boolean(waitingSince && slaMinutes && now - waitingSince > slaMinutes * 60),
    followUpDue: Boolean(!closed && lead.followUpAt && lead.followUpAt <= now),
  };
}

export function timeAgo(ts, now = Date.now() / 1000) {
  if (!ts) return '';
  const m = Math.max(0, Math.round((now - ts) / 60));
  if (m < 1) return 'עכשיו';
  if (m < 60) return `לפני ${m} דק'`;
  const h = Math.round(m / 60);
  if (h < 24) return `לפני ${h} שע'`;
  const d = Math.round(h / 24);
  return `לפני ${d} ימים`;
}

export const fmtDateTime = new Intl.DateTimeFormat('he-IL', { dateStyle: 'short', timeStyle: 'short' });

export function waLink(number) {
  return `https://wa.me/${String(number || '').replace(/\D/g, '')}`;
}

/** unix seconds <-> value of <input type="datetime-local"> */
export function toLocalInput(ts) {
  if (!ts) return '';
  const d = new Date(ts * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
export function fromLocalInput(v) {
  return v ? Math.floor(new Date(v).getTime() / 1000) : null;
}
