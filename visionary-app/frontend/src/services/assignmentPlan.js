import { dateLocale } from '../lib/datetime.js';

const enrollment = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const validInstant = value => typeof value === 'string' && value.length === 24 &&
  /^[1-9]\d{3}-/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;

export function validPlan(plan, dueDate) {
  if (!plan || !Array.isArray(plan.recipients) || plan.recipients.length > 200 ||
      !plan.recipients.every(id => typeof id === 'string' && enrollment.test(id)) ||
      new Set(plan.recipients).size !== plan.recipients.length ||
      typeof plan.topic !== 'string' || plan.topic.length > 80 || /[\x00-\x1f\x7f\p{Surrogate}]/u.test(plan.topic) ||
      (plan.releaseAt !== null && !validInstant(plan.releaseAt))) return false;
  if (plan.dueTime === null) return true;
  if (!dueDate || typeof plan.dueTime !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d [a-zA-Z_0-9+./-]+$/.test(plan.dueTime)) return false;
  try { new Intl.DateTimeFormat('en', { timeZone: plan.dueTime.slice(6) }); return true; }
  catch { return false; }
}

export const planValues = plan => ({ recipients: [...plan.recipients].sort(), topic: plan.topic.trim(),
  dueTime: plan.dueTime, releaseAt: plan.releaseAt });

export function localRelease(value) {
  if (!validInstant(value)) return '';
  const date = new Date(value);
  return new Date(date.valueOf() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export function releaseInstant(local) {
  if (!local || !Number.isFinite(Date.parse(local))) return null;
  const value = new Date(local).toISOString();
  return localRelease(value) === local ? value : null;
}

// An expired first schedule is invalid. Later versions of an assignment
// already visible to students take effect on publication.
export function scheduledRelease(plan, published, now = Date.now()) {
  if (!plan?.releaseAt || (published && Date.parse(plan.releaseAt) <= now)) return null;
  return plan.releaseAt;
}

export function publicationTime(instant, locale, timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone) {
  return new Intl.DateTimeFormat(dateLocale(locale), {
    timeZone, year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'longOffset',
  }).format(new Date(instant));
}

export function deliveryIssue(plan, dueDate, published, now = Date.now()) {
  if (!plan?.releaseAt) return '';
  if (Date.parse(plan.releaseAt) <= now) return published ? '' : 'Choose a future time or clear the schedule.';
  if (dueDate && plan.dueTime) {
    // The current browser may be in a different zone from the draft's author.
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: plan.dueTime.slice(6),
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(plan.releaseAt));
    const date = Object.fromEntries(parts.map(item => [item.type, item.value]));
    if (dueDate + 'T' + plan.dueTime.slice(0, 5) <= date.year + '-' + date.month + '-' + date.day + 'T' + date.hour + ':' + date.minute)
      return 'Choose a deadline after the release time.';
  } else if (dueDate && dueDate < localRelease(plan.releaseAt).slice(0, 10)) return 'Choose a deadline after the release time.';
  return '';
}
