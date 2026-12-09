const learningLocales: Record<string, string> = { english: 'en', hindi: 'hi', bengali: 'bn', 'हिन्दी': 'hi', 'हिंदी': 'hi', 'বাংলা': 'bn' };
const categoryFields: Record<string, string> = {
  student: 'education_stage', teacher: 'teacher_category', professional: 'education_stage', parent: 'child_stage', organization: 'org_type',
};

export function modelProfile(profile: Record<string, unknown>) {
  const category = typeof profile.identity === 'string' ? profile.identity : '';
  const subcategory = profile[categoryFields[category]];
  const preference = profile.learning_language || profile.preferred_language;
  const language = typeof preference === 'string' ? preference.trim().toLowerCase() : '';
  const locale = Object.hasOwn(learningLocales, language) ? learningLocales[language]
    : /^[a-z]{2,3}(?:-[a-z0-9]{2,8}){0,3}$/.test(language) ? language : 'en';
  return { category, subcategory: typeof subcategory === 'string' && subcategory.trim() ? subcategory : null, locale };
}
