const copy = {
  all: ['All {max} subjects', 'सभी {max} विषय', 'সব {max}টি বিষয়'],
  more: ['Show more', 'और दिखाएँ', 'আরও দেখান'],
  fewer: ['Show fewer', 'कम दिखाएँ', 'কম দেখান'],
  learn: ['Open Learn', 'सीखें खोलें', 'শিখুন খুলুন'],
  teaching: ['Your teaching subjects', 'आपके शिक्षण विषय', 'আপনার পড়ানোর বিষয়গুলো'],
  oneSubject: ['Your teaching subject', 'आपका शिक्षण विषय', 'আপনার পড়ানোর বিষয়'],
  library: ['Teaching library', 'शिक्षण लाइब्रेरी', 'শিক্ষণ লাইব্রেরি'],
  choose: ['Choose a curriculum', 'पाठ्यक्रम चुनें', 'পাঠ্যক্রম বেছে নিন'],
  plan: ['Save a lesson from the teaching library to see its subject here.', 'विषय यहाँ देखने के लिए शिक्षण लाइब्रेरी से पाठ सहेजें।', 'বিষয় এখানে দেখতে শিক্ষণ লাইব্রেরি থেকে একটি পাঠ সংরক্ষণ করুন।'],
  recent: ['From your lessons and classes', 'आपके पाठों और कक्षाओं से', 'আপনার পাঠ ও ক্লাস থেকে'],
  limited: ['Only recent lessons were checked. You can also look in Lesson drafts.', 'सिर्फ़ हाल के पाठ देखे गए। आप पाठ के ड्राफ़्ट में भी देख सकते हैं।', 'শুধু সাম্প্রতিক পাঠ দেখা হয়েছে। পাঠের খসড়াতেও দেখতে পারেন।'],
  loading: ['Checking lessons…', 'पाठ देख रहे हैं…', 'পাঠ দেখা হচ্ছে…'],
  partial: ['Showing subjects from the lessons and classes loaded so far.', 'अभी तक खुले पाठों और कक्षाओं के विषय दिख रहे हैं।', 'এখন পর্যন্ত লোড হওয়া পাঠ ও ক্লাসের বিষয় দেখানো হচ্ছে।'],
  failed: ['Some lessons couldn’t be checked.', 'कुछ पाठ नहीं देख पाए।', 'কিছু পাঠ দেখা যায়নি।'],
  retry: ['Try again', 'फिर कोशिश करें', 'আবার চেষ্টা করুন'],
  practice: ['Practice · {n} of {max}', 'अभ्यास · {max} में से {n}', 'অনুশীলন · {max}টির মধ্যে {n}'],
  questions: ['Practice questions answered', 'अभ्यास के प्रश्नों के उत्तर', 'অনুশীলনের প্রশ্নের উত্তর'],
  chapter: ['Chapter {n} of {max}', 'अध्याय {n} / {max}', 'অধ্যায় {n} / {max}'],
  reading: ['Last chapter opened in this book', 'इस पुस्तक में पिछला खुला अध्याय', 'এই বইয়ে শেষ খোলা অধ্যায়'],
  assigned: ['Assigned', 'सौंपा गया', 'দেওয়া হয়েছে'],
  drafted: ['Lesson drafted', 'पाठ का ड्राफ़्ट तैयार', 'পাঠের খসড়া তৈরি'],
  publishedOne: ['1 assignment published', '1 असाइनमेंट प्रकाशित', '১টি অ্যাসাইনমেন্ট প্রকাশিত'],
  draftOne: ['1 assignment in draft', '1 असाइनमेंट का ड्राफ़्ट', '১টি অ্যাসাইনমেন্টের খসড়া'],
  topics: ['{n} of {max} topics assigned', '{max} में से {n} विषयांश दिए', '{max}টির মধ্যে {n}টি টপিক দেওয়া হয়েছে'],
  published: ['{n} of {max} assignments published', '{max} में से {n} प्रकाशित', '{max}টির মধ্যে {n}টি প্রকাশিত'],
  openClass: ['Open class', 'कक्षा खोलें', 'ক্লাস খুলুন'],
  start: ['Start a lesson', 'पाठ शुरू करें', 'পাঠ শুরু করুন'],
  newStudy: ['Start studying', 'पढ़ना शुरू करें', 'পড়া শুরু করুন'],
};

export function subjectCopy(locale) {
  const language = locale === 'bn' ? 2 : locale === 'hi' ? 1 : 0;
  const numbers = new Intl.NumberFormat(locale);
  return (key, data = {}) => copy[key][language].replace(/\{(n|max)\}/g, (_, field) =>
    numbers.format(field === 'max' ? data.max : data.value));
}
