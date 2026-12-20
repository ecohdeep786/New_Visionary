// Take a snapshot of the teacher-facing editor's student-visible text only.
// Leave out solutions, scoring, notes, people, and all unpublished metadata.
export function teachingSlides({ title, instructions, checks = [] }, formatted = false) {
  const pages = [];
  if (title?.trim()) pages.push({ kind: 'title', text: title.trim() });
  const text = instructions?.trim();
  if (text) {
    // Keep lists and inline formatting in an assignment together.
    const paragraphs = formatted ? [text] : text.split(/\r?\n(?:[ \t]*\r?\n)+/u);
    for (const paragraph of paragraphs) {
      if (paragraph.trim()) pages.push({ kind: 'instruction', text: paragraph.trim() });
    }
  }
  for (const question of checks) {
    if (question.prompt?.trim()) pages.push({ kind: 'question', text: question.prompt.trim() });
  }
  return pages;
}
