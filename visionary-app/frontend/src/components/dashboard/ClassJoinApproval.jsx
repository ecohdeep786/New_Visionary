import { useCallback, useEffect, useRef } from 'react';
import { AvatarFace } from '@/components/ProfileAvatar';
import ProductAction from '@/components/ui/ProductAction';
import { classroomAvatarHue, classroomDeviceName } from '@/lib/classroomDevice';
import { useJoinApproval } from './classJoinRequests';

export default function ClassJoinApproval({ t, disabled = false, classNameLabel, surface, escapeRef, ...props }) {
  const approval = useJoinApproval(props);
  const { list, checkedIds, review, phase, notice, canSubmit, canCheck, blocked, toggle, toggleShown,
    submit, back, cancel, check } = approval;
  const { requests, scope } = props;
  const root = useRef(null);
  const previous = useRef(phase);
  const focusAfterRead = useRef(false);
  const selecting = phase === 'select';
  const busy = phase === 'checking' || phase === 'sending';
  const readOnly = list.mode === 'readOnly';
  const rows = review?.rows ?? list.rows;
  const count = checkedIds.length;
  const mixed = count > 0 && count < rows.length;

  useEffect(() => {
    if (previous.current !== phase) {
      if (selecting) focusAfterRead.current = true;
      else if (!busy) root.current?.querySelector('h3')?.focus();
    }
    previous.current = phase;
    if (focusAfterRead.current && root.current && !requests.isFetching) {
      const target = root.current.querySelector('[data-join-first]:enabled, [role="status"][tabindex]');
      target?.focus();
      focusAfterRead.current = false;
    }
  }, [phase, selecting, busy, requests.isFetching]);

  const escape = useCallback(event => {
    if (event.key !== 'Escape' || (!count && selecting)) return;
    event.preventDefault();
    event.stopPropagation();
    if (!busy) cancel();
  }, [count, selecting, busy, cancel]);
  // The dialog captures Escape on the document before the row handler runs.
  useEffect(() => {
    if (!escapeRef) return;
    escapeRef.current = escape;
    return () => { escapeRef.current = null; };
  }, [escapeRef, escape]);

  if (list.mode === 'unavailable' || (readOnly && !selecting)) {
    return notice && !requests.isError && !requests.isPaused ? <p role="status" className="v-muted">{t(notice)}</p> : null;
  }
  if (!rows.length && !notice) return null;
  const number = new Intl.NumberFormat(scope.locale).format(count);
  const time = new Intl.DateTimeFormat(scope.locale, { dateStyle: 'medium', timeStyle: 'short' });
  const reviewText = count === 0 ? t('Review requests') : count === 1
    ? t('Review 1 request') : t('Review {number} requests', { number });
  const approveText = count === 1 ? t('Approve 1 request') : t('Approve {number} requests', { number });
  const uncertain = phase === 'unconfirmed' || phase === 'checking';
  const canChoose = selecting && !readOnly;

  return <section ref={root} className={`v-join-panel is-${surface}`} aria-label={t('Join requests')}
    data-stage={phase} onKeyDown={escape}>
    {rows.length > 0 && <header className="v-join-heading">
      <h3 tabIndex={-1}>{selecting ? t('New join requests') : <bdi>{classNameLabel}</bdi>}</h3>
      <span>{selecting ? t('{number} shown', { number: new Intl.NumberFormat(scope.locale).format(rows.length) })
        : t('{number} selected', { number })}</span>
    </header>}
    {readOnly && rows.length > 0 && <p className="v-join-hint">
      {t('You can view requests here. Approvals are temporarily unavailable.')}
    </p>}
    {canChoose && rows.length > 0 && <div className="v-join-tools">
      <label><input type="checkbox" aria-label={t('Select shown')} checked={count === rows.length}
        ref={node => { if (node) node.indeterminate = mixed; }} disabled={disabled || blocked}
        onChange={toggleShown} />{t('Select shown')}</label>
      <span role="status" aria-atomic="true">{t('{number} selected', { number })}</span>
    </div>}
    {rows.length > 0 && <ul className="v-join-rows">
      {rows.map((row, index) => {
        const device = t(classroomDeviceName(row.device));
        const when = time.format(new Date(row.requestedAt));
        const Row = canChoose ? 'label' : 'div';
        return <li key={row.enrollmentId}>
          <Row className="v-join-person">
            <span className="v-join-face" style={{ '--v-avatar-hue': classroomAvatarHue(row.name) }}>
              <AvatarFace name={row.name} photo={row.photo} />
            </span>
            <span className="v-join-name">
              <bdi>{row.name}</bdi>
              <span>{device} · <time dateTime={row.requestedAt}>{when}</time></span>
            </span>
            {canChoose && <input type="checkbox" checked={checkedIds.includes(row.enrollmentId)}
              data-join-first={index === 0 ? '' : undefined} aria-label={`${row.name}, ${device}, ${when}`}
              disabled={disabled || blocked} onChange={() => toggle(row.enrollmentId)} />}
          </Row>
        </li>;
      })}
    </ul>}
    {selecting && list.more && <ProductAction variant="quiet" disabled={disabled || requests.isFetching || props.action.busy}
      busy={requests.isFetchingNextPage} onClick={() => requests.fetchNextPage()}>{t('Show more requests')}</ProductAction>}
    {selecting && !readOnly && !list.more && requests.hasNextPage &&
      <p className="v-join-hint">{t('Approve a group to see more requests.')}</p>}
    {notice && <p className="v-join-hint" role="status" tabIndex={-1}>{t(notice)}</p>}
    {!readOnly && rows.length > 0 && <div className="v-join-actions">
      {!selecting && !busy && <>
        {phase === 'review' && <ProductAction variant="quiet" onClick={back}>{t('Back')}</ProductAction>}
        <ProductAction variant="quiet" onClick={cancel}>{t('Cancel')}</ProductAction>
      </>}
      {uncertain
        ? <ProductAction variant="primary" busy={busy} disabled={disabled || !canCheck} onClick={check}>{t('Check status')}</ProductAction>
        : <ProductAction variant="primary" busy={busy} disabled={disabled || !canSubmit} onClick={submit}>
          {selecting ? reviewText : approveText}
        </ProductAction>}
    </div>}
  </section>;
}
