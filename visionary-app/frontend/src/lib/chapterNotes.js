// These are prompts for the reader, never a generated summary of the published source.
// Only the validated chapter name is used to suggest a project title.
const guides = {
  timeline: [
    ['Timeline', 'समयरेखा', 'সময়রেখা'],
    ['Which event changed the course of this chapter?', 'किस घटना से इस अध्याय की दिशा बदली?', 'কোন ঘটনায় এই অধ্যায়ের গতিপথ বদলেছে?'],
    ['What led up to it?', 'उसके पीछे क्या कारण थे?', 'এর আগে কী ঘটেছিল?'],
    ['What changed afterwards?', 'उसके बाद क्या बदला?', 'তার পরে কী বদলেছে?'],
  ],
  reading: [
    ['Reading journal', 'पठन डायरी', 'পাঠের ডায়েরি'],
    ['Which passage stood out to you?', 'कौन सा अंश आपको याद रहा?', 'কোন অংশটি তোমার মনে রয়ে গেছে?'],
    ['What does it tell you about the writer’s point of view?', 'उससे लेखक के नज़रिए के बारे में क्या पता चलता है?', 'লেখকের দৃষ্টিভঙ্গি সম্পর্কে তা কী জানায়?'],
    ['Which words support your interpretation?', 'किन शब्दों से आपकी व्याख्या की पुष्टि होती है?', 'কোন শব্দগুলি তোমার ব্যাখ্যাকে সমর্থন করে?'],
  ],
  worked: [
    ['Worked example', 'हल किया हुआ उदाहरण', 'সমাধানসহ উদাহরণ'],
    ['What are you trying to find?', 'आप क्या ज्ञात करना चाहते हैं?', 'তুমি কী খুঁজে বের করতে চাও?'],
    ['Show each step and explain your choices.', 'हर चरण दिखाएँ और उसका कारण बताएँ।', 'প্রতিটি ধাপ দেখাও এবং তার কারণ বোঝাও।'],
    ['How can you check your result?', 'परिणाम की जाँच कैसे करेंगे?', 'ফলাফল কীভাবে যাচাই করবে?'],
  ],
  diagram: [
    ['Diagram notes', 'चित्र और टिप्पणियाँ', 'চিত্র ও টীকা'],
    ['Choose one diagram or figure from your reading.', 'पाठ में से कोई एक चित्र चुनें।', 'পাঠ থেকে একটি চিত্র বেছে নাও।'],
    ['What do the labels mean?', 'उसके संकेतों का क्या अर्थ है?', 'চিহ্নগুলির মানে কী?'],
    ['What does the figure help explain?', 'चित्र से कौन सी बात समझ आती है?', 'চিত্রটি কী বুঝতে সাহায্য করে?'],
  ],
  compare: [
    ['Compare two ideas', 'दो विचारों की तुलना', 'দুটি ধারণার তুলনা'],
    ['Which two ideas will you compare?', 'किन दो विचारों की तुलना करेंगे?', 'কোন দুটি ধারণা তুলনা করবে?'],
    ['What do they have in common?', 'उनमें क्या समानता है?', 'তাদের মিল কী?'],
    ['Which example shows the difference?', 'किस उदाहरण से अंतर स्पष्ट होता है?', 'কোন উদাহরণ থেকে পার্থক্য বোঝা যায়?'],
  ],
  recall: [
    ['Study notes', 'अध्ययन नोट्स', 'পাঠের নোট'],
    ['How would you explain the main idea in your own words?', 'मुख्य विचार अपने शब्दों में कैसे समझाएँगे?', 'মূল ধারণাটি নিজের ভাষায় কীভাবে বোঝাবে?'],
    ['Which example makes it clearer?', 'कौन सा उदाहरण इसे स्पष्ट करता है?', 'কোন উদাহরণ থেকে এটি আরও স্পষ্ট হয়?'],
    ['What would you like to ask next?', 'आगे क्या पूछना चाहेंगे?', 'এর পর কী জানতে চাও?'],
  ],
};
const formats = new Map([
  ['history','timeline'], ['literature','reading'], ['physics','worked'], ['mathematics','worked'],
  ['accountancy','worked'], ['biology','diagram'], ['chemistry','diagram'], ['geography','diagram'],
  ['civics','compare'], ['psychology','compare'], ['economics','compare'], ['business','compare'],
]);

export function notesFor(subject, locale) {
  const key = formats.get(subject) ?? 'recall';
  return notesTemplate('notes-' + key, locale);
}

export function notesTemplate(model, locale) {
  if (typeof model !== 'string' || !model.startsWith('notes-')) return null;
  const key = model.slice(6);
  if (!Object.hasOwn(guides, key)) return null;
  const index = locale === 'hi' ? 1 : locale === 'bn' ? 2 : 0;
  const [name, ...prompts] = guides[key].map(labels => labels[index]);
  return { model, name, prompts, brief: prompts.join('\n\n') };
}
