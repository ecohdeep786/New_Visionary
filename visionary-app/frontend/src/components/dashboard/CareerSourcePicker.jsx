import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import ProductAction from '@/components/ui/ProductAction';
import { useCareerAction } from '@/hooks/useCareerAction';

export function BuildPinPicker({ t, scope, client, sources, pin, onChange, readOnly }) {
  const [projects, setProjects] = useState(sources.projects);
  const [nextProject, setNextProject] = useState(sources.nextProject);
  const action = useCareerAction();
  const projectId = pin?.projectId;
  const [after, setAfter] = useState(null);
  const versions = useQuery({
    queryKey: [...scope, 'career-versions', projectId, after],
    queryFn: ({ signal }) => client.revisions(projectId, after, signal),
    enabled: Boolean(projectId), retry: false,
  });
  const visible = [ ...new Map(projects.filter(item => item.revision > 0).map(item => [item.id, item])).values() ];
  const known = visible.some(item => item.id === projectId);
  const revisions = versions.data?.items ?? [];
  async function moreProjects() {
    await action.run(nextProject, async () => {
      const next = await client.sources({ project: nextProject });
      setProjects(existing => [...existing, ...next.projects]);
      setNextProject(next.nextProject);
    });
  }
  return <div className="grid gap-3 min-w-0">
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1 text-sm font-medium">{t('Build project')}
        <select className="v-field" value={projectId ?? ''} disabled={readOnly} onChange={event => {
          const selected = visible.find(item => item.id === event.target.value);
          setAfter(null);
          onChange(selected ? { projectId: selected.id, revision: selected.revision } : null);
        }}>
          <option value="">{t('Choose a project')}</option>
          {projectId && !known && <option value={projectId}>{versions.data?.title ?? t('Saved project')}</option>}
          {visible.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
        </select>
      </label>
      {pin && <label className="grid gap-1 text-sm font-medium">{t('Saved revision')}
        <select className="v-field" value={pin.revision} disabled={readOnly}
          onChange={event => onChange({ ...pin, revision: Number(event.target.value) })}>
          {!revisions.some(item => item.revision === pin.revision) &&
            <option value={pin.revision}>{t('Revision {number}', { number: pin.revision })}</option>}
          {revisions.map(item => <option key={item.revision} value={item.revision}>{t('Revision {number}', { number: item.revision })}</option>)}
        </select>
      </label>}
    </div>
    <div className="flex flex-wrap gap-2">
      {nextProject && <ProductAction busy={action.pending} onClick={moreProjects}>{t('More projects')}</ProductAction>}
      {versions.data?.next && <ProductAction onClick={() => setAfter(versions.data.next)}>{t('Older revisions')}</ProductAction>}
      {after && <ProductAction onClick={() => setAfter(null)}>{t('Latest revisions')}</ProductAction>}
      {versions.isError && <ProductAction onClick={() => versions.refetch()}>{t('Retry revisions')}</ProductAction>}
    </div>
    {action.notice && <p role="alert">{t(action.notice)}</p>}
  </div>;
}

export function LessonSourcePicker({ t, client, sources, id, onChange, readOnly }) {
  const [lessons, setLessons] = useState(sources.lessons);
  const [nextLesson, setNextLesson] = useState(sources.nextLesson);
  const action = useCareerAction();
  async function moreLessons() {
    await action.run(nextLesson, async () => {
      const next = await client.sources({ lesson: nextLesson });
      setLessons(existing => [...new Map([...existing, ...next.lessons].map(item => [item.id, item])).values()]);
      setNextLesson(next.nextLesson);
    });
  }
  return <div className="grid gap-3">
    <label className="grid gap-1 text-sm font-medium">{t('Saved lesson')}
      <select className="v-field" value={id ?? ''} disabled={readOnly} onChange={event => onChange(event.target.value || null)}>
        <option value="">{t('Choose a lesson')}</option>
        {id && !lessons.some(lesson => lesson.id === id) && <option value={id}>{t('Saved lesson')}</option>}
        {lessons.map(lesson => <option key={lesson.id} value={lesson.id}>{lesson.title}</option>)}
      </select>
    </label>
    {nextLesson && <ProductAction className="justify-self-start" busy={action.pending} onClick={moreLessons}>{t('More lessons')}</ProductAction>}
    {action.notice && <p role="alert">{t(action.notice)}</p>}
  </div>;
}
