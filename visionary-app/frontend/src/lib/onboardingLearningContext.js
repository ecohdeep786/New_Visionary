/** User-entered setup context only; this never supplies an official subject list. */
export function onboardingLearningContext(user) {
  const clean = value => typeof value === 'string' ? value.trim().slice(0, 100) || undefined : undefined;
  const stage = clean(user.education_stage)?.slice(0, 40);
  const higher = stage === 'higher_ed';
  const exam = !['higher_ed', 'professional'].includes(stage) ? clean(user.target_exam)?.slice(0, 60) : undefined;
  const institution = clean(user.institution_name) || (higher ? clean(user.institution_type) : undefined);
  const classLevel = higher
    ? [clean(user.degree_program), clean(user.semester)].filter(Boolean).join(' · ').slice(0, 100) || undefined
    : stage === 'professional' ? undefined : clean(user.grade_level);
  const board = higher ? institution : stage === 'competitive' ? exam : stage === 'professional' ? undefined : clean(user.board);
  const subjects = Array.isArray(user.subjects) ? [...new Set(user.subjects.map(clean).filter(Boolean))] : [];
  // A state board only applies to school or competitive study. A Student
  // returning from Independent learning keeps no inherited school syllabus.
  const state = ['school', 'competitive'].includes(stage) && clean(user.board) === 'State' ? clean(user.state)?.slice(0, 80) || undefined : undefined;
  const medium = ['school', 'competitive', 'vocational', 'higher_ed'].includes(stage) ? clean(user.medium)?.slice(0, 60) || undefined : undefined;
  if (!stage && !board && !classLevel && !exam && !subjects.length) return undefined;
  // Student setup stores its Independent learning choice under the legacy professional value.
  const learningStage = user.identity === 'student' && stage === 'professional' ? 'independent' : stage;
  return { stage: learningStage, exam, institution, board, classLevel, subjects,
    ...(state ? { state } : {}), ...(medium ? { medium } : {}) };
}

/** Compact, source-faithful setup context for the first-use Home orientation. */
export function learningSetupContextParts(context) {
  if (!context) return [];
  const values = [];
  if (context.stage === 'school') {
    if (context.classLevel) values.push(context.classLevel);
    const board = context.board === 'State' && context.state ? `${context.state} State Board` : context.board;
    if (board) values.push(board);
    if (context.medium) values.push(context.medium);
  } else if (context.stage === 'competitive') {
    if (context.exam) values.push(context.exam);
    if (context.classLevel && context.classLevel !== context.exam) values.push(context.classLevel);
    if (context.medium) values.push(context.medium);
  } else if (context.stage === 'higher_ed' || context.stage === 'higher-education') {
    if (context.classLevel) values.push(context.classLevel);
    if (context.institution && context.institution !== context.classLevel) values.push(context.institution);
  } else if (context.stage === 'vocational') {
    if (context.classLevel) values.push(context.classLevel);
    if (context.board) values.push(context.board);
    if (context.medium) values.push(context.medium);
  }
  return values.filter(Boolean).slice(0, 3);
}

export function learningSetupContextLabel(context) {
  return learningSetupContextParts(context).join(' · ');
}
