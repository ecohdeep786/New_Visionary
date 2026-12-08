const entries = [
  ['Move lessons from this device', 'इस डिवाइस से पाठ स्थानांतरित करें', 'এই ডিভাইস থেকে পাঠ সরান'],
  ['Review older lessons saved on this device before moving them to your account.', 'अपने खाते में स्थानांतरित करने से पहले इस डिवाइस पर सहेजे गए पुराने पाठ देखें।', 'অ্যাকাউন্টে সরানোর আগে এই ডিভাইসে সংরক্ষিত পুরোনো পাঠ পর্যালোচনা করুন।'],
  ['Review device lessons', 'डिवाइस के पाठ देखें', 'ডিভাইসের পাঠ পর্যালোচনা করুন'],
  ['Keep on this device', 'इस डिवाइस पर रखें', 'এই ডিভাইসে রাখুন'],
  ['Stop transfer', 'स्थानांतरण रोकें', 'স্থানান্তর থামান'],
  ['Move reviewed lessons', 'देखे गए पाठ स्थानांतरित करें', 'পর্যালোচিত পাঠ সরান'],
  ['The selected drafts will be saved to {workspace}.', 'चुने गए ड्राफ़्ट {workspace} में सहेजे जाएँगे।', 'নির্বাচিত খসড়াগুলি {workspace}-এ সংরক্ষিত হবে।'],
  ['The moved drafts are removed from this device after your account confirms the transfer.', 'खाते से स्थानांतरण की पुष्टि मिलने पर स्थानांतरित ड्राफ़्ट इस डिवाइस से हटा दिए जाएँगे।', 'অ্যাকাউন্টে স্থানান্তর নিশ্চিত হলে সরানো খসড়াগুলি এই ডিভাইস থেকে মুছে যাবে।'],
  ['{count} lessons need a separate review and will stay on this device.', '{count} पाठों की अलग से समीक्षा ज़रूरी है। वे इस डिवाइस पर रहेंगे।', '{count}টি পাঠ আলাদাভাবে পর্যালোচনা করতে হবে। সেগুলি এই ডিভাইসে থাকবে।'],
  ['{count} more lessons can be reviewed in the next transfer.', 'अगली बार {count} और पाठों की समीक्षा कर सकते हैं।', 'পরের বারে আরও {count}টি পাঠ পর্যালোচনা করা যাবে।'],
  ['There are no older lessons to move for this account on this device.', 'इस डिवाइस पर इस खाते के स्थानांतरित करने के लिए पुराने पाठ नहीं हैं।', 'এই ডিভাইসে এই অ্যাকাউন্টের সরানোর মতো পুরোনো পাঠ নেই।'],
  ['Checking device transfer…', 'डिवाइस स्थानांतरण की जाँच हो रही है…', 'ডিভাইস স্থানান্তর যাচাই হচ্ছে…'],
  ['Device transfer could not be checked. Try again.', 'डिवाइस स्थानांतरण की जाँच नहीं हो सकी। फिर कोशिश करें।', 'ডিভাইস স্থানান্তর যাচাই করা যায়নি। আবার চেষ্টা করুন।'],
  ['These device records could not be reviewed. They are still on this device.', 'इन रिकॉर्ड की समीक्षा नहीं हो सकी। वे इस डिवाइस पर हैं।', 'এই রেকর্ডগুলি পর্যালোচনা করা যায়নি। সেগুলি এই ডিভাইসেই আছে।'],
  ['The lessons on this device changed. Review them again before moving.', 'इस डिवाइस के पाठ बदल गए हैं। स्थानांतरित करने से पहले फिर से देखें।', 'এই ডিভাইসের পাঠ বদলেছে। সরানোর আগে আবার পর্যালোচনা করুন।'],
  ['The transfer was interrupted. Retry to continue. Your device copy is still here.', 'स्थानांतरण बीच में रुका। जारी रखने के लिए फिर कोशिश करें। आपकी डिवाइस कॉपी यहीं है।', 'স্থানান্তর মাঝপথে থেমেছে। চালিয়ে যেতে আবার চেষ্টা করুন। ডিভাইসের কপি এখনও আছে।'],
  ['The server found a different transfer for this draft. Your device copy is still here.', 'सर्वर पर इस ड्राफ़्ट का अलग स्थानांतरण मिला। आपकी डिवाइस कॉपी यहीं है।', 'এই খসড়ার জন্য সার্ভারে অন্য একটি স্থানান্তর পাওয়া গেছে। ডিভাইসের কপি এখনও আছে।'],
  ['Confirmed {count} of {total} lesson drafts.', '{total} में से {count} पाठ ड्राफ़्ट की पुष्टि हुई।', '{total}টির মধ্যে {count}টি পাঠের খসড়া যাচাই হয়েছে।'],
  ['Moved {count} lesson drafts to your account.', '{count} पाठ ड्राफ़्ट आपके खाते में स्थानांतरित किए गए।', '{count}টি পাঠের খসড়া আপনার অ্যাকাউন্টে সরানো হয়েছে।'],
  ['This device’s copy could not be removed. The confirmed drafts are available in Learn.', 'इस डिवाइस की कॉपी हटाई नहीं जा सकी। पुष्टि किए गए ड्राफ़्ट सीखें में उपलब्ध हैं।', 'এই ডিভাইসের কপি সরানো যায়নি। যাচাই করা খসড়া শিখুন-এ পাওয়া যাবে।'],
  ['A transfer was started. Review this device to continue.', 'एक स्थानांतरण शुरू हुआ था। जारी रखने के लिए इस डिवाइस की समीक्षा करें।', 'একটি স্থানান্তর শুরু হয়েছিল। চালিয়ে যেতে এই ডিভাইস পর্যালোচনা করুন।'],
  ['Imported lesson draft', 'आयात किया गया पाठ ड्राफ़्ट', 'আমদানি করা পাঠের খসড়া'],
  ['Your earlier draft is saved to your account. This lesson has no verified assessment.', 'आपका पुराना ड्राफ़्ट आपके खाते में सहेजा गया है। इस पाठ का सत्यापित मूल्यांकन उपलब्ध नहीं है।', 'আপনার আগের খসড়া অ্যাকাউন্টে সংরক্ষিত আছে। এই পাঠের যাচাই করা মূল্যায়ন নেই।'],
  ['Saved explanation', 'सहेजी गई व्याख्या', 'সংরক্ষিত ব্যাখ্যা'],
  ['Saved model settings', 'सहेजी गई मॉडल सेटिंग', 'সংরক্ষিত মডেল সেটিংস'],
  ['Practice round {round}', 'अभ्यास दौर {round}', 'অনুশীলনের পর্ব {round}'],
  ['Mode', 'मोड', 'মোড'],
  ['Model', 'मॉडल', 'মডেল'],
  ['Text', 'टेक्स्ट', 'লেখা'],
  ['Size', 'आकार', 'আকার'],
  ['Rotation', 'घुमाव', 'ঘূর্ণন'],
  ['Position', 'स्थिति', 'অবস্থান'],
];
const copy = Object.fromEntries(entries.map(([en, hi, bn]) => [en, { en, hi, bn }]));

export function deviceTransferCopy(locale, key, replacements = {}) {
  return (copy[key]?.[locale] || key).replace(/\{(\w+)\}/g, (match, field) => replacements[field] ?? match);
}
