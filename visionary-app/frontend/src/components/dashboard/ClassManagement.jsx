import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Archive, ArchiveRestore, ArrowDownToLine, ArrowUpToLine, ChevronRight, Copy, Ellipsis, Pencil, Trash2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import ProductAction from '@/components/ui/ProductAction';
import SubjectCover from '@/components/ui/SubjectCover';
import { useClassroomCommand } from '@/hooks/useClassroomCommand';
import { classroomLink } from '@/services/classroomClient';
import './assignment-materials.css';

const actions = {
  edit: ['Edit class', Pencil], copy: ['Copy class', Copy], first: ['Move to top', ArrowUpToLine],
  last: ['Move to bottom', ArrowDownToLine], archive: ['Archive class', Archive], trash: ['Move to Trash', Trash2], restore: ['Restore class', ArchiveRestore],
};

export function ClassActions({ row, first, last, client, t, onChange }) {
  const action = useClassroomCommand();
  const ref = useRef(null), heading = useRef(null), title = useId();
  const [phase, setPhase] = useState('');
  const [name, setName] = useState(''), [subject, setSubject] = useState('');
  const navigate = useNavigate();
  const fields = phase === 'edit' || phase === 'copy';
  const locked = action.busy || action.readOnly;
  const open = current => {
    action.clearNotice();
    setPhase(current);
    setName(current === 'copy' ? Array.from(t('Copy of {name}', { name: row.name })).reduce((value, ch) =>
      value.length + ch.length <= 100 ? value + ch : value, '') : row.name);
    setSubject(row.subject);
    if (!ref.current.open) ref.current.showModal();
  };
  useEffect(() => {
    if (ref.current?.open) (ref.current.querySelector('input') ?? heading.current)?.focus();
  }, [phase]);
  const submit = async event => {
    event.preventDefault();
    if (locked || !phase || (fields && !name.trim())) return;
    const command = { action: phase, expectedRevision: row.managementRevision,
      ...(fields && { name: name.trim(), subject: subject.trim() }) };
    await action.run(JSON.stringify(command), async commandId => {
      const result = await client.manage(row.classId, { ...command, commandId });
      if (!ref.current) return;
      ref.current.close();
      if (phase === 'copy') navigate(classroomLink(result.id, { tab: 'assignments' }));
      else onChange(phase);
    });
  };
  return <>
    <button type="button" className="class-more" aria-haspopup="dialog"
      aria-label={t(row.archived ? 'Restore {name}' : 'Manage {name}', { name: row.name })}
      onClick={() => open(row.archived ? 'restore' : '')}>
      {row.archived ? <ArchiveRestore aria-hidden="true" size={20} /> : <Ellipsis aria-hidden="true" size={22} />}
    </button>
    <dialog ref={ref} aria-labelledby={title} className="v-card v-classroom-dialog v-material-sheet"
      onCancel={event => { if (action.busy) event.preventDefault(); }}>
      <form className="v-materials class-settings" onSubmit={submit}>
        <div className="class-settings-title">
          <SubjectCover subject={fields ? subject : row.subject} title={fields ? name : row.name} cover={row.cover} />
          <div>
            <h2 id={title} ref={heading} tabIndex={-1} dir="auto">{phase ? t(actions[phase][0]) : row.name}</h2>
            <p className="v-muted" dir="auto">{phase ? row.name : row.subject}</p>
          </div>
        </div>
        {!phase && <div className="class-choices">
          {Object.entries(actions).map(([key, [label, Icon]]) =>
            key === 'restore' || (first && key === 'first') || (last && key === 'last') ? null :
              <button key={key} type="button" disabled={locked} onClick={() => open(key)}>
                <Icon size={19} strokeWidth={1.75} aria-hidden="true" />{t(label)}<ChevronRight size={16} aria-hidden="true" />
              </button>)}
        </div>}
        {fields && <>
          <label>{t('Class name')}<input required maxLength={100} className="v-field" value={name}
            disabled={locked} onChange={e => setName(e.target.value)} /></label>
          <label>{t('Subject (optional)')}<input maxLength={100} className="v-field" value={subject}
            disabled={locked} onChange={e => setSubject(e.target.value)} /></label>
        </>}
        {phase === 'copy' && <>
          <p className="v-muted">{t('Assignments become drafts with no dates. The new class has its own code and no students or grades.')}</p>
          <p>{t('Live documents stay in the original class. Attach them again before publishing.')}</p>
        </>}
        {phase === 'archive' && <p>{t('Access pauses for everyone. You can restore the class, its students and their work at any time.')}</p>}
        {phase === 'trash' && <p>{t('Students lose access. You can recover this class and its work from Trash.')}</p>}
        {phase === 'restore' && <p>{t('Students will regain access to their class and saved work.')}</p>}
        {(phase === 'first' || phase === 'last') && <p>{t('This changes the order on your Home and Classes pages.')}</p>}
        {action.notice && <p role="alert">{t(action.notice)}</p>}
        <div className="v-classroom-actions v-material-actions">
          <ProductAction disabled={action.busy} onClick={() => ref.current.close()}>{t('Cancel')}</ProductAction>
          {phase && <ProductAction variant={phase==='trash'?'danger':'primary'} type="submit" busy={action.busy}
            disabled={locked || (fields && !name.trim())}>{t(phase === 'edit' ? 'Save changes' : actions[phase][0])}</ProductAction>}
        </div>
      </form>
    </dialog>
  </>;
}

export function ArchivedClasses({ client, t, onChange, trash=false }) {
  const [list, setList] = useState(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const request = useRef(null);
  const panel = useRef(null);
  const load = useCallback(async (after = null) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setFailed(false); setLoading(true);
    if (!after) setList(null);
    try {
      const result = await client.list(after, controller.signal, true);
      if (!controller.signal.aborted) setList(prev => after ? { ...result, items: [...prev.items, ...result.items] } : result);
    } catch { if (!controller.signal.aborted) setFailed(true); }
    finally { if (!controller.signal.aborted) setLoading(false); }
  }, [client]);
  useEffect(() => {
    const refresh = () => { if (panel.current?.open) void load(); };
    window.addEventListener('visionary:classroom-changed', refresh);
    return () => {
      window.removeEventListener('visionary:classroom-changed', refresh);
      request.current?.abort();
    };
  }, [load]);
  const rows=list?.items.filter(row=>Boolean(row.trashed)===trash);
  return <details ref={panel} className="archived-classes" onToggle={event => {
    if (event.currentTarget.open) void load();
    else request.current?.abort();
  }}>
    <summary>{trash?<Trash2 aria-hidden="true" size={18}/>:<Archive aria-hidden="true" size={18} />}{t(trash?'Trash':'Archived classes')}<ChevronRight aria-hidden="true" size={17} /></summary>
    {loading && <p role="status">{t('Checking your classes…')}</p>}
    {failed && <><p role="alert">{t('The classroom could not be loaded.')}</p>
      <ProductAction onClick={() => load()}>{t('Try again')}</ProductAction></>}
    {rows?.length === 0 && !list.nextAfter && <p className="v-muted" role="status">{t(trash?'Trash is empty.':'No archived classes.')}</p>}
    {rows?.length > 0 && <ul className="v-class-tasks">{rows.map(row => <li key={row.classId} className="managed-class">
      <div className="class-settings-title">
        <SubjectCover subject={row.subject} title={row.name} cover={row.cover} />
        <div><strong dir="auto">{row.name}</strong><p className="v-muted" dir="auto">{row.subject}</p></div>
      </div>
      <ClassActions row={row} client={client} t={t} onChange={onChange} />
    </li>)}</ul>}
    {list?.nextAfter && !failed && <ProductAction busy={loading} onClick={() => load(list.nextAfter)}>{t('Load more classes')}</ProductAction>}
  </details>;
}
