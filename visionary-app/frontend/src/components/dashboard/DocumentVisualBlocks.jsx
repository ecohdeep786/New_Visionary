import { useEffect, useRef, useState } from 'react';
import { BarChart3, Check, Circle, Link2, Minus, Pencil, Plus, RefreshCw, Square, Trash2, Type, X } from 'lucide-react';
import {
  DRAWING_HEIGHT, DRAWING_WIDTH, chartSvg, drawingElementBounds, drawingSvgInner, moveDrawingElement,
  newDrawingElement, normalizeChart, normalizeDrawing, resizeDrawingElement,
} from '@/lib/documentVisuals';

const SHAPE_TOOLS = [
  ['rect', 'Rectangle', Square],
  ['roundRect', 'Rounded rectangle', Square],
  ['ellipse', 'Ellipse', Circle],
  ['triangle', 'Triangle', Pencil],
  ['diamond', 'Diamond', Plus],
  ['line', 'Line', Minus],
  ['arrow', 'Arrow', Pencil],
  ['text', 'Text box', Type],
  ['path', 'Freehand', Pencil],
];

function clampCanvas(value, max) {
  return Math.max(0, Math.min(max, value));
}
function pointerPoint(svg, event) {
  const rect = svg?.getBoundingClientRect();
  if (!rect || !rect.width || !rect.height) return { x: 0, y: 0 };
  return {
    x: clampCanvas(((event.clientX - rect.left) / rect.width) * DRAWING_WIDTH, DRAWING_WIDTH),
    y: clampCanvas(((event.clientY - rect.top) / rect.height) * DRAWING_HEIGHT, DRAWING_HEIGHT),
  };
}

export function DrawingBlock({ block, editingAllowed, active, t, onChange, onSelect, onBeginEdit, onEndEdit, onDone }) {
  const [draft, setDraft] = useState(() => normalizeDrawing(block));
  const draftRef = useRef(draft);
  const containerRef = useRef(null);
  const svgRef = useRef(null);
  const dragRef = useRef(null);
  const [selectedId, setSelectedId] = useState(null);
  const [penMode, setPenMode] = useState(false);
  useEffect(() => {
    const next = normalizeDrawing(block);
    draftRef.current = next;
    setDraft(next);
    if (selectedId && !next.elements.some(element => element.id === selectedId)) setSelectedId(null);
  }, [block]);
  function updateDraft(next, commit = false) {
    const normalized = normalizeDrawing(next);
    draftRef.current = normalized;
    setDraft(normalized);
    if (commit) onChange({ elements: normalized.elements, background: normalized.background, width: DRAWING_WIDTH, height: DRAWING_HEIGHT }, true);
  }
  function patchElement(id, patch, commit = true) {
    const current = draftRef.current;
    const nextElements = current.elements.map(element => element.id === id ? { ...element, ...patch } : element);
    updateDraft({ ...current, elements: nextElements }, commit);
  }
  function addShape(kind) {
    if (!editingAllowed) return;
    const current = draftRef.current;
    if (kind === 'path') { setPenMode(value => !value); return; }
    setPenMode(false);
    const offset = (current.elements.length % 5) * 16;
    const extra = ['line', 'arrow'].includes(kind)
      ? { x1: 120 + offset, y1: 120 + offset, x2: 340 + offset, y2: 220 + offset }
      : kind === 'text'
        ? { x: 120 + offset, y: 140 + offset, text: t('Text') }
        : { x: 160 + offset, y: 110 + offset };
    const element = newDrawingElement(kind, extra);
    const next = { ...current, elements: [...current.elements, element] };
    setSelectedId(element.id);
    updateDraft(next, true);
  }
  function deleteSelected() {
    if (!selectedId || !editingAllowed) return;
    const current = draftRef.current;
    updateDraft({ ...current, elements: current.elements.filter(element => element.id !== selectedId) }, true);
    setSelectedId(null);
  }
  function startPointer(event, kind = 'move') {
    if (!editingAllowed) return;
    event.stopPropagation();
    onSelect?.(block.id);
    if (!(event.target instanceof Element)) return;
    const targetId = event.target.closest('[data-drawing-element]')?.getAttribute('data-drawing-element')
      || (kind === 'resize' ? selectedId : null);
    if (kind === 'draw-path') {
      const point = pointerPoint(svgRef.current, event);
      const element = newDrawingElement('path', { points: [[point.x, point.y], [point.x + 0.5, point.y + 0.5]] });
      const current = draftRef.current;
      const next = { ...current, elements: [...current.elements, element] };
      setSelectedId(element.id);
      updateDraft(next, false);
      dragRef.current = { kind, id: element.id, points: [[point.x, point.y]] };
      try { containerRef.current?.setPointerCapture?.(event.pointerId); } catch { /* optional */ }
      return;
    }
    if (!targetId) { if (kind === 'move') setSelectedId(null); return; }
    const element = draftRef.current.elements.find(row => row.id === targetId);
    if (!element) return;
    setSelectedId(targetId);
    const point = pointerPoint(svgRef.current, event);
    if (kind === 'resize') {
      const bounds = drawingElementBounds(element);
      dragRef.current = { kind, id: targetId, startX: point.x, startY: point.y, element, bounds };
    } else {
      dragRef.current = { kind: 'move', id: targetId, startX: point.x, startY: point.y, element, moved: false };
    }
    try { containerRef.current?.setPointerCapture?.(event.pointerId); } catch { /* optional */ }
  }
  function movePointer(event) {
    const drag = dragRef.current;
    if (!drag) return;
    const point = pointerPoint(svgRef.current, event);
    if (drag.kind === 'draw-path') {
      if (drag.points.length > 220) return;
      const last = drag.points[drag.points.length - 1];
      if (Math.hypot(point.x - last[0], point.y - last[1]) < 3) return;
      drag.points.push([Math.round(point.x * 10) / 10, Math.round(point.y * 10) / 10]);
      const current = draftRef.current;
      const elements = current.elements.map(element => element.id === drag.id ? { ...element, points: drag.points.map(entry => [...entry]) } : element);
      updateDraft({ ...current, elements }, false);
      return;
    }
    const current = draftRef.current;
    let element;
    if (drag.kind === 'resize') {
      const width = point.x - drag.bounds.x;
      const height = point.y - drag.bounds.y;
      element = resizeDrawingElement(drag.element, width, height);
    } else {
      const dx = point.x - drag.startX, dy = point.y - drag.startY;
      if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 2) return;
      drag.moved = true;
      element = moveDrawingElement(drag.element, dx, dy);
    }
    const elements = current.elements.map(row => row.id === drag.id ? element : row);
    updateDraft({ ...current, elements }, false);
  }
  function endPointer(event) {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    try { containerRef.current?.releasePointerCapture?.(event.pointerId); } catch { /* optional */ }
    if (drag.kind === 'draw-path' && drag.points.length >= 2) {
      const current = draftRef.current;
      updateDraft({ ...current, elements: current.elements.map(element => element.id === drag.id ? { ...element, points: drag.points.map(entry => [...entry]) } : element) }, true);
      setPenMode(false);
      return;
    }
    if (drag.kind === 'draw-path') {
      const current = draftRef.current;
      updateDraft({ ...current, elements: current.elements.filter(element => element.id !== drag.id) }, false);
      setPenMode(false);
      return;
    }
    if (drag.kind === 'move' && !drag.moved) return;
    updateDraft(draftRef.current, true);
  }
  function keyDown(event) {
    if (!editingAllowed || !selectedId) return;
    if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); event.stopPropagation(); deleteSelected(); return; }
    if (event.key === 'Escape') { setSelectedId(null); setPenMode(false); return; }
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
      event.preventDefault(); event.stopPropagation();
      const step = event.shiftKey ? 10 : 2;
      const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
      const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
      const current = draftRef.current;
      const elements = current.elements.map(element => element.id === selectedId ? moveDrawingElement(element, dx, dy) : element);
      updateDraft({ ...current, elements }, true);
    }
  }
  const svgInner = drawingSvgInner({ ...draft, id: block.id }, { editable: true, block: { id: block.id } });
  const selected = draft.elements.find(element => element.id === selectedId) || null;
  const bounds = drawingElementBounds(selected);
  const label = block.alt || t('Drawing');
  return <div ref={containerRef} className="doc-drawing-block" data-active={active || undefined} data-editing={editingAllowed && active ? 'true' : undefined}
    onPointerMove={movePointer} onPointerUp={endPointer} onPointerCancel={endPointer}
    onKeyDown={keyDown} onFocus={() => onSelect?.(block.id)}>
    {editingAllowed && active && <div className="doc-visual-toolbar doc-drawing-toolbar" role="toolbar" aria-label={t('Drawing tools')}>
      <div className="doc-visual-tool-group" role="group" aria-label={t('Shapes')}>
        {SHAPE_TOOLS.map(([kind, labelKey, Icon]) => <button key={kind} type="button" className="doc-visual-tool" disabled={!editingAllowed}
          aria-label={t(labelKey)} title={t(labelKey)} aria-pressed={kind === 'path' ? penMode : undefined} onClick={() => addShape(kind)}>
          <Icon size={15} aria-hidden="true" />
        </button>)}
      </div>
      {selected && <div className="doc-visual-tool-group doc-visual-properties" role="group" aria-label={t('Shape options')}>
        {selected.kind === 'text' ? <>
          <input className="v-field doc-visual-text-input" value={selected.text || ''} maxLength={500} placeholder={t('Text')} aria-label={t('Text')}
            onFocus={() => onBeginEdit?.(block.id)} onBlur={onEndEdit}
            onChange={event => patchElement(selected.id, { text: event.target.value }, false)} />
          <label className="doc-visual-field">{t('Font size')}
            <input type="number" min={8} max={96} value={selected.fontSize || 24} aria-label={t('Font size')}
              onFocus={() => onBeginEdit?.(block.id)} onBlur={onEndEdit}
              onChange={event => patchElement(selected.id, { fontSize: Number(event.target.value) || 24 }, false)} />
          </label>
          <label className="doc-visual-color" title={t('Text colour')}><span>{t('Text colour')}</span>
            <input type="color" aria-label={t('Text colour')} value={selected.fill || '#1f1f1f'} onChange={event => patchElement(selected.id, { fill: event.target.value }, true)} />
          </label>
        </> : <>
          {selected.kind !== 'line' && selected.kind !== 'arrow' && selected.kind !== 'path' && <label className="doc-visual-color" title={t('Fill colour')}><span>{t('Fill colour')}</span>
            <input type="color" aria-label={t('Fill colour')} value={selected.fill || '#e8f0fe'} onChange={event => patchElement(selected.id, { fill: event.target.value }, true)} />
          </label>}
          <label className="doc-visual-color" title={t('Line colour')}><span>{t('Line colour')}</span>
            <input type="color" aria-label={t('Line colour')} value={selected.stroke || '#1a73e8'} onChange={event => patchElement(selected.id, { stroke: event.target.value }, true)} />
          </label>
          <label className="doc-visual-field">{t('Line weight')}
            <input type="number" min={0} max={24} value={selected.strokeWidth ?? 1} aria-label={t('Line weight')}
              onChange={event => patchElement(selected.id, { strokeWidth: Number(event.target.value) || 0 }, true)} />
          </label>
        </>}
        <button type="button" className="doc-visual-tool doc-visual-delete" aria-label={t('Delete')} title={t('Delete')} onClick={deleteSelected}><Trash2 size={15} aria-hidden="true" /></button>
      </div>}
      <button type="button" className="doc-visual-done" onClick={() => { setPenMode(false); setSelectedId(null); onDone?.(); }}><Check size={15} aria-hidden="true" />{t('Done')}</button>
    </div>}
    <div className="doc-drawing-canvas" data-pen={penMode || undefined}>
      <svg ref={svgRef} className="doc-drawing-svg" viewBox={`0 0 ${DRAWING_WIDTH} ${DRAWING_HEIGHT}`} role="img" aria-label={label}
        tabIndex={editingAllowed ? 0 : undefined}
        onPointerDown={event => {
          if (!editingAllowed) { onSelect?.(block.id); return; }
          if (penMode) { startPointer(event, 'draw-path'); return; }
          if (event.target instanceof Element && event.target.closest('[data-drawing-element]')) startPointer(event, 'move');
          else { onSelect?.(block.id); setSelectedId(null); }
        }}
        dangerouslySetInnerHTML={{ __html: svgInner.marker + svgInner.content }} />
      {editingAllowed && active && selected && bounds && <svg className="doc-drawing-overlay" viewBox={`0 0 ${DRAWING_WIDTH} ${DRAWING_HEIGHT}`} aria-hidden="true">
        <rect x={bounds.x} y={bounds.y} width={Math.max(4, bounds.w)} height={Math.max(4, bounds.h)} fill="none" stroke="#1a73e8" strokeWidth="2" strokeDasharray="5 4" vectorEffect="non-scaling-stroke" />
        <circle className="doc-drawing-resize" cx={bounds.x + bounds.w} cy={bounds.y + bounds.h} r="9" fill="#ffffff" stroke="#1a73e8" strokeWidth="2"
          vectorEffect="non-scaling-stroke" onPointerDown={event => { event.stopPropagation(); startPointer(event, 'resize'); }} />
      </svg>}
      {!draft.elements.length && <div className="doc-drawing-empty">{t('Add a shape or text box to start')}</div>}
    </div>
  </div>;
}

export function ChartBlock({ block, editingAllowed, active, t, onChange, onSelect, onBeginEdit, onEndEdit, onUpdateSource = null, updating = false }) {
  const [draft, setDraft] = useState(() => normalizeChart(block));
  const draftRef = useRef(draft);
  useEffect(() => {
    const next = normalizeChart(block);
    draftRef.current = next;
    setDraft(next);
  }, [block]);
  function change(patch, history = true) {
    const next = normalizeChart({ ...draftRef.current, ...patch });
    draftRef.current = next;
    setDraft(next);
    onChange({ chartType: next.chartType, title: next.title, labels: next.labels, values: next.values, color: next.color, showLegend: next.showLegend, showValues: next.showValues, gridlines: next.gridlines }, history);
  }
  const chart = normalizeChart(draft);
  return <div className="doc-chart-block" data-active={active || undefined} data-linked-source={block.sourceSheetId ? 'true' : undefined}
    onPointerDown={() => onSelect?.(block.id)} onFocus={() => onSelect?.(block.id)}>
    <div className="doc-chart-svg" dangerouslySetInnerHTML={{ __html: chartSvg(chart) }} />
    {block.sourceSheetId && <div className="doc-chart-source" onPointerDown={event => event.stopPropagation()}>
      <div className="doc-chart-source-copy">
        <strong><Link2 size={13} aria-hidden="true" />{t('Linked to {name}', { name: block.sourceTitle || block.sourceSheetName || t('Sheets') })}</strong>
        <span>{[block.sourceSheetName, block.sourceRange].filter(Boolean).join(' \u00b7 ')}</span>
      </div>
      {editingAllowed && onUpdateSource && <button type="button" className="doc-visual-tool doc-chart-update" disabled={updating} onClick={() => onUpdateSource(block.id)} title={t('Update from Sheets')}>
        <RefreshCw size={13} aria-hidden="true" />{updating ? t('Updating\u2026') : t('Update')}
      </button>}
      {block.sourceError && <p className="doc-chart-source-error" role="alert">{block.sourceError}</p>}
    </div>}
    {editingAllowed && active && <div className="doc-chart-editor" onPointerDown={event => event.stopPropagation()}>
      <div className="doc-chart-editor-head">
        <BarChart3 size={15} aria-hidden="true" />
        <label>{t('Chart type')}
          <select className="v-field" value={chart.chartType} onChange={event => change({ chartType: event.target.value }, true)} aria-label={t('Chart type')}>
            <option value="column">{t('Column')}</option><option value="bar">{t('Bar')}</option><option value="line">{t('Line')}</option><option value="pie">{t('Pie')}</option>
          </select>
        </label>
        <label>{t('Title')}
          <input className="v-field" value={chart.title} maxLength={120} placeholder={t('Chart title')} aria-label={t('Chart title')}
            onFocus={() => onBeginEdit?.(block.id)} onBlur={onEndEdit}
            onChange={event => change({ title: event.target.value }, false)} />
        </label>
        <label className="doc-visual-color" title={t('Colour')}><span>{t('Colour')}</span>
          <input type="color" aria-label={t('Colour')} value={chart.color} onChange={event => change({ color: event.target.value }, true)} />
        </label>
      </div>
      <div className="doc-chart-data" role="group" aria-label={t('Chart data')}>
        <div className="doc-chart-data-head"><span>{t('Label')}</span><span>{t('Value')}</span><span /></div>
        {chart.labels.map((label, index) => <div key={index} className="doc-chart-data-row">
          <input className="v-field" value={label} maxLength={80} aria-label={`${t('Label')} ${index + 1}`}
            onFocus={() => onBeginEdit?.(block.id)} onBlur={onEndEdit}
            onChange={event => { const labels = chart.labels.map((value, i) => i === index ? event.target.value : value); change({ labels }, false); }} />
          <input className="v-field" type="number" value={chart.values[index] ?? 0} aria-label={`${t('Value')} ${index + 1}`}
            onFocus={() => onBeginEdit?.(block.id)} onBlur={onEndEdit}
            onChange={event => { const values = chart.values.map((value, i) => i === index ? Number(event.target.value) || 0 : value); change({ values }, false); }} />
          <button type="button" className="doc-visual-tool" disabled={chart.labels.length <= 1} aria-label={`${t('Remove row')} ${index + 1}`} title={t('Remove row')}
            onClick={() => change({ labels: chart.labels.filter((_, i) => i !== index), values: chart.values.filter((_, i) => i !== index) }, true)}><X size={14} aria-hidden="true" /></button>
        </div>)}
        <button type="button" className="docs-link-button doc-chart-add-row" disabled={chart.labels.length >= 12}
          onClick={() => change({ labels: [...chart.labels, `${t('Item')} ${chart.labels.length + 1}`], values: [...chart.values, 0] }, true)}><Plus size={14} aria-hidden="true" />{t('Add row')}</button>
      </div>
      <div className="doc-chart-checks">
        <label className="doc-check"><input type="checkbox" checked={chart.showLegend} onChange={event => change({ showLegend: event.target.checked }, true)} />{t('Legend')}</label>
        <label className="doc-check"><input type="checkbox" checked={chart.showValues} onChange={event => change({ showValues: event.target.checked }, true)} />{t('Show values')}</label>
        <label className="doc-check"><input type="checkbox" checked={chart.gridlines} onChange={event => change({ gridlines: event.target.checked }, true)} />{t('Gridlines')}</label>
      </div>
    </div>}
  </div>;
}
