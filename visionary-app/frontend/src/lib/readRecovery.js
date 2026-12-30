import { requestReference } from './requestReference.js';

// Retry-After permits either whole seconds or an HTTP date. Keep the deadline
// on the failed read, so reopening the view doesn't restart the wait.
export function retryDeadline(header, now = Date.now()) {
  if (typeof header !== 'string') return undefined;
  const value = header.trim();
  const until = /^\d+$/.test(value) ? now + Number(value) * 1000
    : value.endsWith(' GMT') ? Date.parse(value) : NaN;
  return Number.isSafeInteger(until) && until >= now ? until : undefined;
}

// Share only the fields needed to recover, including for server-rendered
// failures. Exception messages and response bodies can contain private data.
export function readFailure(error) {
  const status = Number.isInteger(error?.status) ? error.status : 0;
  const requestId = requestReference(error?.requestId);
  const retryAt = status === 429 && Number.isSafeInteger(error?.retryAt) ? error.retryAt : undefined;
  const developmentSignIn = status === 503 && error?.code === 'development_sign_in_required';
  return { status, ...(requestId && { requestId }), ...(retryAt && { retryAt }), ...(developmentSignIn && { developmentSignIn }) };
}

export function readState(error, { offline, blocked, workspaceSetup } = {}) {
  if (offline) return 'offline';
  if (error?.status === 429) return 'rate-limited';
  if (error?.status === 401) return 'expired';
  // Workspace setup can be temporarily unavailable while the account is provisioned.
  if (blocked || [400, 403, 410].includes(error?.status) || (error?.status === 404 && !workspaceSetup)) return 'blocked';
  return 'error';
}

const copy = {
  blocked: ['Ask Visionary about access for your account.', 'अपने खाते की पहुँच के बारे में Visionary से पूछें।', 'আপনার অ্যাকাউন্টের প্রবেশাধিকার নিয়ে Visionary-র সঙ্গে যোগাযোগ করুন।'],
  classroomAlternative: ['You can still use Ask to plan a lesson or explore a topic.', 'आप अब भी पूछें में पाठ की योजना बना सकते हैं या कोई विषय समझ सकते हैं।', 'আপনি এখনও জিজ্ঞাসা থেকে পাঠের পরিকল্পনা করতে বা বিষয় জানতে পারেন।'],
  learnAlternative: ['Open Learn to explore your curriculum and continue studying.', 'अपना पाठ्यक्रम देखने और पढ़ाई जारी रखने के लिए सीखें खोलें।', 'পাঠ্যক্রম দেখতে ও পড়াশোনা চালিয়ে যেতে শিখুন খুলুন।'],
  connections: ['Ask Visionary about access without including student names or personal details.', 'पहुँच के बारे में Visionary से पूछें। विद्यार्थियों के नाम या निजी जानकारी न भेजें।', 'প্রবেশাধিকার সম্পর্কে Visionary-কে জিজ্ঞাসা করুন। শিক্ষার্থীদের নাম বা ব্যক্তিগত তথ্য পাঠাবেন না।'],
  missing: ['This item may have moved or you may no longer have access.', 'यह आइटम दूसरी जगह हो सकता है या अब आपको इसकी अनुमति नहीं है।', 'এই আইটেমের অবস্থান বদলে যেতে পারে বা আপনার আর এতে প্রবেশাধিকার নেই।'],
  error: ['We couldn’t reach Visionary. Check your connection and try again.', 'Visionary से संपर्क नहीं हुआ। अपना कनेक्शन जाँचकर फिर कोशिश करें।', 'Visionary-র সঙ্গে সংযোগ করা যায়নি। সংযোগ দেখে আবার চেষ্টা করুন।'],
  temporary: ['The service isn’t responding. Please try again in a moment.', 'सेवा से जवाब नहीं मिला। थोड़ी देर बाद फिर कोशिश करें।', 'পরিষেবা থেকে সাড়া পাওয়া যায়নি। একটু পরে আবার চেষ্টা করুন।'],
  offline: ['You’re offline', 'आप ऑफ़लाइन हैं', 'আপনি অফলাইনে আছেন'],
  reconnect: ['Reconnect to the internet to check for updates.', 'अपडेट देखने के लिए इंटरनेट से दोबारा जुड़ें।', 'আপডেট দেখতে আবার ইন্টারনেটে যুক্ত হন।'],
  expired: ['Sign in to continue', 'जारी रखने के लिए साइन इन करें', 'চালিয়ে যেতে সাইন ইন করুন'],
  session: ['Your session has ended. Sign in again to open this page.', 'आपका सत्र समाप्त हो गया है। इस पेज को खोलने के लिए फिर साइन इन करें।', 'আপনার সেশন শেষ হয়েছে। এই পৃষ্ঠা খুলতে আবার সাইন ইন করুন।'],
  signIn: ['Sign in again', 'फिर साइन इन करें', 'আবার সাইন ইন করুন'],
  limited: ['Too many requests', 'बहुत ज़्यादा अनुरोध', 'অনেক বেশি অনুরোধ'],
  pause: ['Wait a moment before trying again.', 'थोड़ी देर रुककर फिर कोशिश करें।', 'একটু অপেক্ষা করে আবার চেষ্টা করুন।'],
  retry: ['Try again', 'फिर कोशिश करें', 'আবার চেষ্টা করুন'],
  countdown: ['Retry in {seconds}s', '{seconds} सेकंड बाद फिर कोशिश करें', '{seconds} সেকেন্ড পরে আবার চেষ্টা করুন'],
  support: ['Get help', 'मदद लें', 'সাহায্য নিন'],
  details: ['Support details', 'सहायता के लिए जानकारी', 'সহায়তার তথ্য'],
  classes: ['Class tools are unavailable', 'कक्षा के टूल उपलब्ध नहीं हैं', 'ক্লাসের টুল উপলভ্য নেই'],
  teaching: ['Teaching tools are unavailable', 'शिक्षण के टूल उपलब्ध नहीं हैं', 'শিক্ষাদানের টুল উপলভ্য নেই'],
  career: ['Career tools are unavailable', 'करियर के टूल उपलब्ध नहीं हैं', 'কর্মজীবনের টুল উপলভ্য নেই'],
  plans: ['Billing is unavailable', 'बिलिंग उपलब्ध नहीं है', 'বিলিং উপলভ্য নেই'],
  notifications: ['Notifications are unavailable', 'सूचनाएँ उपलब्ध नहीं हैं', 'বিজ্ঞপ্তি উপলভ্য নেই'],
  sharing: ['We couldn’t open this shared record', 'यह साझा रिकॉर्ड नहीं खुला', 'এই শেয়ার করা রেকর্ডটি খোলা যায়নি'],
  sessions: ['We couldn’t check your browser sessions', 'आपके ब्राउज़र सत्र जाँचे नहीं जा सके', 'আপনার ব্রাউজার সেশনগুলি যাচাই করা যায়নি'],
  records: ['We couldn’t load these records', 'ये रिकॉर्ड लोड नहीं हुए', 'এই রেকর্ডগুলি লোড করা যায়নি'],
};

export function recoveryText(locale, key, seconds) {
  const text = copy[key][locale === 'hi' ? 1 : locale === 'bn' ? 2 : 0];
  return seconds === undefined ? text : text.replace('{seconds}', new Intl.NumberFormat(locale).format(seconds));
}
