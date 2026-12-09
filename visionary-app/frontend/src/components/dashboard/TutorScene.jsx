import { useEffect, useMemo, useRef, useState } from 'react';
import { drawTutorScene, tutorMesh } from '@/lib/tutorGeometry';
import ProductAction from '@/components/ui/ProductAction';

const degrees = value => (Math.round(value) % 360 + 360) % 360;
const pitch = value => Math.min(75, Math.max(-75, Math.round(value)));

export default function TutorScene({ scene, camera, hotspot, disabled, onChange, locale, t }) {
  const canvas = useRef(null);
  const drag = useRef(null);
  const [preview, setPreview] = useState(null);
  const angles = preview ?? camera ?? scene.camera;
  const selected = scene.hotspots.find(spot => spot.id === hotspot);
  const mesh = useMemo(() => tutorMesh(scene.nodes), [scene.nodes]);

  useEffect(() => {
    const element = canvas.current;
    const context = element.getContext('2d');
    if (!context) return;
    function paint() {
      const { width, height } = element.getBoundingClientRect();
      if (!width || !height) return;
      const pixelRatio = Math.min(2, window.devicePixelRatio || 1);
      element.width = Math.round(width * pixelRatio);
      element.height = Math.round(height * pixelRatio);
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      drawTutorScene(context, mesh, angles, width, height, selected?.nodeId);
    }
    const observer = new ResizeObserver(paint);
    observer.observe(element);
    paint();
    return () => observer.disconnect();
  }, [mesh, angles, selected?.nodeId]);

  function begin(event) {
    if (disabled || event.button !== 0 || !event.isPrimary) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, camera: angles };
  }
  function dragCamera(event) {
    const origin = drag.current;
    return origin && { ...origin.camera,
      yaw: degrees(origin.camera.yaw + (event.clientX - origin.x) * 0.6),
      pitch: pitch(origin.camera.pitch - (event.clientY - origin.y) * 0.45) };
  }
  function stop(event, commit) {
    const result = dragCamera(event);
    drag.current = null;
    setPreview(null);
    if (commit && result && !disabled && (result.yaw !== angles.yaw || result.pitch !== angles.pitch || preview)) {
      onChange({ camera: result });
    }
  }

  return <div className="mt-4 space-y-3">
    <canvas ref={canvas} role="img" aria-label={scene.description} lang={locale}
      className="block aspect-video w-full touch-pan-y rounded-xl border border-[var(--v-line)] bg-[var(--v-surface)]"
      onPointerDown={begin} onPointerMove={event => { if (drag.current) setPreview(dragCamera(event)); }}
      onPointerUp={event => stop(event, true)} onPointerCancel={event => stop(event, false)} />
    <div role="group" aria-label={t('Model camera')} className="grid gap-x-4 gap-y-2 sm:grid-cols-3">
      {[
        { key: 'yaw', title: 'Rotate', min: 0, max: 360 },
        { key: 'pitch', title: 'Tilt', min: -75, max: 75 },
        { key: 'zoom', title: 'Zoom', min: 60, max: 180 },
      ].map(control => <label className="min-w-0 text-sm" key={control.key}>
        <span>{t(control.title)}</span>
        <input type="range" min={control.min} max={control.max} value={angles[control.key]} disabled={disabled}
          className="mt-1 block w-full accent-[#0071E3]"
          onChange={event => onChange({ camera: { ...angles, [control.key]: Number(event.target.value) } })} />
      </label>)}
    </div>
    {scene.hotspots.length > 0 && <div role="group" aria-label={t('Explore parts of the model')} className="flex flex-wrap gap-2" lang={locale}>
      {scene.hotspots.map(spot => <ProductAction key={spot.id} variant="quiet" disabled={disabled}
        aria-pressed={spot.id === hotspot} onClick={() => onChange({ hotspot: spot.id === hotspot ? null : spot.id })}>
        {spot.label}
      </ProductAction>)}
    </div>}
    {selected && <p role="status" className="v-muted break-words text-sm" lang={locale}>{selected.text}</p>}
  </div>;
}
