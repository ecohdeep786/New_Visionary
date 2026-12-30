import { activeClasswork, classroomClient, classroomId, classroomLink } from './classroomClient.js';
import { currentSubmissionReview } from './classroomAssessment.js';
import { collect, sortByDeadline } from '../lib/teacherCalendar.js';
import { dateLocale } from '../lib/datetime.js';

const actions = new Set(['classes', 'due', 'feedback', 'openDue', 'openFeedback']);
const label = value => value.replace(/(?:https?:\/\/|www\.)\S+/giu, '').replace(/\s+/gu, ' ').trim().slice(0, 100);

function requireConfirmed(condition) {
  if (!condition) throw new Error('Incomplete classwork');
}

function dueLabel(item, locale) {
  const day = new Intl.DateTimeFormat(dateLocale(locale), { dateStyle: 'medium', timeZone: 'UTC' })
    .format(new Date(item.dueDate + 'T00:00:00Z'));
  return /^([01]\d|2[0-3]):[0-5]\d [\w+./-]+$/u.test(item.dueTime)
    ? day + ', ' + item.dueTime : day;
}

// Assignment order and due date do not establish when a teacher released feedback.
// Inspect only the current revision. Never include answers, scores or review text in a turn.
async function latestFeedback(items, read, client, signal) {
  let latest;
  let released = -Infinity;
  for (const item of items) {
    const view = await read(() => client.submission(item.submissionId, signal));
    requireConfirmed(view.classroom?.classId === item.classId && view.assignment?.assignmentId === item.assignmentId &&
      view.assignment.version === item.version && view.submission?.submissionId === item.submissionId &&
      view.submission.state === 'graded' && view.workMark !== 'excused');
    const review = currentSubmissionReview(view.submission, view.history);
    const time = Date.parse(review?.releasedAt);
    requireConfirmed(Number.isFinite(time));
    if (time > released) {
      released = time;
      latest = item;
    }
  }
  return latest;
}

export async function liveClasswork(action, {
  accountId, workspaceId, locale, signal = new AbortController().signal, current, currentAccount, navigate,
}, clientFactory = classroomClient) {
  const active = () => !signal.aborted && !!accountId && !!workspaceId && current?.() && currentAccount?.() === accountId;
  if (!actions.has(action) || !active()) return null;
  const t = (en, hi, bn) => locale === 'hi' ? hi : locale === 'bn' ? bn : en;
  const feedback = action === 'feedback' || action === 'openFeedback';
  const open = action === 'openDue' || action === 'openFeedback';

  // A voice turn must not launch an unbounded scan. Never select a winner from
  // incomplete pages, a changed workspace, or a class that lost access.
  let remaining = 64;
  const read = async request => {
    requireConfirmed(active() && remaining-- > 0);
    const result = await request();
    requireConfirmed(active());
    return result;
  };
  try {
    const client = clientFactory({ personId: accountId, workspaceId, role: 'student' }, active, currentAccount);
    let pending = false;
    const classes = await collect(signal, async after => {
      const page = await read(() => client.list(after, signal));
      pending ||= !!page.pending?.length;
      return page;
    }, 'items');
    if (!active()) return null;
    if (!classes.length) return pending
      ? t('Your class request is waiting for approval.', 'आपके कक्षा अनुरोध को अभी मंज़ूरी मिलनी बाकी है।', 'ক্লাসে যোগ দেওয়ার অনুরোধ এখনও অনুমোদনের অপেক্ষায়।')
      : t('You have no active classes here.', 'यहाँ आपकी कोई सक्रिय कक्षा नहीं है।', 'এখানে তোমার কোনো সক্রিয় ক্লাস নেই।');
    const ids = new Set(classes.map(room => room.classId));
    requireConfirmed(ids.size === classes.length && classes.every(room => classroomId(room.classId) && label(room.name)));
    if (action === 'classes') {
      const names = classes.slice(0, 3).map(room => label(room.name)).join(', ');
      const n = classes.length;
      const others = n > 3 ? t(' and ' + (n - 3) + ' more', ' और ' + (n - 3) + ' अन्य', ' এবং আরও ' + (n - 3) + 'টি') : '';
      return t('You’re in ' + names + others + '.', 'आपकी कक्षाएँ हैं ' + names + others + '।', 'তোমার ক্লাসগুলো হল ' + names + others + '।');
    }

    const items = [];
    const seen = new Set();
    for (const { classId, name } of classes) {
      const work = await collect(signal, async after => {
        const page = await read(() => client.detail(classId, after, signal));
        requireConfirmed(page.classroom?.classId === classId);
        return page;
      }, 'assignments');
      for (const item of work) {
        requireConfirmed(classroomId(item.assignmentId) && !seen.has(item.assignmentId));
        seen.add(item.assignmentId);
        if (feedback ? item.state !== 'graded' || item.workMark === 'excused' : !activeClasswork(item)) continue;
        requireConfirmed((!feedback && item.submissionId === null) || classroomId(item.submissionId));
        items.push({ ...item, name: label(name), classId, title: label(item.title) });
      }
    }
    if (!active()) return null;
    if (!items.length) return feedback
      ? t('There’s no graded feedback ready yet.', 'अभी जाँचे गए काम पर कोई प्रतिक्रिया नहीं है।', 'এখনও মূল্যায়নের কোনো মতামত পাওয়া যায়নি।')
      : t('You have no open class assignments.', 'अभी आपकी कक्षाओं का कोई काम बाकी नहीं है।', 'এখন তোমার ক্লাসের কোনো কাজ বাকি নেই।');
    if (!feedback && !items.some(item => item.dueDate)) return t('Your open classwork has no due date.',
      'आपके बाकी काम की कोई अंतिम तारीख नहीं है।', 'তোমার বাকি কাজ জমা দেওয়ার তারিখ ঠিক হয়নি।');

    const item = feedback ? await latestFeedback(items, read, client, signal) : sortByDeadline(items)[0];
    if (!active()) return null;
    requireConfirmed(item.title);
    const name = item.title + ', ' + item.name;
    const date = feedback ? null : dueLabel(item, locale);
    if (open) {
      navigate(classroomLink(item.classId, { assignment: item.assignmentId, submission: item.submissionId }));
      return feedback
        ? t('Opening your latest feedback for ' + name + '.', name + ' पर सबसे नई प्रतिक्रिया खोल रहा हूँ।', name + ' নিয়ে সর্বশেষ মতামত খুলছি।')
        : t('Opening ' + name + ', due ' + date + '.', name + ' खोल रहा हूँ। जमा करने की तारीख ' + date + ' है।', name + ' খুলছি। জমা দেওয়ার তারিখ ' + date + '।');
    }
    const n = items.length;
    if (feedback) return t('You have feedback on ' + n + (n === 1 ? ' assignment.' : ' assignments.') + ' The latest is for ' + name + '.',
      n + ' कामों पर प्रतिक्रिया मिली है। सबसे नई प्रतिक्रिया ' + name + ' पर है।',
      n + 'টি কাজের মতামত এসেছে। সর্বশেষ মতামত ' + name + ' নিয়ে।');
    return t('You have ' + n + ' open ' + (n === 1 ? 'assignment.' : 'assignments.') + ' ' + name + ' is due ' + date + '.',
      n + ' काम बाकी हैं। ' + name + ' जमा करने की तारीख ' + date + ' है।',
      n + 'টি কাজ বাকি আছে। ' + name + ' জমা দেওয়ার তারিখ ' + date + '।');
  } catch (error) {
    if (!active() || error?.name === 'AbortError') return null;
    if ([401, 403, 404, 409, 410].includes(error?.status)) return t('I can’t access that classwork in this workspace.',
      'इस कार्यक्षेत्र में उस कक्षा का काम उपलब्ध नहीं है।', 'এই ওয়ার্কস্পেসে ওই ক্লাসের কাজ দেখা যাচ্ছে না।');
    return t('I couldn’t check all your classes. Please try again or open Classes.',
      'सभी कक्षाओं की जानकारी नहीं मिल पाई। दोबारा कोशिश करें या कक्षाएँ खोलें।',
      'সব ক্লাসের তথ্য পাওয়া যায়নি। আবার চেষ্টা করো বা ক্লাসগুলো খোলো।');
  }
}
