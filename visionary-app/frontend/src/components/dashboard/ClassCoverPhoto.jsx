import { useEffect, useRef, useState } from 'react';
import { ImagePlus } from 'lucide-react';
import ProductAction from '@/components/ui/ProductAction';
import { decodeImage } from '@/lib/profilePhoto';
import { coverImage } from '@/lib/classCover';

function renderCrop(image, { zoom, x, y }) {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  const width = Math.min(image.width, image.height / 1.26) / zoom;
  const height = width * 1.26;
  for (const size of [250, 200, 150, 100]) {
    canvas.width = size;
    canvas.height = size * 1.26;
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, (image.width - width) * x / 100, (image.height - height) * y / 100, width, height,
      0, 0, canvas.width, canvas.height);
    for (const quality of [.85, .7, .55, .42]) {
      const jpeg = coverImage(canvas.toDataURL('image/jpeg', quality));
      if (jpeg) return jpeg;
    }
  }
  throw Error();
}

const centered = { zoom: 1, x: 50, y: 50 };
export default function ClassCoverPhoto({ t, onChange, photo, disabled, reading, setReading }) {
  const input = useRef(null);
  const source = useRef(null);
  const token = useRef(0);
  const [crop, setCrop] = useState(centered);
  const [error, setError] = useState('');
  useEffect(() => () => {
    token.current++;
    source.current?.close();
  }, []);
  function adjust(next) {
    try {
      const data = renderCrop(source.current.image, next);
      setCrop(next);
      onChange(data);
      setError('');
    } catch { setError('Choose a different image.'); }
  }
  async function read(file) {
    if (!file || disabled || reading) return;
    const id = ++token.current;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) {
      setReading(false);
      setError('Choose a JPEG, PNG or WebP image up to 10 MB.');
      return;
    }
    setReading(true);
    try {
      const decoded = await decodeImage(file);
      if (id !== token.current) { decoded.close(); return; }
      source.current?.close();
      source.current = decoded;
      adjust(centered);
    } catch {
      if (id === token.current) setError('Choose a different image.');
    } finally {
      if (id === token.current) setReading(false);
    }
  }
  return <div className="cover-photo" onDragOver={event => event.preventDefault()}
    onDrop={event => { event.preventDefault(); void read(event.dataTransfer.files[0]); }}>
    <input ref={input} type="file" hidden accept="image/jpeg,image/png,image/webp"
      onChange={event => { void read(event.target.files[0]); event.target.value = ''; }} />
    <div className="v-classroom-actions">
      <ProductAction busy={reading} disabled={disabled} onClick={() => input.current.click()}>
        <ImagePlus size={18} aria-hidden="true" />{t(photo ? 'Replace photo' : 'Choose photo')}
      </ProductAction>
      {photo && <ProductAction disabled={disabled || reading} variant="quiet" onClick={() => onChange('')}>{t('Remove photo')}</ProductAction>}
    </div>
    {photo && source.current && <fieldset disabled={disabled || reading}>
      {Object.entries({ zoom: 'Zoom', x: 'Horizontal position', y: 'Vertical position' }).map(([key, label]) =>
        <label key={key}>{t(label)}<input type="range" min={key === 'zoom' ? 1 : 0} max={key === 'zoom' ? 3 : 100}
          step={key === 'zoom' ? .05 : 1} value={crop[key]}
          onChange={event => adjust({ ...crop, [key]: Number(event.target.value) })} /></label>)}
    </fieldset>}
    {error && <p role="alert" className="v-join-error">{t(error)}</p>}
  </div>;
}
