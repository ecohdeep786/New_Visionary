import { subjectGlyphProfile } from './subjectGlyph.js';
import { courseForName } from './lessonCourses.js';

// A finite icon vocabulary. The label is used only to choose a subject symbol.
const subjects = new Map([
  ['accountancy', 'accountancy'], ['economics', 'economics'], ['business', 'business'],
  ['mathematics', 'mathematics'], ['physics', 'physics'], ['chemistry', 'chemistry'],
  ['biology', 'biology'], ['social', 'geography'], ['history', 'history'], ['civics', 'civics'],
  ['psychology', 'psychology'], ['home', 'home'],
  ['physical', 'sports'], ['music', 'music'], ['computer', 'computer'], ['language', 'literature'], ['reading', 'literature'], ['arts', 'arts'],
]);
const activities = new Set(['ask', 'library', 'prepare', 'practice', 'classes', 'insights', 'growth', 'build', 'calendar']);

export function studyArt({ title = '', subject = '', activity = 'library' }) {
  const label = subject || title;
  const course = courseForName(label);
  if (course) return course;
  const kind = subjectGlyphProfile(label).id;
  if (/^(?:unseen passage|reading comprehension|short stories|अपठित गद्यांश|অদেখা অনুচ্ছেদ)/iu.test(label)) return 'literature';
  if (/^(agriculture|botany)\b|^कृषि|^কৃষি/iu.test(label)) return 'biology';
  if (kind === 'book' && /विद्युत क्षेत्र|वैद्युत क्षेत्र|তড়িৎ ক্ষেত্র|आवेश|আধান|विद्युत धारा|তড়িৎ প্রবাহ|धारिता|ধারকত্ব|voltage and current|parallel plate capacitor|ohm[’']s law/iu.test(label)) return 'physics';
  if (/^(probability|applications? of derivatives|अवकलज|कलन|ক্যালকুলাস|प्रायिकता|সম্ভাবনা)/iu.test(label)) return 'mathematics';
  if (/(?:^|:)(?:hindi|urdu|sanskrit|bengali)\b|हिन्दी|हिंदी|বাংলা/iu.test(label)) return 'language';
  if (/(?:^|:)sociology\b|समाजशास्त्र|সমাজবিজ্ঞান/iu.test(label)) return 'sociology';
  if (/गणित|গণিত/u.test(label)) return 'mathematics';
  if (/भौतिक|পদার্থ/u.test(label)) return 'physics';
  if (/जीव|জীব/u.test(label)) return 'biology';
  if (/रसायन|রসায়ন/u.test(label)) return 'chemistry';
  return subjects.get(kind) || (activities.has(activity) ? activity : 'library');
}
