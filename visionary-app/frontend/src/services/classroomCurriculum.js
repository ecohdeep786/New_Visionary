const releaseId = value => typeof value === 'string' && /^[a-z0-9][a-z0-9-]{0,179}$/.test(value);
const topicId = value => typeof value === 'string' && /^[A-Za-z0-9_.:~-]{1,600}$/.test(value);
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const text = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 2000;
const nullableText = value => value === null || text(value);
const languages = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;
const sourceKinds = ['syllabus', 'textbook', 'exam-notification'];
const releaseKinds = ['school', 'exam', 'higher_ed', 'professional'];

export function curriculumReference(value) {
  if (!value || !releaseId(value.releaseId) || !topicId(value.topicId) || !digest(value.digest)) return null;
  return { releaseId: value.releaseId, topicId: value.topicId, digest: value.digest };
}

export const sameCurriculum = (left, right) => !left || !right ? left === right :
  left.releaseId === right.releaseId && left.topicId === right.topicId && left.digest === right.digest;

export const curriculumCatalogSelection = params => ({
  releaseId: params.get('release'),
  topicId: params.get('topic'),
  query: (params.get('q') ?? '').trim(),
  after: params.get('after'),
});

// A new search or clear starts on the first page of the same published release.
export function topicSearchSelection(releaseId, value = '') {
  return { releaseId, topicId: null, query: String(value ?? '').trim(), after: null };
}

export function curriculumCatalogParams(selection) {
  const { releaseId, topicId, query, after } = selection;
  return new URLSearchParams({
    ...(releaseId && { release: releaseId }),
    ...(topicId && { topic: topicId }),
    ...(query && { q: query }),
    ...(after && { after }),
  });
}

const validRelease = item => releaseId(item?.id) && releaseKinds.includes(item.kind) && text(item.academicYear) &&
  Number.isSafeInteger(item.revision) && item.revision > 0 && typeof item.medium === 'string' &&
  item.medium.length <= 35 && languages.test(item.medium) && [item.board, item.grade, item.exam, item.state].every(nullableText);
const validTopic = item => topicId(item?.id) && [item.point, item.title, item.subject, item.book, item.chapter].every(text) &&
  nullableText(item.section);

function approvedUrl(value) {
  if (typeof value !== 'string' || value.length > 2048 || /[\u0000-\u0020\u007f]/u.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && Boolean(url.hostname);
  } catch { return false; }
}

function validMaterial(material) {
  const ref = curriculumReference(material?.reference);
  return Boolean(ref && validRelease(material.release) && material.release.id === ref.releaseId &&
    validTopic(material.topic) && material.topic.id === ref.topicId && text(material.source?.provider) &&
    text(material.source.version) && sourceKinds.includes(material.source.kind) && approvedUrl(material.source.officialUrl) &&
    digest(material.source.sha256) && /^\d{4}-\d{2}-\d{2}$/.test(material.source.verifiedOn));
}

export const confirmedAssignedCurriculum = value => value == null ||
  (value.status === 'ready' && validMaterial(value)) ||
  (value.status === 'unavailable' && Boolean(curriculumReference(value.reference)) &&
    value.topic === undefined && value.source === undefined && value.release === undefined);

export { releaseId as publishedReleaseId, topicId as publishedTopicId, validMaterial as validCurriculumMaterial };

export function confirmedCatalog(value, request) {
  return value.role === 'teacher' && value.releaseId === request.releaseId && value.topicId === request.topicId &&
    value.query === request.query && value.after === request.after && confirmedPublishedCatalog(value, request);
}

export function confirmedPublishedCatalog(value, request) {
  if (!value || !request || !Array.isArray(value.releases) || value.releases.length > 20 || !value.releases.every(validRelease) ||
      !Array.isArray(value.topics) || value.topics.length > 20 || !value.topics.every(validTopic)) return false;
  if (!request.releaseId) {
    return value.release === null && value.material === null && value.topics.length === 0 &&
      (value.nextAfter === null || value.releases.at(-1)?.id === value.nextAfter);
  }
  if (!validRelease(value.release) || value.release.id !== request.releaseId || value.releases.length) return false;
  if (request.topicId) {
    return validMaterial(value.material) && value.material.reference.topicId === request.topicId &&
      value.material.reference.releaseId === request.releaseId && !value.topics.length && value.nextAfter === null;
  }
  return value.material === null && (value.nextAfter === null || value.topics.at(-1)?.id === value.nextAfter);
}
