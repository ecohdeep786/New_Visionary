import { lessonApplication } from './lessonApplications.js';
import { teachingCommand } from './lessonIntelligence.js';

// Every check has an explicit target. Inspecting a model or replaying a
// narration is intentionally independent of evidence of understanding.
const plates = [
  ['Charge storage', 'Inside a camera flash, a capacitor stores energy between two conductors. The red and blue signs show opposite charges. The arrows show the direction of the electric field, not moving charges.',
    'Which way does the field point between the plates?', ['From − to +', 'From + to −', 'Along the plates'], 1,
    'Imagine a tiny positive charge. The positive plate repels it and the negative plate attracts it. Which way would it move?',
    /(?:positive|\+|red).*(?:negative|−|-|blue)/i],
  ['Capacitance', 'At the starting gap d, call the capacitance C. Capacitance tells us how much charge one plate holds per volt. The plate area and insulating material stay the same.',
    'To test only the effect of spacing, what should stay fixed?', ['The gap', 'The field strength', 'Area and material'], 2,
    'Like comparing two sandwiches made with the same slices of bread, move the slices apart without changing their size or what fills the gap. Only the geometry is comparable here.',
    /(?=.*(?:area|size))(?=.*(?:material|dielectric|insulator|medium|insulation))/i],
  ['Inverse relationship', 'Now the gap is twice as wide. For wide, closely spaced plates, C = εA/d. Distance is below the fraction bar. Doubling it divides the capacitance by two.',
    'Why does the capacitance fall at 2d? Explain the relationship in your own words.', [], 0,
    'Think of dividing 12 by 2 and then by 4. The top number stays fixed. What happens to the result when you double the number on the bottom?',
    /(?:invers(?:e|ely)|denominator|divid\w* by (?:the )?(?:gap|distance|separation)|(?:gap|distance|spacing|separation|plates?).*(?:larger|increas|wid|apart|doubl|greater|further|farther).*(?:fall|smaller|decreas|lower|hal[fv]|less|reduc)|(?:doubl|larger|increas|wid|more|greater|bigger).*(?:gap|distance|spacing|separation|plates?).*(?:fall|smaller|decreas|lower|hal[fv]|less|reduc)|(?:hal[fv]|decreas|fall|less|lower).*(?:doubl|wid|increas|apart|greater|larger)|(?:double|twice|2d).*(?:c\/2|half)|(?:c\s*=\s*)?(?:ε|epsilon)\s*a\s*\/\s*d)/i],
  ['Scaling distance', 'At three times the gap, the same rule gives one third of the starting capacitance. A capacitor that started at 12 pF would now have 4 pF.',
    'A different capacitor starts at 18 pF. What is its capacitance at 3d?', ['54 pF', '6 pF', '9 pF'], 1,
    'Keep the numerator fixed. Divide 18 into three equal parts.', /^(?:it (?:is|would be) |the capacitance is )?(?:6|six)\s*(?:pf|picofarads?)?[.! ]*$/i],
  ['A pressure sensor', 'In a capacitive button, pressing can move two plates closer. The electronics detect the change in capacitance. This model ignores edge effects and changes in the material.',
    'The gap shrinks from 3d to d. How does the capacitance change?', ['It triples', 'It halves', 'It stays the same'], 0,
    'Start at C/3. At the smaller gap you are back at C. How many thirds make a whole?',
    /(?:triples?|three times|3 times|threefold|factor of (?:3|three)|3x)/i],
];
const trolley = [
  ['Net force', 'Think of pushing a shopping trolley. The green arrow shows a constant 6 N push. Each trial starts at rest on a level floor. We ignore resistance.',
    'Which way does the trolley accelerate?', ['Against the push', 'Along the push', 'Downwards'], 1,
    'Follow the arrow. The floor balances the weight, leaving only the horizontal force.', /(?:right|forward|same direction|with the (?:push|force))/i],
  ['Acceleration', 'With a total mass of 1 kg, Newton’s second law gives 6 ÷ 1 = 6 m/s². Press Play to see the trolley cover 3 m in its first second.',
    'What happens if you add a load but keep the push the same?', ['Less acceleration','More acceleration','No change'], 0,
    'Compare an empty shopping trolley with one full of groceries. Which picks up speed more easily?', /(?:slow|less|smaller|decreas|reduc|lower)/i],
  ['Mass and acceleration', 'The loaded trolley has twice the mass. Under the same push it gains only 3 m/s of speed each second.',
    'Why does it accelerate less with the second load?', [], 0,
    'Use a = F/m. Keep F fixed and double the number you divide by. What happens to a?',
    /(?:invers|denominator|f\s*\/\s*m|(?:mass|load|heav|inertia).*(?:greater|increase|doubl|larger|more|higher)|(?:more|larger|doubl|greater|increas|higher).*(?:mass|load|inertia)|heavier.*(?:push|force|slow|accelerat))/i],
  ['Predicting motion', 'At 3 kg the same 6 N produces 2 m/s². It travels just 1 m in one second. The arrow stays the same length because the force is unchanged.',
    'What acceleration would 6 N give a 6 kg trolley?', ['6 m/s²','1 m/s²','0 m/s²'], 1,
    'Divide 6 N by 6 kg.', /^(?:1|one)(?:\s*m\/s| metre| meter|$)/i],
  ['Applying the rule', 'Now imagine loading a delivery cart. To keep the same acceleration as you add mass, you need more net force.',
    'The total mass doubles. What push keeps the acceleration the same?', ['Half the force','The same force','Twice the force'], 2,
    'Keep the ratio F/m unchanged by multiplying both numbers by the same factor.', /(?:twice|double|12 n)/i],
];

export function lessonCheckpoints(model, content, frames, locale) {
  const english = model === 'plates' ? plates : model === 'trolley' ? trolley : null;
  const plan = locale === 'en' && english;
  const application = lessonApplication(model, locale);
  return frames.map((frame, i) => {
    const source = plan?.[i];
    if (source) {
      const [concept, explain, question, choices, correct, hint, accepts] = source;
      return {concept, explain, question, choices, correct, hint, accepts, setting:frame.setting};
    }
    if (model === 'plates' && i === 2) {
      return {concept:locale==='hi'?'व्युत्क्रम संबंध':'ব্যস্তানুপাত', explain:frame.text, setting:frame.setting,
        question:locale==='hi'?'प्लेटों के बीच दूरी बढ़ाने से धारिता कम क्यों होती है?':'পাত দুটির দূরত্ব বাড়লে ধারকত্ব কেন কমে?',
        choices:[],correct:0,hint:content.why,accepts:plates[2][6], reasoning:'inverse'};
    }
    const last = i === frames.length - 1;
    const target = last && application ? application : content;
    if (last || i === 0) return {concept:last ? application?.title || frame.name : content.name,
      explain:last ? content.why : frame.text, setting:frame.setting, question:target.question, choices:target.choices,
      correct:target.correct, hint:target.hint, why:target.why};
    const index = (frame.setting + 1) % content.results.length;
    const label = content.settings[index];
    const question = locale === 'hi' ? label+' पर क्या होगा?' : locale === 'bn' ? label+' হলে কী হবে?' : 'What would you expect at '+label+'?';
    const choices = [...new Set(content.results)];
    if (choices.length < 2) return {concept:frame.name, explain:frame.text, setting:frame.setting,
      question:content.question, choices:content.choices, correct:content.correct, hint:content.hint, why:content.why};
    return {concept:content.input+' · '+frame.name, explain:frame.text, setting:frame.setting, question,
      choices, correct:choices.indexOf(content.results[index]), hint:content.hint, why:frames[index+1].text};
  });
}

const normalize = text => text.normalize('NFKC').toLowerCase().replace(/[.,!?।]+$/u,'').replace(/\s+/g,' ').trim();
const uncertain = /^(?:yes|yeah|yep|ok(?:ay)?|no|sure|i see|yes i understand|got it|i understand|हाँ|हां|जी|ঠিক|হ্যাঁ)$/iu;
export function assessExplanation(check, response) {
  const text = normalize(response);
  if (!text || uncertain.test(text)) return 'incomplete';
  if (check.choices.some(option => normalize(option) === text)) return normalize(check.choices[check.correct]) === text ? 'correct' : 'retry';
  if (/(?:\b(?:not|isn't|doesn't|don't|never|wrong|or)\b|नहीं|নয়)/i.test(text)) return 'retry';
  if (/^(?:option |choice |answer )?[a-d]$/i.test(text) && check.choices.length) {
    return text.charCodeAt(text.length-1)-97 === check.correct ? 'correct' : 'retry';
  }
  const inverse = check.concept === 'Inverse relationship' || check.reasoning === 'inverse';
  if (inverse && /(?:directly|capacitance (?:doubles|rises|increases)|numerator|more capacitance|stays the same|increases capacitance|दूरी.*बढ़.*धारिता.*बढ़|দূরত্ব.*বাড়.*ধারকত্ব.*বাড়)/.test(text)) return 'retry';
  if (check.accepts?.test(text)) return 'correct';
  if (inverse &&
    /(?:व्युत्क्रम|हर में|दूरी.*बढ़.*(?:घट|कम|आध)|ব্যস্তানুপাত|হরে|দূরত্ব.*বাড়.*কম)/u.test(text)) return 'correct';
  return 'retry';
}

export function lessonIntent(text, setting, count) {
  const q = normalize(text);
  const command = teachingCommand(q);
  if (command === 'pause' || command === 'stop') return {kind:'pause'};
  if (command === 'resume' || /^(?:back to (?:the )?lesson|आगे बढ़ो|চালিয়ে যাও)$/.test(q)) return {kind:'resume'};
  if (/^(?:next(?: step)?|go ahead|move on|let’s continue)$/.test(q)) return {kind:'next'};
  if (/^(?:(?:can you |please )?(?:show|say|play|do|run|explain) (?:me )?(?:it|that|this) again|replay|repeat(?: that)?|फिर दिखाओ|আবার দেখাও)/.test(q)) return {kind:'replay'};
  const up = /\b(?:increase|raise|widen|add|higher|larger|more|double|further apart)\b|बढ़ा|বাড়া/.test(q);
  const down = /\b(?:decrease|reduce|lower|remove|less|closer|smaller|narrow)\b|घटा|কমা/.test(q);
  const question = /[?？]$/.test(text.trim()) || /^(?:what|why|can|how|where|which|when|would|could|is |does |if |show|explain|tell|help|i don|i'm|i’m|i am (?:lost|confused|unsure)|still|don't|not sure|another|simpler|क्यों|क्या|समझ|मुझे समझ|কেন|কী|বুঝ|আমি বুঝ)/.test(q);
  if (up !== down && (question || /^(?:please )?(?:increase|decrease|add|raise|widen|reduce|remove|double|lower)/.test(q))) {
    return {kind:'change', setting:Math.max(0, Math.min(count-1, setting+(up ? 1 : -1)))};
  }
  return {kind:question || command ? 'doubt' : 'answer'};
}
