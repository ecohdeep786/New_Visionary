import { useEffect, useId, useRef, useState } from 'react';
import { Check, Palette } from 'lucide-react';
import ClassBanner from '@/components/ui/ClassBanner';
import SubjectCover from '@/components/ui/SubjectCover';
import ProductAction from '@/components/ui/ProductAction';
import { coverDesigns, coverTints } from '@/lib/classCover';
import { useClassroomCommand } from '@/hooks/useClassroomCommand';
import ClassCoverPhoto from './ClassCoverPhoto';

export default function ClassCoverEditor({ classroom, client, reload, t }) {
  const prompt = useRef(null);
  const title = useId();
  const action = useClassroomCommand();
  const [draft, setDraft] = useState(null);
  const [saved, setSaved] = useState(false);
  const [reading, setReading] = useState(false);
  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(false), 3200);
    return () => clearTimeout(timer);
  }, [saved]);
  const { cover, classId, name, subject } = classroom;
  if (!cover) return null;
  const choice = draft ?? cover;
  const changed = choice.design !== cover.design || choice.tint !== cover.tint || choice.photo !== cover.photo;
  const conflict = choice.revision !== cover.revision;
  function open() {
    setDraft(cover);
    setSaved(false);
    setReading(false);
    requestAnimationFrame(() => prompt.current?.showModal());
  }
  async function save() {
    const input = { design: choice.design, tint: choice.tint, expectedRevision: choice.revision, photo: choice.photo || '' };
    await action.run(JSON.stringify([classId, input]), async commandId => {
      const receipt = await client.updateCover(classId, { ...input, commandId });
      const { classroom: current } = await client.detail(classId);
      if (current.cover?.revision !== receipt.revision || current.cover.design !== choice.design ||
          current.cover.tint !== choice.tint || current.cover.photo !== choice.photo) throw Error();
      if (!prompt.current) return;
      prompt.current.close();
      setSaved(true);
      reload();
    });
  }
  return <>
    <button type="button" className="v-action-link cover-change" title={t('Edit cover')} aria-label={t('Edit cover')} onClick={open}>
      <Palette size={17} aria-hidden="true" /><span>{t('Edit cover')}</span>
    </button>
    {saved && <span className="class-saved" role="status"><Check size={16} aria-hidden="true" />{t('Class cover saved.')}</span>}
    <dialog className="class-cover-editor" ref={prompt} aria-labelledby={title}
      onCancel={event => { if (action.busy) event.preventDefault(); }} onClose={() => setDraft(null)}>
      {draft && <>
        <header>
          <button type="button" disabled={action.busy} onClick={() => prompt.current.close()}>{t('Cancel')}</button>
          <h2 id={title}>{t('Class cover')}</h2>
          <button type="button" disabled={!changed || conflict || action.busy || reading || action.readOnly} onClick={save}>
            {t(action.busy ? 'Saving…' : 'Save')}
          </button>
        </header>
        <div className="cover-options">
          <div className="cover-preview">
            <ClassBanner room={{ name, subject, cover: choice }} />
            <strong dir="auto">{name}</strong>
          </div>
          <ClassCoverPhoto t={t} disabled={action.busy} photo={choice.photo} reading={reading} setReading={setReading}
            onChange={photo => setDraft({ ...choice, photo: photo || undefined })} />
          {!choice.photo && <fieldset disabled={action.busy || reading}>
            <legend>{t('Design')}</legend>
            <div className="cover-grid">
              {Object.entries(coverDesigns).map(([design, label]) =>
                <label key={design}>
                  <input type="radio" className="sr-only" name="design" checked={design === choice.design}
                    onChange={() => setDraft({ ...choice, design })} />
                  <SubjectCover subject={subject} title={name} cover={{ ...choice, design }} />
                  <span>{t(label)}</span>
                  {design === choice.design && <Check size={16} aria-hidden="true" />}
                </label>)}
            </div>
          </fieldset>}
          {!choice.photo && <fieldset disabled={action.busy || reading}>
            <legend>{t('Color')}</legend>
            <div className="cover-colors">
              {Object.entries(coverTints).map(([tint, label]) =>
                <label key={tint} title={t(label)}>
                  <input type="radio" className="sr-only" name="tint" checked={tint === choice.tint}
                    onChange={() => setDraft({ ...choice, tint })} />
                  <span data-color={tint}>{tint === choice.tint && <Check size={17} strokeWidth={3} aria-hidden="true" />}</span>
                  <span className="sr-only">{t(label)}</span>
                </label>)}
            </div>
          </fieldset>}
          <p className="v-muted">{t('Everyone in this class will see the cover.')}</p>
          {conflict ? <ProductAction onClick={() => setDraft(cover)}>{t('Load saved cover')}</ProductAction>
            : action.notice && <p role="alert" className="v-join-error">{t(action.notice)}</p>}
        </div>
      </>}
    </dialog>
  </>;
}
