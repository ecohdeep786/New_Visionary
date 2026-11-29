const messages = {
  en: {
    viewEditor: 'View project editor',
    outline: 'Explore the subjects from your profile and revisit your saved learning.',
    subjects: 'Your profile has no selected subjects.',
    curriculum: 'Published chapters are unavailable.',
    practice: 'Practice is unavailable while the assessment service is being connected.',
    projects: 'Project storage is unavailable. You can return to your learning outline.',
    unavailable: 'This service is not available yet.',
    guide: 'Guide conversations are unavailable.',
    home: 'Return to workspace', learning: 'Open learning outline',
  },
  hi: {
    viewEditor: 'प्रोजेक्ट संपादक देखें',
    outline: 'प्रोफ़ाइल में चुने गए विषय देखें और अपनी सहेजी गई पढ़ाई पर लौटें।',
    subjects: 'आपकी प्रोफ़ाइल में कोई विषय नहीं चुना गया है।',
    curriculum: 'प्रकाशित अध्याय उपलब्ध नहीं हैं।',
    practice: 'मूल्यांकन सेवा जुड़ने तक अभ्यास उपलब्ध नहीं है।',
    projects: 'प्रोजेक्ट सहेजने की सेवा उपलब्ध नहीं है। आप पढ़ाई की रूपरेखा पर लौट सकते हैं।',
    unavailable: 'यह सेवा अभी उपलब्ध नहीं है।', guide: 'Guide में बातचीत अभी उपलब्ध नहीं है।',
    home: 'कार्यस्थान पर लौटें', learning: 'पढ़ाई की रूपरेखा खोलें',
  },
  bn: {
    viewEditor: 'প্রকল্প সম্পাদক দেখুন',
    outline: 'প্রোফাইলে বেছে নেওয়া বিষয়গুলি দেখুন ও সংরক্ষিত পড়ায় ফিরুন।',
    subjects: 'আপনার প্রোফাইলে কোনও বিষয় বেছে নেওয়া হয়নি।',
    curriculum: 'প্রকাশিত অধ্যায় এখন পাওয়া যাচ্ছে না।',
    practice: 'মূল্যায়ন পরিষেবা যুক্ত হলে অনুশীলন করা যাবে।',
    projects: 'প্রকল্প সংরক্ষণের পরিষেবা এখন পাওয়া যাচ্ছে না। আপনি শেখার রূপরেখায় ফিরতে পারেন।',
    unavailable: 'এই পরিষেবা এখনও উপলব্ধ নয়।', guide: 'Guide-এ কথোপকথন এখন উপলব্ধ নয়।',
    home: 'কর্মক্ষেত্রে ফিরুন', learning: 'শেখার রূপরেখা খুলুন',
  },
};
export const roomCopy = locale => messages[locale] || messages.en;
