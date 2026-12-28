/* Presentation-only subject recognition for original interface glyphs.
 * Curriculum titles and IDs remain authoritative; no text is baked into art. */
const families = [
  [/^reading\b|curriculum-reading/, 'reading', 'blue'],
  [/^practice\b/, 'practice', 'blue'],
  [/^(accountancy|accounting|bookkeeping|ledger)\b/, 'accountancy', 'orange'],
  [/^(business|commerce|entrepreneur)/, 'business', 'rose'],
  [/^(economics|economy)\b/, 'economics', 'orange'],
  [/^(mathematics|maths|math|applied-mathematics|arithmetic|algebra|geometry|trigonometry|calculus|statistics|quadratic|number|fraction)/, 'mathematics', 'violet'],
  [/^(physics|physical-science)\b|electric|electrostatic|magnet|optics|mechanics|quantum/, 'physics', 'blue'],
  [/^(chemistry|chemical)\b/, 'chemistry', 'blue'],
  [/^(biology|biological-science|botany|zoology|biotechnology|life-science)\b/, 'biology', 'green'],
  [/^(science|general-science)\b/, 'chemistry', 'blue'],
  [/^(social-science|social-studies|geography|sociology)\b/, 'social', 'teal'],
  [/^(history|archaeology)\b/, 'history', 'orange'],
  [/^(political-science|civics|legal|law)\b/, 'civics', 'violet'],
  [/^(computer|informatics|artificial-intelligence|information-technology|coding|programming)\b/, 'computer', 'blue'],
  [/^(english|hindi|sanskrit|bengali|urdu|tamil|telugu|marathi|gujarati|assamese|punjabi|odia|malayalam|kannada|language)\b/, 'language', 'rose'],
  [/^psychology\b/, 'psychology', 'rose'],
  [/^(art|painting|fine-arts|design|fashion)\b/, 'arts', 'violet'],
  [/^(music|dance|performing)\b/, 'music', 'rose'],
  [/^(physical-education|yoga|sports|health)\b/, 'physical', 'green'],
  [/^(home-science|nutrition)\b/, 'home', 'green'],
];

const exact = new Map([
  ['reading', { id: 'reading', tone: 'blue' }],
  ['practice', { id: 'practice', tone: 'blue' }],
]);

export function subjectGlyphProfile(subject = '') {
  const source = String(subject ?? '').trim();
  if (!source) return { id: 'book', tone: 'neutral' };
  const slug = source.split(':').at(-1).trim().toLowerCase().replace(/[\s_]+/g, '-');
  const known = exact.get(slug);
  if (known) return known;
  const match = families.find(([pattern]) => pattern.test(slug) || pattern.test(source.toLowerCase()));
  return match ? { id: match[1], tone: match[2] } : { id: 'book', tone: 'neutral' };
}
