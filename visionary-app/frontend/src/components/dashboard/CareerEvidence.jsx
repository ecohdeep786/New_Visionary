import { useState } from 'react';
import { useCareerAction } from '@/hooks/useCareerAction';
import { BuildPinPicker, LessonSourcePicker } from '@/components/dashboard/CareerSourcePicker';
import ProductAction from '@/components/ui/ProductAction';

export default function CareerEvidence({ t, client, scope, id, draft, ready, panel, reload }) {
  const { evidence } = draft.value;
  const [kind, setKind] = useState(evidence.source?.kind ?? 'project');
  const [history, setHistory] = useState(panel.history);
  const submit = useCareerAction();
  const paging = useCareerAction();
  const write = patch => draft.setValue(current => ({ ...current, evidence: { ...current.evidence, ...patch } }));
  function selectKind(event) {
    setKind(event.target.value);
    write({ source: null });
  }
  async function add() {
    const expectedRevision = draft.saved.revision;
    await submit.run('evidence:' + expectedRevision, async commandId => {
      await client.addEvidence(id, { ...evidence, expectedRevision, commandId });
      await reload();
    });
  }
  function more() {
    void paging.run(history.next, async () => {
      const next = await client.evidence(id, history.next);
      setHistory({ ...next, items: [...history.items, ...next.items] });
    });
  }
  return <>
    <div className="v-card grid gap-4">
      <h2 className="text-lg font-semibold">{t('Skill evidence')}</h2>
      <label className="grid gap-1 text-sm font-medium">{t('Evidence source')}
        <select className="v-field" value={kind} onChange={selectKind}>
          <option value="project">{t('Build revision')}</option>
          <option value="lesson">{t('Saved lesson')}</option>
        </select>
      </label>
      {kind === 'project'
        ? <BuildPinPicker t={t} scope={scope} client={client} sources={panel.sources}
          pin={evidence.source?.kind === 'project' ? { projectId: evidence.source.id, revision: evidence.source.revision } : null}
          onChange={pin => write({ source: pin && { kind: 'project', id: pin.projectId, revision: pin.revision } })} />
        : <LessonSourcePicker t={t} client={client} sources={panel.sources}
          id={evidence.source?.kind === 'lesson' ? evidence.source.id : null}
          onChange={lesson => write({ source: lesson && { kind: 'lesson', id: lesson } })} />}
      <label className="grid gap-1 text-sm font-medium">{t('Evidence note')}
        <textarea className="v-field" rows={4} maxLength={1500} value={evidence.note} onChange={event => write({ note: event.target.value })} />
      </label>
      <ProductAction className="justify-self-start" variant="primary" busy={submit.pending}
        disabled={!evidence.source || !ready} onClick={add}>{t('Add evidence')}</ProductAction>
      {submit.notice && <p role="alert">{t(submit.notice)}</p>}
    </div>
    <section className="v-card grid gap-3" aria-label={t('Saved evidence')}>
      <h2 className="text-lg font-semibold">{t('Saved evidence')}</h2>
      {history.items.length ? <ol className="grid gap-3">{history.items.map(item => <li key={item.id} className="v-notice grid gap-1">
        <h3 className="font-semibold">{item.title}</h3>
        <p className="v-muted text-sm">{item.kind === 'project' ? t('Revision {number}', { number: item.sourceRevision }) : t('Saved lesson')}</p>
        {item.note && <p className="v-classroom-prose">{item.note}</p>}
        <ProductAction className="justify-self-start" variant="quiet"
          to={(item.kind === 'project' ? '/dashboard/build?' : '/dashboard/learn?') +
            new URLSearchParams(item.kind === 'project' ? { artifact: item.sourceId, revision: item.sourceRevision } : { session: item.sourceId })}>
          {t(item.kind === 'project' ? 'Open in Build' : 'Open lesson')}
        </ProductAction>
      </li>)}</ol> : <p className="v-muted">{t('No evidence saved yet.')}</p>}
      {history.next && <ProductAction className="justify-self-start" busy={paging.pending} onClick={more}>{t('Older evidence')}</ProductAction>}
      {paging.notice && <p role="alert">{t(paging.notice)}</p>}
    </section>
  </>;
}
