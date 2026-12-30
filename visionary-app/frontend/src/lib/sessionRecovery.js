import { safeReturnTo } from './authReturnTo.js';
import { readState, recoveryText } from './readRecovery.js';
import { workspaceText } from './workspaceStrings.js';

// The account language is unknown until the server verifies the session.
export function sessionLanguage(languages = []) {
  for (const language of languages) {
    const code = language.toLowerCase().split('-')[0];
    if (['en', 'hi', 'bn'].includes(code)) return code;
  }
  return 'en';
}

const words = {
  development: [
    'The development server needs Google Cloud sign-in. Once the developer signs in, try again here.',
    'डेवलपमेंट सर्वर के लिए Google Cloud में साइन इन करना होगा। डेवलपर के साइन इन करने के बाद यहाँ फिर कोशिश करें।',
    'ডেভেলপমেন্ট সার্ভারের জন্য Google Cloud-এ সাইন ইন করতে হবে। ডেভেলপার সাইন ইন করলে এখানে আবার চেষ্টা করুন।',
  ],
  title: ['We couldn’t check your session', 'हम आपका सत्र नहीं जाँच पाए', 'আমরা আপনার সেশন যাচাই করতে পারিনি'],
  return: [
    'Try again in a moment. If you’re signed in, you’ll return to {page}.',
    'थोड़ी देर बाद फिर कोशिश करें। अगर आप साइन इन हैं, तो आप {page} पर वापस जाएँगे।',
    'একটু পরে আবার চেষ্টা করুন। সাইন ইন করা থাকলে আপনি {page} পাতায় ফিরে যাবেন।',
  ],
  generic: [
    'Try again in a moment. If you’re still signed in, we’ll open your workspace.',
    'थोड़ी देर बाद फिर कोशिश करें। अगर आपका सत्र चालू है, तो आप बिना दोबारा साइन इन किए आगे बढ़ सकेंगे।',
    'একটু পরে আবার চেষ্টা করুন। আপনার সেশন চালু থাকলে আবার সাইন ইন না করেই এগিয়ে যেতে পারবেন।',
  ],
  registration: [
    'We need to check your session before you can create an account. Try again in a moment.',
    'खाता बनाने से पहले हमें आपका सत्र जाँचना होगा। थोड़ी देर बाद फिर कोशिश करें।',
    'অ্যাকাউন্ট তৈরি করার আগে আপনার সেশন যাচাই করতে হবে। একটু পরে আবার চেষ্টা করুন।',
  ],
  checking: ['Checking your session…', 'आपका सत्र जाँच रहे हैं…', 'আপনার সেশন যাচাই করা হচ্ছে…'],
  failed: ['We still couldn’t check your session', 'हम अभी भी आपका सत्र नहीं जाँच पाए', 'এখনও আপনার সেশন যাচাই করা যায়নি'],
  retryAccount: ['Retry loading account', 'खाता फिर से लोड करें', 'আবার অ্যাকাউন্ট লোড করুন'],
  home: ['Visionary home', 'Visionary होम', 'Visionary হোম'],
  help: ['Help', 'मदद', 'সাহায্য'],
  policies: ['Account policies', 'खाते की नीतियाँ', 'অ্যাকাউন্টের নীতিমালা'],
  privacy: ['Privacy', 'गोपनीयता', 'গোপনীয়তা'],
  terms: ['Terms', 'शर्तें', 'শর্তাবলি'],
  accessibility: ['Accessibility', 'सुलभता', 'অ্যাক্সেসিবিলিটি'],
};

export function sessionText(locale, key) {
  return words[key][locale === 'hi' ? 1 : locale === 'bn' ? 2 : 0];
}

// Use known navigation labels only. Never echo URLs, query data, record names,
// identifiers, provider messages or any saved profile before authentication.
const sections = new Set(['home', 'learn', 'practice', 'ask', 'build', 'progress', 'prepare', 'classes',
  'learners', 'insights', 'profile', 'settings', 'library', 'notifications', 'connections']);

export function sessionMessage(locale, location, failure, { offline = false, retried = false, development = import.meta.env?.DEV } = {}) {
  const t = key => sessionText(locale, key);
  const state = readState(failure, { offline });
  const recovery = key => recoveryText(locale, key);
  if (state === 'offline') return { title: recovery('offline'), detail: recovery('reconnect') };
  if (state === 'rate-limited') return { title: recovery('limited'), detail: recovery('pause') };
  const title = retried ? t('failed') : t('title');
  if (development && failure?.status === 503 && failure.developmentSignIn) return { title, detail: t('development') };
  if (state === 'blocked') return { title, detail: recovery('blocked') };
  if (location.pathname === '/register') return { title, detail: t('registration') };
  const path = safeReturnTo(location);
  const section = path.split(/[/?]/)[2];
  const named = sections.has(section) && (location.pathname.startsWith('/dashboard/') ||
    (section !== 'home' && new URLSearchParams(location.search).has('returnTo')));
  return { title, detail: named ? t('return').replace('{page}', workspaceText(locale, section)) : t('generic') };
}
