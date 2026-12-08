import { classworkTranslator } from './classworkCopy.js';
import { primaryWorkspaceCopy } from './primaryWorkspaceCopy.js';

const labels = {
  'Classroom': ['कक्षा', 'ক্লাসরুম'],
  'Subject (optional)': ['विषय (वैकल्पिक)', 'বিষয় (ঐচ্ছিক)'],
  'Class name': ['कक्षा का नाम', 'ক্লাসের নাম'],
  'Join code': ['जुड़ने का कोड', 'যোগ দেওয়ার কোড'],
  'Joining a class': ['कक्षा में जुड़ें', 'ক্লাসে যোগ দিন'],
  'Assignments': ['असाइनमेंट', 'অ্যাসাইনমেন্ট'],
  'Roster': ['विद्यार्थियों की सूची', 'শিক্ষার্থীর তালিকা'],
  'Gradebook': ['अंक-पुस्तिका', 'গ্রেডবুক'],
  'Back to classes': ['कक्षाओं पर लौटें', 'ক্লাসে ফিরুন'],
  'Back to assignments': ['असाइनमेंट पर लौटें', 'অ্যাসাইনমেন্টে ফিরুন'],
  'New assignment': ['नया असाइनमेंट', 'নতুন অ্যাসাইনমেন্ট'],
  'Assignment title': ['असाइनमेंट का शीर्षक', 'অ্যাসাইনমেন্টের শিরোনাম'],
  'Instructions': ['निर्देश', 'নির্দেশাবলি'],
  'Maximum points': ['अधिकतम अंक', 'সর্বোচ্চ নম্বর'],
  'Publish version': ['संस्करण प्रकाशित करें', 'সংস্করণ প্রকাশ করুন'],
  'Publish assignment version?': ['असाइनमेंट का यह संस्करण प्रकाशित करें?', 'অ্যাসাইনমেন্টের এই সংস্করণটি প্রকাশ করবেন?'],
  'Learners in this class will be able to open this version.': ['इस कक्षा के विद्यार्थी यह संस्करण खोल सकेंगे।', 'এই শ্রেণির শিক্ষার্থীরা এই সংস্করণটি খুলতে পারবে।'],
  'Published version {number}': ['प्रकाशित संस्करण {number}', 'প্রকাশিত সংস্করণ {number}'],
  'Unpublished draft': ['अप्रकाशित मसौदा', 'অপ্রকাশিত খসড়া'],
  'Unpublished changes': ['अप्रकाशित बदलाव', 'অপ্রকাশিত পরিবর্তন'],
  'Start classwork': ['कक्षा का काम शुरू करें', 'ক্লাসের কাজ শুরু করুন'],
  'Open classwork': ['कक्षा का काम खोलें', 'ক্লাসের কাজ খুলুন'],
  'Your response': ['आपका जवाब', 'আপনার উত্তর'],
  'Submit response': ['जवाब जमा करें', 'উত্তর জমা দিন'],
  'Submit this response?': ['यह जवाब जमा करें?', 'এই উত্তর জমা দেবেন?'],
  'Your teacher will see the saved response as a new submission.': ['आपके शिक्षक को सहेजा गया जवाब नए जमा कार्य के रूप में दिखेगा।', 'আপনার শিক্ষক সংরক্ষিত উত্তরটি নতুন জমা হিসেবে দেখতে পাবেন।'],
  'Confirm': ['पुष्टि करें', 'নিশ্চিত করুন'],
  'Submit revision': ['संशोधित जवाब जमा करें', 'সংশোধিত উত্তর জমা দিন'],
  'Return for revision': ['संशोधन के लिए लौटाएँ', 'সংশোধনের জন্য ফেরত দিন'],
  'Release grade': ['अंक जारी करें', 'নম্বর প্রকাশ করুন'],
  'Teacher feedback': ['शिक्षक की प्रतिक्रिया', 'শিক্ষকের মতামত'],
  'Points': ['अंक', 'নম্বর'],
  'Feedback': ['प्रतिक्रिया', 'মতামত'],
  'Open submission': ['जमा काम खोलें', 'জমা কাজ খুলুন'],
  'No assignments yet.': ['अभी कोई असाइनमेंट नहीं है।', 'এখনও কোনো অ্যাসাইনমেন্ট নেই।'],
  'No learners have joined.': ['अभी कोई विद्यार्थी नहीं जुड़ा है।', 'এখনও কোনো শিক্ষার্থী যোগ দেয়নি।'],
  'No submitted work yet.': ['अभी कोई काम जमा नहीं हुआ है।', 'এখনও কোনো কাজ জমা পড়েনি।'],
  'Opening classroom…': ['कक्षा खुल रही है…', 'ক্লাসরুম খুলছে…'],
  'This classroom is unavailable.': ['यह कक्षा उपलब्ध नहीं है।', 'এই ক্লাসরুমটি উপলব্ধ নয়।'],
  'Save could not be confirmed.': ['सहेजने की पुष्टि नहीं हो सकी।', 'সংরক্ষণ যাচাই করা যায়নি।'],
  'This draft changed on another device.': ['यह मसौदा किसी दूसरे डिवाइस पर बदला गया है।', 'এই খসড়া অন্য ডিভাইসে বদলেছে।'],
  'Save draft': ['मसौदा सहेजें', 'খসড়া সংরক্ষণ করুন'],
  'Load saved draft': ['सहेजा गया मसौदा खोलें', 'সংরক্ষিত খসড়া খুলুন'],
  'Keep my edits': ['मेरे बदलाव रखें', 'আমার পরিবর্তন রাখুন'],
  'Saved to your account': ['आपके खाते में सहेजा गया', 'আপনার অ্যাকাউন্টে সংরক্ষিত'],
  'Unsaved changes': ['बदलाव अभी सहेजे नहीं गए', 'পরিবর্তন এখনও সংরক্ষিত হয়নি'],
  'Understand': ['समझें', 'বুঝুন'],
  'Respond': ['जवाब दें', 'উত্তর দিন'],
  'Review': ['समीक्षा करें', 'পর্যালোচনা করুন'],
  'Revise': ['संशोधित करें', 'সংশোধন করুন'],
  'Draft': ['मसौदा', 'খসড়া'],
  'Submitted': ['जमा किया गया', 'জমা হয়েছে'],
  'Returned for revision': ['संशोधन के लिए लौटाया गया', 'সংশোধনের জন্য ফেরত দেওয়া হয়েছে'],
  'Graded': ['अंक दिए गए', 'নম্বর দেওয়া হয়েছে'],
};

export function classroomCopy(locale) {
  const primary = primaryWorkspaceCopy(locale);
  const work = classworkTranslator(locale);
  return (key, values = {}) => {
    const value = labels[key]?.[locale === 'hi' ? 0 : locale === 'bn' ? 1 : -1] ?? primary(key);
    const translated = value === key ? work(key) : value;
    return translated.replace(/\{(\w+)\}/g, (match, variable) => values[variable] ?? match);
  };
}
