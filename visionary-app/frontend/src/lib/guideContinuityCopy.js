import { guideCopy } from './guideCopy';

const messages = {
  'This draft is from an earlier assignment version.': ['यह मसौदा असाइनमेंट के पिछले संस्करण का है।', 'এই খসড়াটি অ্যাসাইনমেন্টের আগের সংস্করণের।'],
  'New conversation': ['नई बातचीत', 'নতুন কথোপকথন'],
  'Conversations': ['बातचीत', 'কথোপকথন'],
  'Archived': ['संग्रहीत', 'আর্কাইভ'],
  'Conversation from {date}': ['{date} की बातचीत', '{date}-এর কথোপকথন'],
  'Open recent conversations': ['हाल की बातचीत खोलें', 'সাম্প্রতিক কথোপকথন খুলুন'],
  'Open archived conversations': ['संग्रहीत बातचीत खोलें', 'আর্কাইভ করা কথোপকথন খুলুন'],
  'Older conversations': ['पुरानी बातचीत', 'পুরোনো কথোপকথন'],
  'Older messages': ['पुराने संदेश', 'পুরোনো বার্তা'],
  'No conversations yet': ['अभी कोई बातचीत नहीं है', 'এখনও কোনো কথোপকথন নেই'],
  'No archived conversations': ['कोई संग्रहीत बातचीत नहीं है', 'আর্কাইভে কোনো কথোপকথন নেই'],
  'Opening your conversations…': ['आपकी बातचीत खोली जा रही है…', 'আপনার কথোপকথন খোলা হচ্ছে…'],
  'Opening this conversation…': ['यह बातचीत खोली जा रही है…', 'এই কথোপকথন খোলা হচ্ছে…'],
  'Start a conversation to save a question with your account.': ['अपने खाते में सवाल सहेजने के लिए बातचीत शुरू करें।', 'আপনার অ্যাকাউন্টে প্রশ্ন সংরক্ষণ করতে কথোপকথন শুরু করুন।'],
  'Your conversations could not be checked.': ['आपकी बातचीत जाँची नहीं जा सकी।', 'আপনার কথোপকথন যাচাই করা যায়নি।'],
  'Reconnect to save or refresh your conversations.': ['बातचीत सहेजने या रीफ़्रेश करने के लिए फिर से कनेक्ट करें।', 'কথোপকথন সংরক্ষণ বা রিফ্রেশ করতে আবার সংযোগ করুন।'],
  'This conversation is unavailable.': ['यह बातचीत उपलब्ध नहीं है।', 'এই কথোপকথনটি উপলব্ধ নেই।'],
  'The conversation could not be opened. Try again to confirm it.': ['बातचीत नहीं खुल सकी। पुष्टि के लिए फिर कोशिश करें।', 'কথোপকথন খোলা যায়নি। নিশ্চিত করতে আবার চেষ্টা করুন।'],
  'Guide replies are unavailable. You can still save your question.': ['Guide के जवाब उपलब्ध नहीं हैं। आप अपना सवाल सहेज सकते हैं।', 'Guide-এর উত্তর এখন পাওয়া যাচ্ছে না। আপনি প্রশ্নটি সংরক্ষণ করতে পারেন।'],
  'Text mode · Live voice unavailable': ['टेक्स्ट मोड · लाइव आवाज़ उपलब्ध नहीं', 'টেক্সট মোড · লাইভ ভয়েস অনুপলব্ধ'],
  'Question draft': ['सवाल का मसौदा', 'প্রশ্নের খসড়া'],
  'Ask draft': ['Ask का मसौदा', 'Ask-এর খসড়া'],
  'Continue draft': ['मसौदे पर लौटें', 'খসড়ায় ফিরুন'],
  'Save draft': ['मसौदा सहेजें', 'খসড়া সংরক্ষণ করুন'],
  'Saving your draft…': ['आपका मसौदा सहेजा जा रहा है…', 'আপনার খসড়া সংরক্ষণ হচ্ছে…'],
  'Draft saved to your account': ['मसौदा आपके खाते में सहेजा गया', 'খসড়া আপনার অ্যাকাউন্টে সংরক্ষিত'],
  'Draft changes are waiting to be saved.': ['मसौदे के बदलाव अभी सहेजे जाने हैं।', 'খসড়ার পরিবর্তনগুলি এখনও সংরক্ষণ করা হয়নি।'],
  'Draft save could not be confirmed.': ['मसौदे के सहेजे जाने की पुष्टि नहीं हुई।', 'খসড়া সংরক্ষণ নিশ্চিত করা যায়নি।'],
  'Your draft changed on another device.': ['आपका मसौदा किसी दूसरे डिवाइस पर बदल गया।', 'আপনার খসড়া অন্য একটি ডিভাইসে বদলেছে।'],
  'Use saved draft': ['सहेजा गया मसौदा इस्तेमाल करें', 'সংরক্ষিত খসড়া ব্যবহার করুন'],
  'Keep my edit': ['मेरा बदलाव रखें', 'আমার সম্পাদনা রাখুন'],
  'Stay here': ['यहीं रहें', 'এখানেই থাকুন'],
  'Leave without saving': ['सहेजे बिना जाएँ', 'সংরক্ষণ না করে চলে যান'],
  'Your latest edits are still on this page.': ['आपके नए बदलाव अभी इसी पेज पर हैं।', 'আপনার সর্বশেষ সম্পাদনা এখনও এই পৃষ্ঠায় আছে।'],
  'Archive conversation': ['बातचीत संग्रहीत करें', 'কথোপকথন আর্কাইভ করুন'],
  'This conversation is archived.': ['यह बातचीत संग्रहीत है।', 'এই কথোপকথনটি আর্কাইভ করা আছে।'],
  'Archive could not be confirmed.': ['संग्रह की पुष्टि नहीं हुई।', 'আর্কাইভ নিশ্চিত করা যায়নি।'],
  'Attached lesson is unavailable.': ['जुड़ा पाठ उपलब्ध नहीं है।', 'সংযুক্ত পাঠটি উপলব্ধ নেই।'],
  'You': ['आप', 'আপনি'],
  'Saved Guide message': ['Guide का सहेजा गया संदेश', 'Guide-এর সংরক্ষিত বার্তা'],
  'Conversation pages': ['बातचीत के पन्ने', 'কথোপকথনের পৃষ্ঠা'],
  'Older messages': ['पुराने संदेश', 'পুরোনো বার্তা'],
  'Latest messages': ['नवीनतम संदेश', 'সাম্প্রতিক বার্তা'],
  'Guide is still working…': ['Guide अभी काम कर रहा है…', 'Guide এখনও কাজ করছে…'],
  'The last reply could not be completed.': ['पिछला जवाब पूरा नहीं हो सका।', 'শেষ উত্তরটি সম্পূর্ণ হয়নি।'],
};

export function guideContinuityCopy(locale) {
  const fallback = guideCopy(locale);
  const index = locale === 'hi' ? 0 : locale === 'bn' ? 1 : -1;
  return (key, replacements = {}) => {
    const value = messages[key]?.[index] ?? fallback(key);
    return value.replace(/\{(\w+)\}/g, (match, name) => replacements[name] ?? match);
  };
}
