import { classroomId, classroomLink } from '../services/classroomClient.js';

const labels = {
  'Used in assignments': ['असाइनमेंट में उपयोग', 'অ্যাসাইনমেন্টে ব্যবহার'],
  'Checking linked assignments…': ['जुड़े असाइनमेंट जाँचे जा रहे हैं…', 'সংযুক্ত অ্যাসাইনমেন্ট দেখা হচ্ছে…'],
  'Reconnect to check linked assignments.': ['जुड़े असाइनमेंट देखने के लिए फिर से कनेक्ट करें।', 'সংযুক্ত অ্যাসাইনমেন্ট দেখতে আবার সংযোগ করুন।'],
  'Could not check linked assignments.': ['जुड़े असाइनमेंट नहीं जाँचे जा सके।', 'সংযুক্ত অ্যাসাইনমেন্ট দেখা যায়নি।'],
  'No current assignments in your active classes link to this file.': ['आपकी सक्रिय कक्षाओं में किसी मौजूदा असाइनमेंट से यह फ़ाइल नहीं जुड़ी है।', 'আপনার সক্রিয় ক্লাসের বর্তমান কোনো অ্যাসাইনমেন্টে এই ফাইলের লিঙ্ক নেই।'],
  'These assignments open the latest version. Moving this file to Trash blocks access.': ['इन असाइनमेंट में फ़ाइल का नया संस्करण खुलता है। फ़ाइल ट्रैश में डालने पर यह नहीं खुलेगी।', 'এই অ্যাসাইনমেন্টগুলো থেকে ফাইলের সর্বশেষ সংস্করণ খোলে। ফাইলটি ট্র্যাশে সরালে আর খুলবে না।'],
  'Draft': ['ड्राफ़्ट', 'খসড়া'],
  'Published': ['प्रकाशित', 'প্রকাশিত'],
  'Scheduled': ['प्रकाशन तय है', 'প্রকাশের সময় নির্ধারিত'],
  'Published and in draft': ['प्रकाशित और ड्राफ़्ट में', 'প্রকাশিত ও খসড়ায়'],
  'Scheduled and in draft': ['प्रकाशन तय है और ड्राफ़्ट में', 'প্রকাশের সময় নির্ধারিত ও খসড়ায়'],
};

export const fileAssignmentCopy = locale => key => labels[key]?.[locale === 'hi' ? 0 : locale === 'bn' ? 1 : -1] ?? key;

const text = (value, limit) => typeof value === 'string' && value.trim().length > 0 && value.length <= limit &&
  !/[\x00-\x1f\x7f\p{Surrogate}]/u.test(value);
const invalid = () => Error('Invalid classroom file references.');

// Discard a complete page on any identity, file or cursor mismatch. Only
// locally constructed links can reach the assignment and its Connect return.
export function assignmentLinks(page, ctx, fileId, after) {
  if (ctx?.role !== 'teacher' || !ctx.personId || !ctx.workspaceId || !classroomId(fileId) ||
      page?.version !== 1 || page.uid !== ctx.personId || page.workspaceId !== ctx.workspaceId ||
      page.role !== ctx.role || page.fileId !== fileId || !Array.isArray(page.items) || page.items.length > 20 ||
      (after !== null && !classroomId(after))) throw invalid();
  const scope = JSON.stringify([ctx.personId, ctx.workspaceId, ctx.role]);
  let last = after;
  const items = page.items.map(row => {
    if (!classroomId(row?.classId) || !classroomId(row.assignmentId) || (last && row.assignmentId <= last) ||
        !text(row.className, 100) || !text(row.title, 180) || typeof row.published !== 'boolean' ||
        typeof row.draft !== 'boolean' || typeof row.scheduled !== 'boolean' || (!row.draft && !row.published) ||
        (row.scheduled && !row.published)) throw invalid();
    last = row.assignmentId;
    const to = classroomLink(row.classId, { tab: 'assignments', assignment: row.assignmentId });
    const status = row.scheduled ? (row.draft ? 'Scheduled and in draft' : 'Scheduled') :
      row.published ? (row.draft ? 'Published and in draft' : 'Published') : 'Draft';
    return { to, status, title: row.title, className: row.className, state: { fileReturn: { scope, source: to, item: fileId } } };
  });
  if (page.nextAfter !== null && (!items.length || page.nextAfter !== last)) throw invalid();
  return { items, nextAfter: page.nextAfter };
}
