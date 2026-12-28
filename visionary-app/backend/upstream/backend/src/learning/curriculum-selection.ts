export type CurriculumContextKind = 'school' | 'exam' | 'higher_ed' | 'professional';

export type CurriculumSelection = {
  kind: CurriculumContextKind;
  board?: string;
  state?: string;
  classLevel?: string;
  exam?: string;
  medium: string;
  subjectInterests: string[];
};

const languages: Record<string, string> = {
  English: 'en', Hindi: 'hi', Bengali: 'bn', Tamil: 'ta', Telugu: 'te',
  Kannada: 'kn', Malayalam: 'ml', Marathi: 'mr', Gujarati: 'gu', Punjabi: 'pa',
  Urdu: 'ur', Odia: 'or', Assamese: 'as', Others: 'und',
};

// Only confirmed authority mappings belong here. An unmapped state never falls
// back to a generic or national-board curriculum.
const stateAuthorities: Record<string, string> = {
  'Andhra Pradesh': 'AP-BSE',
  Assam: 'AS-ASSEB',
  Bihar: 'BR-BSEB',
  Chhattisgarh: 'CG-CGBSE',
  Goa: 'GA-GBSHSE',
  Haryana: 'HR-BSEH',
  'Himachal Pradesh': 'HP-BOSE',
  Karnataka: 'KA-KSEEB',
  Kerala: 'KL-BPE',
  'Madhya Pradesh': 'MP-BSE',
  Maharashtra: 'MH-MSB',
  Meghalaya: 'ML-MBOSE',
  Mizoram: 'MZ-MBSE',
  Nagaland: 'NL-NBSE',
  Odisha: 'OD-BSE',
  Punjab: 'PB-PSEB',
  Rajasthan: 'RJ-BSER',
  'Tamil Nadu': 'TN-SCB',
  Telangana: 'TG-BSE',
  Tripura: 'TR-TBSE',
  'Uttar Pradesh': 'UP-MSP',
  Uttarakhand: 'UK-UBSE',
  'West Bengal': 'WBBSE',
};

const seniorSecondaryAuthorities: Record<string, string> = {
  Telangana: 'TG-BIE',
  'West Bengal': 'WB-WBCHSE',
};

const openSchoolAuthorities = new Map([
  ['NIOS', { board: 'NIOS', classLevels: ['Class 10', 'Class 12'] }],
  ['Assam State Open School', { board: 'AS-ASOS', state: 'Assam', classLevels: ['Class 12'] }],
  ['BOSSE', { board: 'SK-BOSSE', state: 'Sikkim', classLevels: ['Class 10', 'Class 12'] }],
]);

const text = (value: unknown, maximum = 120) => typeof value === 'string' ? value.trim().slice(0, maximum) : '';

export function curriculumMedium(value: unknown): string {
  const label = text(value, 40) || 'English';
  return languages[label] || 'und';
}

export function curriculumClassLevel(value: unknown): string | undefined {
  const match = /^Class ([1-9]|1[0-2])$/.exec(text(value, 20));
  return match ? `Class ${Number(match[1])}` : undefined;
}

export function curriculumGradeName(classLevel: string): string {
  const match = /^Class ([1-9]|1[0-2])$/.exec(classLevel);
  if (!match) throw new Error('Invalid curriculum class level.');
  const number = Number(match[1]);
  const suffix = number === 1 ? 'st' : number === 2 ? 'nd' : number === 3 ? 'rd' : 'th';
  return `${number}${suffix}`;
}

export function curriculumSelectionKey(selection: Omit<CurriculumSelection, 'subjectInterests'>): string {
  return JSON.stringify([
    selection.kind, selection.board || '', selection.state || '',
    selection.classLevel || '', selection.exam || '', selection.medium,
  ]);
}

export function curriculumReleaseSelection(release: {
  kind: CurriculumContextKind; board?: string | null; state?: string | null;
  classLevel?: string | null; exam?: string | null; medium: string;
}): Omit<CurriculumSelection, 'subjectInterests'> {
  return {
    kind: release.kind,
    ...(release.board ? { board: release.board } : {}),
    ...(release.state ? { state: release.state } : {}),
    ...(release.classLevel ? { classLevel: release.classLevel } : {}),
    ...(release.exam ? { exam: release.exam } : {}),
    medium: release.medium,
  };
}

export function canonicalCurriculumSelection(profile: Record<string, unknown>): CurriculumSelection | null {
  const identity = text(profile.identity, 30);
  const stage = text(profile.education_stage, 40);
  const subjects = Array.isArray(profile.subjects)
    ? [...new Set(profile.subjects.map(item => text(item, 100)).filter(Boolean))].slice(0, 20)
    : [];
  const medium = curriculumMedium(profile.medium || profile.preferred_language);

  if (identity === 'student' && stage === 'school') {
    const selectedBoard = text(profile.board, 60);
    const classLevel = curriculumClassLevel(profile.grade_level);
    if (!classLevel) return null;
    const openSchool = openSchoolAuthorities.get(selectedBoard);
    if (openSchool) {
      if (!openSchool.classLevels.includes(classLevel)) return null;
      return { kind: 'school', board: openSchool.board, ...(openSchool.state ? { state: openSchool.state } : {}),
        classLevel, medium, subjectInterests: subjects };
    }
    if (!['CBSE', 'CISCE', 'IB', 'Cambridge', 'State'].includes(selectedBoard)) return null;
    const state = selectedBoard === 'State' ? text(profile.state, 80) : '';
    if (selectedBoard === 'State' && !state) return null;
    const stateAuthority = ['Class 11', 'Class 12'].includes(classLevel)
      ? seniorSecondaryAuthorities[state] || stateAuthorities[state]
      : stateAuthorities[state];
    return {
      kind: 'school', board: selectedBoard === 'State'
        ? stateAuthority || 'State'
        : selectedBoard,
      ...(state ? { state } : {}), classLevel, medium, subjectInterests: subjects,
    };
  }
  if (identity === 'student' && stage === 'competitive') {
    const exam = text(profile.target_exam, 80);
    return exam ? { kind: 'exam', exam, medium, subjectInterests: subjects } : null;
  }
  if (identity === 'student' && stage === 'higher_ed') {
    return { kind: 'higher_ed', medium, subjectInterests: subjects };
  }
  if (identity === 'professional' || identity === 'student' && stage === 'professional') {
    return { kind: 'professional', medium, subjectInterests: subjects };
  }
  return null;
}
