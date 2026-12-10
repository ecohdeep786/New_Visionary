import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { useWorkspace } from '@/hooks/useWorkspace';
import ProductAction from '@/components/ui/ProductAction';

function TrackSelect({ label, prompt, items, value, onChange, disabled }) {
  return <label className="grid gap-1 text-sm font-medium">{label}
    <select className="v-field" value={value} onChange={event => onChange(event.target.value)} disabled={disabled}>
      <option value="">{prompt}</option>
      {items?.map(item => <option value={item.id} key={item.id}>{item.name ?? item.title}</option>)}
    </select>
  </label>;
}

function OpenTrack({ saved, ready, t }) {
  const { active, workspaces, selectWorkspace } = useWorkspace();
  const navigate = useNavigate();
  const [switching, setSwitching] = useState(false);
  const [failed, setFailed] = useState(false);
  const personal = workspaces.find(workspace => workspace.isPersonal && workspace.role === 'OWNER');
  const route = '/dashboard/learn?' + new URLSearchParams({ node: saved.id });
  async function openPersonal() {
    const from = window.location.href;
    setFailed(false);
    setSwitching(true);
    try {
      const opened = await selectWorkspace(personal.id);
      if (window.location.href !== from) return;
      if (opened) navigate(route);
      else setFailed(true);
    } catch {
      if (window.location.href === from) setFailed(true);
    } finally {
      setSwitching(false);
    }
  }
  if (!ready || !personal) return null;
  if (active.id === personal.id) return <ProductAction to={route}>{t('Open track in Learn')}</ProductAction>;
  return <>
    <ProductAction type="button" onClick={openPersonal} busy={switching}>{t('Open track in personal Learn')}</ProductAction>
    {failed && <p role="alert">{t('Your personal workspace could not be opened.')}</p>}
  </>;
}

export default function CareerTracks({ client, scope, catalogue, saved, onChange, ready, readOnly, t }) {
  const cache = useQueryClient();
  const [categoryId, setCategory] = useState('');
  const [subcategoryId, setSubcategory] = useState('');
  const edition = catalogue?.edition;
  const category = catalogue?.items.find(item => item.id === categoryId);
  const books = useQuery({
    queryKey: [...scope, 'track-catalogue', edition, categoryId],
    queryFn: ({ signal }) => client.tracks({ edition, categoryId }, signal),
    enabled: Boolean(edition && category),
    retry: false,
  });
  const subcategory = books.data?.items.find(item => item.id === subcategoryId);
  const tracks = useQuery({
    queryKey: [...scope, 'track-catalogue', edition, categoryId, subcategoryId],
    queryFn: ({ signal }) => client.tracks({ edition, categoryId, subcategoryId }, signal),
    enabled: Boolean(edition && category && subcategory),
    retry: false,
  });
  const failed = catalogue === null || books.isError || tracks.isError;
  const checking = books.isFetching || tracks.isFetching;
  function choose(id) {
    const track = tracks.data?.items.find(item => item.id === id);
    if (track) onChange(track);
  }

  return <fieldset className="grid gap-2 min-w-0" disabled={readOnly}>
    <legend className="text-sm font-semibold">{t('Published skill tracks')}</legend>
    {saved && <>
      <p className="text-sm">{saved.category} · {saved.subcategory} · <strong>{saved.title}</strong></p>
      <div className="flex flex-wrap gap-2">
        <ProductAction type="button" onClick={() => onChange(null)}>{t('Remove track')}</ProductAction>
        {saved.edition === edition && <OpenTrack saved={saved} ready={ready} t={t} />}
      </div>
      {catalogue !== null && edition !== saved.edition && <p className="v-muted">{t('This track is unavailable in your current curriculum.')}</p>}
    </>}
    {failed && <div className="flex flex-wrap items-center gap-2">
      <p role="status">{t('Published skill tracks could not be checked.')}</p>
      <ProductAction type="button" onClick={() => cache.invalidateQueries({ queryKey: scope })}>{t('Try again')}</ProductAction>
    </div>}
    {catalogue && !catalogue.items.length && <p className="v-muted">{t('No published skill tracks are available for your curriculum.')}</p>}
    {catalogue?.items.length > 0 && <div className="grid gap-3 sm:grid-cols-3">
      <TrackSelect label={t('Track category')} prompt={t('Choose a category')} items={catalogue.items} value={category?.id ?? ''}
        onChange={id => { setCategory(id); setSubcategory(''); }} />
      <TrackSelect label={t('Track subcategory')} prompt={t('Choose a subcategory')} items={books.isError ? [] : books.data?.items}
        value={subcategory?.id ?? ''} onChange={setSubcategory} disabled={!category || !books.data || books.isError} />
      <TrackSelect label={t('Skill track')} prompt={t('Choose a skill track')} items={tracks.isError ? [] : tracks.data?.items}
        value={tracks.data?.items.some(item => item.id === saved?.id) ? saved.id : ''}
        onChange={choose} disabled={!subcategory || !tracks.data || tracks.isError} />
    </div>}
    {checking && <p className="v-muted" role="status">{t('Checking published tracks…')}</p>}
  </fieldset>;
}
