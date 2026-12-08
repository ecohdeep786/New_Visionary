import { careerCopy } from './careerCopy';

const labels = {
  'Notifications': ['सूचनाएँ', 'বিজ্ঞপ্তি'],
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
  'Older notifications': ['पुरानी सूचनाएँ', 'পুরোনো বিজ্ঞপ্তি'],
  'This workspace is unavailable.': ['यह कार्यक्षेत्र उपलब्ध नहीं है।', 'এই কর্মক্ষেত্রটি উপলভ্য নেই।'],
  'Support': ['सहायता', 'সহায়তা'],
  'Help topics': ['सहायता के विषय', 'সহায়তার বিষয়'],
  'Support cases': ['सहायता अनुरोध', 'সহায়তার অনুরোধ'],
  'New case': ['नया अनुरोध', 'নতুন অনুরোধ'],
  'Create case': ['अनुरोध बनाएँ', 'অনুরোধ তৈরি করুন'],
  'Subject': ['विषय', 'বিষয়'],
  'Category': ['श्रेणी', 'বিভাগ'],
  'Account': ['खाता', 'অ্যাকাউন্ট'],
  'Workspace': ['कार्यक्षेत्र', 'কর্মক্ষেত্র'],
  'Learning': ['सीखना', 'শেখা'],
  'Billing': ['बिलिंग', 'বিলিং'],
  'Other': ['अन्य', 'অন্যান্য'],
  'Describe what happened': ['बताएँ कि क्या हुआ', 'কী ঘটেছে লিখুন'],
  'No cases yet.': ['अभी कोई अनुरोध नहीं है।', 'এখনও কোনো অনুরোধ নেই।'],
  'Open': ['खुला', 'খোলা'],
  'Closed': ['बंद', 'বন্ধ'],
  'Latest cases': ['हाल के अनुरोध', 'সাম্প্রতিক অনুরোধ'],
  'Older cases': ['पुराने अनुरोध', 'পুরোনো অনুরোধ'],
  'Messages': ['संदेश', 'বার্তা'],
  'Older messages': ['पुराने संदेश', 'পুরোনো বার্তা'],
  'Latest messages': ['हाल के संदेश', 'সাম্প্রতিক বার্তা'],
  'Reply': ['जवाब', 'উত্তর'],
  'Send reply': ['जवाब भेजें', 'উত্তর পাঠান'],
  'Saved reply draft': ['सहेजा गया जवाब', 'সংরক্ষিত উত্তরের খসড়া'],
  'Shorten your text to continue.': ['आगे बढ़ने के लिए अपना पाठ छोटा करें।', 'চালিয়ে যেতে লেখাটি ছোট করুন।'],
  'Close case': ['अनुरोध बंद करें', 'অনুরোধ বন্ধ করুন'],
  'Close this case?': ['क्या यह अनुरोध बंद करें?', 'এই অনুরোধটি বন্ধ করবেন?'],
  'Your messages and saved draft will remain in the case history.': ['आपके संदेश और सहेजा गया मसौदा अनुरोध के इतिहास में रहेंगे।', 'আপনার বার্তা ও সংরক্ষিত খসড়া অনুরোধের ইতিহাসে থাকবে।'],
  'Case details': ['अनुरोध का विवरण', 'অনুরোধের বিবরণ'],
  'Request reference': ['अनुरोध संदर्भ', 'অনুরোধের রেফারেন্স'],
  'Leave support editor?': ['सहायता संपादक छोड़ें?', 'সহায়তার সম্পাদক ছেড়ে যাবেন?'],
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
