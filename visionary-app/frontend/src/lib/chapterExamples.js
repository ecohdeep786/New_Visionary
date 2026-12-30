import { notesTemplate } from './chapterNotes.js';
import { livingExamples } from './livingExamples.js';
import { labContent, labFor, labKeys } from './chapterLabs.js';
import { authoredContent, authoredFor, authoredKeys, authoredSubject, topicLabel } from './authoredExplorations.js';
import { courses } from './lessonCourses.js';

// These small, ungraded activities are authored by Visionary. They aren't
// publisher lessons, AI responses, or server-backed practice attempts.
const topics = [
  ['trolley', 'physics', /^(?:forces?|force and laws of motion|laws of motion|newton['’]s second law(?: of motion)?|बल तथा गति के नियम|বল ও গতির সূত্র)$/iu],
  ['frog', 'biology', /^(?:frog(?:s| anatomy)?|anatomy of (?:a |the )?frog|structural organisation in animals|मेंढक|ব্যাঙ)$/iu],
  ['matter', 'chemistry', /^(?:matter in our surroundings|states of matter|हमारे आस-पास के पदार्थ|পদার্থের অবস্থা)$/iu],
  ['field', 'physics', /^(?:electric charges and fields|superposition of electric fields|electric fields? at the midpoint|वैद्युत आवेश तथा क्षेत्र|তড়িৎ আধান ও ক্ষেত্র)$/iu],
  ['current', 'physics', /^(?:current electricity|ohm['’]s law|विद्युत धारा|তড়িৎ প্রবাহ)$/iu],
  ['plates', 'physics', /^(?:electrostatic potential and capacitance|parallel plate capacitors?|स्थिरवैद्युत विभव तथा धारिता|স্থির তড়িৎ বিভব ও ধারকত্ব)$/iu],
  ['slope', 'mathematics', /^(?:calculus|applications? of derivatives|अवकलज के अनुप्रयोग|कलन|ক্যালকুলাস)$/iu],
  ['chance', 'mathematics', /^(?:probability|प्रायिकता|সম্ভাবনা)$/iu],
];

// A chapter and a more specific topic can point to the same experiment.
// Preserve subject and full-name matching for curriculum and project links.
const topicExperiments = {
  physics: [
    ['current', /^(?:electric current|voltage and current|resistance and ohm['’]s law|ओम का नियम|ওহমের সূত্র)$/iu],
    ['plates', /^(?:capacitors? and capacitance|capacitance|the parallel plate capacitor|धारिता|ধারকত্ব)$/iu],
    ['field', /^(?:electric field|superposition principle|electric field due to a system of charges|विद्युत क्षेत्र|তড়িৎ ক্ষেত্র)$/iu],
    ['tracks', /^(?:motion in a magnetic field|motion of a charged particle in a uniform magnetic field)$/iu],
    ['torque', /^(?:the bar magnet|magnetic dipole in a uniform magnetic field|bar magnet)$/iu],
    ['flux', /^(?:magnetic flux|faraday['’]s laws? of induction|faraday['’]s law of electromagnetic induction)$/iu],
    ['spectrum', /^(?:electromagnetic spectrum|विद्युतचुंबकीय तरंगें|তড়িৎচুম্বকীয় তরঙ্গ)$/iu],
    ['ac', /^(?:ac voltage applied to a resistor|प्रत्यावर्ती धारा|পরিবর্তী প্রবাহ)$/iu],
    ['mirror', /^(?:reflection of light|laws of reflection|plane mirrors?|प्रकाश का परावर्तन|আলোর প্রতিফলন)$/iu],
    ['waves', /^(?:interference of light|interference of waves|constructive and destructive interference)$/iu],
    ['photon', /^(?:photons?|particle nature of light|photon energy)$/iu],
    ['atom', /^(?:bohr['’]s? model of (?:the )?hydrogen atom|bohr model|hydrogen atom|परमाणु|পরমাণু)$/iu],
    ['decay', /^(?:half[- ]life|radioactive decay|radioactivity|रेडियोधर्मिता|তেজস্ক্রিয়তা)$/iu],
    ['gate', /^(?:logic gates?|and gate|digital electronics and logic gates|semiconductor electronics[: ]+materials,? devices and simple circuits)$/iu],
  ],
  mathematics: [
    ['slope', /^(?:tangents? and normals?|derivatives?|geometric interpretation of (?:the )?derivative)$/iu],
    ['chance', /^(?:probability of an event|equally likely outcomes)$/iu],
    ['map', /^(?:functions|relations and functions|संबंध एवं फलन|সম্বন্ধ ও ফাংশন)$/iu],
    ['balance', /^(?:linear equations? in one variable|solving linear equations)$/iu],
    ['vector', /^(?:vectors?|vector algebra|vectors and three(?:\s*[-–]\s*|\s+)dimensional geometry|components of a vector|सदिश बीजगणित|ভেক্টর বীজগণিত)$/iu],
    ['region', /^(?:feasible region|graphical method of solving linear programming problems)$/iu],
    ['arcsin', /^(?:inverse sine function|arcsin|inverse sine)$/iu],
    ['matrix', /^(?:multiplication of a matrix by a scalar|scalar multiplication of matrices|आव्यूह|ম্যাট্রিক্স)$/iu],
    ['area', /^(?:geometric interpretation of determinants|सारणिक|নির্ণায়ক)$/iu],
  ],
};

export function exampleFor(title, subject) {
  const label = topicLabel(title);
  return topics.find(([, course, pattern]) => (course === subject ||
    (['library', 'science'].includes(subject) && ['biology','chemistry'].includes(course))) &&
    pattern.test(label))?.[0] ?? labFor(label, subject) ??
    (Object.hasOwn(topicExperiments,subject) && topicExperiments[subject].find(([,pattern])=>pattern.test(label))?.[0] || authoredFor(label,subject));
}

const english = {
  trolley: {
    name: 'Push a loaded trolley', input: 'Total mass', settings: ['1 kg', '2 kg', '3 kg'],
    note: 'A steady net force of 6 N pushes this trolley from rest. Each run lasts one second. The floor is level and we ignore friction.',
    results: ['6 m/s² · 3 m travelled', '3 m/s² · 1.5 m travelled', '2 m/s² · 1 m travelled'],
    question: 'With the same push, what happens to acceleration when the total mass doubles?',
    choices: ['It doubles', 'It halves', 'It stays the same'], correct: 1,
    hint: 'Divide the same 6 N by each mass. Compare 6 ÷ 1 with 6 ÷ 2.',
    why: 'Acceleration is net force divided by mass. The same force gives twice the mass half the acceleration.',
    project: 'A trolley experiment', brief: 'Compare how far two loads travel in the same time. Both start at rest.',
  },
  field: {
    name: 'Fields at the midpoint', input: 'Right charge', settings: ['+q', '−q'],
    note: 'The arrows show the field from each charge at the centre. A positive charge pushes a positive test charge away. A negative charge pulls it closer.',
    results: ['Equal and opposite fields cancel.', 'Both fields point right and add together.'],
    question: 'When both charges are +q, what is the net field halfway between them?',
    choices: ['To the left', 'Zero', 'To the right'], correct: 1,
    hint: 'Compare the lengths and directions of the two arrows for +q and +q.',
    why: 'At equal distances the fields have the same strength and opposite directions. Their sum is zero.',
    project: 'Electric fields at the midpoint', brief: 'Sketch both charge pairs. Draw the two field arrows at the centre and explain why the net field changes.',
  },
  current: {
    name: 'Current in a circuit', input: 'Voltage', settings: ['3 V', '6 V', '9 V'], initial: 1,
    note: 'The resistor stays at 3 Ω. Divide voltage by resistance to find the current.',
    results: ['3 V ÷ 3 Ω = 1 A', '6 V ÷ 3 Ω = 2 A', '9 V ÷ 3 Ω = 3 A'],
    question: 'With the same resistor, what happens to the current when voltage doubles?',
    choices: ['It halves', 'It stays the same', 'It doubles'], correct: 2,
    hint: 'Compare the readings at 3 V and 6 V.',
    why: 'The resistance stays fixed, so twice the voltage produces twice the current.',
    project: 'Voltage and current', brief: 'Plot the three voltage and current readings. Use the line to predict the current at 12 V.',
  },
  plates: {
    name: 'A parallel-plate capacitor', input: 'Plate separation', settings: ['d', '2d', '3d'],
    note: 'Keep plate area and material fixed. For ideal parallel plates, capacitance varies inversely with the gap.',
    results: ['Capacitance = C', 'Capacitance = C/2', 'Capacitance = C/3'],
    question: 'What happens to capacitance when the gap doubles?',
    choices: ['It halves', 'It stays the same', 'It doubles'], correct: 0,
    hint: 'Compare the readings at d and 2d.',
    why: 'The gap is in the denominator. Doubling it halves the capacitance.',
    project: 'Design a capacitor', brief: 'Draw three plate spacings. Label each capacitance relative to the smallest gap.',
  },
  slope: {
    name: 'The slope of a curve', input: 'Position on y = x²', settings: ['x = −1', 'x = 0', 'x = 1', 'x = 2'], initial: 2,
    note: 'The straight line is tangent to the curve. The derivative of x² is 2x, which gives the slope at each point.',
    results: ['Slope = −2', 'Slope = 0', 'Slope = 2', 'Slope = 4'],
    question: 'Where is the tangent horizontal?',
    choices: ['x = −1', 'x = 0', 'x = 2'], correct: 1,
    hint: 'Look for a line that is level from left to right.',
    why: 'At x = 0, the derivative 2x is zero. The line is horizontal at the bottom of the curve.',
    project: 'Tangents to a parabola', brief: 'Draw the tangent at three points. Explain how the slope changes as x increases.',
  },
  chance: {
    name: 'One roll of a die', input: 'Outcome', settings: ['Even', 'Above 4', 'Only 6'],
    note: 'Each face of a fair die is equally likely. Count the highlighted faces and divide by six.',
    results: ['3 / 6 = 1 / 2', '2 / 6 = 1 / 3', '1 / 6'],
    question: 'What is the probability of rolling more than 4 on a fair six-sided die?',
    choices: ['1 / 6', '1 / 3', '1 / 2'], correct: 1,
    hint: 'Which of 1, 2, 3, 4, 5 and 6 are greater than 4?',
    why: 'Only 5 and 6 qualify. Two of six equally likely outcomes give a probability of one third.',
    project: 'Predict and compare dice rolls', brief: 'Predict how often you will roll above 4. Roll a die 30 times, record the results and compare.',
  },
};

export const exampleModels = [...topics.map(([model]) => model), ...labKeys, ...authoredKeys];

export function exampleSubject(key) {
  return authoredSubject(key) ?? topics.find(([model])=>key===model)?.[1] ?? labContent(key,'en')?.subject;
}

// An optional Visionary example is separate from a publisher's chapter list.
// A subject id can return to this visual, but cannot be attached as a lesson.
export function subjectExample(data,id,lab) {
  if(!id || data?.status!=='ready' || data.node?.id!==id || data.node.kind!=='subject' ||
     data.trail?.length!==1 || data.trail[0].id!==id) return null;
  const title=data.node.title.trim();
  const model=lab==='trolley' && /^(?:physics|भौतिकी|भौतिक विज्ञान|পদার্থবিজ্ঞান|পদার্থ বিজ্ঞান)$/iu.test(title) ? 'trolley' :
    /^(?:biology|जीव विज्ञान|जीवविज्ञान|জীববিজ্ঞান)$/iu.test(title) ? 'frog' :
    /^(?:chemistry|science|रसायन विज्ञान|रसायन|রসায়ন|বিজ্ঞান)$/iu.test(title) ? 'matter' : null;
  return model && {model,nodeId:id,title,kind:'subject',subject:id,locale:data.source.medium,trail:data.trail};
}
let teachingTitles;
export function teachingModel(title,subject) {
  if(!title?.trim()) return undefined;
  // Prefer the actual chapter within the given subject. A saved demonstration
  // may also have its localized activity name instead of the chapter title.
  const chapter=subject && exampleFor(title,subject);
  if(chapter) return chapter;
  if(!teachingTitles) {
    teachingTitles=new Map();
    for(const key of exampleModels) for(const lang of ['en','hi','bn'])
      teachingTitles.set(exampleContent(key,lang).name.toLowerCase(),key);
  }
  const display=teachingTitles.get(title.trim().toLowerCase());
  if(display && (!subject || exampleSubject(display)===subject)) return display;
  if(subject) return undefined;
  for(const course of Object.keys(courses)) {
    const match=exampleFor(title,course);
    if(match) return match;
  }
  return undefined;
}

export function exampleInstructions(content, index) {
  const reading = content.input + ' · ' + content.settings[index] + ' → ' + content.results[index];
  return [content.name, reading, content.brief, content.question].join('\n\n');
}

export const exampleSettings = (key, value) => {
  const example = exampleContent(key, 'en');
  if (!example) return 0;
  return Number.isInteger(value) && value >= 0 && value < example.settings.length ? value : example.initial ?? 0;
};

export function exampleContent(key, locale) {
  if (Object.hasOwn(livingExamples, key)) return livingExamples[key][locale] ?? livingExamples[key].en;
  if (!Object.hasOwn(english, key)) return labContent(key, locale) ?? authoredContent(key,locale);
  const example = english[key];
  return { ...example, ...translations[locale]?.[key] };
}

const translations = {
  hi: {
    trolley: {
      name:'ट्रॉली पर बल', input:'कुल द्रव्यमान', note:'समतल सतह पर स्थिर ट्रॉली पर 6 N का परिणामी बल एक सेकंड के लिए लगता है। घर्षण को अनदेखा करें।',
      results:['6 m/s² · दूरी 3 m','3 m/s² · दूरी 1.5 m','2 m/s² · दूरी 1 m'],
      question:'समान बल पर द्रव्यमान दुगुना करने से त्वरण कैसे बदलेगा?', choices:['दुगुना','आधा','समान'],
      hint:'6 को पहले 1 फिर 2 से भाग दें।', why:'त्वरण बल और द्रव्यमान का अनुपात है। द्रव्यमान दुगुना होने पर त्वरण आधा होगा।',
      project:'ट्रॉली का प्रयोग', brief:'एक ही समय में तय दूरी की तुलना करें।',
    },
    field: {
      name: 'मध्य बिंदु पर विद्युत क्षेत्र', input: 'दायाँ आवेश',
      note: 'तीर मध्य बिंदु पर दोनों आवेशों के क्षेत्र दिखाते हैं। धन आवेश धन परीक्षण आवेश को दूर धकेलता है। ऋण आवेश उसे खींचता है।',
      results: ['बराबर और विपरीत क्षेत्र एक दूसरे को निरस्त करते हैं।', 'दोनों क्षेत्र दाईं ओर हैं और जुड़ जाते हैं।'],
      question: 'जब दोनों आवेश +q हैं, तो बीच में कुल विद्युत क्षेत्र क्या होगा?',
      choices: ['बाईं ओर', 'शून्य', 'दाईं ओर'], hint: 'दोनों आवेश +q रखकर तीरों की लंबाई और दिशा देखें।',
      why: 'समान दूरी पर दोनों क्षेत्र बराबर और विपरीत हैं। उनका योग शून्य है।',
      project: 'मध्य बिंदु पर विद्युत क्षेत्र', brief: 'दोनों आवेश युग्मों के चित्र बनाएँ। बीच में तीर बनाकर समझाएँ कि कुल क्षेत्र कैसे बदलता है।',
    },
    current: {
      name: 'परिपथ में धारा', input: 'वोल्टता', note: 'प्रतिरोध 3 Ω है। धारा निकालने के लिए वोल्टता को प्रतिरोध से भाग दें।',
      question: 'प्रतिरोध स्थिर है। वोल्टता दोगुनी होने पर धारा कैसे बदलती है?',
      choices: ['आधी', 'वही', 'दोगुनी'], hint: '3 V और 6 V पर धारा की तुलना करें।',
      why: 'प्रतिरोध स्थिर होने से वोल्टता दोगुनी करने पर धारा दोगुनी होती है।',
      project: 'वोल्टता और धारा', brief: 'तीनों मानों का ग्राफ बनाएँ। रेखा से 12 V पर धारा का अनुमान लगाएँ।',
    },
    plates: {
      name: 'समांतर प्लेट संधारित्र', input: 'प्लेटों की दूरी',
      note: 'क्षेत्रफल और माध्यम स्थिर रखें। आदर्श समांतर प्लेटों की धारिता उनके बीच की दूरी के व्युत्क्रमानुपाती है।',
      results: ['धारिता = C', 'धारिता = C/2', 'धारिता = C/3'],
      question: 'प्लेटों की दूरी दोगुनी करने पर धारिता कैसे बदलती है?', choices: ['आधी', 'वही', 'दोगुनी'],
      hint: 'd और 2d पर धारिता की तुलना करें।', why: 'सूत्र में दूरी हर में है। दूरी दोगुनी होने पर धारिता आधी होती है।',
      project: 'संधारित्र बनाएँ', brief: 'प्लेटों की तीन दूरियों के चित्र बनाएँ। सबसे कम दूरी की तुलना में हर धारिता लिखें।',
    },
    slope: {
      name: 'वक्र की ढाल', input: 'y = x² पर बिंदु', note: 'सीधी रेखा वक्र की स्पर्शरेखा है। x² का अवकलज 2x है। इससे हर बिंदु पर ढाल मिलती है।',
      results: ['ढाल = −2','ढाल = 0','ढाल = 2','ढाल = 4'], question: 'स्पर्शरेखा कहाँ क्षैतिज है?',
      hint: 'वह रेखा खोजें जो बाएँ से दाएँ समतल हो।', why: 'x = 0 पर अवकलज 2x शून्य है। इस बिंदु पर स्पर्शरेखा क्षैतिज है।',
      project: 'परवलय की स्पर्शरेखाएँ', brief: 'तीन बिंदुओं पर स्पर्शरेखाएँ बनाएँ। समझाएँ कि x बढ़ने पर ढाल कैसे बदलती है।',
    },
    chance: {
      name: 'पासे का एक फेंक', input: 'परिणाम', settings: ['सम','4 से अधिक','केवल 6'],
      note: 'निष्पक्ष पासे के हर फलक की संभावना समान है। चिह्नित फलक गिनें और छह से भाग दें।',
      question: 'निष्पक्ष छह फलक वाले पासे पर 4 से अधिक आने की प्रायिकता क्या है?',
      hint: '1, 2, 3, 4, 5 और 6 में कौन 4 से बड़े हैं?', why: 'केवल 5 और 6। छह समान संभावित परिणामों में से दो की प्रायिकता एक तिहाई है।',
      project: 'पासे के परिणाम', brief: 'अनुमान लगाएँ कि 4 से अधिक कितनी बार आएगा। पासा 30 बार फेंकें और परिणामों की तुलना करें।',
    },
  },
  bn: {
    trolley: {
      name:'ট্রলিতে বল', input:'মোট ভর', note:'সমতলে স্থির ট্রলিতে এক সেকেন্ড ধরে 6 N লব্ধি বল প্রয়োগ করা হয়। ঘর্ষণ উপেক্ষা করো।',
      results:['6 m/s² · দূরত্ব 3 m','3 m/s² · দূরত্ব 1.5 m','2 m/s² · দূরত্ব 1 m'],
      question:'একই বলে ভর দ্বিগুণ হলে ত্বরণ কীভাবে বদলাবে?', choices:['দ্বিগুণ','অর্ধেক','একই'],
      hint:'6 কে প্রথমে 1 দিয়ে তারপরে 2 দিয়ে ভাগ করো।', why:'ত্বরণ হল লব্ধি বল ও ভরের অনুপাত। ভর দ্বিগুণ হলে ত্বরণ অর্ধেক হয়।',
      project:'ট্রলির পরীক্ষা', brief:'সমান সময়ে অতিক্রান্ত দূরত্বের তুলনা করো।',
    },
    field: {
      name: 'মধ্যবিন্দুতে তড়িৎ ক্ষেত্র', input: 'ডানদিকের আধান',
      note: 'তীরগুলি মধ্যবিন্দুতে প্রতিটি আধানের ক্ষেত্র দেখায়। ধনাত্মক আধান ধনাত্মক পরীক্ষামূলক আধানকে দূরে ঠেলে দেয়। ঋণাত্মক আধান কাছে টানে।',
      results: ['সমান ও বিপরীত ক্ষেত্র পরস্পরকে বাতিল করে।', 'দুটি ক্ষেত্রই ডানদিকে এবং পরস্পরের সঙ্গে যোগ হয়।'],
      question: 'দুটি আধানই +q হলে মধ্যবিন্দুতে লব্ধি ক্ষেত্র কত?', choices: ['বামদিকে','শূন্য','ডানদিকে'],
      hint: 'দুটি আধানই +q রেখে তীরের দৈর্ঘ্য ও দিক তুলনা করুন।', why: 'সমদূরত্বে ক্ষেত্র দুটি সমান ও বিপরীত। এদের যোগফল শূন্য।',
      project: 'মধ্যবিন্দুতে তড়িৎ ক্ষেত্র', brief: 'দুই জোড়া আধান আঁকুন। মাঝখানে তীর এঁকে বোঝান কেন লব্ধি ক্ষেত্র বদলায়।',
    },
    current: {
      name: 'বর্তনীতে তড়িৎ প্রবাহ', input: 'বিভব পার্থক্য', note: 'রোধ 3 Ω। প্রবাহ পেতে বিভব পার্থক্যকে রোধ দিয়ে ভাগ করুন।',
      question: 'একই রোধে বিভব পার্থক্য দ্বিগুণ করলে প্রবাহ কীভাবে বদলায়?',
      choices: ['অর্ধেক','একই থাকে','দ্বিগুণ'], hint: '3 V ও 6 V-এ প্রবাহের তুলনা করুন।',
      why: 'রোধ স্থির থাকলে বিভব পার্থক্য দ্বিগুণ করলে প্রবাহ দ্বিগুণ হয়।',
      project: 'বিভব পার্থক্য ও প্রবাহ', brief: 'তিনটি মান দিয়ে লেখচিত্র আঁকুন। তা থেকে 12 V-এ প্রবাহ অনুমান করুন।',
    },
    plates: {
      name: 'সমান্তরাল পাত ধারক', input: 'পাত দুটির দূরত্ব',
      note: 'ক্ষেত্রফল ও মাধ্যম স্থির রাখুন। আদর্শ সমান্তরাল পাতের ধারকত্ব দূরত্বের ব্যস্তানুপাতিক।',
      results: ['ধারকত্ব = C','ধারকত্ব = C/2','ধারকত্ব = C/3'],question: 'দূরত্ব দ্বিগুণ হলে ধারকত্ব কীভাবে বদলায়?',
      choices: ['অর্ধেক','একই থাকে','দ্বিগুণ'], hint: 'd ও 2d দূরত্বে ধারকত্ব তুলনা করুন।',
      why: 'সূত্রে দূরত্ব হরে আছে। দূরত্ব দ্বিগুণ হলে ধারকত্ব অর্ধেক হয়।',
      project: 'একটি ধারক আঁকুন', brief: 'তিনটি আলাদা দূরত্বে পাত আঁকুন। ক্ষুদ্রতম দূরত্বের তুলনায় প্রতিটির ধারকত্ব লিখুন।',
    },
    slope: {
      name: 'বক্ররেখার ঢাল', input: 'y = x²-এ বিন্দু', note: 'সরলরেখাটি বক্ররেখার স্পর্শক। x²-এর অন্তরকলজ 2x থেকে প্রতি বিন্দুর ঢাল পাওয়া যায়।',
      results: ['ঢাল = −2','ঢাল = 0','ঢাল = 2','ঢাল = 4'],question: 'কোথায় স্পর্শক অনুভূমিক?',
      hint: 'বাম থেকে ডানে সমতল রেখাটি খুঁজুন।', why: 'x = 0 হলে অন্তরকলজ 2x শূন্য। এখানে স্পর্শক অনুভূমিক।',
      project: 'পরাবৃত্তের স্পর্শক', brief: 'তিনটি বিন্দুতে স্পর্শক আঁকুন। x বাড়লে ঢাল কীভাবে বদলায় ব্যাখ্যা করুন।',
    },
    chance: {
      name: 'একবার ছক্কা ফেলা', input: 'ফল', settings: ['জোড়','৪-এর বেশি','শুধু ৬'],
      note: 'একটি নিরপেক্ষ ছক্কার সব ফল সমান সম্ভাব্য। চিহ্নিত দিকগুলি গুনে ছয় দিয়ে ভাগ করুন।',
      question: 'একটি নিরপেক্ষ ছয়মুখী ছক্কায় ৪-এর বেশি পাওয়ার সম্ভাবনা কত?', hint: '১, ২, ৩, ৪, ৫ ও ৬-এর মধ্যে কোনগুলি ৪-এর বেশি?',
      why: 'শুধু ৫ ও ৬। ছয়টি সমান সম্ভাব্য ফলের মধ্যে দুটির সম্ভাবনা এক তৃতীয়াংশ।',
      project: 'ছক্কার ফলের তুলনা', brief: 'কতবার ৪-এর বেশি আসবে অনুমান করুন। ৩০ বার ছক্কা ফেলে ফল তুলনা করুন।',
    },
  },
};

// A project idea is a temporary suggestion for a newly created, empty canvas.
// Never infer a learning origin or insert content into an existing version.
export function suggestedProjectBrief(seed, record, draft, locale) {
  if (!seed?.id || seed.id !== record?.project?.projectId || record.head || record.project.learningOrigin ||
      draft?.body !== '' || draft.status !== 'draft') return null;
  const language = seed.language ?? locale;
  return (exampleContent(seed.model, language) ?? notesTemplate(seed.model, language))?.brief ?? null;
}

const labels = {
  'All subjects': ['सभी विषय','সব বিষয়'],
  'Filter by subject': ['विषय चुनें','বিষয় বাছো'],
  'Start notes': ['नोट्स बनाएँ', 'নোট লিখুন'],
  'See all': ['सभी देखें', 'সব দেখুন'],
  'Close': ['बंद करें', 'বন্ধ করুন'],
  'How it works': ['यह कैसे काम करता है', 'যেভাবে কাজ করে'],
  'Show answer': ['उत्तर देखें', 'উত্তর দেখুন'],
  'Check understanding': ['समझ जाँचें', 'বোঝাপড়া যাচাই করুন'],
  'Compare values': ['मानों की तुलना करें', 'মান তুলনা করুন'],
  'Teaching examples': ['पढ़ाने के उदाहरण', 'পাঠের উদাহরণ'],
  'Project ideas': ['प्रोजेक्ट के सुझाव', 'প্রকল্পের ধারণা'],
  'Find an example': ['उदाहरण खोजें', 'উদাহরণ খুঁজুন'],
  'No matching examples': ['कोई उदाहरण नहीं मिला', 'কোনও উদাহরণ মেলেনি'],
  'Example language': ['उदाहरण की भाषा', 'উদাহরণের ভাষা'],
  'Add to instructions': ['निर्देशों में जोड़ें', 'নির্দেশে যোগ করুন'],
  'Preview example': ['उदाहरण देखें', 'উদাহরণ দেখুন'],
  'Use this title': ['यह शीर्षक लें', 'এই শিরোনাম নিন'],
  'Open private Ask': ['निजी सवाल पूछें', 'ব্যক্তিগত প্রশ্ন করুন'],
  'Add to question': ['सवाल में जोड़ें', 'প্রশ্নে যোগ করুন'],
  'How does this work?': ['यह कैसे काम करता है?', 'এটি কীভাবে কাজ করে?'],
  'Add an example': ['उदाहरण जोड़ें', 'উদাহরণ যোগ করুন'],
  'Project idea': ['प्रोजेक्ट का सुझाव', 'প্রকল্পের ধারণা'],
  'Add to document': ['दस्तावेज़ में जोड़ें', 'নথিতে যোগ করুন'],
  'Checking the chapter…': ['अध्याय की जाँच हो रही है…', 'অধ্যায় যাচাই করা হচ্ছে…'],
  'This example is unavailable.': ['यह उदाहरण उपलब्ध नहीं है।', 'এই উদাহরণটি পাওয়া যাচ্ছে না।'],
  'Explore': ['देखें और सीखें', 'দেখে শিখুন'],
  'Explore an example': ['एक उदाहरण देखें', 'একটি উদাহরণ দেখুন'],
  'Visionary example': ['Visionary का उदाहरण', 'Visionary-র উদাহরণ'],
  'Check your understanding': ['अपनी समझ जाँचें', 'নিজের বোঝাপড়া যাচাই করুন'],
  'Try a question': ['एक प्रश्न हल करें', 'একটি প্রশ্নের চেষ্টা করুন'],
  'Try again': ['फिर कोशिश करें', 'আবার চেষ্টা করুন'],
  'Hint': ['संकेत', 'ইঙ্গিত'],
  'Review in 3D': ['3D में फिर देखें', '3D-তে আবার দেখুন'],
  'Practice queue': ['अभ्यास सूची', 'অনুশীলনের তালিকা'],
  'Save this self-check on this device': ['इस डिवाइस पर आत्म-जाँच सहेजें', 'এই ডিভাইসে স্ব-যাচাই সংরক্ষণ করুন'],
  'Ungraded · Nothing is saved': ['बिना अंक · कुछ भी सहेजा नहीं जाएगा', 'নম্বর দেওয়া হবে না · কিছুই সংরক্ষিত হবে না'],
  'Explain it in your own words': ['अपने शब्दों में समझाएँ', 'নিজের ভাষায় ব্যাখ্যা করুন'],
  'Check answer': ['उत्तर जाँचें', 'উত্তর যাচাই করুন'],
  'Go back to the example': ['उदाहरण पर लौटें', 'উদাহরণে ফিরুন'],
  'That’s right': ['सही उत्तर', 'সঠিক উত্তর'],
  'Ungraded self-check · saved when you check your answer': ['बिना अंक आत्म-जाँच · उत्तर जाँचने पर सहेजा जाएगा', 'নম্বরহীন স্ব-যাচাই · উত্তর যাচাই করলে সংরক্ষিত হবে'],
  'Self-check saved on this device.': ['आत्म-जाँच इस डिवाइस पर सहेजी गई।', 'স্ব-যাচাই এই ডিভাইসে সংরক্ষিত হয়েছে।'],
  'Couldn’t save this check on this device.': ['यह जाँच इस डिवाइस पर सहेजी नहीं जा सकी।', 'এই যাচাই এই ডিভাইসে সংরক্ষণ করা যায়নি।'],
  'Practice again': ['फिर अभ्यास करें', 'আবার অনুশীলন করুন'],
  'Add revision task': ['दोहराने का काम जोड़ें', 'পুনরালোচনার কাজ যোগ করুন'],
  'Save a note': ['नोट सहेजें', 'নোট সংরক্ষণ করুন'],
  'Start a project': ['प्रोजेक्ट शुरू करें', 'প্রকল্প শুরু করুন'],
  'Back to example': ['उदाहरण पर लौटें', 'উদাহরণে ফিরুন'],
  'Ask': ['पूछें', 'জিজ্ঞাসা'],
  'Draft a question': ['प्रश्न का मसौदा लिखें', 'প্রশ্নের খসড়া লিখুন'],
  'Your last chapter': ['आपका पिछला अध्याय', 'আপনার শেষ অধ্যায়'],
  'Back to chapter': ['अध्याय पर लौटें', 'অধ্যায়ে ফিরুন'],
};
export const exampleCopy = locale => label => labels[label]?.[locale === 'hi' ? 0 : locale === 'bn' ? 1 : -1] ?? label;
