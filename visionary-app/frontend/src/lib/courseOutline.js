// Search the visible, verified outline only. Never re-order the publisher's rows.
export function matchingRows(rows, query) {
  const normalize = text => text.normalize('NFKC').toLowerCase().replace(/[\s–—-]+/gu, ' ').trim();
  const words = normalize(query).split(' ');
  return words[0] ? rows.filter(item => {
    const value = normalize(item.title);
    return words.every(word => value.includes(word));
  }) : rows;
}

// A saved topic or concept belongs to a specific book, even when two
// subjects have the same display title. Never infer a match from the title.
export function savedInBook(saved, subjectId, bookId) {
  return Boolean(subjectId && bookId && saved?.trail?.[0]?.id === subjectId && saved.trail[1]?.id === bookId);
}

// Map known topics to diagrams. Unknown titles keep their actual position in the book.
const illustrations = [
  [/relation|function(?!al)|फलन|ফাংশন/iu, 'relation'],
  [/algebra|बीजगणित|বীজগণিত/iu, 'algebra'],
  [/calculus|integral|समाकल|সমাকল/iu, 'integral'],
  [/vector|geometry|सदिश|জ্যামিতি/iu, 'vector'],
  [/linear programming|inequalit/iu, 'linear'],
  [/probability|statistic|प्रायिकता|সম্ভাবনা/iu, 'probability'],
  [/matri(ces|x)|आव्यूह|ম্যাট্রিক্স/iu, 'matrix'],
  [/determinant|सारणिक|নির্ণায়ক/iu, 'determinant'],
  [/electrostatic potential|capacitan|capacitor|धारिता|ধারকত্ব/iu, 'capacitor'],
  [/electric charge|electric field|वैद्युत आवेश|विद्युत क्षेत्र|वैद्युत क्षेत्र|তড়িৎ ক্ষেত্র/iu, 'charge'],
  [/current electricity|circuit|voltage and current|ohm[’']s law|विद्युत धारा|প্রবাহ/iu, 'circuit'],
  [/magnetism|moving charges|चुम्बक|চুম্বক/iu, 'magnet'],
  [/induction|transformer/iu, 'coil'],
  [/wave|alternating current|तरंग|তরঙ্গ/iu, 'wave'],
  [/optic|reflection|refraction|प्रकाश|আলো/iu, 'light'],
  [/atom|nuclei|nuclear|परमाणु|পরমাণু/iu, 'atom'],
  [/genetic|inheritance|molecular basis|आनुवंशि|জিন/iu, 'dna'],
  [/ecolog|ecosystem|plant|flower|environment|biodiversity|पादप|উদ্ভিদ/iu, 'leaf'],
  [/molecule|organic|compound|hydrocarbon|carbon|alcohol|amine|ketone|aldehyde|ether/iu, 'molecule'],
];
const science = {
  mathematics: ['wave','relation','algebra','integral','vector','linear','probability','matrix','determinant'],
  physics: ['wave','charge','capacitor','circuit','magnet','coil','light','atom','vector'],
  chemistry: ['molecule','atom','circuit'],
  biology: ['dna','leaf','molecule'],
};

export function chapterDiagram(title, kind) {
  if (!Object.hasOwn(science, kind)) return null;
  if (kind === 'mathematics' && /trigonomet|त्रिकोणमित|ত্রিকোণমিত/iu.test(title)) return 'wave';
  return illustrations.find(([pattern, plot]) => science[kind].includes(plot) && pattern.test(title))?.[1] ?? null;
}

export function hasPrintedNumber(rows) {
  return rows.some(row => /^(?:(?:chapter|unit|part)\s*[-–:]?\s*[\dIVX]+\b|\d+\s*[.):–-])/iu.test(row.title));
}
