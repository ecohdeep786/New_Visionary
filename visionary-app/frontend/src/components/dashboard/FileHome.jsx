import { useId } from 'react';
import { FolderOpen, FolderPlus, UploadCloud } from 'lucide-react';
import ProductAction from '@/components/ui/ProductAction';
import { StateMessage } from '@/components/ui/WorkspaceFeedback';
import { fileHomeContinuation } from '@/lib/fileHomeContinuation';
import '@/styles/file-home.css';

export function FileHomeStart({ role, t, onUpload, onCreateFolder, uploading }) {
  const teacher = role === 'teacher';
  return <StateMessage className="files-empty file-home-start" illustration="project"
    title={t(teacher ? 'Organize your teaching materials' : 'Keep your classwork together')}
    detail={t(teacher ? 'Drag and drop a file here or create a folder for a class.' : 'Drag and drop a file here or create a folder for a subject.')}>
    <ProductAction onClick={onUpload} disabled={uploading}><UploadCloud size={18} aria-hidden="true" />{t('Choose a file')}</ProductAction>
    <ProductAction variant="quiet" onClick={onCreateFolder}><FolderPlus size={18} aria-hidden="true" />{t('New folder')}</ProductAction>
  </StateMessage>;
}

export function FileHomeContinuation({ items, workspaceId, role, locale, t, Glyph, onOpen, onLocation }) {
  const id = useId();
  const item = fileHomeContinuation(items, workspaceId);
  if (!item) return null;
  const folder = item.kind === 'folder';
  const location = !folder && (!item.shared || item.parentId);
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(item.openedAt));
  return <section className="files-section file-home-continue" aria-labelledby={id}>
    <h2 className="files-section-title" id={id}>{t(role === 'teacher' ? 'Return to your materials' : 'Continue your work')}</h2>
    <div className="file-home-row">
      <Glyph item={item} />
      <div className="file-home-copy">
        <bdi dir="auto" id={id + '-name'} title={item.name}>{item.name}</bdi>
        <span id={id + '-meta'}><time dateTime={item.openedAt}>{t('Opened {date}', { date })}</time>{item.shared && <> · {t('Shared with you')}</>}</span>
      </div>
      <div className="file-home-actions">
        <ProductAction onClick={() => onOpen(item)} aria-labelledby={id + '-open ' + id + '-name'} aria-describedby={id + '-meta'}>
          <span id={id + '-open'}>{t(folder ? 'Open folder' : 'Preview')}</span>
        </ProductAction>
        {location && <ProductAction variant="quiet" onClick={() => onLocation(item, item.parentId)}
          title={t('Show file location')} aria-labelledby={id + '-location ' + id + '-name'}>
          <FolderOpen size={17} aria-hidden="true" /><span id={id + '-location'}>{t('Location')}</span>
        </ProductAction>}
      </div>
    </div>
  </section>;
}
