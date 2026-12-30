import { exampleContent } from './chapterExamples.js';

const choose = (id, frame, concept, prompt, options, correct, hint, explanation) =>
  ({ id, frame, concept, prompt, options, correct, hint, explanation });
const calculate = (id, frame, concept, prompt, unit, correct, hint, explanation) =>
  ({ id, frame, concept, prompt, unit, correct, hint, explanation });

const localized = locale => (en,hi,bn) => (locale === 'bn' ? bn : locale === 'hi' ? hi : en);

function capacitor(t, round) {
  const start = [12, 18, 24, 15][round % 4];
  const finish = start / 3;
  return [
    choose('spacing',2,t('Plate separation','प्लेटों की दूरी','পাতের দূরত্ব'),
      t('Two parallel plates move twice as far apart. Their area and the material between them stay the same. How does capacitance change?',
        'दो समानांतर प्लेटों के बीच दूरी दोगुनी होती है। क्षेत्रफल और बीच का पदार्थ समान हैं। धारिता कैसे बदलेगी?',
        'দুটি সমান্তরাল পাতের দূরত্ব দ্বিগুণ হল। ক্ষেত্রফল ও মাঝের পদার্থ একই থাকলে ধারকত্ব কীভাবে বদলাবে?'),
      [t('It doubles','दोगुनी होगी','দ্বিগুণ হবে'),t('It halves','आधी होगी','অর্ধেক হবে'),t('It stays the same','समान रहेगी','একই থাকবে')],1,
      t('Look at the position of d in C = εA/d.','C = εA/d में d की जगह देखें।','C = εA/d-তে d কোথায় আছে দেখো।'),
      t('The separation d is in the denominator. Replacing d with 2d gives εA/(2d), half the original capacitance.',
        'दूरी d हर में है। 2d रखने पर εA/(2d) मिलता है, यानी आधी धारिता।',
        'দূরত্ব d হরে আছে। d-এর জায়গায় 2d দিলে εA/(2d) হয়, অর্থাৎ অর্ধেক ধারকত্ব।')),
    calculate('scale',3,t('Inverse proportion','व्युत्क्रमानुपात','ব্যস্তানুপাত'),
      t('A capacitor measures '+start+' pF. You triple the gap while keeping everything else fixed. What will the meter read?',
        'एक संधारित्र की धारिता '+start+' pF है। केवल दूरी तीन गुनी करने पर मीटर क्या दिखाएगा?',
        'একটি ধারকের ধারকত্ব '+start+' pF। শুধু দূরত্ব তিন গুণ করলে মিটারে কত দেখাবে?'),
      'pF',finish,
      t('The gap is three times as large. What should you divide the starting value by?',
        'दूरी तीन गुनी है। शुरुआती मान को किससे भाग देंगे?', 'দূরত্ব তিন গুণ। শুরুর মানকে কত দিয়ে ভাগ করবে?'),
      start+' pF ÷ 3 = '+finish+' pF. '+t('Tripling the gap reduces capacitance to one third.','दूरी तीन गुनी होने पर धारिता एक तिहाई होती है।','দূরত্ব তিন গুণ করলে ধারকত্ব এক তৃতীয়াংশ হয়।')),
    choose('sensor',4,t('Pressure sensors','दाब संवेदक','চাপ সংবেদক'),
      t('A pressure sensor squeezes two plates closer together without changing their overlap or the material between them. Why does the reading rise?',
        'दाब संवेदक में प्लेटें पास आती हैं। क्षेत्रफल और बीच का पदार्थ वही हैं। धारिता क्यों बढ़ती है?',
        'চাপ সংবেদকের পাত দুটি কাছাকাছি আসে। ক্ষেত্রফল ও মাঝের পদার্থ একই থাকে। ধারকত্ব কেন বাড়ে?'),
      [t('The plates gain area','प्लेटों का क्षेत्रफल बढ़ता है','পাতের ক্ষেত্রফল বাড়ে'),
        t('Pressure adds a new insulating material','दबाव से नया कुचालक जुड़ता है','চাপে নতুন অন্তরক যোগ হয়'),
        t('A smaller gap means more capacitance','कम दूरी से धारिता बढ़ती है','দূরত্ব কমলে ধারকত্ব বাড়ে')],2,
      t('Which part of εA/d changes when you press down?', 'दबाने पर εA/d का कौन सा भाग बदलता है?', 'চাপ দিলে εA/d-এর কোন রাশি বদলায়?'),
      t('Only d gets smaller. Dividing the same εA by a smaller distance gives a larger capacitance. The sensor can use this change to detect a press.',
        'सिर्फ़ d घटती है। उसी εA को छोटी दूरी से भाग देने पर धारिता बढ़ती है। इससे दबाव का पता चलता है।',
        'শুধু d কমে। একই εA-কে ছোট দূরত্ব দিয়ে ভাগ করলে ধারকত্ব বাড়ে। এভাবে চাপ বোঝা যায়।')),
    choose('design',2,t('Balancing area and gap','क्षेत्रफल और दूरी','ক্ষেত্রফল ও দূরত্ব'),
      t('A designer needs twice the gap but the same capacitance. Keeping the insulating material fixed, what should happen to the overlapping area?',
        'दूरी दोगुनी करनी है पर धारिता और बीच का पदार्थ समान रखने हैं। प्लेटों का साझा क्षेत्रफल कैसे बदलें?',
        'দূরত্ব দ্বিগুণ করতে হবে কিন্তু ধারকত্ব ও মাঝের পদার্থ একই রাখতে হবে। পাতের অভিন্ন ক্ষেত্রফল কীভাবে বদলাবে?'),
      [t('Double the area','क्षेत्रफल दोगुना करें','দ্বিগুণ করো'),t('Halve the area','क्षेत्रफल आधा करें','অর্ধেক করো'),t('Leave it unchanged','क्षेत्रफल समान रखें','একই রাখো')],0,
      t('Keep the ratio A/d constant.', 'A/d को स्थिर रखें।', 'A/d অনুপাত একই রাখো।'),
      t('Doubling both dimensions in the ratio gives 2A/(2d) = A/d, so the capacitance stays the same.',
        '2A/(2d) = A/d। दोनों दोगुने करने पर धारिता समान रहती है।',
        '2A/(2d) = A/d। দুটিই দ্বিগুণ করলে ধারকত্ব অপরিবর্তিত থাকে।')),
  ];
}

function trolley(t, round) {
  const force = [12,16,20,24][round%4];
  return [
    choose('mass',2,t('Mass and acceleration','द्रव्यमान और त्वरण','ভর ও ত্বরণ'),
      t('You double a trolley’s mass while keeping the same net push. What happens to its acceleration?',
        'ट्रॉली का द्रव्यमान दोगुना है और कुल बल वही है। त्वरण कैसे बदलेगा?', 'ট্রলির ভর দ্বিগুণ, লব্ধি বল একই। ত্বরণ কীভাবে বদলাবে?'),
      [t('It doubles','दोगुना','দ্বিগুণ'),t('It halves','आधा','অর্ধেক'),t('It stays the same','समान','একই')],1,
      'a = F/m',t('The same force now has twice the mass to accelerate. F/(2m) is half of F/m.', 'दोगुने द्रव्यमान के लिए F/(2m) मूल त्वरण का आधा है।', 'ভর দ্বিগুণ হলে F/(2m) আগের ত্বরণের অর্ধেক।')),
    calculate('acceleration',1,t('Calculating acceleration','त्वरण की गणना','ত্বরণ নির্ণয়'),
      t('A '+force+' N net force acts on a 4 kg trolley. Find its acceleration.', '4 kg की ट्रॉली पर '+force+' N कुल बल है। त्वरण कितना है?', '4 kg ট্রলিতে লব্ধি বল '+force+' N। ত্বরণ কত?'),
      'm/s²',force/4,'a = F/m',force+' N ÷ 4 kg = '+(force/4)+' m/s².'),
    choose('push',2,t('A loaded trolley','भरी ट्रॉली','বোঝাই ট্রলি'),
      t('You load a trolley until its total mass triples. What net force gives it the same acceleration as before?',
        'सामान रखने पर कुल द्रव्यमान तीन गुना है। वही त्वरण पाने के लिए कितना कुल बल चाहिए?', 'বোঝাই ট্রলির মোট ভর তিন গুণ। আগের ত্বরণ পেতে কত লব্ধি বল লাগবে?'),
      [t('A third as much','एक तिहाई','এক তৃতীয়াংশ'),t('The same force','वही बल','একই বল'),t('Three times as much','तीन गुना','তিন গুণ')],2,
      'F = ma',t('At the same acceleration, tripling the mass means tripling the net force.', 'समान त्वरण के लिए तीन गुने द्रव्यमान को तीन गुना बल चाहिए।', 'একই ত্বরণে তিন গুণ ভরের জন্য তিন গুণ বল লাগে।')),
  ];
}

function application(model, t, round) {
  const n = round % 3 + 4;
  if (model === 'current') return calculate('meter',3,t('Ohm’s law','ओम का नियम','ওহমের সূত্র'),
    t('A lamp has a constant resistance of 3 Ω. What current flows at '+(3*n)+' V?',
      'एक लैंप का प्रतिरोध 3 Ω स्थिर है। '+(3*n)+' V पर धारा कितनी होगी?', 'বাতির রোধ 3 Ω। '+(3*n)+' V-তে তড়িৎ প্রবাহ কত?'),'A',n,'I = V/R', (3*n)+' V ÷ 3 Ω = '+n+' A.');
  if (model === 'slope') return calculate('tangent',3,t('Tangent slope','स्पर्शरेखा की ढाल','স্পর্শকের ঢাল'),
    t('Find the slope of y = x² at x = '+n+'.','x = '+n+' पर y = x² की ढाल निकालें।','x = '+n+' বিন্দুতে y = x²-এর ঢাল নির্ণয় করো।'),
    '',2*n,'dy/dx = 2x','2 × '+n+' = '+(2*n));
  if (model === 'chance') return calculate('outcomes',2,t('Favourable outcomes','अनुकूल परिणाम','অনুকূল ফল'),
    t('A game awards a point for rolling '+n+' or higher on one six-sided die. How many faces win?',
      'पासे पर '+n+' या अधिक अंक चाहिए। कितने फलक जीतेंगे?', 'একটি পাশায় '+n+' বা বেশি চাই। কয়টি পিঠে জয় হবে?'),
    '',7-n,'1, 2, 3, 4, 5, 6',Array.from({length:7-n},(_,i)=>i+n).join(', ')+' → '+(7-n));
  return null;
}

// Build practice from matched readings, not guessed facts. Repeated readings
// may have multiple causes, so only ask the inverse when exactly one matches.
export function practiceQuestions(model, locale = 'en', round = 0) {
  const t = localized(locale);
  let items;
  if (model === 'plates') items = capacitor(t, round);
  else if (['force','forces','trolley'].includes(model)) items = trolley(t, round);
  else {
    const content = exampleContent(model, locale);
    if (!content?.choices || !content?.results) return [];
    const { settings, results, note, input, question, choices, correct, hint, why, name } = content;
    const first = content.linkedParts ? (correct + 1) % settings.length : 0;
    const pick = i => choose('observation'+i, i+1, input+' · '+settings[i],
      t('Which observation matches ', 'कौन सा अवलोकन मेल खाता है — ', 'কোন পর্যবেক্ষণটি মেলে — ')+settings[i]+'?',
      [...new Set(results)], [...new Set(results)].indexOf(results[i]), note, settings[i]+' → '+results[i]);
    const reverse = results.findIndex((v,i)=>i !== first && (!content.linkedParts || i !== correct)
      && results.indexOf(v) === results.lastIndexOf(v));
    items = [pick(first), choose('concept',Math.min(settings.length, (content.initial ?? 0)+1),name,question,choices,correct,hint,why)];
    items.push(reverse < 0 ? pick(settings.length-1) :
      choose('reverse',reverse+1,input+' · '+settings[reverse],
        t('Which setting matches this observation? ', 'इस अवलोकन से क्या मेल खाता है? ', 'কোনটি এই পর্যবেক্ষণের সঙ্গে মেলে? ')+results[reverse],
        settings,reverse,note,settings[reverse]+' → '+results[reverse]));
    const extra = application(model,t,round);
    if (extra) items.push(extra);
  }
  return items.map((q,i) => {
    if (!q.options) return q;
    const offset = (round+i) % q.options.length;
    const options = [...q.options.slice(offset), ...q.options.slice(0,offset)];
    return { ...q, options, correct: (q.correct + options.length - offset) % options.length };
  });
}

const numberWords = ['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve'];
const digits = text => text.replace(/[०-९০-৯]/g, digit => String(digit.charCodeAt(0) % 16 - 6));
const normalize = text => digits(String(text).trim().toLowerCase().replace(/[.?!।]+$/u,'').trim());

export function spokenChoice(question, answer) {
  const text = normalize(answer).replace(/^(?:(?:i (?:choose|pick|think)|my answer is|the answer is|it['’]s|option|choice|number|विकल्प|উত্তর)\s+)+/iu, '');
  if (!text) return null;
  const exact = question.options.findIndex(option=>normalize(option) === text);
  if (exact !== -1) return exact;
  // Only accept a paraphrase when it gives one unambiguous relationship.
  // Unresolved or contradictory explanations are clarified before scoring.
  if (!/\b(?:not|never|either|or|can't|isn't|doesn't|won't)\b|नहीं|नहि|হয় না|নয়/iu.test(text)) {
    if (question.id === 'spacing' || question.id === 'mass') {
      const half = /\b(?:hal(?:f|ves|ved)|50\s*percent)\b|50\s*%|आध[ीा]|অর্ধেক/iu.test(text);
      if (half && !/\b(?:increase\w*|larger|higher|double\w*|same|unchanged)\b|बढ़|বাড়/iu.test(text)) return question.correct;
    }
    if (question.id === 'sensor') {
      const closer = /\b(?:closer|nearer)\b|\b(?:small\w*|narrow\w*|less|reduc\w*|shorter)\s+(?:plate )?(?:spacing|distance|separation|gap)\b|\b(?:gap|distance|separation)\b.{0,20}\b(?:decreases?|shrinks?|reduces?|smaller|narrower)\b|दूरी.{0,10}(?:कम|घट)|दूरी कम|দূরত্ব.{0,10}কম/iu.test(text);
      const more = /\b(?:capacitance|reading|it)\b.{0,15}\b(?:rises?|increases?|higher|greater|larger|goes up)\b|\b(?:more|greater|higher|larger)\s+capacitance\b|धारिता.{0,10}बढ़|ধারকত্ব.{0,10}বাড়/iu.test(text);
      const conflict = /\b(?:lower|farther|further|unchanged|smaller capacitance|capacitance (?:drops?|falls?|decreases?))\b/iu.test(text);
      if (closer && more && !conflict) return question.correct;
    }
  }
  const index = /^[a-d]$/.test(text) ? text.charCodeAt(0)-97 :
    /^[1-4]$/.test(text) ? Number(text)-1 : numberWords.indexOf(text)-1;
  return index >= 0 && index < question.options.length ? index : null;
}

// A failed parse is a request to clarify, never a wrong answer on the record.
export function checkPractice(question, response) {
  if (question.options) {
    return Number.isInteger(response) && response >= 0 && response < question.options.length
      ? response === question.correct : null;
  }
  let value = normalize(response).replace(/^(?:it is|it['’]s|my answer is|the answer is)\s+/u,'');
  if (question.unit === 'pF') value = value.replace(/\s*(?:pf|picofarads?|pico farads?)$/u,'');
  if (question.unit === 'A') value = value.replace(/\s*(?:a|amperes?|amps?)$/u,'');
  if (question.unit === 'm/s²') value = value.replace(/\s*(?:m\/s(?:²|\^?2)|met(?:re|er)s per second squared)$/u,'');
  const result = numberWords.includes(value) ? numberWords.indexOf(value)
    : /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/u.test(value) ? Number(value) : NaN;
  return Number.isFinite(result) ? result === question.correct : null;
}
