import { useEffect, useId, useRef, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { CalendarClock, Ellipsis, Megaphone } from 'lucide-react';
import { useClassroomCommand } from '@/hooks/useClassroomCommand';
import { AvatarFace } from '@/components/ProfileAvatar';
import ProductAction from '@/components/ui/ProductAction';

function PreviousPosts({ detail, client, onChoose, t }) {
  const [source, setSource] = useState(detail.classroom.classId);
  const prefix = ['account', detail.uid, 'repost', detail.workspaceId];
  const classes = useInfiniteQuery({
    queryKey: [...prefix, 'classes'],
    queryFn: ({ signal, pageParam }) => client.list(pageParam, signal),
    initialPageParam: null, getNextPageParam: page => page.nextAfter ?? undefined, gcTime: 0, retry: false,
  });
  const posts = useInfiniteQuery({
    queryKey: [...prefix, 'announcements', source],
    queryFn: ({ signal, pageParam }) => client.announcements(source, pageParam, signal),
    initialPageParam: null, getNextPageParam: page => page.nextAfter ?? undefined, gcTime: 0, retry: false,
  });
  const available = classes.data?.pages.flatMap(page => page.items) ?? [];
  const items = posts.data?.pages.flatMap(page => page.items).filter(post => !post.scheduled) ?? [];
  return <>
    <label className="v-classroom-field">{t('Choose a class')}
      <select className="v-field" value={source} onChange={event => setSource(event.target.value)}>
        <option value={detail.classroom.classId}>{detail.classroom.name}</option>
        {available.filter(room => room.classId !== detail.classroom.classId).map(room =>
          <option key={room.classId} value={room.classId}>{room.name}</option>)}
      </select>
    </label>
    {classes.hasNextPage && <ProductAction busy={classes.isFetching} onClick={() => classes.fetchNextPage()}>{t('Load more classes')}</ProductAction>}
    {classes.isError || posts.isError ? <>
      <p role="alert">{t('Could not load announcements.')}</p>
      <ProductAction onClick={() => { void classes.refetch(); void posts.refetch(); }}>{t('Retry')}</ProductAction>
    </> : posts.isPending ? <p role="status">{t('Checking announcements…')}</p> : <>
      {!items.length && <p className="v-muted">{t('No published announcements here.')}</p>}
      <ul>{items.map(item => <li key={item.id}><button type="button" onClick={() => onChoose(item.message)}>
        <bdi>{item.message}</bdi></button></li>)}</ul>
      {posts.hasNextPage && <ProductAction busy={posts.isFetching} onClick={() => posts.fetchNextPage()}>{t('Earlier announcements')}</ProductAction>}
    </>}
  </>;
}

function AnnouncementComposer({ detail, client, onPosted, t }) {
  const { classroom } = detail;
  const [choosing, setChoosing] = useState(false);
  const dialog = useRef(null);
  const title = useId();
  const action = useClassroomCommand();
  const [message, setMessage] = useState('');
  const [later, setLater] = useState(false);
  const [local, setLocal] = useState('');
  const [past, setPast] = useState(false);
  const timeField = useRef(null);

  async function publish() {
    if (action.busy || action.readOnly || !message.trim()) return;
    const when = later ? new Date(local) : null;
    if (when && (!Number.isFinite(when.getTime()) || when.getTime() <= Date.now() ||
        new Date(when.getTime() - when.getTimezoneOffset() * 60000).toISOString().slice(0, 16) !== local)) {
      setPast(true);
      timeField.current?.focus();
      return;
    }
    const data = { message: message.trim(), publishAt: when?.toISOString() ?? null };
    await action.run(JSON.stringify(data), async commandId => {
      await client.postAnnouncement(classroom.classId, { ...data, commandId });
      if (!dialog.current) return;
      dialog.current.close();
      setMessage('');
      setLater(false);
      setLocal('');
      setPast(false);
      onPosted(when ? 'Announcement scheduled.' : 'Announcement posted.');
    });
  }

  return <>
    <ProductAction variant="quiet" aria-haspopup="dialog" onClick={() => {
      dialog.current.showModal();
      dialog.current.querySelector('textarea').focus();
    }}><Megaphone size={17} aria-hidden="true" />{t('New announcement')}</ProductAction>
    <dialog ref={dialog} aria-labelledby={title} className="class-code-dialog class-announcement-dialog"
      onClose={() => setChoosing(false)}
      onCancel={event => { if (action.busy || choosing) event.preventDefault(); if (choosing) setChoosing(false); }}>
      <header>
        <h2 id={title}>{t(choosing ? 'Reuse announcement' : 'New announcement')}</h2>
        <ProductAction variant="quiet" disabled={action.busy} onClick={() => choosing ? setChoosing(false) : dialog.current.close()}>{t('Cancel')}</ProductAction>
      </header>
      <div className="teaching-comments-body">
        {choosing ? <PreviousPosts detail={detail} client={client} t={t} onChoose={content => {
          setMessage(content);
          setChoosing(false);
          requestAnimationFrame(() => dialog.current?.querySelector('textarea')?.focus());
        }} /> : <>
        <div>
          <strong dir="auto">{classroom.name}</strong>
          <p className="v-muted">{t('All students in this class')}</p>
        </div>
        <label className="v-classroom-field">{t('Message')}
          <textarea rows={6} className="v-field" required maxLength={1500} value={message} dir="auto"
            disabled={action.busy || action.readOnly} onChange={event => setMessage(event.target.value)} />
        </label>
        {later && <label className="v-classroom-field">
          {t('Date and time')}
          <input ref={timeField} className="v-field" type="datetime-local" value={local} disabled={action.busy}
            aria-invalid={past} onChange={e => { setLocal(e.target.value); setPast(false); }} />
          <span className="v-muted">{Intl.DateTimeFormat().resolvedOptions().timeZone}</span>
        </label>}
        {past && later && <p role="alert">{t('Choose a future date and time.')}</p>}
        {action.notice && <p role="alert">{t(action.notice)}</p>}
        <div className="v-classroom-actions">
          <ProductAction variant="primary" disabled={!message.trim() || action.readOnly || (later && !local)}
            busy={action.busy} onClick={publish}>{t(later ? 'Schedule' : 'Post')}</ProductAction>
          <ProductAction variant="quiet" disabled={action.busy} onClick={() => {
            setLater(!later);
            if (!later) requestAnimationFrame(() => timeField.current?.focus());
          }}><CalendarClock size={16} aria-hidden="true" />{t(later ? 'Post now instead' : 'Schedule for later')}</ProductAction>
          {!message && <ProductAction variant="quiet" disabled={action.busy || action.readOnly}
            onClick={() => { setChoosing(true); requestAnimationFrame(() => dialog.current?.querySelector('select')?.focus()); }}>
            {t('Reuse announcement')}
          </ProductAction>}
        </div>
        </>}
      </div>
    </dialog>
  </>;
}

function Announcement({ item, classroom, client, date, teacher, refresh, t, first, undo }) {
  const [reply, setReply] = useState(null);
  const [editing, setEditing] = useState(null);
  const [removing, setRemoving] = useState(null);
  const confirmation = useRef(null);
  const menu = useRef(null);
  const promptTitle = useId();
  const field = useRef(null);
  const add = useRef(null);
  const action = useClassroomCommand();

  function confirmRemoval(comment) {
    if (menu.current?.open) {
      menu.current.open = false;
      menu.current.querySelector('summary')?.focus();
    }
    setRemoving({ comment, revision: item.revision });
    confirmation.current.showModal();
  }
  async function change(kind, notice, message = null, replyId = null) {
    const data = { action: kind, expectedRevision: item.revision, message, replyId };
    await action.run(JSON.stringify(data), async commandId => {
      const result = await client.changeAnnouncement(classroom.classId, item.id, { ...data, commandId });
      setReply(null);
      setEditing(null);
      confirmation.current?.close();
      setRemoving(null);
      refresh(notice, kind === 'move' ? result : null);
      if (kind === 'reply') requestAnimationFrame(() => add.current?.focus());
    });
  }
  return <article>
    <header>
      <span className="v-classroom-avatar v-classroom-avatar-sm" aria-hidden="true">
        <AvatarFace name={classroom.teacherName} photo={classroom.teacherPhoto} />
      </span>
      <div>
        <strong dir="auto">{classroom.teacherName}</strong>
        <time dateTime={item.publishAt}>{item.scheduled && t('Scheduled') + ' · '}{date.format(new Date(item.publishAt))}</time>
      </div>
      {teacher && reply === null && <details ref={menu} className="announcement-options"
        onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false; }}
        onKeyDown={event => {
          if (event.key === 'Escape') {
            menu.current.open = false;
            menu.current.querySelector('summary').focus();
          }
        }}>
        <summary aria-label={t('Announcement actions')}><Ellipsis size={20} aria-hidden="true" /></summary>
        <div>
          {!first && !item.scheduled && <ProductAction variant="quiet" disabled={action.busy || action.readOnly}
            onClick={() => {
              menu.current.open = false;
              menu.current.querySelector('summary').focus();
              void change('move', 'Moved to top.');
            }}>{t('Move to top')}</ProductAction>}
          <ProductAction variant="quiet" disabled={action.readOnly || action.busy} onClick={() => confirmRemoval(null)}>
            {t(item.scheduled ? 'Cancel scheduled post' : 'Remove announcement')}
          </ProductAction>
        </div>
      </details>}
    </header>
    <p className="v-classroom-prose" dir="auto">{item.message}</p>
    {item.replies.length > 0 && <div className="class-thread">
      <h3>{t('Comments')} · {item.replies.length}</h3>
      {item.replies.map(comment => <div key={comment.id}>
        <strong dir="auto">{classroom.teacherName}</strong>
        <time dateTime={comment.postedAt}>{date.format(new Date(comment.postedAt))}{comment.edited && ' · ' + t('Edited')}</time>
        <p className="v-classroom-prose" dir="auto">{comment.message}</p>
        {teacher && reply === null && <div className="v-classroom-actions">
          <ProductAction variant="quiet" disabled={action.busy || action.readOnly} onClick={() => {
            setEditing({ ...comment, revision: item.revision });
            setReply(comment.message);
            requestAnimationFrame(() => field.current?.focus());
          }}>{t('Edit comment')}</ProductAction>
          <ProductAction variant="quiet" disabled={action.busy || action.readOnly}
            onClick={() => confirmRemoval(comment)}>{t('Delete comment')}</ProductAction>
        </div>}
      </div>)}
    </div>}
    {teacher && !item.scheduled && reply !== null && <div className="class-thread">
      <label>{t(editing ? 'Edit comment' : 'Comment for the whole class')}
        <textarea ref={field} className="v-field" dir="auto" rows={3} maxLength={500} value={reply}
          disabled={action.busy || action.readOnly} onChange={event => setReply(event.target.value)} />
      </label>
      {editing && editing.revision !== item.revision && <p role="alert">{t('The classroom record changed. Refresh and try again.')}</p>}
      <div className="v-classroom-actions">
        <ProductAction disabled={action.busy} onClick={() => {
          setReply(null);
          setEditing(null);
          requestAnimationFrame(() => add.current?.focus());
        }}>{t('Cancel')}</ProductAction>
        <ProductAction variant="primary" disabled={action.readOnly || !reply.trim() ||
          (editing && (editing.message === reply.trim() || editing.revision !== item.revision))} busy={action.busy}
          onClick={() => editing ? change('editReply', 'Comment updated.', reply.trim(), editing.id)
            : change('reply', 'Comment added.', reply.trim())}>{t(editing ? 'Save' : 'Post comment')}</ProductAction>
      </div>
    </div>}
    {teacher && !item.scheduled && reply === null && <div className="v-classroom-actions">
      {item.replies.length < 24 && <ProductAction ref={add} variant="quiet"
        disabled={action.readOnly || action.busy} onClick={() => {
          setReply('');
          requestAnimationFrame(() => field.current?.focus());
        }}>{t('Add comment')}</ProductAction>}
      {undo?.id === item.id && undo.revision === item.revision && <ProductAction disabled={action.readOnly} busy={action.busy}
        onClick={() => change('undoMove', 'Original order restored.')}>{t('Undo')}</ProductAction>}
    </div>}
    {teacher && <dialog ref={confirmation} className="v-card v-classroom-dialog" aria-labelledby={promptTitle}
      onCancel={event => { if (action.busy) event.preventDefault(); }} onClose={() => setRemoving(null)}>
      <h2 id={promptTitle}>{t(removing?.comment ? 'Delete this comment?' : 'Remove this announcement and its comments?')}</h2>
      {removing && <p className="teaching-feedback-preview" dir="auto">{removing.comment?.message ?? item.message}</p>}
      {removing && removing.revision !== item.revision && <p role="alert">{t('The classroom record changed. Refresh and try again.')}</p>}
      {action.notice && <p role="alert">{t(action.notice)}</p>}
      <div className="v-classroom-actions">
        <ProductAction disabled={action.busy} onClick={() => confirmation.current.close()}>{t('Cancel')}</ProductAction>
        <ProductAction busy={action.busy} disabled={action.readOnly || removing?.revision !== item.revision}
          onClick={() => removing.comment ? change('removeReply', 'Comment deleted.', null, removing.comment.id)
            : change('remove', 'Announcement removed.')}>{t(removing?.comment ? 'Delete' : 'Remove')}</ProductAction>
      </div>
    </dialog>}
    {!removing && action.notice && <p role="alert">{t(action.notice)}</p>}
  </article>;
}

export default function ClassAnnouncements({ detail, client, locale, t, compact=false }) {
  const { classroom, role, uid, workspaceId } = detail;
  const teacher = role === 'teacher';
  const [notice, setNotice] = useState('');
  const [undo, setUndo] = useState(null);
  const feed = useInfiniteQuery({
    queryKey: ['account', uid, 'class-announcements', workspaceId, role, classroom.classId],
    queryFn: ({ signal, pageParam }) => client.announcements(classroom.classId, pageParam, signal),
    initialPageParam: null, getNextPageParam: page => page.nextAfter ?? undefined,
    gcTime: 0, retry: false, refetchOnWindowFocus: 'always',
  });
  const items = feed.isError ? [] : feed.data?.pages.flatMap(page => page.items) ?? [];
  const scheduled = items.filter(item => item.scheduled);
  const published = items.filter(item => !item.scheduled);
  const refetch = feed.refetch;
  const firstDetail = useRef(detail);
  useEffect(() => {
    if (firstDetail.current === detail) return;
    firstDetail.current = detail;
    void refetch();
  }, [detail, refetch]);
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
  const post = item => <Announcement key={item.id} first={published[0]?.id === item.id}
    {...{ item, classroom, client, date, teacher, refresh, t, undo }} />;
  function refresh(label, moved = null) {
    setUndo(moved);
    setNotice(label);
    void feed.refetch();
  }
  if (!teacher && !items.length && !feed.isError) return null;
  return <section className={'class-announcements'+(compact?' cs-feed':'')} aria-label={t('Announcements')}>
    <div className="teaching-section-heading">
      {(!compact || items.length>0) && <h2>{t('Announcements')}</h2>}
      {teacher && <AnnouncementComposer detail={detail} client={client} onPosted={refresh} t={t} />}
    </div>
    {notice && <p className="v-muted" role="status">{t(notice)}</p>}
    {feed.isError ? <div className="v-classroom-actions">
      <p role="alert">{t('Could not load announcements.')}</p>
      <ProductAction onClick={() => feed.refetch()}>{t('Retry')}</ProductAction>
    </div> : !compact && !items.length && <p className="v-muted">{t(feed.isPending ? 'Checking announcements…' : 'Share a reminder or an update with your class.')}</p>}
    {scheduled.length > 0 && <details className="class-scheduled">
      <summary>{t('Scheduled')} · {scheduled.length}{feed.hasNextPage ? '+' : ''}</summary>
      {scheduled.map(post)}
    </details>}
    {published.slice(0, 2).map(post)}
    {published.length > 2 && <details className="class-scheduled">
      <summary>{t('Earlier announcements')}</summary>
      {published.slice(2).map(post)}
    </details>}
    {feed.hasNextPage && <ProductAction busy={feed.isFetching} onClick={() => feed.fetchNextPage()}>{t('Earlier announcements')}</ProductAction>}
  </section>;
}
