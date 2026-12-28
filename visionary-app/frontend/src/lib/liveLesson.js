import { exampleSettings } from './chapterExamples.js';
import { initialCamera } from './lessonModels.js';

// The final live frame is a question. Choices and feedback never enter a scene.
export function openLiveScene(model, setting) {
  return { model, frame: setting === exampleSettings(model) ? 0 : setting + 1, ...initialCamera(model) };
}

export function liveStep(scene, count, previous) {
  const checking = scene.frame === count;
  return { checking, step: checking ? previous : scene.frame };
}

export function nextLiveFrame(changes, step, checking, count) {
  if (changes.check === '1') return count;
  if (changes.frame !== undefined) return Number(changes.frame);
  if (checking && Object.hasOwn(changes, 'check')) return step;
  return null;
}

const copy = {
  'Teach in 3D': ['3D में पढ़ाएँ','3D তে পড়ান'],
  'Start live lesson': ['लाइव पाठ शुरू करें','লাইভ পাঠ শুরু করুন'],
  'Join live lesson': ['लाइव पाठ से जुड़ें','লাইভ পাঠে যোগ দাও'],
  'Live lesson': ['लाइव पाठ','লাইভ পাঠ'],
  'Resume lesson': ['पाठ जारी रखें','পাঠ আবার খুলুন'],
  'Live': ['लाइव','লাইভ'],
  'Following': ['साथ देख रहे हैं','অনুসরণ করছ'],
  'Explore on my own': ['खुद देखें','নিজে দেখো'],
  'Your view': ['आपका दृश्य','তোমার দৃশ্য'],
  'Follow teacher': ['शिक्षक के साथ देखें','শিক্ষককে অনুসরণ করো'],
  'End lesson': ['पाठ समाप्त करें','পাঠ শেষ করুন'],
  'Minimize lesson': ['पाठ छोटा करें','পাঠ ছোট করুন'],
  'Leave lesson': ['पाठ से बाहर जाएँ','পাঠ থেকে বের হও'],
  'Reconnecting…': ['दोबारा जुड़ रहे हैं…','আবার সংযোগ হচ্ছে…'],
  'Retry live lessons': ['लाइव पाठ के लिए फिर प्रयास करें','লাইভ পাঠে আবার সংযোগ করুন'],
  'Starting…': ['शुरू हो रहा है…','শুরু হচ্ছে…'],
  'Lesson ended': ['पाठ समाप्त हुआ','পাঠ শেষ হয়েছে'],
  'Save for later': ['बाद के लिए सहेजें','পরে দেখার জন্য রাখো'],
  'Replace saved lesson': ['सहेजा पाठ बदलें','সংরক্ষিত পাঠ বদলাও'],
  'Saved on this device': ['इस डिवाइस पर सहेजा गया','এই ডিভাইসে রাখা হয়েছে'],
  'Remove saved lesson': ['सहेजा पाठ हटाएँ','সংরক্ষিত পাঠ সরাও'],
  'Could not update this device. Try again.': ['इस डिवाइस पर बदलाव नहीं हुआ। फिर प्रयास करें।','এই ডিভাইসে বদলানো গেল না। আবার চেষ্টা করো।'],
  'Review in 3D': ['3D में दोहराएँ','3D তে আবার দেখো'],
  'Review': ['दोहराएँ','আবার দেখো'],
  'Your answer is private.': ['आपका उत्तर केवल आप देख सकते हैं।','তোমার উত্তর কেবল তুমিই দেখতে পাবে।'],
  'Students answer on their own devices.': ['छात्र अपने डिवाइस पर उत्तर देंगे।','শিক্ষার্থীরা নিজের ডিভাইসে উত্তর দেবে।'],
  'Show only to me': ['केवल मुझे दिखाएँ','শুধু আমাকে দেখান'],
  'Control is on your other screen.': ['नियंत्रण आपकी दूसरी स्क्रीन पर है।','নিয়ন্ত্রণ আপনার অন্য স্ক্রিনে আছে।'],
  'Students in {class} will see the model turn and follow each step.': ['{class} के छात्र मॉडल को घूमते हुए और हर चरण को देख सकेंगे।','{class} ক্লাসের শিক্ষার্থীরা মডেলটি ঘুরতে দেখবে এবং প্রতিটি ধাপ অনুসরণ করতে পারবে।'],
};

export const liveCopy = locale => label => copy[label]?.[locale === 'hi' ? 0 : locale === 'bn' ? 1 : -1] ?? label;
