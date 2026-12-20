/* FHE-19: user-facing copy for the one-time getting-started welcome,
 * en/hi/bn. The welcome mounts in the connected production shell and in the
 * development preview home; both branch sets are translated so the first-run
 * experience is native in every shipped interface. Same pattern as
 * connectedSurfaceCopy: entries of [en, hi, bn], `{name}` interpolation,
 * English fallback (never a blank UI). */
const entries = [
	['Plan a lesson, share an assignment, and review student work from your classes.', 'पाठ की योजना बनाएँ, असाइनमेंट साझा करें और अपनी कक्षाओं में विद्यार्थियों का काम देखें।', 'পাঠের পরিকল্পনা করুন, অ্যাসাইনমেন্ট দিন এবং ক্লাসে শিক্ষার্থীদের কাজ দেখুন।'],
	['Only you can see your lesson drafts.', 'अपने पाठ के मसौदे केवल आप देख सकते हैं।', 'পাঠের খসড়া শুধু আপনিই দেখতে পাবেন।'],
	['Show getting started', 'परिचय देखें', 'পরিচিতি দেখুন'],
	['Close introduction', 'परिचय बंद करें', 'পরিচিতি বন্ধ করুন'],
	['Welcome to', 'स्वागत है', 'স্বাগতম'],
	['A place to learn, explore ideas, and build what comes next.', 'सीखने, विचार खोजने और आगे बनाने की जगह।', 'শেখা, ভাবনা খোঁজা আর সামনে তৈরি করার জায়গা।'],
	['Learn', 'सीखें', 'শিখুন'],
	['Build', 'बनाएँ', 'তৈরি করুন'],
	['Your goals and privacy belong to you.', 'आपके लक्ष्य और आपकी निजता आपकी हैं।', 'আপনার লক্ষ্য ও গোপনীয়তা আপনার।'],
	['Continue', 'जारी रखें', 'চালিয়ে যান'],
	['Saving…', 'सहेज रहे हैं…', 'সংরক্ষণ হচ্ছে…'],
	['We couldn’t save your introduction. Try again; your Visionary setup is safe.', 'आपका परिचय सहेजा नहीं जा सका। फिर प्रयास करें; आपका Visionary सेटअप सुरक्षित है।', 'আপনার পরিচিতি সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন; আপনার Visionary সেটআপ নিরাপদ।'],
];
const translations = Object.fromEntries(entries.map(([en, hi, bn]) => [en, { en, hi, bn }]));
export const gettingStartedCopy = locale => (value, params = {}) => (translations[value]?.[locale] || value).replace(/\{(\w+)\}/g, (token, key) => Object.hasOwn(params, key) ? String(params[key]) : token);
