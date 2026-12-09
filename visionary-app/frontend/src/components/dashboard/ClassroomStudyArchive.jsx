import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocation, useSearchParams } from 'react-router-dom';
import { createAuthTransport } from '@/api/firebase/authTransport';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { useAuth } from '@/lib/AuthContext';
import { classroomCopy } from '@/lib/classroomCopy';
import { deviceTransferCopy } from '@/lib/deviceTransferCopy';
import { downloadText } from '@/lib/downloadText';
import { earlierClassroomStudyLink, earlierClassroomStudySelection, localMigrationClient } from '@/services/localMigrationClient';
import ProductAction from '@/components/ui/ProductAction';

const request = createAuthTransport({ basePath: '/api/account/migration/local' });
const currentAccount = () => firebaseAuth.currentProfile()?.id;
const unavailable = error => [400, 401, 403, 404, 409].includes(error?.status);
const batchSize = 20;

export default function ClassroomStudyArchive({ scope, allowed }) {
  const { personId, workspaceId, locale } = scope;
  const { serverSession } = useAuth();
  const location = useLocation();
  const [params] = useSearchParams();
  const { study, after } = earlierClassroomStudySelection(params);
  const seed = serverSession?.path === location.pathname + location.search &&
    serverSession.classroomStudyArchive?.workspaceId === workspaceId ? serverSession.classroomStudyArchive : null;
  const client = localMigrationClient(personId, workspaceId, currentAccount, request);
  const archive = useQuery({
    queryKey: ['account', personId, 'earlier-classroom-study', workspaceId, study, after],
    queryFn: ({ signal }) => client.earlierStudies({ study, after }, signal),
    enabled: allowed, initialData: allowed ? seed?.data : undefined,
    retry: false, gcTime: 0, staleTime: 0, refetchOnWindowFocus: 'always',
  });
  const t = (key, values) => deviceTransferCopy(locale, key, values);
  const c = classroomCopy(locale);
  const data = allowed && !archive.isError ? archive.data : null;
  const denied = !allowed || unavailable(archive.error) || !data && seed?.unavailable && archive.isPending;
  const failed = !denied && (archive.isError || !data && seed?.retry && archive.isPending);
  return <div className="v-page v-classroom" lang={locale}>
    <header className="v-classroom-actions v-classroom-between">
      <h1 className="v-title">{t('Earlier private study')}</h1>
      <ProductAction to={study || after ? earlierClassroomStudyLink() : '/dashboard/classes'}>
        {study || after ? t('Back to earlier study') : c('Back to classes')}
      </ProductAction>
    </header>
    {data?.item ? <SavedStudy key={data.item.id} item={data.item} locale={locale} t={t} /> :
      data ? <StudyList data={data} locale={locale} t={t} /> : <section className="v-card v-classroom-card">
        <p role="status">{t(denied ? 'This earlier study is unavailable.'
          : failed ? 'Earlier study could not load.' : 'Opening earlier study…')}</p>
        {failed && <ProductAction onClick={() => archive.refetch()} busy={archive.isFetching}>{c('Retry')}</ProductAction>}
      </section>}
  </div>;
}

function StudyList({ data, locale, t }) {
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
  return <section className="v-card v-classroom-card" aria-label={t('Earlier private study')}>
    {data.items.length > 0 ? <ul className="v-classroom-list">{data.items.map(row => <li key={row.id}>
      <ProductAction to={earlierClassroomStudyLink({ study: row.id })}>{row.title}</ProductAction>
      <p className="v-muted">{t(row.attemptCount === 1 ? 'One rehearsal attempt' : '{count} rehearsal attempts', { count: row.attemptCount })}
        {' · '}<time dateTime={row.importedAt}>{date.format(new Date(row.importedAt))}</time></p>
    </li>)}</ul> : <p>{t('There is no earlier private study here yet.')}</p>}
    {data.nextAfter && <ProductAction to={earlierClassroomStudyLink({ after: data.nextAfter })}>{t('More earlier studies')}</ProductAction>}
  </section>;
}

function SavedStudy({ item, locale, t }) {
  const [visible, setVisible] = useState(batchSize);
  const { snapshot } = item;
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });
  const history = snapshot.attempts.slice(-visible).reverse();
  return <>
    <section className="v-card v-classroom-card">
      <h2 className="break-words">{snapshot.title}</h2>
      {(snapshot.attempts.length > 0 || snapshot.position > 0 || snapshot.round > 0) &&
        <p>{t('Saved at question {number}, round {round}', { number: snapshot.position + 1, round: snapshot.round + 1 })}</p>}
      {snapshot.question && <label>{t('Saved question')}<textarea readOnly rows={4} className="v-field" value={snapshot.question} /></label>}
      <div className="v-classroom-actions">
        <ProductAction onClick={() => downloadText('visionary-earlier-private-study.json', JSON.stringify(snapshot, null, 2), 'application/json')}>
          {t('Download saved study')}
        </ProductAction>
      </div>
    </section>
    {history.length > 0 && <section className="v-card v-classroom-card">
      <h2>{t('Earlier rehearsal attempts')}</h2>
      <ol className="v-classroom-list">
        {history.map((attempt, index) => {
          const question = snapshot.questions[attempt.questionIndex];
          return <li key={snapshot.attempts.length - index - 1} className="break-words">
            <p className="whitespace-pre-wrap">{question.prompt}</p>
            <p className="v-muted">{t('Your answer')} {' '}<strong>{question.options[attempt.selection]}</strong></p>
            <p>{t(attempt.correct ? 'Recorded as correct' : 'Recorded as incorrect')}
              {' · '}<time dateTime={attempt.at}>{date.format(new Date(attempt.at))}</time></p>
            <details>
              <summary>{t('Answer choices')}</summary>
              <ol className="list-decimal pl-6">{question.options.map((option, i) => <li key={i}>{option}</li>)}</ol>
            </details>
          </li>;
        })}
      </ol>
      {visible < snapshot.attempts.length &&
        <ProductAction onClick={() => setVisible(value => value + batchSize)}>{t('Show more attempts')}</ProductAction>}
    </section>}
  </>;
}
