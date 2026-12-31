import { publishedReleaseId, publishedTopicId, curriculumReference, sameCurriculum } from './classroomCurriculum.js';

export function lessonTopic(params) {
  if (params.has('lesson') || (!params.has('release') && !params.has('topic'))) return null;
  const releaseId = params.get('release'), topicId = params.get('topic');
  if (!publishedReleaseId(releaseId) || !publishedTopicId(topicId)) return { invalid: true };
  return { releaseId, topicId, after: null, query: '' };
}

// Read back both the title and the server-approved curriculum reference before
// showing the editor. Never turn an unconfirmed selection into a blank lesson.
export async function createLessonDraft(client, title, material, commandId, instructions='') {
  const curriculum = curriculumReference(material?.reference);
  if (material && !curriculum) throw new Error('Unconfirmed curriculum');
  const receipt = await client.createPreparation({ title, instructions, curriculum, editorPosition: null, commandId });
  const saved = await client.preparation(receipt.id);
  if (saved.id !== receipt.id || saved.draft.revision !== receipt.revision || saved.draft.value.title !== title ||
      (saved.draft.value.instructions ?? '') !== instructions ||
      !sameCurriculum(saved.draft.value.curriculum ?? null, curriculum)) {
    throw new Error('The saved lesson draft could not be confirmed.');
  }
  return saved;
}
