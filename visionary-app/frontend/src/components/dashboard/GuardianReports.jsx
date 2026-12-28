import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import ClassroomDraftStatus from '@/components/dashboard/ClassroomDraftStatus';
import { useClassroomDraft } from '@/hooks/useClassroomDraft';
import { useCareerAction } from '@/hooks/useCareerAction';
import { guardianAccessLost, guardianRoute, guardianSections } from '@/services/guardianClient';
import { WorkspaceWriteContext, workspaceWriteAllowed } from '@/lib/workspaceWrites';
import { displayDate } from './GuardianConnections';

const sections = {
  learning: { title: 'What was explored', question: 'How many lessons were started?', unit: 'Lessons started', metric: 'lessons',
    detail: 'Active learning sessions started in this period.' },
  practice: { title: 'Practice focus', question: 'How many learning checks were passed?', unit: 'Sessions with a passed check', metric: 'passed',
    detail: 'Sessions from this period with a passed learning check at the time of capture.' },
  updates: { title: 'Teacher updates', question: 'How many teacher reviews were released?', unit: 'Released classroom reviews', metric: 'reviews',
    detail: 'Classroom reviews released to the learner in this period.' },
};
const draftCopy = text => ({
  'Save draft': 'Save report position',
  'Unsaved changes': 'Saving your place shortly',
  'Load saved draft': 'Load saved position',
  'Keep my edits': 'Keep this position',
  'This draft changed on another device.': 'Your report position changed on another device.',
})[text] ?? text;

function savedPosition(report) {
  const saved = report.position;
  const value = saved && { linkId: saved.linkId, snapshotId: saved.snapshotId, section: saved.section,
    scrollTop: saved.scrollTop, prompt: saved.prompt, questionId: saved.questionId };
  return { revision: report.positionRevision, value };
}

function ReportBody({ page, client, selection, locale, action, changed }) {
  const { link, report, periods, questions } = page.report;
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const requested = search.get('section');
  const stored = useMemo(() => savedPosition(page.report), [page.report]);
  const initial = useMemo(() => page.report.currentView === false ? { ...stored, value: null } : stored,
    [page.report.currentView, stored]);
  const [earlier, setEarlier] = useState(null);
  const paging = useCareerAction();
  const entering = useRef(true);
  const savingQuestion = useRef(false);
  const writeStatus = useContext(WorkspaceWriteContext);
  const recheckSharing = failure => {
    if (guardianAccessLost(failure)) void changed();
    throw failure;
  };

  const fallback = {
    linkId: link.id, snapshotId: report.id,
    section: guardianSections.includes(requested) ? requested : stored.value?.section ?? 'learning',
    scrollTop: stored.value && (!requested || requested === stored.value.section) ? stored.value.scrollTop : 0,
    prompt: stored.value?.prompt ?? null,
    questionId: selection.question ?? stored.value?.questionId ?? null,
  };
  const draft = useClassroomDraft(initial, {
    write: (value, commandId, expectedRevision) => client.position({ ...value, commandId, expectedRevision }).catch(recheckSharing),
    read: async () => {
      const latest = await client.reports(link.id, report.id).catch(recheckSharing);
      if (!latest.report) {
        void changed();
        throw Error('The report is unavailable.');
      }
      return savedPosition(latest);
    },
    followSaved: true,
  });
  const value = entering.current ? fallback : draft.value ?? fallback;
  const valueRef = useRef(value);
  valueRef.current = value;
  const section = sections[value.section];
  const formatter = new Intl.NumberFormat(locale);
  const question = page.question;

  useEffect(() => {
    if (!entering.current || draft.readOnly) return;
    entering.current = false;
    if (!initial.value || fallback.section !== initial.value.section || fallback.questionId !== initial.value.questionId) draft.setValue(fallback);
  }, [draft, fallback, initial.value]);

  useEffect(() => {
    const scroller = document.getElementById('main');
    if (!scroller) return undefined;
    scroller.scrollTop = valueRef.current.scrollTop;
    let scrollIntent = -Infinity;
    const userScrolled = () => { scrollIntent = performance.now(); };
    const scrollKey = event => {
      if (event.target === scroller && ['PageUp','PageDown','Home','End','ArrowDown','ArrowUp',' '].includes(event.key)) userScrolled();
    };
    const onScroll = () => {
      // Moving focus, restoring a position and opening the keyboard also scroll the shell.
      if (savingQuestion.current || performance.now() - scrollIntent > 1200) return;
      const top = Math.max(0, Math.min(12000, Math.round(scroller.scrollTop)));
      const selected = valueRef.current;
      if (Math.abs(top - selected.scrollTop) >= 2) draft.setValue({ ...selected, scrollTop: top });
    };
    scroller.addEventListener('wheel', userScrolled, { passive: true });
    scroller.addEventListener('touchmove', userScrolled, { passive: true });
    scroller.addEventListener('keydown', scrollKey);
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      scroller.removeEventListener('wheel', userScrolled);
      scroller.removeEventListener('touchmove', userScrolled);
      scroller.removeEventListener('keydown', scrollKey);
      scroller.removeEventListener('scroll', onScroll);
    };
  }, [value.section, draft.restoration, draft.setValue]);

  useEffect(() => {
    const saved = draft.saved.value;
    if (!saved || draft.unsettled || draft.readOnly) return;
    const route = guardianRoute('reports', { child: saved.linkId, period: saved.snapshotId, section: saved.section, question: saved.questionId });
    if (route === '/dashboard/reports?' + search.toString()) return;
    navigate(route, { replace: true, preventScrollReset: true });
  }, [draft.saved.value, draft.unsettled, draft.readOnly, navigate, search]);

  function move(event, kind) {
    const selected = event.target.value;
    const to = kind === 'child' ? { child: selected } : { child: link.id, period: selected };
    navigate(guardianRoute('reports', to));
  }
  function changeView(fields) {
    draft.setValue({ ...valueRef.current, ...fields });
  }
  const nextQuestion = earlier ? earlier.next : page.report.nextQuestion;
  function olderQuestions() {
    void paging.run(nextQuestion, async () => {
      const previous = await client.reports(link.id, report.id, undefined, nextQuestion).catch(recheckSharing);
      if (!previous.report) { await changed(); return; }
      setEarlier(current => ({
        items: [...(current?.items ?? []), ...previous.questions], next: previous.nextQuestion ?? null,
      }));
    });
  }
  function ask(event) {
    event.preventDefault();
    if (!workspaceWriteAllowed(writeStatus) || !value.prompt || draft.unsettled || draft.phase === 'conflict') return;
    const input = { snapshotId: report.id, prompt: value.prompt, expectedRevision: draft.saved.revision };
    void action.run(JSON.stringify(['ask', input]), async commandId => {
      savingQuestion.current = true;
      try {
        const receipt = await client.ask(link.id, { ...input, commandId });
        const answer = await client.question(receipt.id);
        if (answer.linkId !== link.id || answer.snapshotId !== report.id || answer.prompt !== input.prompt) throw Error();
        await draft.resolve(false);
        await changed();
      } catch (failure) {
        recheckSharing(failure);
      } finally {
        savingQuestion.current = false;
      }
    });
  }

  const children = page.list.items.some(item => item.id === link.id) ? page.list.items : [link, ...page.list.items];
  const turns = new Map([...questions, ...(earlier?.items ?? []), ...(question ? [question] : [])].map(item => [item.id, item]));
  const history = [...turns.values()].sort((a, b) => a.askedAt.localeCompare(b.askedAt) || a.id.localeCompare(b.id));
  return <>
    <ProductPanel className="grid min-w-0 gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid min-w-0 gap-1">Child
          <select className="v-field min-w-0" value={link.id} disabled={draft.readOnly} onChange={event => move(event, 'child')}>
            {children.map(item => <option key={item.id} value={item.id}>{item.learnerName ?? 'Closed connection'}</option>)}
          </select>
        </label>
        <label className="grid min-w-0 gap-1">Report period
          <select className="v-field min-w-0" value={report.id} disabled={draft.readOnly} onChange={event => move(event, 'period')}>
            {periods.map(period => <option key={period.id} value={period.id}>
              {displayDate(locale, period.from)} – {displayDate(locale, period.to)}
            </option>)}
          </select>
        </label>
      </div>
      <div className="v-notice grid gap-1">
        <p className="font-semibold">Snapshot captured {displayDate(locale, report.capturedAt)}</p>
        <p className="v-muted">These totals are fixed. Sharing ends {displayDate(locale, link.expiresAt)}.</p>
      </div>
    </ProductPanel>
    <nav className="flex flex-wrap gap-2" aria-label="Report sections">
      {guardianSections.map(key => <ProductAction key={key} disabled={draft.readOnly} onClick={() => changeView({ section: key, scrollTop: 0 })}
        variant={value.section === key ? 'primary' : 'secondary'} aria-pressed={value.section === key}>
        {sections[key].title}
      </ProductAction>)}
    </nav>
    <ProductPanel className="grid gap-3" aria-label={section.title}>
      <h2 className="text-xl font-semibold">{section.title}</h2>
      <dl><dt className="v-muted">{section.unit}</dt><dd className="text-3xl font-semibold">{formatter.format(report[section.metric])}</dd></dl>
      <p className="v-muted">{section.detail}</p>
    </ProductPanel>
    <ProductPanel className="grid min-w-0 gap-4" aria-label="Ask about this snapshot">
      <div>
        <h2 className="text-xl font-semibold">Ask about this snapshot</h2>
        <p className="v-muted mt-2">Ask about lessons, checks, or released reviews. Each answer uses the totals from this snapshot.</p>
      </div>
      <form onSubmit={ask} className="flex flex-wrap items-end gap-3">
        <label className="grid min-w-0 flex-1 basis-60 gap-1">Report question
          <select className="v-field min-w-0" value={value.prompt ?? ''} disabled={draft.readOnly} onChange={event => changeView({ prompt: event.target.value || null })}>
            <option value="">Choose a question</option>
            {guardianSections.map(key => <option key={key} value={key}>{sections[key].question}</option>)}
          </select>
        </label>
        <ProductAction type="submit" variant="primary" disabled={draft.readOnly || !value.prompt || draft.unsettled || draft.phase === 'conflict'}
          busy={action.pending}>Ask</ProductAction>
      </form>
      {history.length > 0 && <section className="grid gap-3" aria-label="Report conversation">
        <h3 className="font-semibold">Report conversation</h3>
        {nextQuestion && <ProductAction className="justify-self-start" disabled={draft.readOnly} busy={paging.pending} onClick={olderQuestions}>Older questions</ProductAction>}
        {paging.notice && <p role="alert">{paging.notice}</p>}
        <ol className="grid gap-2">
          {history.map(item => {
            const topic = sections[item.prompt];
            const selected = item.id === value.questionId;
            return <li key={item.id} className="v-notice grid gap-1" aria-label={selected ? 'Saved answer' : undefined}>
              <ProductAction variant="quiet" aria-pressed={selected} className="justify-self-start text-left"
                disabled={draft.readOnly} onClick={() => changeView({ questionId: item.id })}>{topic.question}</ProductAction>
              <p>{topic.unit} · <strong>{formatter.format(item.count ?? report[topic.metric])}</strong></p>
              <p className="v-muted text-sm">{displayDate(locale, report.from)} – {displayDate(locale, report.to)} · Snapshot captured {displayDate(locale, report.capturedAt)}</p>
            </li>;
          })}
        </ol>
      </section>}
    </ProductPanel>
    <ClassroomDraftStatus draft={draft} copy={draftCopy} leaveLabel="Leave this report?" />
  </>;
}

export default function GuardianReports({ page, client, selection, locale, action, changed }) {
  const report = page.report;
  if (report?.link.state === 'closed') return <ProductPanel className="grid gap-3">
    <h2 className="text-xl font-semibold">No longer shared</h2>
    <p className="v-muted">This connection ended. You can review your other connections.</p>
    <ProductAction className="justify-self-start" to={guardianRoute('children')}>View children</ProductAction>
  </ProductPanel>;
  if (!report?.report) return <ProductPanel className="grid gap-3">
    <h2 className="text-xl font-semibold">No shared reports yet</h2>
    <p className="v-muted">Reports appear here when a verified learner connection shares a period with you.</p>
    <ProductAction className="justify-self-start" to={guardianRoute('links')}>Manage sharing</ProductAction>
  </ProductPanel>;
  return <ReportBody key={report.report.id} {...{ page, client, selection, locale, action, changed }} />;
}
