import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { onlineManager, useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronLeft, ChevronRight, CircleCheck, Clock, ClipboardPaste, Copy, Eye, EyeOff, Laptop, Monitor, Plus, Smartphone, Tablet, UserRoundPlus } from 'lucide-react';
import ReadRecovery from './ReadRecovery';
import { WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import { Link, useMatch, useNavigate } from 'react-router-dom';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import ProductAction from '@/components/ui/ProductAction';
import ProfileAvatar, { AvatarFace } from '@/components/ProfileAvatar';
import { useAuth } from '@/lib/AuthContext';
import { classCodeDigits, pastedClassCode } from '@/lib/classCode';
import { useClassroomClient } from '@/hooks/useClassroomClient';
import { useClassroomCommand } from '@/hooks/useClassroomCommand';
import { classroomAvatarHue, classroomDeviceKind, classroomDeviceName } from '@/lib/classroomDevice';
import { classroomCopy } from '@/lib/classroomCopy';
import { classroomLink, selectedClassListLink } from '@/services/classroomClient';
import ClassCreationPreview from './ClassCreationPreview';
import SubjectCover from '@/components/ui/SubjectCover';

const subscribeOnline = notify => onlineManager.subscribe(notify);
const isOnline = () => onlineManager.isOnline();
const initiallyOnline = () => true;

function DeviceIcon({ device, size = 12 }) {
  const Icon = device === 'tablet' ? Tablet : device === 'phone' ? Smartphone : device === 'desktop' ? Monitor : Laptop;
  return <Icon size={size} strokeWidth={2.4} aria-hidden="true" />;
}

function PersonAvatar({ name, photo, device, t }) {
  return <span className="v-invite-roster-avatar" style={{ '--v-avatar-hue': classroomAvatarHue(name) }}>
    <AvatarFace name={name} photo={photo} />
    <span className="v-invite-roster-check" title={t(classroomDeviceName(device))}>
      <DeviceIcon device={device} />
      <span className="sr-only">{t(classroomDeviceName(device))}</span>
    </span>
  </span>;
}

/* The Apple Classroom invitation sheet leads with a large, quiet person-plus
   glyph on the bare surface. This is a local SVG so the plus badge can carry a
   surface-colored cutout and stay legible in either workspace theme. */
function PersonPlusGlyph() {
  return <svg className="v-invite-glyph" viewBox="0 0 108 108" aria-hidden="true" focusable="false">
    <circle cx="59" cy="45" r="32" fill="none" stroke="currentColor" strokeWidth="6.5" />
    <circle cx="59" cy="37" r="10.5" fill="currentColor" />
    <path d="M43.5 66.5c1.8-9 7.7-14 15.5-14s13.7 5 15.5 14c.3 1.6-.9 2.8-2.6 2.8H46.1c-1.7 0-2.9-1.2-2.6-2.8Z" fill="currentColor" />
    <circle className="v-invite-glyph-badge" cx="25" cy="82" r="15.5" fill="currentColor"
      stroke="var(--v-surface)" strokeWidth="5" />
    <path d="M18.5 82h13M25 75.5v13" stroke="var(--v-surface)" strokeWidth="4.5" strokeLinecap="round" />
  </svg>;
}

function InviteMasthead() {
  return <div className="v-invite-masthead"><PersonPlusGlyph /></div>;
}

function InviteHeader({ t, title, titleRef, action, back, complete = false }) {
  return <header className="v-invite-dialog-header">
    {complete ? <span aria-hidden="true" /> : back
      ? <button type="button" className="v-invite-header-action v-invite-header-back"
          aria-label={back.ariaLabel ?? back.label} onClick={back.onClick} disabled={back.disabled}>
          <ChevronLeft size={18} aria-hidden="true" />
          <span>{back.label}</span>
        </button>
      : <DialogClose asChild>
          <button type="button" className="v-invite-header-action"><span>{t('Cancel')}</span></button>
        </DialogClose>}
    <DialogTitle asChild>
      <div role="heading" aria-level="2" ref={titleRef} tabIndex={-1} className="v-invite-dialog-title">{title}</div>
    </DialogTitle>
    {action}
  </header>;
}

function InviteFooter({ children, status, error, trailing }) {
  return <footer className="v-invite-dialog-footer">
    {children}
    {status !== undefined && <p role="status" className={error ? 'v-invite-footer-status is-error' : 'sr-only'}>{status}</p>}
    {trailing && <div className="v-invite-footer-secondary">{trailing}</div>}
  </footer>;
}

function CreateClassFooter({ t, onCreate }) {
  return <InviteFooter>
    <button type="button" id="invite-create-class-action" className="v-invite-footer-action" onClick={onCreate}>
      <Plus size={20} aria-hidden="true" /><span>{t('Create a class')}</span>
    </button>
  </InviteFooter>;
}

function StudentJoinForm({ scope, t, onJoined, dialogHeading }) {
  const { account } = useAuth();
  const client = useClassroomClient(scope);
  const action = useClassroomCommand();
  const online = useSyncExternalStore(subscribeOnline, isOnline, initiallyOnline);
  const [code, setCode] = useState('');
  const [attempt, setAttempt] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [pasteNotice, setPasteNotice] = useState('');
  const [waiting, setWaiting] = useState(null);
  const field = useRef(null);
  const fieldId = useId();
  const helperId = fieldId + '-helper';
  const errorId = fieldId + '-error';
  const normalized = pastedClassCode(code);
  const invalidPaste = pasteNotice === 'The class code has 8 digits.';
  const notice = invalid ? 'Check the code with your teacher and try again.'
    : normalized === attempt ? action.notice : '';
  useEffect(() => {
    if (waiting !== null) dialogHeading.current?.focus();
    else if (notice) field.current?.select();
  }, [notice, waiting, dialogHeading]);
  async function join(event) {
    event.preventDefault();
    if (!online || action.readOnly || action.busy || !normalized || invalidPaste) return;
    setInvalid(false);
    setAttempt(normalized);
    await action.run(normalized, async commandId => {
      let receipt;
      try {
        receipt = await client.join({ code: normalized, device: classroomDeviceKind(), commandId });
      } catch (error) {
        if (![400, 404].includes(error?.status)) throw error;
        setInvalid(true);
        return;
      }
      if (receipt.state === 'pending') {
        setWaiting(receipt.className || '');
        return;
      }
      const { classroom } = await client.detail(receipt.id);
      onJoined(classroom.classId);
    });
  }
  function pasteFallback() {
    setPasteNotice('Paste the code with your keyboard.');
    field.current?.focus();
  }
  function updateCode(text, pasted = false) {
    const value = pasted ? pastedClassCode(text) : classCodeDigits(text);
    if (!/^[0-9]{0,8}$/.test(value) || (pasted && !value)) {
      setPasteNotice('The class code has 8 digits.');
      field.current?.select();
      return;
    }
    setCode(value);
    setInvalid(false);
    setPasteNotice('');
  }
  async function pasteCode() {
    if (!navigator.clipboard?.readText) {
      pasteFallback();
      return;
    }
    let settled = false;
    const read = navigator.clipboard.readText().then(text => {
      settled = true;
      if (!field.current || field.current.readOnly || field.current.value !== code) return;
      updateCode(text, true);
      field.current?.focus();
    }).catch(() => {
      settled = true;
      pasteFallback();
    });
    /* Browsers may hold the read behind a permission prompt. Keep the button
       honest: offer the keyboard route while the prompt is unanswered, and
       fill the field if permission arrives after the hint. */
    await new Promise(resolve => setTimeout(resolve, 1500));
    if (!settled) pasteFallback();
    await read;
  }
  const describedBy = [helperId, notice || pasteNotice ? errorId : null].filter(Boolean).join(' ');
  if (waiting !== null) return <div className="v-invite-flow v-join-receipt">
    <InviteHeader complete t={t} title={t('Request sent')} titleRef={dialogHeading}
      action={<DialogClose asChild>
        <button type="button" className="v-invite-header-action is-end"><span>{t('Done')}</span></button>
      </DialogClose>} />
    <div className="v-invite-body v-invite-body-compact">
      <CircleCheck className="v-invite-status-glyph" size={72} strokeWidth={1.35} aria-hidden="true" />
      <DialogDescription className="v-invite-lede">
        {waiting && <strong dir="auto">{waiting}</strong>}
        {t('Your class will appear in Classes once your teacher approves your request.')}
      </DialogDescription>
    </div>
  </div>;
  return <form className="v-invite-flow v-class-join-form" onSubmit={join}>
    <InviteHeader t={t} title={t('Join a class')} titleRef={dialogHeading}
      action={<button type="submit" className="v-invite-header-action is-end"
        disabled={!online || action.readOnly || action.busy || !normalized || invalidPaste}>
        <span>{t(action.busy ? 'Joining…' : 'Join')}</span>
      </button>} />
    <div className="v-invite-body v-invite-body-student">
      <div className="v-invite-student-intro">
        {account?.full_name && <div className="v-invite-identity">
          <ProfileAvatar name={account.full_name} photo={account.photo_url} size={40} />
          <div><span>{t('Joining as')}</span><strong dir="auto">{account.full_name}</strong></div>
        </div>}
        <DialogDescription className="v-invite-lede">
          {t('Enter the 8-digit code from your teacher.')}
        </DialogDescription>
      </div>
      <section className="v-invite-code-section v-invite-student-code">
        <label htmlFor={fieldId}>{t('Class code')}</label>
        <input ref={field} id={fieldId} className="v-invite-code-input" dir="ltr" type="text" required
          autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
          inputMode="numeric" pattern="[0-9]*" maxLength={8}
          placeholder={t('8-digit class code')} value={code} readOnly={action.busy}
          aria-invalid={invalid || invalidPaste || undefined} aria-describedby={describedBy}
          onChange={event => updateCode(event.target.value)}
          onPaste={event => {
            const text = event.clipboardData?.getData('text');
            if (!text) return;
            event.preventDefault();
            updateCode(text, true);
          }} />
        <p id={helperId} className="v-invite-helper">{t('Your teacher reviews your request before you can enter the class.')}</p>
        {(pasteNotice || notice) && <p id={errorId} role="alert" className="v-join-error">{t(pasteNotice || notice)}</p>}
        {!online && <p className="v-invite-status" role="status">{t('Reconnect to join your class.')}</p>}
      </section>
    </div>
    <InviteFooter>
      <button type="button" className="v-invite-footer-action" onClick={pasteCode} disabled={action.busy}>
        <ClipboardPaste size={20} aria-hidden="true" />
        <span>{t('Paste class code')}</span>
      </button>
    </InviteFooter>
  </form>;
}

function RosterGroup({ label, rows, pending = false, t }) {
  return <div className="v-invite-roster-group">
    <h3 className="v-invite-roster-heading">
      {label}
      <span className="v-invite-roster-count" aria-hidden="true">{rows.length}</span>
    </h3>
    <ul className="v-invite-roster-grid">
      {rows.map(row => <li key={row.enrollmentId}
        className={pending ? 'v-invite-roster-person is-pending' : 'v-invite-roster-person'}>
        <PersonAvatar name={row.name} photo={row.photo} device={row.device} t={t} />
        <p className="v-invite-roster-name" title={row.name} aria-label={row.name}>{row.name}</p>
        {pending && <p className="v-invite-roster-status">
          <Clock size={12} aria-hidden="true" />{t('Waiting for approval')}
        </p>}
      </li>)}
    </ul>
  </div>;
}

function PendingStudents({ requests, pending, t, close }) {
  const paused = requests?.isPaused;
  const loading = requests?.isPending;
  const failed = requests?.isError;
  const quiet = !pending.length;
  let body;
  if (paused) body = <p className="v-invite-roster-note" role="status">{t('Reconnect to check students.')}</p>;
  else if (failed) body = <ReadRecovery error={requests.error} title={t('Students could not be loaded.')} headingLevel={3}
    onRetry={() => requests.refetch()} busy={requests.isFetching} alternative={{ onClick: close, label: t('Cancel') }} />;
  else if (loading && quiet) body = <WorkspaceSkeleton label={t('Loading students…')} rows={2} />;
  else if (quiet) body = <div className="v-invite-empty" role="status">
    <span className="v-invite-empty-icon" aria-hidden="true"><UserRoundPlus size={24} strokeWidth={1.7} /></span>
    <p className="v-invite-empty-title">{t('No new join requests')}</p>
  </div>;
  else body = <>
    <RosterGroup label={t('New join requests')} rows={pending} pending t={t} />
    {requests.hasNextPage && <button type="button" className="v-invite-inline-action" disabled={requests.isFetching}
      onClick={() => requests.fetchNextPage()}>{t('Show more requests')}</button>}
  </>;
  return <section className={`v-invite-roster${quiet ? ' is-quiet' : ''}`} aria-label={t('Students')} aria-live="polite">
    {body}
  </section>;
}

function TeacherInvitation({ scope, t, close, dialogHeading, preserveDraft }) {
  const navigate = useNavigate();
  const match = useMatch('/dashboard/class/:classId');
  const current = match?.params.classId;
  const client = useClassroomClient(scope);
  const action = useClassroomCommand();
  const online = useSyncExternalStore(subscribeOnline, isOnline, initiallyOnline);
  const [choice, setChoice] = useState(current ?? '');
  const [creating, setCreating] = useState(false);
  const [createFrom, setCreateFrom] = useState('chooser');
  const [createdClass, setCreatedClass] = useState(null);
  const [name, setName] = useState('');
  const [subject, setSubject] = useState('');
  const [copied, setCopied] = useState(false);
  const [copyNotice, setCopyNotice] = useState('');
  const [showCode, setShowCode] = useState(false);
  const panel = useRef(null);
  const code = useRef(null);
  const nameField = useRef(null);
  const returnChoice = useRef(null);
  const emptyOpened = useRef(false);
  const focusAfterCreate = useRef(null);
  const formId = useId();
  const list = useInfiniteQuery({
    queryKey: ['account', scope.personId, 'class-invite', scope.workspaceId],
    queryFn: ({ pageParam, signal }) => client.list(pageParam, signal),
    initialPageParam: null, getNextPageParam: page => page.nextAfter ?? undefined,
    retry: false, staleTime: 0, gcTime: 0, refetchOnWindowFocus: 'always',
  });
  const classes = list.data?.pages.flatMap(page => page.items) ?? [];
  /* A class page can sit beyond the first page of the directory. Fetch it on
     its own so the sheet still opens on the class the teacher is viewing. */
  const currentAbsent = Boolean(current) && list.isSuccess && !classes.some(row => row.classId === current);
  const currentClass = useQuery({
    queryKey: ['account', scope.personId, 'class-invite-current', scope.workspaceId, current ?? null],
    queryFn: async ({ signal }) => (await client.detail(current, null, signal)).classroom,
    enabled: currentAbsent,
    retry: false,
    staleTime: 0,
    gcTime: 0,
  });
  const allClasses = [
    ...(currentClass.data && !classes.some(row => row.classId === currentClass.data.classId) ? [currentClass.data] : []),
    ...(createdClass && !classes.some(row => row.classId === createdClass.classId) ? [createdClass] : []),
    ...classes,
  ];
  const selected = allClasses.find(row => row.classId === choice) ?? null;
  const requests = useInfiniteQuery({
    queryKey: ['account', scope.personId, 'class-join-requests', scope.workspaceId, selected?.classId ?? null, 'pages'],
    initialPageParam: null, getNextPageParam: page => page.nextAfter ?? undefined,
    queryFn: ({ signal, pageParam }) => client.joinRequests(selected.classId, pageParam, signal),
    enabled: Boolean(selected?.classId),
    retry: false,
    gcTime: 0,
    staleTime: 0,
    refetchInterval: query => query.state.error ? false : 8_000,
    refetchOnWindowFocus: query => query.state.error ? false : 'always',
  });
  const pending = requests.data?.pages.flatMap(page => page.items) ?? [];
  const pendingCount = pending.length;
  const teacherTitle = t(creating ? 'Create a class' : selected && pendingCount ? 'Join requests' : 'Invite students');

  useEffect(() => {
    if (!list.isSuccess || current || allClasses.length || emptyOpened.current) return;
    emptyOpened.current = true;
    setCreateFrom('empty');
    setCreating(true);
  }, [allClasses.length, current, list.isSuccess]);
  useEffect(() => {
    if (creating) nameField.current?.focus();
  }, [creating]);
  useEffect(() => {
    if (creating || !list.isSuccess) return;
    if (focusAfterCreate.current) {
      const target = focusAfterCreate.current === 'copy'
        ? panel.current?.querySelector('[data-copy-code]')
        : focusAfterCreate.current === 'create'
          ? panel.current?.querySelector('.v-invite-create-class')
          : (panel.current?.querySelector('.v-invite-class-list button') ?? document.getElementById('invite-create-class-action'));
      target?.focus();
      focusAfterCreate.current = null;
      return;
    }
    if (returnChoice.current) {
      document.getElementById('invite-class-' + returnChoice.current)?.focus();
      returnChoice.current = null;
      return;
    }
    if (choice && selected) {
      panel.current?.querySelector('[data-copy-code], [data-manage-code]')?.focus();
      return;
    }
    if (document.activeElement === dialogHeading.current) {
      (panel.current?.querySelector('.v-invite-class-list button, [data-copy-code]') ?? dialogHeading.current)?.focus();
    }
  }, [choice, creating, list.isSuccess, selected?.classId, dialogHeading]);
  useEffect(() => {
    setCopied(false);
    setCopyNotice('');
    setShowCode(false);
  }, [selected?.classId, selected?.joinCode]);

  async function copyClassCode() {
    if (!selected?.joinCode) return;
    try {
      await navigator.clipboard.writeText(selected.joinCode);
      setCopied(true);
      setCopyNotice('');
      return;
    } catch {
      /* Clipboard permission can be denied. A temporary textarea keeps the
         copied value exact even though the visible code wraps across lines. */
      const area = document.createElement('textarea');
      area.value = selected.joinCode;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.insetBlockStart = '-1000px';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      let copiedWithFallback = false;
      try {
        copiedWithFallback = document.execCommand('copy');
      } catch {
        copiedWithFallback = false;
      }
      area.remove();
      if (copiedWithFallback) {
        setCopied(true);
        setCopyNotice('');
        return;
      }
      setShowCode(true);
      const target = code.current;
      if (target) {
        target.focus();
        const range = document.createRange();
        range.selectNodeContents(target);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      }
      setCopied(false);
      setCopyNotice('Use your device’s Copy command to copy the selected text.');
    }
  }

  async function approve() {
    if (!selected) return;
    if (!pendingCount) {
      close();
      return;
    }
    await action.run('approve-joins:' + selected.classId, async commandId => {
      await client.approveJoinRequests(selected.classId, { commandId });
      window.dispatchEvent(new Event('visionary:classroom-changed'));
      close();
    });
  }

  function beginCreate() {
    setCreateFrom(allClasses.length ? (selected ? 'class' : 'chooser') : 'empty');
    setCreating(true);
    setName('');
    setSubject('');
  }

  function leaveCreate() {
    if (action.busy) return;
    if (createFrom === 'empty') {
      close();
      return;
    }
    focusAfterCreate.current = createFrom === 'chooser' ? 'create' : 'copy';
    setCreating(false);
  }

  async function createClass(event) {
    event.preventDefault();
    const trimmedName = name.trim();
    const trimmedSubject = subject.trim();
    if (!trimmedName || !online || action.readOnly || action.busy) return;
    await action.run(JSON.stringify({ name: trimmedName, subject: trimmedSubject }), async commandId => {
      const receipt = await client.create({ name: trimmedName, subject: trimmedSubject, device: classroomDeviceKind(), commandId });
      const { classroom } = await client.detail(receipt.id);
      setCreatedClass(classroom);
      setChoice(classroom.classId);
      setCreating(false);
      setCreateFrom('chooser');
      setName('');
      setSubject('');
      focusAfterCreate.current = 'copy';
      window.dispatchEvent(new Event('visionary:classroom-changed'));
      void list.refetch();
    });
  }

  function backToClasses() {
    if (!selected) return;
    returnChoice.current = selected.classId;
    setChoice('');
  }

  let content;
  const failure = list.isError || list.isPaused ? list :
    currentAbsent && !selected && (currentClass.isError || currentClass.isPaused) ? currentClass : null;
  if (failure) content = <>
    <div className="v-invite-body v-invite-body-compact">
      <DialogDescription className="sr-only">{t('The classroom could not be loaded.')}</DialogDescription>
      <ReadRecovery error={failure.error} offline={failure.isPaused} item={failure === currentClass}
        title={t('The classroom could not be loaded.')} busy={failure.isFetching} headingLevel={3}
        onRetry={() => failure.isFetchNextPageError ? failure.fetchNextPage() : failure.refetch()}
        alternative={{ onClick: close, label: t('Cancel') }} />
    </div>
  </>;
  else if (!list.data || currentAbsent && !selected && currentClass.isPending) content = <div className="v-invite-body v-invite-body-compact">
    <DialogDescription className="sr-only">{t('Checking your classes…')}</DialogDescription>
    <WorkspaceSkeleton label={t('Checking your classes…')} rows={2} />
  </div>;
  else if (creating) content = <form id={formId} className="v-invite-body v-invite-create-body" onSubmit={createClass}>
    <DialogDescription className="sr-only">{t('Give your class a name. You’ll get a code to share with your students.')}</DialogDescription>
    <ClassCreationPreview name={name} subject={subject} t={t} />
    <div className="v-invite-create-fields">
      <label className="v-invite-field">
        <span className="v-invite-field-label">{t('Class name')}</span>
        <input ref={nameField} className="v-field" type="text" required autoComplete="off"
          enterKeyHint="next" maxLength={100} value={name} disabled={action.readOnly || action.busy}
          onChange={event => setName(event.target.value)} />
      </label>
      <label className="v-invite-field">
        <span className="v-invite-field-label">{t('Subject (optional)')}</span>
        <input className="v-field" type="text" autoComplete="off" enterKeyHint="done"
          maxLength={100} value={subject} disabled={action.readOnly || action.busy}
          onChange={event => setSubject(event.target.value)} />
      </label>
    </div>
    {!online && <p className="v-invite-status" role="status">{t('Reconnect to create a class.')}</p>}
    {action.notice && <p className="v-join-error" role="alert">{t(action.notice)}</p>}
  </form>;
  else if (!allClasses.length) content = <>
    <div className="v-invite-body v-invite-body-compact">
      <DialogDescription className="v-invite-lede">{t('Create a class to get its join code.')}</DialogDescription>
    </div>
    <CreateClassFooter t={t} onCreate={beginCreate} />
  </>;
  else if (selected) content = <>
    <div className="v-invite-body">
      <div className="v-invite-roster-section">
        <header className="v-invite-class-context">
          <div role="heading" aria-level="3" className="v-invite-class-name">{selected.name}</div>
          {selected.subject && !selected.name.toLocaleLowerCase(scope.locale).includes(selected.subject.toLocaleLowerCase(scope.locale)) &&
            <p className="v-invite-class-subject">{selected.subject}</p>}
        </header>
        <PendingStudents requests={requests} pending={pending} t={t} close={close} />
        {pendingCount > 0 && !requests.isError && !requests.hasNextPage && <ProductAction variant="primary" className="v-approve-requests"
          disabled={!online || action.readOnly || requests.isPaused || requests.isFetching} busy={action.busy} onClick={approve}>
          {t('Approve all requests')}
        </ProductAction>}
        {action.notice && <p className="v-join-error" role="alert">{t(action.notice)}</p>}
      </div>
      <section className="v-invite-code-section" aria-label={t('Class code')}>
        {selected.joinCode ? <>
        <div className="v-invite-code-row">
          {showCode
            ? <span className="v-invite-code-value">{selected.joinCode}</span>
            : <span className="v-invite-code-value v-invite-code-mask" aria-hidden="true">{'•'.repeat(8)}</span>}
          <button type="button" className="v-invite-code-visibility"
            title={t(showCode ? 'Hide class code' : 'Show class code')}
            aria-label={t(showCode ? 'Hide class code' : 'Show class code')}
            aria-pressed={!showCode} onClick={() => setShowCode(value => !value)}>
            {showCode ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
          </button>
        </div>
        <code ref={code} className="sr-only" tabIndex={-1} aria-hidden="true">{selected.joinCode}</code>
        <DialogDescription className="v-invite-helper">
          {t('Students join with this code.')}
        </DialogDescription>
        </> : <DialogDescription className="v-invite-helper">{t('Class code is off. Turn it on to get a new code.')}</DialogDescription>}
      </section>
    </div>
    <InviteFooter status={copyNotice || (copied ? t('Copied') : '')} error={Boolean(copyNotice)}
      trailing={<button type="button" className="v-invite-footer-action is-secondary" onClick={beginCreate}>
        <Plus size={18} aria-hidden="true" /><span>{t('Create a class')}</span>
      </button>}>
      {selected.joinCode ? <button type="button" data-copy-code className="v-invite-footer-action" onClick={copyClassCode}>
        {copied ? <Check size={20} aria-hidden="true" /> : <Copy size={20} aria-hidden="true" />}
        <span>{t(copied ? 'Copied' : 'Copy class code')}</span>
      </button> : preserveDraft ? <Link className="v-invite-footer-action" data-manage-code
        to={classroomLink(selected.classId, { tab: 'overview' }) + '#class-code'} target="_blank" rel="noopener">
        {t('Manage class code')}<span className="sr-only"> · {t('Opens in a new tab')}</span>
      </Link> : <button type="button" data-manage-code className="v-invite-footer-action" onClick={() => {
        close();
        navigate(classroomLink(selected.classId, { tab: 'overview' }) + '#class-code');
      }}>{t('Manage class code')}</button>}
    </InviteFooter>
  </>;
  else content = <div className="v-invite-body v-invite-body-chooser">
    <DialogDescription className="sr-only">{t('Choose a class to invite students.')}</DialogDescription>
    <ul className="v-invite-class-list" aria-label={t('Choose a class')}>
      {allClasses.map(row => {
        const active = row.classId === current;
        return <li key={row.classId}><button type="button" id={'invite-class-' + row.classId}
          aria-current={active ? 'true' : undefined} onClick={() => setChoice(row.classId)}>
          <SubjectCover subject={row.subject} title={row.name} cover={row.cover} />
          <span className="v-invite-class-copy">
            <span className="v-invite-class-title">{row.name}</span>
            {row.subject && !row.name.toLocaleLowerCase(scope.locale).includes(row.subject.toLocaleLowerCase(scope.locale)) &&
              <span className="v-invite-class-detail">{row.subject}</span>}
          </span>
          {active
            ? <span className="v-invite-class-current">
                <Check size={18} aria-hidden="true" />
                <span className="sr-only">{t('Selected class')}</span>
              </span>
            : <ChevronRight size={20} aria-hidden="true" />}
        </button></li>;
      })}
    </ul>
    {list.hasNextPage && <button type="button" className="v-invite-inline-action v-invite-load-more"
      disabled={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>
      {t('Load more classes')}
    </button>}
    <button type="button" className="v-invite-create-class" onClick={beginCreate}>
      <span className="v-classroom-emblem is-create" aria-hidden="true"><Plus size={20} strokeWidth={2.2} /></span>
      <span className="v-invite-class-copy">
        <span className="v-invite-class-title">{t('Create a class')}</span>
        <span className="v-invite-class-detail">{t('Create a class to get its join code.')}</span>
      </span>
      <ChevronRight size={20} aria-hidden="true" />
    </button>
  </div>;

  return <div ref={panel} className="v-invite-flow">
    {!creating && <InviteMasthead />}
    <InviteHeader t={t} title={teacherTitle} titleRef={dialogHeading}
      back={creating
        ? { label: t(createFrom === 'empty' ? 'Cancel' : 'Back'), onClick: leaveCreate, disabled: action.busy }
        : selected
          ? { label: t('Classes'), ariaLabel: t('Back to classes'), onClick: backToClasses }
          : null}
      action={creating
        ? <button type="submit" form={formId} className="v-invite-header-action is-end"
            disabled={!name.trim() || !online || action.readOnly || action.busy}>
            <span>{t(action.busy ? 'Creating…' : 'Create')}</span>
          </button>
        : selected
          ? <button type="button" className="v-invite-header-action is-end" onClick={close} disabled={action.busy}>
                <span>{t('Done')}</span>
              </button>
          : null} />
    {content}
  </div>;
}

export default function WorkspaceInvite({ scope, directory = false, secondary = false, recipientPicker }) {
  const queries = useQueryClient();
  const [open, setOpen] = useState(false);
  const destination = useRef(null);
  const dialogHeading = useRef(null);
  const navigate = useNavigate();
  const t = classroomCopy(scope.locale);
  const teacher = scope.role === 'teacher';
  const Icon = UserRoundPlus;
  function close() {
    setOpen(false);
    if (teacher) {
      queries.invalidateQueries({ queryKey: ['account', scope.personId, 'classroom-home', scope.workspaceId, scope.role] });
      queries.invalidateQueries({ queryKey: ['account', scope.personId, 'classroom-home-class', scope.workspaceId] });
    }
  }
  function changeOpen(next) {
    // A native modal sits above portals. Hand off to the invitation sheet
    // before it mounts so there is only one active focus trap.
    if (next) recipientPicker?.close();
    setOpen(next);
    /* A pending join is enrolled by the teacher, not this sheet. Refresh the
       student's class list whenever the sheet closes so an approved class can
       appear without another reload. */
    if (!next && !teacher) {
      window.dispatchEvent(new Event('visionary:classroom-changed'));
      queries.invalidateQueries({ queryKey: ['account', scope.personId, 'classroom-home', scope.workspaceId, scope.role] });
    }
  }
  function showJoinedClass(id) {
    destination.current = id;
    close();
    navigate(selectedClassListLink(id));
  }
  return <Dialog open={open} onOpenChange={changeOpen}>
    <DialogTrigger asChild>
      {directory ? <ProductAction variant={teacher || secondary ? 'secondary' : 'primary'}>
        {teacher && <Icon size={18} aria-hidden="true" />}{t(teacher ? 'Invite students' : 'Join a class')}
      </ProductAction>
        : <button type="button" className="workspace-invite-trigger">
          <Icon size={20} strokeWidth={1.75} className="shrink-0" aria-hidden="true" /><span>{t(teacher ? 'Invite' : 'Join class')}</span>
        </button>}
    </DialogTrigger>
    <DialogContent lang={scope.locale} className="workspace-invite-dialog" onOpenAutoFocus={event => {
      event.preventDefault();
      const panel = dialogHeading.current?.closest('[role="dialog"]');
      const target = teacher
        ? panel?.querySelector('.v-invite-class-list button, [data-copy-code]')
        : panel?.querySelector('.v-invite-code-input');
      (target ?? dialogHeading.current)?.focus();
    }} onCloseAutoFocus={event => {
      if (recipientPicker) {
        event.preventDefault();
        // Radix releases the portal's focus scope after this callback.
        requestAnimationFrame(recipientPicker.reopen);
        return;
      }
      if (!destination.current) return;
      event.preventDefault();
      (document.getElementById('class-choice-' + destination.current) ?? document.getElementById('main'))?.focus();
      destination.current = null;
    }}>
      {open && (teacher ? <TeacherInvitation scope={scope} t={t} close={close} preserveDraft={!!recipientPicker} dialogHeading={dialogHeading} />
        : <StudentJoinForm scope={scope} t={t} onJoined={showJoinedClass} dialogHeading={dialogHeading} />)}
    </DialogContent>
  </Dialog>;
}
