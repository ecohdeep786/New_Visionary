import { useEffect, useId, useRef, useState } from 'react';
import { MessageSquareText, Plus } from 'lucide-react';
import ProductAction from '@/components/ui/ProductAction';
import { useClassroomCommand } from '@/hooks/useClassroomCommand';

// Only an explicit choice inserts a comment. The bank is private to the signed-in
// teacher and workspace. Closing the dialog drops the list and unsaved text.
export default function TeacherCommentBank({ editor, feedbackId, client, disabled, t }) {
  const dialog = useRef(null);
  const title = useId();
  const [open, setOpen] = useState(false);
  return <>
    <ProductAction variant="quiet" disabled={disabled || editor.readOnly} aria-haspopup="dialog"
      onClick={() => { setOpen(true); dialog.current.showModal(); }}>
      <MessageSquareText size={16} aria-hidden="true" />{t('Comment bank')}
    </ProductAction>
    <dialog ref={dialog} aria-labelledby={title} className="class-code-dialog teaching-comments"
      onClose={() => setOpen(false)}>
      {open && <CommentList {...{ title, editor, feedbackId, client, disabled, t }} dialog={dialog} />}
    </dialog>
  </>;
}

function CommentList({ dialog, title, editor, feedbackId, client, disabled, t }) {
  const action = useClassroomCommand();
  const [bank, setBank] = useState(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [draft, setDraft] = useState(null);
  const [message, setMessage] = useState('');
  const field = useRef(null);
  const editButton = useRef(null);
  const comments = [...new Set((draft ?? '').split(/\r?\n/).map(line => line.trim()).filter(Boolean))];
  const invalid = comments.length > 24 || comments.some(line => line.length > 240 || /[\p{Cc}\p{Cs}]/u.test(line));
  const unchanged = bank && JSON.stringify(bank.comments) === JSON.stringify(comments);
  const editing = draft !== null;
  const close = () => dialog.current?.close();

  useEffect(() => {
    const controller = new AbortController();
    client.comments(controller.signal).then(result => {
      if (!controller.signal.aborted) setBank(result);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [client, retry]);
  useEffect(() => {
    const node = dialog.current;
    function handleCancel(event) {
      if (action.busy || editing) event.preventDefault();
      if (!action.busy && editing) endEdit();
    }
    node.addEventListener('cancel', handleCancel);
    return () => node.removeEventListener('cancel', handleCancel);
  }, [action.busy, dialog, editing]);

  function endEdit() {
    setDraft(null);
    requestAnimationFrame(() => editButton.current?.focus());
  }
  function beginEdit() {
    setMessage('');
    setDraft(bank.comments.join('\n'));
    requestAnimationFrame(() => {
      const node = field.current;
      node?.focus();
      if (node) node.setSelectionRange(node.value.length, node.value.length);
    });
  }
  async function save() {
    if (invalid || unchanged || action.busy || action.readOnly || disabled) return;
    await action.run(JSON.stringify([bank.revision, comments]), async commandId => {
      const receipt = await client.saveComments({ commandId, comments, expectedRevision: bank.revision });
      const next = await client.comments();
      if (next.revision !== receipt.revision || JSON.stringify(next.comments) !== JSON.stringify(comments)) throw Error();
      setBank(next);
      endEdit();
      setMessage('Comments saved.');
    });
  }
  function insert(comment) {
    const feedback = [editor.value.feedback, comment].filter(Boolean).join('\n');
    if (feedback.length > 1500) {
      setMessage('Shorten your feedback before adding this comment.');
      return;
    }
    editor.setValue(current => ({ ...current, feedback, editorPosition: null }));
    close();
    requestAnimationFrame(() => {
      const textarea = document.getElementById(feedbackId);
      textarea?.focus();
      textarea?.setSelectionRange(feedback.length, feedback.length);
    });
  }
  return <>
    <header>
      <h2 id={title}>{t(editing ? 'Edit comments' : 'Comment bank')}</h2>
      <ProductAction variant="quiet" disabled={action.busy} onClick={editing ? endEdit : close}>{t(editing ? 'Cancel' : 'Done')}</ProductAction>
    </header>
    <div className="teaching-comments-body">
      {failed ? <>
        <p role="alert">{t('Comments could not be loaded.')}</p>
        <ProductAction onClick={() => { setFailed(false); setRetry(value => value + 1); }}>{t('Retry')}</ProductAction>
      </> : !bank ? <p role="status">{t('Loading comments…')}</p> : editing ? <>
        <label htmlFor={title + '-comments'}>{t('One comment per line. Save up to 24 comments, each up to 240 characters.')}</label>
        <textarea ref={field} id={title + '-comments'} className="v-field" rows={7}
          disabled={action.busy || action.readOnly} value={draft} aria-invalid={invalid}
          onChange={event => setDraft(event.target.value)} />
        {invalid && <p role="alert">{t('Check the number and length of your comments.')}</p>}
        {action.notice && <p role="alert">{t(action.notice)}</p>}
        <ProductAction variant="primary" busy={action.busy} disabled={disabled || action.readOnly || invalid || unchanged}
          onClick={save}>{t(!comments.length && bank.comments.length ? 'Remove all comments' : 'Save comments')}</ProductAction>
      </> : <>
        <p className="v-muted">{t(bank.comments.length ? 'Choose a comment to add to your feedback draft.'
          : 'Save feedback you use often. Only you can see your comments.')}</p>
        {message && <p role="status">{t(message)}</p>}
        {bank.comments.length > 0 && <ul>{bank.comments.map(comment =>
          <li key={comment}><button type="button" onClick={() => insert(comment)} disabled={disabled || editor.readOnly}>
            <bdi>{comment}</bdi><Plus size={18} aria-hidden="true" />
          </button></li>)}</ul>}
        <ProductAction ref={editButton} variant={bank.comments.length ? 'secondary' : 'primary'}
          disabled={action.readOnly || disabled} onClick={beginEdit}>{t(bank.comments.length ? 'Edit comments' : 'Add comments')}</ProductAction>
      </>}
    </div>
  </>;
}
