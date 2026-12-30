import { careerCopy } from './careerCopy';

const labels = {
  'Notifications': ['सूचनाएँ', 'বিজ্ঞপ্তি'],
  'Family updates': ['परिवार के अपडेट', 'পরিবারের আপডেট'],
  'Shared reports and changes to your connections.': ['साझा की गई रिपोर्ट और आपके कनेक्शन में बदलाव।', 'শেয়ার করা রিপোর্ট ও আপনার সংযোগে পরিবর্তন।'],
  'A learning report was shared': ['सीखने की एक रिपोर्ट साझा की गई', 'শেখার একটি রিপোর্ট শেয়ার করা হয়েছে'],
  'Report sharing ended': ['रिपोर्ट साझा करना बंद हो गया', 'রিপোর্ট শেয়ার করা বন্ধ হয়েছে'],
  'Open report': ['रिपोर्ट खोलें', 'রিপোর্ট খুলুন'],
  'View sharing status': ['साझा करने की स्थिति देखें', 'শেয়ার করার অবস্থা দেখুন'],
  'You have no unread family updates.': ['आपने परिवार के सभी अपडेट पढ़ लिए हैं।', 'আপনি পরিবারের সব আপডেট পড়েছেন।'],
  'No family updates yet.': ['अभी परिवार का कोई अपडेट नहीं है।', 'এখনও পরিবারের কোনও আপডেট নেই।'],
  'Opening your family workspace…': ['परिवार का कार्यक्षेत्र खुल रहा है…', 'পরিবারের কর্মক্ষেত্র খোলা হচ্ছে…'],
  'All': ['सभी', 'সব'],
  'Unread': ['बिना पढ़ी', 'অপঠিত'],
  '{count} unread': ['{count} बिना पढ़ी', '{count}টি অপঠিত'],
  'Notification filter': ['सूचना फ़िल्टर', 'বিজ্ঞপ্তির ফিল্টার'],
  'Notification inbox': ['सूचना इनबॉक्स', 'বিজ্ঞপ্তির ইনবক্স'],
  'Mark as read': ['पढ़ा हुआ चिह्नित करें', 'পঠিত হিসেবে চিহ্নিত করুন'],
  'Mark all as read': ['सभी को पढ़ा हुआ चिह्नित करें', 'সব পঠিত হিসেবে চিহ্নিত করুন'],
  'Assignment submitted': ['असाइनमेंट जमा हुआ', 'অ্যাসাইনমেন্ট জমা হয়েছে'],
  'Assignment returned': ['असाइनमेंट वापस भेजा गया', 'অ্যাসাইনমেন্ট ফেরত দেওয়া হয়েছে'],
  'Grade released': ['अंक जारी हुए', 'নম্বর প্রকাশিত হয়েছে'],
  'Open assignment': ['असाइनमेंट खोलें', 'অ্যাসাইনমেন্ট খুলুন'],
  'No notifications yet.': ['अभी कोई सूचना नहीं है।', 'এখনও কোনো বিজ্ঞপ্তি নেই।'],
  'You have no unread notifications.': ['आपकी सभी सूचनाएँ पढ़ी गई हैं।', 'আপনার কোনো অপঠিত বিজ্ঞপ্তি নেই।'],
  'Latest notifications': ['हाल की सूचनाएँ', 'সাম্প্রতিক বিজ্ঞপ্তি'],
  '1 earlier update': ['1 पिछला अपडेट', 'আগের ১টি আপডেট'],
  '{count} earlier updates': ['{count} पिछले अपडेट', 'আগের {count}টি আপডেট'],
  'Older notifications': ['पुरानी सूचनाएँ', 'পুরোনো বিজ্ঞপ্তি'],
  'This workspace is unavailable.': ['यह कार्यक्षेत्र उपलब्ध नहीं है।', 'এই কর্মক্ষেত্রটি উপলভ্য নেই।'],
  'Checking your account…': ['आपका खाता जाँचा जा रहा है…', 'আপনার অ্যাকাউন্ট যাচাই হচ্ছে…'],
  'This account record is unavailable.': ['खाते का यह रिकॉर्ड उपलब्ध नहीं है।', 'এই অ্যাকাউন্টের রেকর্ডটি উপলভ্য নেই।'],
  'Your account records could not be refreshed.': ['खाते के रिकॉर्ड ताज़ा नहीं किए जा सके।', 'অ্যাকাউন্টের রেকর্ড হালনাগাদ করা যায়নি।'],
  'This view could not be saved.': ['यह दृश्य सहेजा नहीं जा सका।', 'এই ভিউ সংরক্ষণ করা যায়নি।'],
  'This draft changed on another device.': ['यह मसौदा किसी दूसरे डिवाइस पर बदला गया है।', 'অন্য ডিভাইসে এই খসড়া বদলেছে।'],
  'Your saved work changed. Refresh and try again.': ['आपका सहेजा गया काम बदल गया है। रीफ़्रेश करके फिर कोशिश करें।', 'সংরক্ষিত কাজ বদলেছে। রিফ্রেশ করে আবার চেষ্টা করুন।'],
  'The change could not be confirmed. Try again.': ['बदलाव की पुष्टि नहीं हो सकी। फिर कोशिश करें।', 'পরিবর্তন নিশ্চিত করা যায়নি। আবার চেষ্টা করুন।'],
};

export function accountUpdatesCopy(locale) {
  const common = careerCopy(locale);
  return (key, values = {}) => {
    const translations = labels[key];
    const label = (locale === 'hi' ? translations?.[0] : locale === 'bn' ? translations?.[1] : undefined) ?? common(key);
    return Object.entries(values).reduce((result, [name, value]) => result.replace('{' + name + '}', String(value)), label);
  };
}
