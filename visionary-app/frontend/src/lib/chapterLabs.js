// Local, ungraded explorations. Settings are ordered to match the SVGs in LabDiagram.
// Locale arrays contain the English, Hindi and Bengali readings in that order.
const labs = {
  tracks: {
    subject: 'physics', title: "Moving Charges and Magnetism",
    name: ["A charged particle’s path","आवेशित कण का पथ","আধানযুক্ত কণার পথ"],
    input: ["Speed","चाल","দ্রুতি"],
    settings: ["v","2v","3v"], initial: 1,
    results: ["r","2r","3r"],
    note: [
      "A charge moves across a uniform magnetic field at right angles. Double its speed and the circle gets twice as wide.",
      "कण एकसमान चुंबकीय क्षेत्र के लंबवत चलता है। चाल दोगुनी करने पर वृत्त की त्रिज्या भी दोगुनी होती है।",
      "কণা সুষম চৌম্বকক্ষেত্রের লম্বভাবে চলে। দ্রুতি দ্বিগুণ হলে বৃত্তের ব্যাসার্ধও দ্বিগুণ হয়।",
    ],
    question: "4v → ?", choices: ["2r","4r","8r"], correct: 1,
    hint: "r = mv / (|q|B)", why: "m(4v) / (|q|B) = 4r", brief: "Trace the three circles. Predict the radius at half the original speed.",
  },
  torque: {
    subject: 'physics', title: "Magnetism and Matter",
    name: ["Turning a magnet","चुंबक का घुमाव","চুম্বকের ঘূর্ণন"],
    input: ["Angle to the field","क्षेत्र से कोण","ক্ষেত্রের সঙ্গে কোণ"],
    settings: ["0°","30°","90°"], initial: 1,
    results: ["τ = 0","τ = ½μB","τ = μB"],
    note: [
      "The blue arrow shows the field. A magnet feels the strongest turning effect when it lies across the field.",
      "नीला तीर क्षेत्र दिखाता है। क्षेत्र से 90° पर चुंबक पर सबसे अधिक बल आघूर्ण लगता है।",
      "নীল তির ক্ষেত্রের দিক দেখায়। ক্ষেত্রের সঙ্গে ৯০° কোণে চুম্বকের উপর টর্ক সবচেয়ে বেশি।",
    ],
    question: "θ = 180° → τ = ?", choices: ["0","½μB","μB"], correct: 0,
    hint: "τ = μB sin θ", why: "sin 180° = 0 → τ = 0", brief: "Draw the magnet at three angles. Mark the angle with the greatest torque.",
  },
  flux: {
    subject: 'physics', title: "Electromagnetic Induction",
    name: ["How fast does flux change?","फ्लक्स कितनी तेज़ी से बदलता है?","ফ্লাক্স কত দ্রুত বদলায়?"],
    input: ["Time","समय","সময়"],
    settings: ["1 s","2 s","3 s"], initial: 1,
    results: ["6 V","3 V","2 V"],
    note: [
      "Flux through one loop increases by 6 Wb. A steeper line means a larger induced voltage.",
      "एक फेरे में फ्लक्स 6 Wb बढ़ता है। अधिक ढाल का अर्थ है अधिक प्रेरित वोल्टता।",
      "একটি পাকের মধ্যে ফ্লাক্স 6 Wb বাড়ে। রেখার ঢাল বেশি হলে আবিষ্ট ভোল্টেজও বেশি হয়।",
    ],
    question: "Δt = 6 s → |ε| = ?", choices: ["0 V","1 V","6 V"], correct: 1,
    hint: "|ε| = |ΔΦ| / Δt", why: "6 Wb ÷ 6 s = 1 V", brief: "Graph the same flux change over three different times. Label the induced voltage for each.",
  },
  ac: {
    subject: 'physics', title: "Alternating Current",
    name: ["One cycle of voltage","वोल्टता का एक चक्र","ভোল্টেজের একটি চক্র"],
    input: ["Phase","कला","দশা"],
    settings: ["0°","90°","180°","270°"], initial: 1,
    results: ["0 V","+4 V","0 V","−4 V"],
    note: [
      "The peak voltage is 4 V. Below the centre line the polarity is reversed.",
      "शिखर वोल्टता 4 V है। मध्य रेखा के नीचे ध्रुवता उलट जाती है।",
      "শীর্ষ ভোল্টেজ 4 V। মাঝের রেখার নীচে মেরুতা উল্টে যায়।",
    ],
    question: "θ = 360° → V = ?", choices: ["−4 V","0 V","+4 V"], correct: 1,
    hint: "V = 4 sin θ", why: "4 sin 360° = 0", brief: "Draw two full cycles. Mark each peak and each change of polarity.",
  },
  spectrum: {
    subject: 'physics', title: "Electromagnetic Waves",
    name: ["Wavelength and frequency","तरंगदैर्घ्य और आवृत्ति","তরঙ্গদৈর্ঘ্য ও কম্পাঙ্ক"],
    input: ["Wavelength","तरंगदैर्घ्य","তরঙ্গদৈর্ঘ্য"],
    settings: ["1 m","2 m","3 m"], initial: 1,
    results: ["≈ 300 MHz","≈ 150 MHz","≈ 100 MHz"],
    note: [
      "All three waves travel at the speed of light in a vacuum. Longer waves pass a point less often.",
      "निर्वात में तीनों तरंगों की चाल समान है। बड़ा तरंगदैर्घ्य होने पर आवृत्ति घटती है।",
      "শূন্যে তিনটি তরঙ্গের বেগ সমান। তরঙ্গদৈর্ঘ্য বাড়লে কম্পাঙ্ক কমে।",
    ],
    question: "λ = 6 m → f ≈ ?", choices: ["50 MHz","100 MHz","600 MHz"], correct: 0,
    hint: "c = fλ", why: "3 × 10⁸ ÷ 6 = 5 × 10⁷ Hz", brief: "Sketch the waves across six metres. Explain how many wavelengths fit in each case.",
  },
  mirror: {
    subject: 'physics', title: "Ray Optics and Optical Instruments",
    name: ["A ray in a mirror","दर्पण में किरण","আয়নায় আলোকরশ্মি"],
    input: ["Angle of incidence","आपतन कोण","আপতন কোণ"],
    settings: ["15°","30°","60°"], initial: 1,
    results: ["θᵣ = 15°","θᵣ = 30°","θᵣ = 60°"],
    note: [
      "Measure both angles from the dashed normal to the mirror. The reflected ray makes the same angle as the incoming ray.",
      "दोनों कोण दर्पण के अभिलंब से मापें। परावर्तन कोण आपतन कोण के बराबर है।",
      "আয়নার অভিলম্ব থেকে দুটি কোণ মাপো। প্রতিফলন কোণ আপতন কোণের সমান।",
    ],
    question: "θᵢ = 40° → θᵣ = ?", choices: ["20°","50°","40°"], correct: 2,
    hint: "θᵣ = θᵢ", why: "θᵣ = θᵢ = 40°", brief: "Sketch a mirror and its normal. Mark the two angles and predict how the ray moves if the angle doubles.",
  },
  waves: {
    subject: 'physics', title: "Wave Optics",
    name: ["Adding two waves","दो तरंगों का योग","দুই তরঙ্গের যোগ"],
    input: ["Path difference","पथांतर","পথ পার্থক্য"],
    settings: ["0","λ / 2","λ"], initial: 1,
    results: ["2A","0","2A"],
    note: [
      "Two identical waves start in phase. An extra half wavelength puts every crest over a trough, so they cancel.",
      "दोनों समान तरंगें एक ही कला में शुरू होती हैं। आधे तरंगदैर्घ्य के अंतर पर शिखर और गर्त एक दूसरे को निरस्त करते हैं।",
      "একই দশায় শুরু করা সমান দুটি তরঙ্গের পথ পার্থক্য অর্ধেক তরঙ্গদৈর্ঘ্য হলে শীর্ষ ও খাদ মিলে যায়।",
    ],
    question: "Δx = 3λ / 2 → ?", choices: ["0","A","2A"], correct: 0,
    hint: "3λ / 2 = λ + λ / 2", why: "A + (−A) = 0", brief: "Draw the two waves and their sum for each path difference. Label the point of cancellation.",
  },
  photon: {
    subject: 'physics', title: "Dual Nature of Radiation and Matter",
    name: ["Energy of a photon","फोटॉन की ऊर्जा","ফোটনের শক্তি"],
    input: ["Frequency","आवृत्ति","কম্পাঙ্ক"],
    settings: ["f","2f","3f"], initial: 1,
    results: ["E","2E","3E"],
    note: [
      "Each photon carries energy proportional to its frequency. The wave shows the frequency, and the bar shows the energy.",
      "फोटॉन की ऊर्जा उसकी आवृत्ति के समानुपाती है। तरंग आवृत्ति और पट्टी ऊर्जा दिखाती है।",
      "ফোটনের শক্তি তার কম্পাঙ্কের সমানুপাতিক। তরঙ্গে কম্পাঙ্ক ও দণ্ডে শক্তি দেখানো হয়েছে।",
    ],
    question: "f / 2 → ?", choices: ["2E","E","E / 2"], correct: 2,
    hint: "E = hf", why: "h(f / 2) = E / 2", brief: "Plot photon energy against frequency. Explain what the slope represents.",
  },
  atom: {
    subject: 'physics', title: "Atoms",
    name: ["Hydrogen in the Bohr model","बोर मॉडल में हाइड्रोजन","বোর মডেলে হাইড্রোজেন"],
    input: ["Energy level","ऊर्जा स्तर","শক্তিস্তর"],
    settings: ["n = 1","n = 2","n = 3"], initial: 1,
    results: ["r = a₀","r = 4a₀","r = 9a₀"],
    note: [
      "In the Bohr model of hydrogen, the orbital radius grows with the square of the level number.",
      "हाइड्रोजन के बोर मॉडल में कक्षा की त्रिज्या स्तर संख्या के वर्ग के समानुपाती है।",
      "হাইড্রোজেনের বোর মডেলে কক্ষপথের ব্যাসার্ধ শক্তিস্তরের সংখ্যার বর্গের সমানুপাতিক।",
    ],
    question: "n = 4 → r = ?", choices: ["4a₀","8a₀","16a₀"], correct: 2,
    hint: "r = n²a₀", why: "4²a₀ = 16a₀", brief: "Draw the first three Bohr radii to scale. Explain why the gaps grow.",
  },
  decay: {
    subject: 'physics', title: "Nuclei",
    name: ["Half-life","अर्धायु","অর্ধায়ু"],
    input: ["Elapsed half-lives","बीती अर्धायुएँ","অতিক্রান্ত অর্ধায়ু"],
    settings: ["0","1","2","3"], initial: 1,
    results: ["80 g","40 g","20 g","10 g"],
    note: [
      "Start with 80 g of a radioactive isotope. After each half-life, half of the undecayed isotope remains.",
      "80 g रेडियोधर्मी समस्थानिक से शुरू करें। हर अर्धायु के बाद बचे समस्थानिक की मात्रा आधी होती है।",
      "80 g তেজস্ক্রিয় সমস্থানিক দিয়ে শুরু করো। প্রতি অর্ধায়ুর শেষে অবশিষ্ট সমস্থানিকের ভর অর্ধেক হয়।",
    ],
    question: "t = 4T½ → m = ?", choices: ["0 g","5 g","10 g"], correct: 1,
    hint: "80 × (½)⁴", why: "10 g ÷ 2 = 5 g", brief: "Plot remaining mass over five half-lives. Describe how the loss per interval changes.",
  },
  gate: {
    subject: 'physics', title: "Semiconductor Electronics",
    name: ["An AND gate","AND गेट","AND গেট"],
    input: ["Inputs","इनपुट","ইনপুট"],
    settings: ["00","01","10","11"], initial: 3,
    results: ["Y = 0","Y = 0","Y = 0","Y = 1"],
    note: [
      "The output lights up only when both inputs are high.",
      "आउटपुट तभी जलता है जब दोनों इनपुट 1 हों।",
      "দুটি ইনপুটই 1 হলে তবেই আউটপুট জ্বলে।",
    ],
    question: "Y = 1 → AB = ?", choices: ["01","10","11"], correct: 2,
    hint: "Y = A ∧ B", why: "1 ∧ 1 = 1", brief: "Make a truth table and design a lamp that turns on only if both switches are on.",
  },
  map: {
    subject: 'mathematics', title: "Relations and Functions",
    name: ["A function machine","फलन का नियम","ফাংশনের নিয়ম"],
    input: ["Input","इनपुट","ইনপুট"],
    settings: ["1","2","3"], initial: 1,
    results: ["f(1) = 3","f(2) = 5","f(3) = 7"],
    note: [
      "Each input has one output. Double the input, then add one.",
      "हर इनपुट का एक आउटपुट है। इनपुट को दोगुना करके एक जोड़ें।",
      "প্রতি ইনপুটের একটিই আউটপুট। ইনপুট দ্বিগুণ করে এক যোগ করো।",
    ],
    question: "f(5) = ?", choices: ["10","11","12"], correct: 1,
    hint: "f(x) = 2x + 1", why: "2 × 5 + 1 = 11", brief: "Make an input and output table for five numbers. Write the inverse rule.",
  },
  balance: {
    subject: 'mathematics', title: "Algebra",
    name: ["Balancing an equation","समीकरण का संतुलन","সমীকরণের ভারসাম্য"],
    input: ["Right side","दायाँ पक्ष","ডান পক্ষ"],
    settings: ["6","8","10"], initial: 1,
    results: ["x = 2","x = 3","x = 4"],
    note: [
      "Two equal bars and two units make the total. Subtract two, then split the rest equally.",
      "दो समान पट्टियों और दो इकाइयों का योग दिया है। दो घटाकर शेष को दो बराबर भागों में बाँटें।",
      "দুটি সমান দণ্ড আর দুই একক মিলে মোট মান। দুই বিয়োগ করে বাকিটা সমান দুই ভাগে ভাগ করো।",
    ],
    question: "2x + 2 = 14 → x = ?", choices: ["5","6","7"], correct: 1,
    hint: "2x = 14 − 2", why: "x = (14 − 2) ÷ 2 = 6", brief: "Draw two equal unknown lengths and a fixed part. Give a classmate the total and check the answer.",
  },
  vector: {
    subject: 'mathematics', title: "Vectors and Three - Dimensional Geometry",
    name: ["Length of a vector","सदिश का परिमाण","ভেক্টরের মান"],
    input: ["Components","घटक","উপাংশ"],
    settings: ["(3, 0)","(0, 4)","(3, 4)"], initial: 2,
    results: ["|v| = 3","|v| = 4","|v| = 5"],
    note: [
      "The perpendicular components form the legs of a right triangle. The vector runs along the hypotenuse.",
      "लंबवत घटक समकोण त्रिभुज की भुजाएँ हैं। सदिश कर्ण के अनुदिश है।",
      "লম্ব উপাংশ দুটি সমকোণী ত্রিভুজের দুই বাহু। ভেক্টরটি অতিভুজ বরাবর।",
    ],
    question: "v = (6, 8) → |v| = ?", choices: ["10","12","14"], correct: 0,
    hint: "|v|² = x² + y²", why: "√(36 + 64) = 10", brief: "Plot two vectors with the same length but different directions. Label their components.",
  },
  region: {
    subject: 'mathematics', title: "Linear Programming",
    name: ["Finding a maximum","अधिकतम मान","সর্বোচ্চ মান"],
    input: ["Corner","शीर्ष बिंदु","শীর্ষবিন্দু"],
    settings: ["(0, 0)","(4, 0)","(0, 4)"], initial: 2,
    results: ["z = 0","z = 4","z = 8"],
    note: [
      "Keep x and y nonnegative and x + y ≤ 4. Compare x + 2y at all three corners of the shaded region.",
      "x और y ऋणात्मक नहीं हैं और x + y ≤ 4 है। छायांकित क्षेत्र के तीनों शीर्षों पर x + 2y की तुलना करें।",
      "x ও y ঋণাত্মক নয় এবং x + y ≤ 4। ছায়াযুক্ত অংশের তিনটি শীর্ষে x + 2y তুলনা করো।",
    ],
    question: "max (x + 2y) = ?", choices: ["0","4","8"], correct: 2,
    hint: "z(0,0), z(4,0), z(0,4)", why: "max (0, 4, 8) = 8", brief: "Draw the feasible region. Find the best corner again for the objective 2x + y.",
  },
  arcsin: {
    subject: 'mathematics', title: "Inverse Trigonometric Functions",
    name: ["Finding an angle","कोण ज्ञात करें","কোণ নির্ণয়"],
    input: ["Sine","ज्या","সাইন"],
    settings: ["0","½","1"], initial: 1,
    results: ["θ = 0°","θ = 30°","θ = 90°"],
    note: [
      "On the unit circle the height is sin θ. Inverse sine gives the angle between −90° and 90° with that height.",
      "इकाई वृत्त पर ऊँचाई sin θ है। प्रतिलोम ज्या उसी ऊँचाई के लिए −90° से 90° के बीच का कोण देती है।",
      "একক বৃত্তে উচ্চতা sin θ। বিপরীত সাইন ওই উচ্চতার জন্য −90° থেকে 90°-এর মধ্যে কোণ দেয়।",
    ],
    question: "sin⁻¹(−½) = ?", choices: ["−30°","30°","150°"], correct: 0,
    hint: "sin(−θ) = −sin θ", why: "sin(−30°) = −½", brief: "Draw the unit circle and mark a positive and a negative height. Compare the principal angles.",
  },
  matrix: {
    subject: 'mathematics', title: "Matrices",
    name: ["Scaling a matrix","आव्यूह का अदिश गुणन","ম্যাট্রিক্সের স্কেলার গুণ"],
    input: ["Multiplier","गुणक","গুণক"],
    settings: ["× 1","× 2","× 3"], initial: 1,
    results: ["a₂₁ = 3","a₂₁ = 6","a₂₁ = 9"],
    note: [
      "Multiply every entry by the same number. Follow the highlighted entry in row two, column one.",
      "हर अवयव को एक ही संख्या से गुणा करें। दूसरी पंक्ति के पहले स्तंभ का चिह्नित अवयव देखें।",
      "প্রতিটি উপাদানকে একই সংখ্যা দিয়ে গুণ করো। দ্বিতীয় সারির প্রথম কলামের চিহ্নিত উপাদানটি দেখো।",
    ],
    question: "(4A)₂₁ = ?", choices: ["8","12","16"], correct: 1,
    hint: "A₂₁ = 3", why: "(4A)₂₁ = 4 × 3 = 12", brief: "Draw A and 3A side by side. Label a row and a column, then show how to recover A.",
  },
  area: {
    subject: 'mathematics', title: "Determinants",
    name: ["Area and determinants","क्षेत्रफल और सारणिक","ক্ষেত্রফল ও নির্ণায়ক"],
    input: ["Width","चौड़ाई","প্রস্থ"],
    settings: ["1","2","3"], initial: 1,
    results: ["det = 2","det = 4","det = 6"],
    note: [
      "The side vectors are (w, 0) and (0, 2). For these vectors the determinant equals the area of the rectangle.",
      "भुजाओं के सदिश (w, 0) और (0, 2) हैं। यहाँ सारणिक आयत के क्षेत्रफल के बराबर है।",
      "বাহুর ভেক্টর (w, 0) ও (0, 2)। এই ক্ষেত্রে নির্ণায়ক আয়তক্ষেত্রের ক্ষেত্রফলের সমান।",
    ],
    question: "w = 5 → det = ?", choices: ["5","7","10"], correct: 2,
    hint: "det = w × 2 − 0 × 0", why: "5 × 2 = 10", brief: "Draw the three rectangles on a grid. Compare the determinant with the number of unit squares.",
  },
};

export const labKeys = Object.keys(labs);

export function labFor(label, subject) {
  const topic = label?.replace(/^unit-i:\s*/iu, '').toLowerCase();
  return labKeys.find(key => labs[key].subject === subject && labs[key].title.toLowerCase() === topic) ?? null;
}

export function labContent(key, locale) {
  if (!Object.hasOwn(labs, key)) return null;
  const { name, input, note, brief, ...values } = labs[key];
  const i = locale === 'hi' ? 1 : locale === 'bn' ? 2 : 0;
  const prompt = [
    brief,
    'दो स्थितियों के चित्र बनाएँ। ' + input[i] + ' बदलने पर परिणाम कैसे बदलता है? अपने शब्दों में समझाएँ।',
    'দুটি অবস্থার ছবি আঁকো। ' + input[i] + ' বদলালে ফল কীভাবে বদলায়? নিজের ভাষায় বোঝাও।',
  ];
  return { ...values, name: name[i], input: input[i], note: note[i], project: name[i], brief: prompt[i] };
}
