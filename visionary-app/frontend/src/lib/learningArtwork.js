const profiles = [
  { id: 'mathematics', color: 'violet', pattern: /mathematics|arithmetic|algebra|geometry|quadratic|number|गणित|अंकगणित|द्विघात|গণিত|পাটীগণিত|পাটিগণিত|দ্বিঘাত/i },
  // Match the compound subject before the generic science term in every locale.
  { id: 'social-science', color: 'ochre', pattern: /social|history|geography|civics|सामाजिक|इतिहास|भूगोल|সামাজিক|ইতিহাস|ভূগোল/i },
  { id: 'science', color: 'teal', pattern: /science|physics|chemistry|biology|electric|electrostatic|विज्ञान|भौतिकी|रसायन|वैद्युत|विद्युत|বিজ্ঞান|পদার্থবিজ্ঞান|রসায়ন|তড়িৎ/i },
];

/** Presentation-only recognition; curriculum titles and IDs remain authoritative. */
export function learningArtworkProfile(value = '') {
  const source = String(value);
  const subjectId = source.split(':').at(-1);
  const profile = profiles.find(item => item.id === subjectId)
    ?? profiles.find(item => item.pattern.test(source));
  return profile ? { id: profile.id, color: profile.color } : { id: 'learning', color: 'neutral' };
}
