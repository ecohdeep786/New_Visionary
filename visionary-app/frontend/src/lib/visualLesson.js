import { exampleContent, exampleCopy, exampleSettings } from './chapterExamples.js';
import { notesFor } from './chapterNotes.js';
import { authoredLabels } from './authoredExplorations.js';

const labels = {
  ...authoredLabels,
  'In your lesson': ['इस पाठ में','এই পাঠে'],
  'Ask about': ['पूछें','প্রশ্ন করো'],
  '3D model': ['3D मॉडल','3D মডেল'],
  'View model': ['मॉडल देखें','মডেল দেখো'],
  'Earlier questions and answers': ['पिछले सवाल और जवाब','আগের প্রশ্ন ও উত্তর'],
  'Restore lesson view': ['पाठ का दृश्य फिर से दिखाएँ','পাঠের দৃশ্যে ফিরো'],
  'Explain this part': ['यह भाग समझाएँ','এই অংশটি বুঝিয়ে দাও'],
  'Ask or answer': ['सवाल या जवाब लिखें','প্রশ্ন বা উত্তর লেখো'],
  'Ask about this model…': ['इस मॉडल के बारे में पूछें…','এই মডেল নিয়ে প্রশ্ন করো…'],
  'Ask a follow-up…': ['आगे पूछें…','আরও প্রশ্ন করো…'],
  'Thinking…': ['सोच रहा हूँ…','ভাবছি…'],
  'Send': ['भेजें','পাঠাও'],
  'Stop reply': ['जवाब रोकें','উত্তর থামাও'],
  'Back to lesson': ['पाठ पर लौटें','পাঠে ফিরো'],
  'Question drafts': ['सवालों के ड्राफ़्ट','প্রশ্নের খসড়া'],
  'Chat is temporary': ['यह बातचीत अस्थायी है','এই কথোপকথন অস্থায়ী'],
  'Couldn’t save on this device. Keep this tab open.': ['इस डिवाइस पर सहेज नहीं सके। यह टैब खुला रखें।','এই ডিভাইসে সেভ করা যায়নি। এই ট্যাবটি খোলা রাখো।'],
  'Couldn’t finish the reply. Send your question again.': ['जवाब पूरा नहीं हो सका। सवाल फिर से भेजें।','উত্তর শেষ করা যায়নি। প্রশ্নটি আবার পাঠাও।'],
  '3D view is unavailable. You can still compare readings below.': ['3D उपलब्ध नहीं है। नीचे दिए गए मानों की तुलना करें।','3D দেখা যাচ্ছে না। নীচের মানগুলো তুলনা করতে পারো।'],
  'Trolley': ['ट्रॉली','ট্রলি'],
  'Load': ['भार','বোঝা'],
  'Net force': ['परिणामी बल','লব্ধি বল'],
  '3D / Video': ['3D / वीडियो','3D / ভিডিও'],
  'Transcript': ['प्रतिलिपि','প্রতিলিপি'],
  'Re-explain': ['फिर समझाएँ','আবার বোঝাও'],
  'Talk': ['बात करें','কথা বলো'],
  'Compare': ['तुलना करें','তুলনা করো'],
  'Predict': ['अनुमान लगाएँ','অনুমান করো'],
  'Discuss in pairs': ['जोड़ी में चर्चा करें','জোড়ায় আলোচনা করো'],
  'Give a hint': ['संकेत दें','ইঙ্গিত দাও'],
  'Back to question': ['सवाल पर लौटें','প্রশ্নে ফিরে যাও'],
  'Explain why': ['कारण बताएँ','কারণ বলো'],
  'Think first. Then tell a partner what you expect and why.':
    ['पहले खुद सोचें। फिर अपने साथी को बताएँ कि क्या होगा और क्यों।','আগে নিজে ভাবো। তারপর সঙ্গীকে বলো কী হবে আর কেন।'],
  'Which observation changed your mind? Explain it in your own words.':
    ['क्या देखकर आपकी सोच बदली? अपने शब्दों में समझाएँ।','কী দেখে তোমার ধারণা বদলাল? নিজের ভাষায় বুঝিয়ে বলো।'],
  'Talk through this example': ['इस उदाहरण पर बात करें','এই উদাহরণ নিয়ে কথা বলো'],
  'Ask about this step': ['इस चरण के बारे में पूछें','এই ধাপ নিয়ে জিজ্ঞেস করো'],
  'Close conversation': ['बातचीत बंद करें','কথা বলা বন্ধ করো'],
  'Type a question': ['सवाल लिखें','প্রশ্ন লেখো'],
  'Ask by voice on this device': ['इस डिवाइस पर बोलकर पूछें','এই ডিভাইসে মুখে প্রশ্ন করো'],
  'Speaking': ['बोल रहा है','বলছি'],
  'Loading audio…': ['ऑडियो लोड हो रहा है…','অডিও লোড হচ্ছে…'],
  'Stop': ['रोकें','থামাও'],
  'Device speech unavailable. Type or tap a question.': ['आवाज़ उपलब्ध नहीं है। लिखें या सवाल चुनें।','ভয়েস চালু হয়নি। লিখে বা ট্যাপ করে প্রশ্ন করো।'],
  'Audio unavailable. Follow the captions.': ['आवाज़ उपलब्ध नहीं है। नीचे पढ़ें।','অডিও নেই। নীচে পড়ো।'],
  'I can only explain this example. Try comparing two steps.': ['मैं सिर्फ़ यह उदाहरण समझा सकता हूँ। दो चरणों की तुलना करें।','আমি শুধু এই উদাহরণটি বোঝাতে পারি। দুটি ধাপ তুলনা করে দেখো।'],
  'Practice': ['अभ्यास','অনুশীলন'],
  'Private practice': ['निजी अभ्यास', 'ব্যক্তিগত অনুশীলন'],
  'Teaching example': ['पढ़ाने का उदाहरण', 'পাঠের উদাহরণ'],
  'Choose a topic': ['विषय चुनें', 'বিষয় বেছে নিন'],
  'What to practice': ['क्या अभ्यास करें', 'কী অনুশীলন করবেন'],
  'Explain an idea': ['कोई विचार समझाना', 'একটি ধারণা বোঝানো'],
  'Work through a mistake': ['गलती समझकर सुधारना', 'ভুল বুঝে সংশোধন করা'],
  'Start practice': ['अभ्यास शुरू करें', 'অনুশীলন শুরু করুন'],
  'Teach it back': ['अपने ढंग से पढ़ाएँ', 'নিজের মতো করে শেখান'],
  'Choose an example to rehearse on your own. Answers disappear when you close it.':
    ['अकेले अभ्यास करने के लिए एक उदाहरण चुनें। इसे बंद करते ही उत्तर हट जाएँगे।', 'নিজে অনুশীলনের জন্য একটি উদাহরণ বেছে নিন। বন্ধ করলেই উত্তর মুছে যাবে।'],
  'Choose a wrong answer. Why might someone choose it? Show the step that would change their mind.':
    ['एक गलत उत्तर चुनें। कोई इसे क्यों चुन सकता है? वह चरण दिखाएँ जिससे उसकी सोच बदलेगी।', 'একটি ভুল উত্তর বেছে নিন। কেউ কেন এটি বাছতে পারেন? কোন ধাপে তাঁর ধারণা বদলাবে তা দেখান।'],
  'Explain this to a beginner using an everyday example. What would you ask them to predict next?':
    ['रोज़मर्रा के उदाहरण से किसी नए विद्यार्थी को समझाएँ। आगे आप उसे क्या अनुमान लगाने को कहेंगे?', 'দৈনন্দিন উদাহরণ দিয়ে একজন নতুন শিক্ষার্থীকে বোঝান। এরপর তাকে কী অনুমান করতে বলবেন?'],
  'Which step would you explain differently next time?':
    ['अगली बार आप कौन सा चरण अलग तरीके से समझाएँगे?', 'পরের বার কোন ধাপটি অন্যভাবে বোঝাবেন?'],
  'Build': ['बनाएँ','তৈরি করো'],
  'Ask': ['पूछें','প্রশ্ন করো'],
  'From this lesson': ['इस पाठ से','এই পাঠ থেকে'],
  'What happens here?': ['यहाँ क्या होता है?', 'এখানে কী হয়?'],
  'What is the main idea?': ['मुख्य विचार क्या है?', 'মূল ধারণা কী?'],
  'How do these steps compare?': ['इन चरणों में क्या अंतर है?', 'ধাপগুলোর মধ্যে কী পার্থক্য?'],
  'What should I predict?': ['मुझे क्या अनुमान लगाना चाहिए?', 'কী অনুমান করব?'],
  'Read aloud': ['पढ़कर सुनाएँ', 'পড়ে শোনান'],
  'Stop reading': ['पढ़ना रोकें', 'পড়া থামান'],
  'Audio unavailable. The explanation is shown above.':
    ['ऑडियो उपलब्ध नहीं है। स्पष्टीकरण ऊपर दिया गया है।', 'অডিও পাওয়া যাচ্ছে না। ব্যাখ্যাটি উপরে দেওয়া আছে।'],
  'Attach this reading': ['यह परिणाम जोड़ें','এই ফলাফল যোগ করো'],
  'Dictate question': ['सवाल बोलें','প্রশ্ন বলো'],
  'Type your question here': ['यहाँ अपना सवाल लिखें','এখানে প্রশ্ন লেখো'],
  'Listening…': ['सुन रहे हैं…','শুনছি…'],
  'Open question draft': ['प्रश्न का मसौदा खोलें','প্রশ্নের খসড়া খোলো'],
  'Back': ['वापस','পিছনে'],
  'Close': ['बंद करें','বন্ধ করো'],
  'Save my place': ['मेरी जगह सहेजें','এখানেই রাখো'],
  'Return to practice': ['अभ्यास पर लौटें','অনুশীলনে ফেরো'],
  'Resume step {n}': ['चरण {n} जारी रखें','ধাপ {n} চালিয়ে যাও'],
  'Step {n} of {total}': ['{total} में से चरण {n}','{total}টির মধ্যে ধাপ {n}'],
  'Next topic': ['अगला विषय','পরবর্তী বিষয়'],
  'Self-check complete': ['स्वयं जाँच पूरी','নিজের যাচাই শেষ'],
  'Back to subject': ['विषय पर लौटें','বিষয়ে ফেরো'],
  'Overview': ['परिचय','পরিচিতি'],
  'Key idea': ['मुख्य विचार','মূল ধারণা'],
  'Lesson steps': ['पाठ के चरण','পাঠের ধাপ'],
  'Captions': ['उपशीर्षक','ক্যাপশন'],
  'Narration': ['वाचन','পড়ে শোনাও'],
  'Voice unavailable. Follow the transcript.': ['आवाज़ उपलब्ध नहीं है। प्रतिलिपि पढ़ें।','কণ্ঠস্বর নেই। প্রতিলিপি পড়ো।'],
  'Full screen': ['पूरी स्क्रीन','সম্পূর্ণ পর্দা'],
  'Play': ['चलाएँ','চালাও'],
  'Pause': ['रोकें','থামাও'],
  'Previous step': ['पिछला चरण','আগের ধাপ'],
  'Next step': ['अगला चरण','পরের ধাপ'],
  'Zoom in': ['बड़ा करें','বড় করো'],
  'Zoom out': ['छोटा करें','ছোট করো'],
  'Reset view': ['मूल दृश्य','আগের দৃশ্য'],
  'Inspect': ['देखें','দেখো'],
  'Inspect parts': ['भागों को पहचानें','অংশগুলো চেনো'],
  'Next part': ['अगला भाग','পরের অংশ'],
  'Eye': ['आँख','চোখ'],
  'Moist skin': ['नम त्वचा','আর্দ্র ত্বক'],
  'Webbed foot': ['झिल्लीदार पैर','জালিকাযুক্ত পা'],
  'Forelimb': ['अगला पैर','সামনের পা'],
  'Spine': ['रीढ़','মেরুদণ্ড'],
  'Hind limb': ['पिछला पैर','পিছনের পা'],
  'Heart': ['हृदय','হৃৎপিণ্ড'],
  'Lung': ['फेफड़ा','ফুসফুস'],
  'Container': ['पात्र','পাত্র'],
  'Particle': ['कण','কণা'],
  'Positive plate': ['धनात्मक प्लेट','ধনাত্মক পাত'],
  'Negative plate': ['ऋणात्मक प्लेट','ঋণাত্মক পাত'],
  'Plate separation': ['प्लेटों की दूरी','পাতের মধ্যবর্তী দূরত্ব'],
  'Left charge': ['बायाँ आवेश','বাঁ দিকের আধান'],
  'Right charge': ['दायाँ आवेश','ডান দিকের আধান'],
  'Midpoint': ['मध्यबिंदु','মধ্যবিন্দু'],
  'Resistor': ['प्रतिरोधक','রোধক'],
  'Battery': ['बैटरी','ব্যাটারি'],
  'Wire': ['तार','তার'],
  'North pole': ['उत्तरी ध्रुव','উত্তর মেরু'],
  'South pole': ['दक्षिणी ध्रुव','দক্ষিণ মেরু'],
  'Magnetic field': ['चुंबकीय क्षेत्र','চৌম্বক ক্ষেত্র'],
  'Centre': ['केंद्र','কেন্দ্র'],
  'Input A': ['इनपुट A','ইনপুট A'],
  'Input B': ['इनपुट B','ইনপুট B'],
  'Input': ['इनपुट','ইনপুট'],
  'Output': ['आउटपुट','আউটপুট'],
  'First wave': ['पहली तरंग','প্রথম তরঙ্গ'],
  'Second wave': ['दूसरी तरंग','দ্বিতীয় তরঙ্গ'],
  'Combined wave': ['परिणामी तरंग','লব্ধি তরঙ্গ'],
  'Positive peak': ['धनात्मक शिखर','ধনাত্মক শীর্ষ'],
  'Negative peak': ['ऋणात्मक शिखर','ঋণাত্মক শীর্ষ'],
  'Wave': ['तरंग','তরঙ্গ'],
  'Photon energy': ['फोटॉन की ऊर्जा','ফোটনের শক্তি'],
  'Crest': ['शिखर','তরঙ্গশীর্ষ'],
  'Trough': ['गर्त','তরঙ্গখাত'],
  'Initial flux': ['आरंभिक फ्लक्स','প্রাথমিক ফ্লাক্স'],
  'Final flux': ['अंतिम फ्लक्स','অন্তিম ফ্লাক্স'],
  'Nucleus': ['नाभिक','নিউক্লিয়াস'],
  'Electron': ['इलेक्ट्रॉन','ইলেকট্রন'],
  'Undecayed isotope': ['अक्षयित समस्थानिक','অক্ষয়িত সমস্থানিক'],
  'Decay product': ['क्षय उत्पाद','ক্ষয়জাত পদার্থ'],
  'Incident ray': ['आपतित किरण','আপতিত রশ্মি'],
  'Normal': ['अभिलंब','অভিলম্ব'],
  'Reflected ray': ['परावर्तित किरण','প্রতিফলিত রশ্মি'],
  'Favourable outcome': ['अनुकूल परिणाम','অনুকূল ফলাফল'],
  'Other outcome': ['अन्य परिणाम','অন্য ফলাফল'],
  'Original entry': ['मूल अवयव','মূল উপাদান'],
  'Scaled entry': ['गुणा के बाद अवयव','গুণের পর উপাদান'],
  'Unknown length': ['अज्ञात लंबाई','অজানা দৈর্ঘ্য'],
  'Fixed units': ['निश्चित इकाइयाँ','নির্দিষ্ট একক'],
  'Point of contact': ['स्पर्श बिंदु','স্পর্শবিন্দু'],
  'Tangent': ['स्पर्श रेखा','স্পর্শক'],
  'Point on circle': ['वृत्त पर बिंदु','বৃত্তের উপর বিন্দু'],
  'Selected corner': ['चयनित शीर्ष','নির্বাচিত শীর্ষবিন্দু'],
  'Feasible region': ['सुसंगत क्षेत्र','সম্ভবপর অঞ্চল'],
  'Width': ['चौड़ाई','প্রস্থ'],
  'Height': ['ऊँचाई','উচ্চতা'],
  'Origin': ['मूलबिंदु','মূলবিন্দু'],
  'Vector tip': ['सदिश का सिरा','ভেক্টরের অগ্রভাগ'],
  'Drag or use the arrow keys to rotate': ['घुमाने के लिए खींचें या तीर कुंजियाँ दबाएँ','ঘোরাতে টানো বা তীরচিহ্নের কী ব্যবহার করো'],
  'Explore in 3D': ['3D में देखें','3D তে দেখো'],
  '3D topic map': ['3D विषय मानचित्र','3D বিষয় মানচিত্র'],
  'Evidence': ['प्रमाण','প্রমাণ'],
  'Connection': ['संबंध','সংযোগ'],
  'Label this point': ['इस बिंदु का नाम दें','এই বিন্দুর নাম দাও'],
  'Only in this view': ['सिर्फ़ इस दृश्य में','শুধু এই দৃশ্যে'],
  'Focus': ['ध्यान दें','লক্ষ্য করো'],
  'Explain': ['समझाएँ','বোঝাও'],
  'Review': ['दोहराएँ','ফিরে দেখো'],
  'Open source': ['स्रोत खोलें','উৎস খোলো'],
  'Reveal answer': ['उत्तर दिखाएँ','উত্তর দেখাও'],
  'Ask the class': ['कक्षा से पूछें','ক্লাসকে প্রশ্ন করো'],
  'Finish': ['समाप्त करें','শেষ করো'],
  'Apply it': ['प्रयोग करें','প্রয়োগ করো'],
  'Connect three ideas from the source. Select a point, name it and follow its link.':
    ['स्रोत के तीन विचार जोड़ें। बिंदु चुनकर नाम दें और संबंध देखें।','উৎসের তিনটি ভাবনা যুক্ত করো। বিন্দু বেছে নাম দাও আর সংযোগটি দেখো।'],
  'Check your explanation against the source. Use Build to keep your notes.':
    ['अपने उत्तर को स्रोत से मिलाएँ। नोट्स के लिए बनाएँ चुनें।','উৎসের সঙ্গে উত্তর মেলাও। নোট রাখতে তৈরি করো বেছে নাও।'],
};
export const lessonCopy = language => key =>
  labels[key]?.[language === 'hi' ? 0 : language === 'bn' ? 1 : -1] ?? exampleCopy(language)(key);

const explanations = {
  slope: [
    'Start to the left of the lowest point. At x = −1 the tangent falls two units for every unit you move right.',
    'At the bottom of the curve the tangent is flat. The slope is zero.',
    'Now move to x = 1. The tangent rises two units for each unit to the right.',
    'At x = 2 the tangent is steeper. Its slope has doubled from 2 to 4.',
  ],
  chance: [
    'Imagine rolling one die. The six tiles show its possible results. Three are even, so the probability of an even number is one half.',
    'Now count only results above four. Two of the six faces qualify, 5 and 6.',
    'Only one face has six dots. One outcome out of six gives a probability of one sixth.',
  ],
  tracks: [
    'The magnetic force bends the path without changing the speed. Call the radius of this first circle r.',
    'Leave the field and the particle unchanged. At twice the speed, the path has twice the radius.',
    'At three times the starting speed, the radius is 3r. Notice that the particle still takes the same time to make one turn.',
  ],
  torque: [
    'The magnet points along the field. There is no turning effect in this position.',
    'At 30 degrees the component across the field is half the full magnetic moment. The torque is half its maximum.',
    'At a right angle the magnet is perpendicular to the field. The turning effect is strongest here.',
  ],
  flux: [
    'Follow the line from zero to six webers. The flux changes in one second, giving an induced voltage of magnitude six volts.',
    'The same change now takes two seconds. The slope halves and the induced voltage drops to three volts.',
    'Spread the change over three seconds. The slope is shallower and the induced voltage is two volts.',
  ],
  ac: [
    'At the start of the cycle the voltage is zero and rising.',
    'One quarter of a cycle later the voltage reaches its positive peak of four volts.',
    'At half a cycle the voltage passes through zero on its way down.',
    'At three quarters of a cycle the voltage reaches minus four volts. Its polarity is reversed.',
  ],
  spectrum: [
    'The spacing between repeating points is one metre. About 300 million cycles pass a fixed point each second.',
    'Two metres now separate successive crests. At the same wave speed the frequency halves.',
    'Each wave now occupies three metres. Only one third as many cycles pass the same point each second.',
  ],
  mirror: [
    'The dashed line is perpendicular to the mirror. Measure from that line to either ray. Both angles are 15 degrees.',
    'Move the incoming ray to 30 degrees. The outgoing ray moves through the same angle on the other side of the normal.',
    'At 60 degrees both rays lie closer to the mirror. Their angles to the normal are still equal.',
  ],
  waves: [
    'The crests of the first two waves line up. The combined wave at the bottom has twice the amplitude.',
    'Shift the second wave by half a wavelength. Each crest meets a trough. The sum is a flat line.',
    'One full wavelength brings the crests back into alignment. Their amplitudes add again.',
  ],
  photon: [
    'Start with frequency f. The height of the gold bar represents the energy of one photon.',
    'Double the frequency. Twice as many cycles fit in the same interval and each photon has twice the energy.',
    'At three times the frequency, the energy bar is three times as high. The wave amplitude stayed the same.',
  ],
  atom: [
    'The smallest orbit represents the ground state. Its radius is one Bohr radius.',
    'The second allowed orbit has four times the original radius. Follow the blue electron around the larger ring.',
    'The third orbit has nine times the original radius. Compare its size with the two inner rings.',
  ],
  decay: [
    'The coloured spheres represent 80 grams of undecayed material. Start counting time here.',
    'After one half-life, 40 grams of the original isotope remain. Grey spheres represent material that has decayed.',
    'After two half-lives the remaining mass has halved again, from 40 grams to 20.',
    'A third half-life leaves 10 grams. The same fraction decays each time, even as the amount gets smaller.',
  ],
  gate: [
    'Both inputs are low. Follow the two wires into the AND gate. The output is off.',
    'Raise the second input only. One high input is insufficient to turn the output on.',
    'Swap the inputs. The output stays off because one input is still low.',
    'Both inputs are high now. The lamp lights up, representing an output of one.',
  ],
  map: [
    'Trace the first arrow. Double one, then add one to get three.',
    'At the next input, double two and add one. The output is five.',
    'For an input of three, the same rule produces seven. Every input has exactly one output.',
  ],
  balance: [
    'The lower row has six units. Set aside two units and split the remaining four into two equal bars.',
    'Increase the total to eight. After removing two units, each blue bar must be three units long.',
    'Start with ten units. The two fixed units still take up the same space, leaving four for each blue bar.',
  ],
  vector: [
    'Move three units to the right without moving up. The vector lies along the horizontal axis.',
    'Now move only upward. The vertical component gives a length of four units.',
    'Combine the two moves. The diagonal runs from the origin to the opposite corner and is five units long.',
  ],
  region: [
    'Both coordinates are zero at the origin, so the objective value is zero.',
    'At the right corner the horizontal coordinate is four. The vertical coordinate adds nothing.',
    'At the top corner the vertical coordinate is four. It counts twice in the objective, giving eight.',
  ],
  arcsin: [
    'The radius points to the right. The height is zero, which corresponds to an angle of zero.',
    'Move the point to a height of one half. The radius rises 30 degrees above the horizontal.',
    'At the top of the unit circle the height is one. The radius is vertical and the angle is 90 degrees.',
  ],
  matrix: [
    'Follow the blue entry in the second row and first column. Multiplying by one leaves every entry unchanged.',
    'Multiply each entry by two. The blue three becomes six, and it stays in the same position.',
    'Multiply the original matrix by three. The blue entry is now nine. The rows and columns stay in the same order.',
  ],
  area: [
    'The first rectangle is one unit wide and two units high. Count two unit squares.',
    'Keep the height fixed and double the width. The rectangle now contains four squares.',
    'At a width of three, each of the two rows contains three squares. The determinant equals the area, six.',
  ],
  plates: [
    'Start with the plates a distance d apart. Call their capacitance C. The arrows point from the positive plate to the negative plate.',
    'Double the gap to 2d. The plates now store half as much charge at the same voltage, so capacitance falls to C/2.',
    'Move the plates to 3d. Nothing else changes. The capacitance is now one third of the original value.',
  ],
  field: [
    'Both charges are positive. Imagine a tiny positive charge halfway between them. Each charge pushes it away equally, in opposite directions.',
    'Now make the right charge negative. It pulls the test charge to the right, the same direction the left charge pushes. The two fields add.',
  ],
  current: [
    'Start with a 3 volt battery. Dividing by 3 ohms gives a current of 1 ampere. Follow the direction of conventional current around the circuit.',
    'Double the voltage to 6 volts. The same resistor now carries 2 amperes. Twice as much charge passes a point each second.',
    'Raise the voltage to 9 volts. With the same 3 ohms of resistance, the current reaches 3 amperes.',
  ],
  frog: [
    'Start at the eyes and follow the moist skin along the trunk. Oxygen can pass through this thin surface into the blood.',
    'Trace a hind limb from the hip to the folded knee and back towards the ankle. Straightening the long limb pushes the frog off the ground.',
    'Find the two lungs beside the heart. The adult frog’s three-chambered heart pumps blood around the body. Its skin and lungs both help it breathe.',
  ],
  matter: [
    'In a solid the particles still move, but they vibrate about fixed positions. This helps the solid keep its shape.',
    'In a liquid neighbouring particles can slip past one another. The liquid flows and takes the shape of the bottom of the box.',
    'In a gas the particles travel much farther between collisions. They spread throughout the box, even though we kept their number the same.',
  ],
};

export function lessonContent(model,language,title,subject,outline) {
  if(model!=='reading') return exampleContent(model,language);
  const t=lessonCopy(language), guide=notesFor(subject,language);
  const related=[outline?.prerequisites?.[0]?.title,outline?.children?.[0]?.title,outline?.children?.[1]?.title];
  const reference=[title,outline?.node?.sourceSection].filter(Boolean).join(' · ');
  const results=guide.prompts.map((prompt,i)=>related[i] ? related[i]+' — '+prompt : prompt);
  const settings=['Key idea','Evidence','Connection'].map(t);
  return {name:title, input:t('3D topic map'), settings,results,linkedParts:true,
    nodes:related.map((text,k)=>text || settings[k]),
    note:reference+'. '+t('Connect three ideas from the source. Select a point, name it and follow its link.'),
    why:t('Check your explanation against the source. Use Build to keep your notes.'),brief:guide.brief, hint:guide.prompts[0]};
}

export function lessonFrames(model,content,locale) {
  const t=lessonCopy(locale);
  const topics=content.settings.map((name,index)=>{
    const result=content.results[index];
    const sentence=locale==='en' && explanations[model]?.[index];
    const reading=model==='reading' ? result : content.input+' · '+name+'. '+result;
    return {name,setting:index,text:sentence || reading};
  });
  return [{name:t('Overview'),setting:exampleSettings(model),text:content.note},...topics,
    {name:t('Apply it'),setting:topics.length-1,
      text:model==='reading' ? content.why : content.brief}];
}

// The overview and application steps still point to a real model setting.
// Its reading is authored with the lesson and never depends on a typed draft.
export function lessonGuidance(frames,frame) {
  return frames[frame.setting+1].text;
}

// Use the active model's authored text only. No draft, saved answer, personal
// annotation or class information belongs in the prompts or spoken response.
export function lessonQuestions(content, frames, frame) {
  const current = frame.setting;
  const other = current > 0 ? current - 1 : current + 1;
  const readings = [other, current].sort((a,b) => a-b).map(i => frames[i+1].text);
  return [
    { prompt: 'What happens here?', lines: [lessonGuidance(frames, frame)] },
    { prompt: 'What is the main idea?', lines: [content.note] },
    { prompt: 'How do these steps compare?', lines: readings },
    { prompt: 'What should I predict?', lines: [content.question, content.hint] },
  ];
}

export function lessonPosition(frames,state) {
  const step=state.frame ?? (Number(state.setting)<frames.length-2 ? Number(state.setting)+1 : 0);
  return frames[step] ? Number(step) : 0;
}

// A sibling is trusted only after re-reading the same branch of this edition.
// A stale query result or a different account must never supply a destination.
export function lessonRoute(outline, parents) {
  const {node,trail,release,children}=outline;
  if(outline.status!=='ready' || trail.at(-1)?.id!==node.id) return {next:undefined,number:null};
  const first=children.find(item=>['topic','concept'].includes(item.kind));
  let next=first, number;
  for(let n=trail.length-2;n>=1;n--) {
    const parent=parents.find(p=>p?.node?.id===trail[n].id);
    if(!parent || parent.status!=='ready' || parent.uid!==outline.uid || parent.workspaceId!==outline.workspaceId ||
      parent.release.id!==release.id || parent.release.manifestDigest!==release.manifestDigest ||
      parent.release.medium!==release.medium || parent.trail.length!==n+1 ||
      !parent.trail.every((p,k)=>p.id===trail[k].id)) break;
    const index=parent.children.findIndex(row=>row.id===trail[n+1].id);
    if(index<0) break;
    if(trail[n+1].kind==='chapter') number=index+1;
    next ??= parent.children[index+1];
  }
  return {next,number:number || node.pointNumber?.match(/^\d+/)?.[0] || null};
}
