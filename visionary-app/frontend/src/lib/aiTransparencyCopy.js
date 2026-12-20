const copy = {
  'AI-generated': ['AI-जनित', 'AI-নির্মিত'],
  'AI can make mistakes. Check important facts before relying on a reply.':
    ['AI गलती कर सकता है। किसी जवाब पर भरोसा करने से पहले ज़रूरी तथ्य जाँचें।',
      'AI ভুল করতে পারে। কোনো উত্তরের ওপর নির্ভর করার আগে গুরুত্বপূর্ণ তথ্য যাচাই করুন।'],
  'Guide uses your question and any lesson you attach. AI replies are generated and can be wrong; check important facts.':
    ['Guide आपके सवाल और जोड़े गए पाठ का उपयोग करता है। AI के जवाब गलत हो सकते हैं; ज़रूरी तथ्य जाँचें।',
      'Guide আপনার প্রশ্ন এবং সংযুক্ত পাঠ ব্যবহার করে। AI-এর উত্তর ভুল হতে পারে; গুরুত্বপূর্ণ তথ্য যাচাই করুন।'],
  'Copilot is an AI assistant and can make mistakes. Review the plan and file changes before applying them.':
    ['Copilot एक AI सहायक है और गलती कर सकता है। लागू करने से पहले योजना और फ़ाइल बदलाव जाँचें।',
      'Copilot একটি AI সহায়ক এবং ভুল করতে পারে। প্রয়োগ করার আগে পরিকল্পনা ও ফাইল পরিবর্তন যাচাই করুন।'],
  'Was this reply helpful?': ['क्या यह जवाब मददगार था?', 'এই উত্তরটি কি সহায়ক ছিল?'],
  'Was this plan helpful?': ['क्या यह योजना मददगार थी?', 'এই পরিকল্পনাটি কি সহায়ক ছিল?'],
  'Rate this reply': ['इस जवाब को रेट करें', 'এই উত্তরটি রেট করুন'],
  'Rate this plan': ['इस योजना को रेट करें', 'এই পরিকল্পনাটি রেট করুন'],
  'Helpful': ['मददगार', 'সহায়ক'],
  'Not helpful': ['मददगार नहीं', 'সহায়ক নয়'],
  'Thanks for the feedback.': ['फ़ीडबैक के लिए धन्यवाद।', 'মতামতের জন্য ধন্যবাদ।'],
  'Feedback could not be saved.': ['फ़ीडबैक सहेजा नहीं जा सका।', 'মতামত সংরক্ষণ করা যায়নি।'],
  'Feedback limit reached. Try again later.': ['फ़ीडबैक की सीमा पूरी हो गई है। बाद में फिर कोशिश करें।', 'মতামতের সীমা পূর্ণ হয়েছে। পরে আবার চেষ্টা করুন।'],
  'Your account changed. Reopen this page to rate this again.': ['आपका खाता बदल गया है। दोबारा रेट करने के लिए यह पेज फिर खोलें।', 'আপনার অ্যাকাউন্ট বদলেছে। আবার রেট করতে এই পৃষ্ঠাটি পুনরায় খুলুন।'],
  'Try again': ['फिर कोशिश करें', 'আবার চেষ্টা করুন'],
};

export function aiTransparencyCopy(locale) {
  const language = typeof locale === 'string' ? locale.split('-')[0] : 'en';
  const index = language === 'hi' ? 0 : language === 'bn' ? 1 : -1;
  return key => copy[key]?.[index] ?? key;
}
