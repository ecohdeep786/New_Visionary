import { useId, useState } from 'react';

export default function PortfolioVersion({ snapshot, revision, t }) {
  const field = useId();
  const [index, setIndex] = useState(0);
  const file = snapshot.files[index];
  return <section className="v-card grid gap-4" aria-label={t('Saved project revision')}>
    <header className="grid gap-1">
      <p className="v-section-label">{t('Revision {number}', { number: revision })}</p>
      <h2 className="text-xl font-semibold">{snapshot.title}</h2>
      <p className="v-muted text-sm"><time dateTime={snapshot.savedAt}>{new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(snapshot.savedAt))}</time></p>
    </header>
    {snapshot.body && <p className="v-classroom-prose">{snapshot.body}</p>}
    {file && <div className="grid gap-2 min-w-0">
      <label className="font-medium text-sm" htmlFor={field}>{t('Source file')}</label>
      <select className="v-field" id={field} value={index} onChange={event => setIndex(Number(event.target.value))}>
        {snapshot.files.map((item, position) => <option key={item.path} value={position}>{item.path}</option>)}
      </select>
      <pre className="v-notice max-h-80 overflow-auto p-4 text-sm" tabIndex={0} aria-label={file.path}><code>{file.text}</code></pre>
    </div>}
  </section>;
}
