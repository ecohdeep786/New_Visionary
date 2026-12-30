import { flushAuthoring } from '@/lib/sheetSlideWrite';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlignCenter, AlignCenterVertical, AlignEndVertical, AlignLeft, AlignRight, AlignStartVertical, BarChart3, Bold, Check, CheckCheck, ChevronDown,
  ChevronLeft, ChevronRight, ChevronUp, ClipboardPaste, Cloud, CloudOff, CloudUpload, Copy, CornerUpRight, DollarSign, Download, Eraser, FileDown, FilePlus, FileUp, Filter, Folder, FolderInput, FolderOpen,
  Grid2x2, HelpCircle, History, Image as ImageIcon, Italic, Keyboard, Link2, List, Merge, MessageSquare, MessageSquarePlus, Minus, PaintBucket, Paintbrush, Palette, Pencil, Percent, Plus,
  Printer, RotateCw, Rows3, Columns3, Scissors, Search, Send, Share2, Sigma, Split, StickyNote, Strikethrough, Table2, Trash2, Type, Underline, Upload, WrapText, X,
} from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { workspaceAppsCopy } from '@/lib/workspaceAppsCopy';
import { createWorkspaceAppsClient } from '@/services/workspaceAppsClient';
import { createWorkspaceFilesClient } from '@/services/workspaceFilesClient';
import ProductAction from '@/components/ui/ProductAction';
import { createComputerCopy } from '@/lib/filePickerImport';
import DeviceImport from '@/components/dashboard/DeviceImport';
import { deviceImportCopy } from '@/lib/deviceImportCopy';
import { confirmedCopy, DeviceImportError, importIssue, readDeviceCsv, readImportText, sheetReplacement, workbookCopy } from '@/lib/deviceImport';
import { moveConsent } from '@/lib/fileMoveReview';
import { conversationName } from '@/lib/messageFormat';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  CommentsPanel, downloadBlob, EditorHeader, FilesPickerDialog, NativeAppLibrary, ResourceShareDialog, useNativeItem, VersionHistoryPanel,
} from '@/components/dashboard/WorkspaceAppsShared';
import {
  adjustCellDecimals, applyBorderPreset, applyFill, applyFunctionSuggestion, buildOdsWorkbook, buildSheetPrintHtml, buildXlsxWorkbook, cellKey, cellRef, cellWithLink, cellWithNote, cellWithRaw, checkboxCellNextValue, checkboxCellState, cleanCell, colName, columnWidthOf, compileFindMatcher, conditionalStyleFor, CONDITIONAL_OPERATORS, CONDITIONAL_RULE_TYPES, COLOR_SCALE_PRESETS, CHART_TYPES, copyWorkbookContent,
  csvRowsFromSheet, dataValidationRuleForCell, DATA_VALIDATION_OPERATORS, DATA_VALIDATION_TYPES, deleteSheetColumn, deleteSheetRow, expandNamedRangesInSheets, isImportableSheetFile, linkedFormForSheet, sheetSourceSelection, normalizeSheetImages, parseCsv, parseSheetDateValue, parseWorkbookFile, SheetImportError, sheetImportFormat, workbookFromTableRows,
  filterValuesForColumn, findWorkbookMatches, flattenMenuEntries, formatCellValue, formulaErrorHelp, formulaGroups, formulaSuggestions, frozenOffsets, insertSheetColumn, insertSheetRow,
  isValidNamedRangeName, LEGACY_CONDITIONAL_OPERATORS, LEGACY_CHART_TYPES, LEGACY_VALIDATION_OPERATORS, LEGACY_VALIDATION_TYPES, mergeGridMap, mergePlan, mergedAnchorFor, namedRangeForSelection, normalizeChartInput, normalizeMerges, normalizeRangeString, numberFormats, parseClipboardTable, parseRange, parseValidationOptions, rangeCellKeys, rangeLabel, rawOf, renameNamedRangeInSheets, renameSheetReferences, replaceWorkbookMatches, resolveNameBoxTarget, rowHeightOf, safeSheetLink, searchMenuEntries, selectionBox,
  serializeClipboardTable, sheetNumberFormats, sheetPalette, sheetStyleOf, SHEET_BORDER_PRESETS, SHEET_BORDER_STYLES, SHEET_BORDER_WIDTHS, SHEET_COLOR_ROWS, SHEET_DEFAULT_COL_WIDTH, SHEET_DEFAULT_ROW_HEIGHT, SHEET_FONT_SIZES, SHEET_FONTS, SHEET_QUICK_FUNCTIONS, SHEET_ROW_HEADER_WIDTH,
  SHEET_STYLE_KEYS, SHEET_TEXT_ROTATIONS, SHEET_ZOOM_LEVELS, sortSheetRange, sortSheetRows, summarizeSelection, transformRangeString, tsvRowsFromSheet, unmergePlan, updateNamedRange, validationIssue, validationIssueForCell, visibleRowIndicesForSheet,
} from '@/lib/sheetFormat';
import { shortcutLabel } from '@/lib/documentCommands';

const CORE_SHEET_FUNCTIONS = new Set([
  'SUM', 'AVERAGE', 'MIN', 'MAX', 'COUNT', 'COUNTA', 'MEDIAN', 'PRODUCT', 'ROUND', 'ROUNDUP', 'ROUNDDOWN', 'ABS', 'SQRT', 'POWER',
  'IF', 'IFERROR', 'AND', 'OR', 'NOT', 'SUMIF', 'COUNTIF', 'AVERAGEIF', 'COUNTBLANK', 'VLOOKUP', 'INDEX', 'MATCH',
  'CONCAT', 'LEN', 'UPPER', 'LOWER', 'TRIM', 'LEFT', 'RIGHT', 'MID', 'VALUE', 'TODAY', 'NOW', 'DATE',
]);
import '@/styles/workspace-apps.css';
import '@/styles/sheets-google-material3.css';
import { SearchField, StateMessage, WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import { EditorHistory, EditorToolbar, EditorToolGroup } from '@/components/dashboard/EditorToolPanel';

const COLS = Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i));
const FILTER_CONDITIONS = [
  { value: 'contains', label: 'Contains text' },
  { value: 'notContains', label: 'Does not contain' },
  { value: 'greaterThan', label: 'Greater than' },
  { value: 'greaterThanOrEqual', label: 'Greater than or equal' },
  { value: 'lessThan', label: 'Less than' },
  { value: 'lessThanOrEqual', label: 'Less than or equal' },
  { value: 'equal', label: 'Is equal to' },
  { value: 'notEqual', label: 'Is not equal to' },
  { value: 'empty', label: 'Is empty' },
  { value: 'notEmpty', label: 'Is not empty' },
];

function SheetSaveIcon({ state }) {
  if (state === 'saved' || state === 'idle') return <span className="sheet-cloud-glyph" data-state="saved"><Cloud size={18} aria-hidden="true" /><Check size={9} strokeWidth={3} aria-hidden="true" /></span>;
  if (state === 'error' || state === 'conflict') return <span className="sheet-cloud-glyph" data-state="error"><CloudOff size={18} aria-hidden="true" /></span>;
  return <span className="sheet-cloud-glyph" data-state="saving"><CloudUpload size={18} aria-hidden="true" /></span>;
}

function chartData(sheet, values, range) {
  const box = parseRange(range);
  if (!box) return [];
  const out = [];
  for (let r = box.r1; r <= Math.min(box.r2, box.r1 + 40); r++) {
    const firstKey = cellKey(r, box.c1), secondKey = cellKey(r, box.c1 + 1);
    const first = values[firstKey] ?? sheet.cells?.[firstKey]?.v ?? '';
    const second = values[secondKey] ?? sheet.cells?.[secondKey]?.v;
    const numeric = typeof second === 'number' ? second : Number(second);
    if (second !== null && second !== '' && Number.isFinite(numeric)) out.push({ label: String(first ?? r + 1), value: numeric });
  }
  return out;
}
function ChartSvg({ chart, sheet, values, t }) {
  const data = chartData(sheet, values, chart.range);
  if (!data.length) return <p className="apps-muted">{t('Choose a range with labels and numbers, for example A1:B5.')}</p>;
  const width = 360, height = 190, pad = 30;
  const colors = ['#0071e3', '#34a853', '#f59e0b', '#8b5cf6', '#ec4899', '#06b6d4'];
  const showLegend = chart.showLegend !== false;
  if (chart.type === 'pie' || chart.type === 'doughnut') {
    const total = data.reduce((sum, row) => sum + Math.abs(row.value), 0);
    if (!total) return <p className="apps-muted">{t('Choose a range with labels and numbers, for example A1:B5.')}</p>;
    const cx = 112, cy = 96, radius = 68;
    const inner = chart.type === 'doughnut' ? 30 : 0;
    let angle = -Math.PI / 2;
    const slices = data.map((row, index) => {
      const sweep = Math.abs(row.value) / total * Math.PI * 2;
      const start = angle, end = angle + sweep;
      angle = end;
      const x1 = cx + radius * Math.cos(start), y1 = cy + radius * Math.sin(start);
      const x2 = cx + radius * Math.cos(end), y2 = cy + radius * Math.sin(end);
      const large = sweep > Math.PI ? 1 : 0;
      if (!inner) return { path: `M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${radius} ${radius} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`, color: colors[index % colors.length], label: row.label, value: row.value };
      const ix1 = cx + inner * Math.cos(start), iy1 = cy + inner * Math.sin(start);
      const ix2 = cx + inner * Math.cos(end), iy2 = cy + inner * Math.sin(end);
      return { path: `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${radius} ${radius} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} L ${ix2.toFixed(2)} ${iy2.toFixed(2)} A ${inner} ${inner} 0 ${large} 0 ${ix1.toFixed(2)} ${iy1.toFixed(2)} Z`, color: colors[index % colors.length], label: row.label, value: row.value };
    });
    return <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={t('Chart: {title}', { title: chart.title || t('Untitled chart') })} className="sheet-chart-svg">
      {slices.map((slice, index) => <path key={index} d={slice.path} fill={slice.color} stroke="var(--v-surface)" strokeWidth="1.5" />)}
      {showLegend && slices.slice(0, 6).map((slice, index) => <g key={index}>
        <rect x="216" y={36 + index * 22} width="10" height="10" rx="2" fill={slice.color} />
        <text x="232" y={45 + index * 22} fontSize="10" fill="currentColor">{slice.label.slice(0, 16)}</text>
        <text x="346" y={45 + index * 22} fontSize="10" textAnchor="end" fill="currentColor" opacity=".65">{formatCellValue(slice.value, {}, 'en')}</text>
      </g>)}
    </svg>;
  }
  const max = Math.max(...data.map(row => Math.abs(row.value)), 1);
  const min = Math.min(...data.map(row => row.value), 0);
  const span = Math.max(max - min, 1);
  const y = value => height - pad - ((value - min) / span) * (height - pad - 18);
  const xAt = (i, count) => pad + (i + 0.5) * ((width - pad - 12) / count);
  const linePoints = data.map((row, i) => `${xAt(i, data.length)},${y(row.value)}`).join(' ');
  const areaPoints = `${pad},${height - pad} ${linePoints} ${xAt(data.length - 1, data.length)},${height - pad}`;
  if (chart.type === 'bar') {
    const left = 86, right = width - 14, top = 12, bottom = height - 12;
    const minBar = Math.min(0, ...data.map(row => row.value)), maxBar = Math.max(0, ...data.map(row => row.value));
    const spanBar = Math.max(maxBar - minBar, 1);
    const xBar = value => left + ((value - minBar) / spanBar) * (right - left);
    const band = (bottom - top) / data.length, barH = Math.max(6, Math.min(22, band * 0.6));
    const baseline = xBar(0);
    return <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={t('Chart: {title}', { title: chart.title || t('Untitled chart') })} className="sheet-chart-svg">
      <line x1={baseline} y1={top} x2={baseline} y2={bottom} stroke="currentColor" strokeOpacity=".2" />
      {data.map((row, i) => {
        const cy = top + i * band + band / 2, x = xBar(row.value);
        return <g key={i}>
          <text x={left - 6} y={cy + 3} textAnchor="end" fontSize="10" fill="currentColor" opacity=".75">{row.label.slice(0, 11)}</text>
          <rect x={Math.min(baseline, x)} y={cy - barH / 2} width={Math.max(2, Math.abs(x - baseline))} height={barH} rx="3" fill={colors[i % colors.length]} />
          {showLegend && <text x={Math.max(baseline, x) + 4} y={cy + 3} fontSize="9" fill="currentColor" opacity=".65">{formatCellValue(row.value, {}, 'en')}</text>}
        </g>;
      })}
    </svg>;
  }
  return <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={t('Chart: {title}', { title: chart.title || t('Untitled chart') })} className="sheet-chart-svg">
    <line x1={pad} y1={height - pad} x2={width - 8} y2={height - pad} stroke="currentColor" strokeOpacity=".2" />
    {chart.type === 'line' || chart.type === 'area' ? <>
      {chart.type === 'area' && <polygon fill="#0071e3" fillOpacity=".18" points={areaPoints} />}
      <polyline fill="none" stroke="#0071e3" strokeWidth="2.5" points={linePoints} />
      {data.map((row, i) => <circle key={i} cx={xAt(i, data.length)} cy={y(row.value)} r="4" fill="#0071e3" />)}
    </> : data.map((row, i) => {
      const band = (width - pad - 12) / data.length, barW = Math.max(8, Math.min(36, band * 0.58));
      const x = pad + i * band + (band - barW) / 2, top = y(Math.max(row.value, 0)), base = y(Math.min(row.value, 0));
      return <rect key={i} x={x} y={Math.min(top, base)} width={barW} height={Math.max(2, Math.abs(base - top))} rx="4" fill={colors[i % colors.length]} />;
    })}
    {(!showLegend || chart.type === 'column') && data.map((row, i) => <text key={i} x={xAt(i, data.length)} y={height - 10} textAnchor="middle" fontSize="10" fill="currentColor" opacity=".7">{row.label.slice(0, 8)}</text>)}
    {showLegend && (chart.type === 'line' || chart.type === 'area') && data.slice(0, 6).map((row, i) => <g key={i}>
      <rect x="216" y={24 + i * 20} width="9" height="9" rx="2" fill={colors[i % colors.length]} />
      <text x="230" y={32 + i * 20} fontSize="10" fill="currentColor">{row.label.slice(0, 14)}</text>
      <text x="346" y={32 + i * 20} fontSize="10" textAnchor="end" fill="currentColor" opacity=".65">{formatCellValue(row.value, {}, 'en')}</text>
    </g>)}
  </svg>;
}

function SheetFileImage({ itemId, src, filesClient, alt, t }) {
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true, objectUrl = '';
    setUrl(''); setFailed(false);
    if (!itemId || src) return undefined;
    filesClient.content(itemId).then(({ blob }) => { if (!alive) return; objectUrl = URL.createObjectURL(blob); setUrl(objectUrl); }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [itemId, src, filesClient]);
  if (src) return <img src={src} alt={alt || ''} draggable={false} />;
  if (!itemId) return <span className="sheet-image-placeholder"><ImageIcon size={24} aria-hidden="true" /><span>{t('No image selected')}</span></span>;
  if (failed) return <span className="sheet-image-placeholder"><ImageIcon size={24} aria-hidden="true" /><span>{t('Image unavailable')}</span></span>;
  if (!url) return <span className="sheet-image-placeholder" role="status"><span>{t('Loading…')}</span></span>;
  return <img src={url} alt={alt || ''} draggable={false} />;
}

function sheetImportErrorMessage(cause, copy, t) {
  if (cause instanceof DeviceImportError) return copy[cause.message] || cause.message;
  if (cause instanceof SheetImportError) return cause.message;
  return cause?.message || t('Import failed.');
}

function SheetComputerImport({ locale, t, client, onBusyChange, onImported }) {
  const copy = deviceImportCopy(locale);
  const input = useRef(null);
  const pending = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => () => {
    if (pending.current) {
      pending.current.abort();
      pending.current = null;
      onBusyChange?.(false);
    }
  }, [onBusyChange]);
  async function choose(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || busy || pending.current) return;
    const controller = pending.current = new AbortController();
    setBusy(true); setError(''); onBusyChange?.(true);
    try {
      if (file.size > 10 * 1024 * 1024) throw new SheetImportError('limit', t('Choose an Excel or OpenDocument file up to 10 MB.'));
      const format = sheetImportFormat(file.name, file.type);
      const title = file.name.replace(/\.[^.]+$/, '').trim() || copy.sheetName;
      let workbook;
      if (format === 'xlsx' || format === 'ods') {
        const bytes = new Uint8Array(await file.arrayBuffer());
        controller.signal.throwIfAborted();
        workbook = parseWorkbookFile(bytes, format).workbook;
      } else if (format === 'text') {
        const bytes = new Uint8Array(await file.arrayBuffer());
        controller.signal.throwIfAborted();
        let text;
        try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { throw new DeviceImportError('encoding'); }
        if (!text.trim()) throw new DeviceImportError('empty');
        let rows;
        if (/\.tsv$/i.test(file.name)) rows = parseClipboardTable(text);
        else {
          try { rows = parseCsv(text, { strict: true }); }
          catch (cause) { throw new DeviceImportError(cause instanceof RangeError ? 'csvLimit' : 'csv'); }
        }
        workbook = workbookFromTableRows(rows, { title, sheetName: 'Sheet 1' });
      } else {
        throw new SheetImportError('unsupported', t('Choose an Excel (.xlsx), OpenDocument (.ods), CSV, TSV or text file.'));
      }
      workbook.title = title;
      const issue = importIssue(title, workbook);
      if (issue) throw new DeviceImportError(issue);
      controller.signal.throwIfAborted();
      const created = await client.appCreate('sheets', title, workbook, controller.signal);
      if (controller.signal.aborted) return;
      if (!confirmedCopy(created, 'sheets', client.workspaceId, workbook)) throw new DeviceImportError('uncertain');
      onImported?.(created);
    } catch (cause) {
      if (controller.signal.aborted) return;
      if (cause instanceof DeviceImportError || cause instanceof SheetImportError) setError(sheetImportErrorMessage(cause, copy, t));
      else if (cause?.status >= 400 && cause.status < 500) setError(copy.failed);
      else setError(copy.uncertain);
    } finally {
      if (!controller.signal.aborted) { pending.current = null; setBusy(false); onBusyChange?.(false); }
    }
  }
  return <div className="files-dialog-form sheet-device-import">
    <input ref={input} hidden type="file" accept=".xlsx,.ods,.csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.oasis.opendocument.spreadsheet" onChange={choose} disabled={busy} />
    <ProductAction variant="secondary" disabled={busy} onClick={() => input.current?.click()}>
      <FileUp size={17} aria-hidden="true" />{busy ? copy.reading : copy.choose}
    </ProductAction>
    <p className="apps-muted" role="status">{busy ? copy.reading : t('Excel (.xlsx), OpenDocument (.ods), CSV, TSV or text. The original stays on your device.')}</p>
    {error && <p className="files-dialog-error" role="alert">{error}</p>}
  </div>;
}

function sheetFileActionMessage(cause, t) {
  if (cause?.code === 'files_unavailable' || cause?.status === 503) return t('Workspace Files storage is not connected yet. This action is unavailable until file storage is enabled.');
  if (cause?.code === 'audience_changed') return t('Sharing permissions would change. Review this move in Files before continuing.');
  return cause?.message || t('Could not complete this action. Try again.');
}

function SheetDestinationDialog({ open, onOpenChange, mode, item, filesClient, t, onDone }) {
  const [folderId, setFolderId] = useState('');
  const [query, setQuery] = useState('');
  const [folders, setFolders] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [review, setReview] = useState(null);
  const [accepted, setAccepted] = useState(false);
  useEffect(() => {
    if (!open) return undefined;
    setFolderId(''); setQuery(''); setError(''); setBusy(false); setReview(null); setAccepted(false); setLoadError(''); setFolders([]);
    let alive = true;
    const controller = new AbortController();
    setLoading(true);
    filesClient.folders(controller.signal).then(rows => {
      if (!alive) return;
      setFolders(Array.isArray(rows) ? rows : []);
      setLoading(false);
    }).catch(cause => {
      if (!alive) return;
      setLoadError(sheetFileActionMessage(cause, t));
      setLoading(false);
    });
    return () => { alive = false; controller.abort(); };
  }, [open, item?.id, filesClient]);
  const folderRows = useMemo(() => {
    const byParent = new Map();
    for (const folder of folders) {
      const key = folder.parentId || '';
      if (!byParent.has(key)) byParent.set(key, []);
      byParent.get(key).push(folder);
    }
    const rows = [], seen = new Set();
    const walk = (parent, depth) => {
      for (const folder of (byParent.get(parent) || []).sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')))) {
        if (seen.has(folder.id)) continue;
        seen.add(folder.id);
        rows.push({ ...folder, depth });
        walk(folder.id, depth + 1);
      }
    };
    walk('', 0);
    for (const folder of folders) if (!seen.has(folder.id)) rows.push({ ...folder, depth: 0 });
    const term = query.trim().toLowerCase();
    return rows.filter(row => !term || String(row.name || '').toLowerCase().includes(term));
  }, [folders, query]);
  const unchanged = mode === 'move' && item && (item.parentId || '') === folderId;
  const invalid = !item || unchanged;
  const consent = review ? moveConsent(review) : null;
  async function submit(event) {
    event.preventDefault();
    if (busy || invalid || !item) return;
    if (review && consent && !accepted) return;
    setBusy(true); setError('');
    try {
      if (mode === 'move') {
        const current = review || await filesClient.reviewMove(item.id, folderId || null);
        const need = moveConsent(current);
        if (need && !accepted) { setReview(current); setBusy(false); return; }
        await filesClient.move(item.id, folderId || null, undefined, current.expectedUpdatedAt, current.audience, current.sourceAudience, crypto.randomUUID());
        onDone?.({ mode: 'move', parentId: folderId || null });
      } else {
        await filesClient.shortcut(item.id, folderId || null);
        onDone?.({ mode: 'shortcut' });
      }
      onOpenChange(false);
    } catch (cause) { setError(sheetFileActionMessage(cause, t)); }
    finally { setBusy(false); }
  }
  return <Dialog open={open} onOpenChange={next => { if (!busy) onOpenChange(next); }}>
    <DialogContent className="files-dialog sheet-destination-dialog">
      <DialogHeader>
        <DialogTitle>{mode === 'move' ? t('Move to') : t('Add shortcut to')}</DialogTitle>
        <DialogDescription>{item?.name}</DialogDescription>
      </DialogHeader>
      <form className="files-dialog-form" onSubmit={submit}>
        <SearchField label={t('Search folders')} value={query} onValueChange={setQuery} clearLabel={t('Clear search')} />
        <div className="sheet-folder-picker" role="listbox" aria-label={t('Choose a folder')}>
          <button type="button" role="option" aria-selected={folderId === ''} className="sheet-folder-pick" data-selected={folderId === '' || undefined}
            onClick={() => { setFolderId(''); setReview(null); setAccepted(false); }}>
            <FolderOpen size={17} aria-hidden="true" /><span><strong>{t('My files')}</strong><small>{t('Root folder')}</small></span>{folderId === '' && <Check size={16} aria-hidden="true" />}
          </button>
          {folderRows.map(folder => <button key={folder.id} type="button" role="option" aria-selected={folderId === folder.id}
            className="sheet-folder-pick" data-selected={folderId === folder.id || undefined} style={{ '--folder-depth': folder.depth }}
            onClick={() => { setFolderId(folder.id); setReview(null); setAccepted(false); }}>
            <Folder size={17} aria-hidden="true" /><span><strong dir="auto">{folder.name}</strong>{folder.shared && <small>{t('Shared folder')}</small>}</span>{folderId === folder.id && <Check size={16} aria-hidden="true" />}
          </button>)}
          {loading && <p className="apps-muted" role="status">{t('Loading…')}</p>}
          {loadError && <p className="files-dialog-error" role="alert">{loadError}</p>}
          {!loading && !loadError && !folderRows.length && <p className="apps-muted">{t('No matching folders.')}</p>}
        </div>
        {consent && <div className="sheet-move-review" role="status">
          <strong>{t('Sharing permissions will change')}</strong>
          <p>{t('This move changes who can open this workbook. Review the confirmed access change to continue.')}</p>
          <label><input type="checkbox" checked={accepted} onChange={event => setAccepted(event.target.checked)} />{t('Confirm access changes')}</label>
        </div>}
        {error && <p className="files-dialog-error" role="alert">{error}</p>}
        <DialogFooter className="files-dialog-actions">
          <ProductAction variant="quiet" type="button" disabled={busy} onClick={() => onOpenChange(false)}>{t('Cancel')}</ProductAction>
          <ProductAction variant="primary" type="submit" busy={busy} disabled={invalid || (Boolean(consent) && !accepted)}>
            {mode === 'move' ? t('Move here') : t('Add shortcut here')}
          </ProductAction>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}

const SHEET_NATIVE_PATHS = {
  document: '/dashboard/documents', sheet: '/dashboard/sheets', slide: '/dashboard/slides', note: '/dashboard/notes',
  form: '/dashboard/forms', canvas: '/dashboard/canvas', project: '/dashboard/projects',
};

function sheetNativePath(kind, id) {
  const base = SHEET_NATIVE_PATHS[kind];
  return base ? base + '?item=' + encodeURIComponent(id) : null;
}

function SheetLinkSearch({ client, filesClient, t, onPick }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [done, setDone] = useState(false);
  useEffect(() => {
    const term = query.trim();
    if (!term) { setResults([]); setSearching(false); setDone(false); return undefined; }
    let alive = true;
    const controller = new AbortController();
    setSearching(true); setDone(false);
    const timer = setTimeout(async () => {
      const settle = promise => promise.then(value => ({ ok: true, value })).catch(() => ({ ok: false }));
      const start = new Date().toISOString();
      const end = new Date(Date.now() + 60 * 86400000).toISOString();
      const [docs, sheets, slides, files, tasks, events] = await Promise.all([
        settle(client.appList('documents', { q: term }, controller.signal)),
        settle(client.appList('sheets', { q: term }, controller.signal)),
        settle(client.appList('slides', { q: term }, controller.signal)),
        settle(filesClient.list({ q: term, type: 'all' }, controller.signal)),
        settle(client.tasks({ view: 'all', q: term }, controller.signal)),
        settle(client.calendarEvents({ start, end }, controller.signal)),
      ]);
      if (!alive) return;
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const lower = term.toLowerCase();
      const matches = name => String(name || '').toLowerCase().includes(lower);
      const rows = [];
      const pushItems = (result, kind, label, path) => {
        if (!result.ok) return;
        for (const item of result.value?.items || []) {
          if (!item || !item.id || !matches(item.name)) continue;
          rows.push({ key: kind + ':' + item.id, label: String(item.name), detail: t(label), url: origin + path(item) });
        }
      };
      pushItems(docs, 'document', 'Docs', item => '/dashboard/documents?item=' + encodeURIComponent(item.id));
      pushItems(sheets, 'sheet', 'Sheets', item => '/dashboard/sheets?item=' + encodeURIComponent(item.id));
      pushItems(slides, 'slide', 'Slides', item => '/dashboard/slides?item=' + encodeURIComponent(item.id));
      if (files.ok) for (const item of files.value?.items || []) {
        if (!item || !item.id || !matches(item.name)) continue;
        const target = item.kind === 'file' || item.kind === 'folder' || item.kind === 'shortcut'
          ? '/dashboard/files?item=' + encodeURIComponent(item.id) : sheetNativePath(item.kind, item.id);
        if (target) rows.push({ key: 'file:' + item.id, label: String(item.name), detail: t('Files'), url: origin + target });
      }
      if (tasks.ok) for (const task of tasks.value?.tasks || []) {
        if (!task || !task.id || !matches(task.title)) continue;
        rows.push({ key: 'task:' + task.id, label: String(task.title), detail: t('Tasks'), url: origin + '/dashboard/tasks?task=' + encodeURIComponent(task.id) });
      }
      if (events.ok) for (const event of events.value?.events || []) {
        if (!event || !event.id || event.sourceKind || !matches(event.title)) continue;
        rows.push({ key: 'event:' + event.id, label: String(event.title), detail: t('Calendar'), url: origin + '/dashboard/calendar?event=' + encodeURIComponent(event.id) + '&view=day' + (event.startsAt ? '&date=' + encodeURIComponent(event.startsAt) : '') });
      }
      const seenRows = new Set();
      setResults(rows.filter(row => {
        const key = row.detail + ':' + row.url;
        if (seenRows.has(key)) return false;
        seenRows.add(key);
        return true;
      }).slice(0, 12));
      setSearching(false);
      setDone(true);
    }, 220);
    return () => { alive = false; controller.abort(); clearTimeout(timer); };
  }, [query, client, filesClient, t]);
  return <div className="sheet-link-search">
    <label htmlFor="sheet-link-search-input">{t('Search Files, Docs, Calendar and Tasks')}</label>
    <input id="sheet-link-search-input" className="v-field" value={query} maxLength={120} autoComplete="off"
      onChange={event => setQuery(event.target.value)} placeholder={t('Search workspace items')} />
    {searching && <p className="apps-muted" role="status">{t('Searching…')}</p>}
    {done && !results.length && <p className="apps-muted">{t('No matching items.')}</p>}
    {results.length > 0 && <ul className="sheet-link-results" aria-label={t('Link suggestions')}>
      {results.map(row => <li key={row.key}><button type="button" onClick={() => onPick({ url: row.url, text: row.label })}>
        <Link2 size={14} aria-hidden="true" /><span dir="auto">{row.label}</span><small>{row.detail}</small>
      </button></li>)}
    </ul>}
  </div>;
}

function SheetChatDialog({ open, onOpenChange, item, client, t }) {
  const [conversations, setConversations] = useState([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    const controller = new AbortController();
    setConversations([]); setQuery(''); setError(''); setBusy(false); setLoading(true);
    Promise.resolve(client.conversations(controller.signal)).then(result => {
      if (!alive) return;
      setConversations(Array.isArray(result?.conversations) ? result.conversations : Array.isArray(result) ? result : []);
      setLoading(false);
    }).catch(cause => {
      if (!alive) return;
      setError(cause?.message || t('Could not load conversations.'));
      setLoading(false);
    });
    return () => { alive = false; controller.abort(); };
  }, [open, client, t]);
  const term = query.trim().toLowerCase();
  const visible = conversations.filter(row => {
    if (!row) return false;
    const name = conversationName(row, client.accountId, t('Conversation'));
    return !term || String(name).toLowerCase().includes(term);
  });
  async function send(row) {
    if (busy || !row?.id || !item) return;
    setBusy(true); setError('');
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const link = `${origin}/dashboard/sheets?item=${encodeURIComponent(item.id)}`;
    try {
      await client.sendMessage(row.id, { body: `${item.name || t('Spreadsheet')}\n${link}` });
      onOpenChange(false);
    } catch (cause) { setError(cause?.message || t('Could not send to Chat.')); }
    finally { setBusy(false); }
  }
  return <Dialog open={open} onOpenChange={next => { if (!busy) onOpenChange(next); }}>
    <DialogContent className="files-dialog sheet-chat-dialog">
      <DialogHeader>
        <DialogTitle>{t('Share in Chat')}</DialogTitle>
        <DialogDescription>{item?.name}</DialogDescription>
      </DialogHeader>
      <SearchField label={t('Search conversations')} value={query} onValueChange={setQuery} clearLabel={t('Clear search')} />
      {loading && <p className="apps-muted" role="status">{t('Loading…')}</p>}
      {error && <p className="files-dialog-error" role="alert">{error}</p>}
      {!loading && !error && !visible.length && <p className="apps-muted">{t('No conversations found.')}</p>}
      {visible.length > 0 && <ul className="sheet-chat-list" aria-label={t('Conversations')}>
        {visible.map(row => <li key={row.id}>
          <button type="button" disabled={busy} onClick={() => void send(row)}>
            <MessageSquare size={16} aria-hidden="true" /><span dir="auto">{conversationName(row, client.accountId, t('Conversation'))}</span><Send size={14} aria-hidden="true" />
          </button>
        </li>)}
      </ul>}
      <DialogFooter className="files-dialog-actions">
        <ProductAction variant="quiet" type="button" disabled={busy} onClick={() => onOpenChange(false)}>{t('Close')}</ProductAction>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

function budgetTemplate(name) {
  const cells = {
    A1: { v: 'Category', bold: true }, B1: { v: 'Amount', bold: true }, A2: { v: 'Books' }, B2: { v: 1200 }, A3: { v: 'Transport' }, B3: { v: 800 }, A4: { v: 'Total', bold: true }, B4: { f: '=SUM(B2:B3)', bold: true }, A5: { v: 'Average' }, B5: { f: '=AVERAGE(B2:B3)' }, A6: { v: 'Largest' }, B6: { f: '=MAX(B2:B3)' }, A7: { v: 'Count' }, B7: { f: '=COUNT(B2:B3)' }, A8: { v: 'Books share' }, B8: { f: '=IFERROR(B2/B4,0)', numberFormat: 'percent', decimals: 0 },
  };
  return { title: name, activeSheetId: 'sheet-1', sheets: [{ id: 'sheet-1', name: 'Budget', rowCount: 80, colCount: 12, cells, frozenRows: 1, frozenCols: 0, charts: [{ id: crypto.randomUUID(), type: 'bar', range: 'A2:B3', title: 'Spending' }] }] };
}
function marksTemplate(name) {
  const cells = { A1: { v: 'Student', bold: true }, B1: { v: 'Marks', bold: true }, A2: { v: 'Anita' }, B2: { v: 82 }, A3: { v: 'Rohan' }, B3: { v: 74 }, A4: { v: 'Meera' }, B4: { v: 91 }, A5: { v: 'Average' }, B5: { f: '=AVERAGE(B2:B4)' }, A6: { v: 'Highest' }, B6: { f: '=MAX(B2:B4)' }, A7: { v: 'Lowest' }, B7: { f: '=MIN(B2:B4)' } };
  return { title: name, activeSheetId: 'sheet-1', sheets: [{ id: 'sheet-1', name: 'Marks', rowCount: 80, colCount: 12, cells, frozenRows: 1, frozenCols: 0, charts: [] }] };
}
function trackerTemplate(name) {
  const cells = {
    A1: { v: 'Task', bold: true }, B1: { v: 'Owner', bold: true }, C1: { v: 'Status', bold: true }, D1: { v: 'Days', bold: true },
    A2: { v: 'Research' }, B2: { v: 'Meera' }, C2: { v: 'Done' }, D2: { v: 3 },
    A3: { v: 'Draft' }, B3: { v: 'Rohan' }, C3: { v: 'In progress' }, D3: { v: 5 },
    A4: { v: 'Review' }, B4: { v: 'Anita' }, C4: { v: 'Not started' }, D4: { v: 2 },
    A6: { v: 'Done', bold: true }, B6: { f: '=COUNTIF(C2:C4,"Done")' },
    A7: { v: 'Active', bold: true }, B7: { f: '=COUNTIF(C2:C4,"Done")+COUNTIF(C2:C4,"In progress")' },
    A8: { v: 'Total days', bold: true }, B8: { f: '=SUM(D2:D4)' },
    A9: { v: 'Average days', bold: true }, B9: { f: '=AVERAGE(D2:D4)' },
  };
  return { title: name, activeSheetId: 'sheet-1', sheets: [{ id: 'sheet-1', name: 'Tasks', rowCount: 80, colCount: 10, cells, frozenRows: 1, frozenCols: 0, charts: [{ id: crypto.randomUUID(), type: 'bar', range: 'A6:B8', title: 'Status summary' }] }] };
}
function gradebookTemplate(name) {
  const cells = {
    A1: { v: 'Student', bold: true }, B1: { v: 'Quiz', bold: true }, C1: { v: 'Exam', bold: true }, D1: { v: 'Total', bold: true }, E1: { v: 'Average', bold: true },
    A2: { v: 'Anita' }, B2: { v: 18 }, C2: { v: 72 }, D2: { f: '=SUM(B2:C2)' }, E2: { f: '=AVERAGE(B2:C2)' },
    A3: { v: 'Rohan' }, B3: { v: 15 }, C3: { v: 68 }, D3: { f: '=SUM(B3:C3)' }, E3: { f: '=AVERAGE(B3:C3)' },
    A4: { v: 'Meera' }, B4: { v: 20 }, C4: { v: 85 }, D4: { f: '=SUM(B4:C4)' }, E4: { f: '=AVERAGE(B4:C4)' },
    A6: { v: 'Class average', bold: true }, B6: { f: '=AVERAGE(D2:D4)' },
    A7: { v: 'Top total', bold: true }, B7: { f: '=MAX(D2:D4)' },
    A8: { v: 'Passed (80+)', bold: true }, B8: { f: '=COUNTIF(D2:D4,">=80")' },
  };
  return { title: name, activeSheetId: 'sheet-1', sheets: [{ id: 'sheet-1', name: 'Gradebook', rowCount: 80, colCount: 10, cells, frozenRows: 1, frozenCols: 0, charts: [{ id: crypto.randomUUID(), type: 'bar', range: 'A1:B4', title: 'Quiz scores' }] }] };
}

function SheetsLibrary({ client, queryRoot, locale, t, filesClient }) {
  const navigate = useNavigate();
  const copy = deviceImportCopy(locale);
  const [importOpen, setImportOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState('');
  async function importFile(file, { computer, signal }) {
    if (importing) return;
    setImporting(true); setImportError('');
    try {
      if (computer) {
        const created = await createComputerCopy('sheets', file, filesClient, client, signal);
        if (!signal.aborted) {
          setImportOpen(false);
          navigate('?item=' + encodeURIComponent(created.item.id));
        }
        return;
      }
      const { blob } = await filesClient.content(file.id);
      const title = String(file.name || '').replace(/\.[^.]+$/, '').trim() || copy.sheetName;
      const format = sheetImportFormat(file.name, file.mimeType);
      let content;
      if (format === 'xlsx' || format === 'ods') {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        signal.throwIfAborted();
        content = parseWorkbookFile(bytes, format).workbook;
        content.title = title;
      } else if (format === 'text') {
        content = { ...workbookCopy(await readImportText(blob)), title };
      } else {
        throw new SheetImportError('unsupported', t('Choose an Excel (.xlsx), OpenDocument (.ods), CSV, TSV or text file.'));
      }
      const issue = importIssue(title, content);
      if (issue) throw new DeviceImportError(issue);
      signal.throwIfAborted();
      const created = await client.appCreate('sheets', title, content, signal, file.parentId || null);
      setImportOpen(false);
      navigate('?item=' + encodeURIComponent(created.item.id));
    } catch (cause) {
      if (computer) throw cause;
      setImportError(sheetImportErrorMessage(cause, copy, t));
    }
    finally { setImporting(false); }
  }
  return <>
    <NativeAppLibrary app="sheets" title={t('Sheets')} Icon={Table2} t={t} client={client} queryRoot={queryRoot} locale={locale}
      templates={[
        { id: 'budget', label: t('Budget'), description: t('Income and expense tracker with totals'), content: name => budgetTemplate(name) },
        { id: 'marks', label: t('Marks sheet'), description: t('Student marks with average and highest score'), content: name => marksTemplate(name) },
        { id: 'tracker', label: t('Project tracker'), description: t('Tasks, owners, status, days and COUNTIF summaries'), content: name => trackerTemplate(name) },
        { id: 'gradebook', label: t('Gradebook'), description: t('Quiz and exam totals with averages and pass count'), content: name => gradebookTemplate(name) },
      ]}
      extraActions={<ProductAction variant="secondary" onClick={() => { setImportError(''); setImportOpen(true); }} disabled={importing}>
        <FileUp size={17} aria-hidden="true" />{importing ? t('Importing…') : copy.action}
      </ProductAction>} />
    {importError && <div className="files-notice v-sheet-import-notice" role="alert" style={{ margin: '0 auto 24px', maxWidth: 1080 }}>
      <span>{importError}</span><button type="button" className="files-icon-button" aria-label={t('Close')} onClick={() => setImportError('')}><X size={15} aria-hidden="true" /></button>
    </div>}
    <FilesPickerDialog importText open={importOpen} locale={locale} onOpenChange={open => { if (!importing) setImportOpen(open); }} onPick={importFile} t={t}
      workspaceId={client.workspaceId} accountId={client.accountId} title={copy.sheets} busy={importing}
      deviceImport={importOpen && <div className="sheet-import-devices">
        <SheetComputerImport locale={locale} t={t} client={client} onBusyChange={setImporting}
          onImported={created => { setImportOpen(false); navigate('?item=' + encodeURIComponent(created.item.id)); }} />
        <details className="sheet-device-legacy">
          <summary>{t('CSV text copy (up to 20 KB)')}</summary>
          <DeviceImport app="sheets" locale={locale} client={client} queryRoot={queryRoot} onBusyChange={setImporting} />
        </details>
      </div>}
      filter={isImportableSheetFile} />
  </>;
}

export default function WorkspaceSheets() {
  const { ctx } = useWorkspace();
  const { account } = useAuth();
  const locale = ctx?.locale || 'en';
  const t = useMemo(() => workspaceAppsCopy(locale), [locale]);
  const [params] = useSearchParams();
  const itemId = params.get('item');
  const client = useMemo(() => {
    const base = createWorkspaceAppsClient({ getAccountId: () => account?.id, workspaceId: ctx?.workspaceId });
    return Object.assign(base, { accountId: account?.id, workspaceId: ctx?.workspaceId });
  }, [account?.id, ctx?.workspaceId]);
  const filesClient = useMemo(() => createWorkspaceFilesClient({ getAccountId: () => account?.id, workspaceId: ctx?.workspaceId, onlineOnly: true }), [account?.id, ctx?.workspaceId]);
  const queryRoot = useMemo(() => ['account', account?.id, 'workspace-apps', ctx?.workspaceId], [account?.id, ctx?.workspaceId]);
  if (!itemId) return <SheetsLibrary key={JSON.stringify(queryRoot)} client={client} queryRoot={queryRoot} locale={locale} t={t} filesClient={filesClient} />;
  return <SheetEditor key={itemId} itemId={itemId} ctx={ctx} account={account} locale={locale} t={t} client={client} filesClient={filesClient} queryRoot={queryRoot} />;
}

function SheetColorMenu({ label, value, icon: Icon, disabled, onPick, onReset, resetLabel, t }) {
  const [open, setOpen] = useState(false);
  function choose(color) { onPick(color); setOpen(false); }
  return <DropdownMenu open={open} onOpenChange={setOpen}>
    <DropdownMenuTrigger asChild>
      <button type="button" className="apps-tool sheet-tool sheet-color-trigger" disabled={disabled} aria-label={label} title={label}>
        <span className="sheet-color-glyph" aria-hidden="true"><Icon size={16} /><i style={{ background: value || '#000000' }} /></span>
        <ChevronDown size={11} aria-hidden="true" />
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="start" sideOffset={6} className="sheet-color-palette-menu">
      <div className="sheet-color-palette" role="group" aria-label={label}>
        {SHEET_COLOR_ROWS.map((row, rowIndex) => <div key={rowIndex} className="sheet-color-row">
          {row.map(color => <button key={color} type="button" className="sheet-color-swatch" style={{ background: color }} title={color}
            aria-label={`${label} ${color}`} aria-pressed={String(value || '').toLowerCase() === color} onClick={() => choose(color)} />)}
        </div>)}
      </div>
      <div className="sheet-color-custom">
        <label>
          <input type="color" value={value || '#000000'} aria-label={t('Custom color')} onChange={event => choose(event.target.value)} />
          <span>{t('Custom color')}</span>
        </label>
        {onReset && <button type="button" onClick={() => { onReset(); setOpen(false); }}>{resetLabel || t('Reset')}</button>}
      </div>
    </DropdownMenuContent>
  </DropdownMenu>;
}

function SheetMenuBar({ menus, t }) {
  const [openId, setOpenId] = useState(null);
  const [anchor, setAnchor] = useState({ left: 0, right: 0, alignRight: false });
  const [submenu, setSubmenu] = useState(null);
  const rootRef = useRef(null), panelRef = useRef(null), submenuRef = useRef(null), topRefs = useRef(new Map());
  const openMenu = menus.find(menu => menu.id === openId) || null;
  useEffect(() => {
    if (!openId) return undefined;
    const onPointer = event => { if (!rootRef.current?.contains(event.target)) { setOpenId(null); setSubmenu(null); } };
    document.addEventListener('pointerdown', onPointer, true);
    return () => document.removeEventListener('pointerdown', onPointer, true);
  }, [openId]);
  useEffect(() => {
    if (!openId) return undefined;
    const frame = requestAnimationFrame(() => {
      panelRef.current?.querySelector('[role="menuitem"]:not(:disabled)')?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [openId]);
  function anchorMenu(element, menuId, open = true) {
    setSubmenu(null);
    if (element) {
      const rect = element.getBoundingClientRect();
      const rootRect = rootRef.current?.getBoundingClientRect();
      const alignRight = Boolean(typeof window !== 'undefined' && rect.left > window.innerWidth * 0.55);
      setAnchor({
        left: rootRect ? Math.max(0, rect.left - rootRect.left) : 0,
        right: rootRect ? Math.max(0, rootRect.right - rect.right) : 0,
        alignRight,
      });
    }
    if (open) setOpenId(menuId);
  }
  function moveTop(currentId, direction) {
    const index = menus.findIndex(menu => menu.id === currentId);
    const next = menus[(index + direction + menus.length) % menus.length];
    setSubmenu(null);
    anchorMenu(topRefs.current.get(next.id), next.id);
    requestAnimationFrame(() => topRefs.current.get(next.id)?.focus({ preventScroll: true }));
  }
  function focusItem(menuId) {
    setSubmenu(null);
    anchorMenu(topRefs.current.get(menuId), menuId);
  }
  function openSubmenuFor(element, key) {
    if (!element || typeof window === 'undefined') return;
    const rect = element.getBoundingClientRect();
    const width = 248;
    let left = rect.right + 2;
    if (left + width > window.innerWidth - 8) left = Math.max(8, rect.left - width - 2);
    const top = Math.max(8, Math.min(rect.top - 5, window.innerHeight - 320));
    setSubmenu({ key, left, top });
  }
  function closeMenus(refocusMenu = false) {
    const menuId = openId;
    setSubmenu(null); setOpenId(null);
    if (refocusMenu && menuId) requestAnimationFrame(() => topRefs.current.get(menuId)?.focus({ preventScroll: true }));
  }
  function focusFirstSubmenuItem() {
    requestAnimationFrame(() => submenuRef.current?.querySelector('[role="menuitem"]:not(:disabled), [role="menuitemcheckbox"]:not(:disabled)')?.focus({ preventScroll: true }));
  }
  function panelKeyDown(event) {
    if (event.defaultPrevented) return;
    const nodes = [...(panelRef.current?.querySelectorAll('[role="menuitem"]:not(:disabled), [role="menuitemcheckbox"]:not(:disabled)') || [])];
    const index = nodes.indexOf(document.activeElement);
    if (event.key === 'Escape') {
      event.preventDefault(); closeMenus(true);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!nodes.length) return;
      const next = event.key === 'ArrowDown' ? (index + 1 + nodes.length) % nodes.length : (index - 1 + nodes.length) % nodes.length;
      nodes[next]?.focus({ preventScroll: true });
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      nodes[event.key === 'Home' ? 0 : nodes.length - 1]?.focus({ preventScroll: true });
    } else if ((event.key === 'ArrowRight' || event.key === 'ArrowLeft') && openId && !event.altKey) {
      event.preventDefault(); moveTop(openId, event.key === 'ArrowRight' ? 1 : -1);
    }
  }
  function submenuKeyDown(event, triggerKey) {
    const nodes = [...(submenuRef.current?.querySelectorAll('[role="menuitem"]:not(:disabled), [role="menuitemcheckbox"]:not(:disabled)') || [])];
    const index = nodes.indexOf(document.activeElement);
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setSubmenu(null); requestAnimationFrame(() => panelRef.current?.querySelector(`[data-submenu="${triggerKey}"]`)?.focus({ preventScroll: true })); }
    else if (event.key === 'ArrowLeft') { event.preventDefault(); event.stopPropagation(); setSubmenu(null); requestAnimationFrame(() => panelRef.current?.querySelector(`[data-submenu="${triggerKey}"]`)?.focus({ preventScroll: true })); }
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault(); event.stopPropagation();
      if (!nodes.length) return;
      const next = event.key === 'ArrowDown' ? (index + 1 + nodes.length) % nodes.length : (index - 1 + nodes.length) % nodes.length;
      nodes[next]?.focus({ preventScroll: true });
    } else if (event.key === 'Home' || event.key === 'End') { event.preventDefault(); event.stopPropagation(); nodes[event.key === 'Home' ? 0 : nodes.length - 1]?.focus({ preventScroll: true }); }
  }
  function choose(item) {
    if (!item || item.disabled) return;
    setSubmenu(null); setOpenId(null);
    item.onSelect?.();
  }
  function renderItem(item, index, keyPrefix, submenuKey = null) {
    if (!item) return null;
    if (item.type === 'separator') return <div key={keyPrefix + '-sep-' + index} className="sheet-menu-separator" role="separator" />;
    if (Array.isArray(item.items)) {
      const key = `${keyPrefix}-${index}`;
      const subOpen = submenu?.key === key;
      return <button key={key} type="button" role="menuitem" aria-haspopup="menu" aria-expanded={subOpen} data-submenu={key} data-open={subOpen || undefined}
        className="sheet-menu-item sheet-menu-submenu-trigger" disabled={item.disabled}
        onClick={event => { if (subOpen) setSubmenu(null); else if (event.detail === 0) { openSubmenuFor(event.currentTarget, key); focusFirstSubmenuItem(); } else openSubmenuFor(event.currentTarget, key); }}
        onMouseEnter={event => { if (submenu?.key !== key) openSubmenuFor(event.currentTarget, key); }}
        onKeyDown={event => {
          if (event.key === 'ArrowRight' || event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); openSubmenuFor(event.currentTarget, key); focusFirstSubmenuItem(); }
        }}>
        <span className="sheet-menu-icon" aria-hidden="true">{item.icon ? <item.icon size={15} /> : null}</span>
        <span className="sheet-menu-label">{t(item.label, item.labelReplacements || {})}</span>
        <ChevronRight size={14} aria-hidden="true" className="sheet-menu-chevron" />
        {item.shortcut && <span className="sheet-menu-shortcut" aria-hidden="true">{shortcutLabel(item.shortcut)}</span>}
      </button>;
    }
    const role = item.checked !== undefined ? 'menuitemcheckbox' : 'menuitem';
    return <button key={keyPrefix + '-' + (item.id || item.label || index)} type="button" role={role} className="sheet-menu-item"
      disabled={item.disabled} aria-checked={role === 'menuitemcheckbox' ? Boolean(item.checked) : undefined}
      onMouseEnter={() => { if (submenu && !submenuKey) setSubmenu(null); }}
      onClick={() => choose(item)}>
      <span className="sheet-menu-icon" aria-hidden="true">{item.checked ? <Check size={15} /> : item.swatch !== undefined ? <span className="sheet-swatch" style={{ background: item.swatch || 'transparent' }} aria-hidden="true" /> : item.icon ? <item.icon size={15} /> : null}</span>
      <span className="sheet-menu-label">{t(item.label, item.labelReplacements || {})}</span>
      {item.shortcut && <span className="sheet-menu-shortcut" aria-hidden="true">{shortcutLabel(item.shortcut)}</span>}
    </button>;
  }
  const submenuIndex = submenu && openMenu ? openMenu.items.findIndex((item, index) => `${openMenu.id}-${index}` === submenu.key) : -1;
  const submenuItem = submenuIndex >= 0 ? openMenu.items[submenuIndex] : null;
  return <div ref={rootRef} className="sheet-menubar-row" role="none">
    <div className="sheet-menubar" role="menubar" aria-label={t('Spreadsheet menus')}>
      {menus.map(menu => <button key={menu.id} ref={element => { if (element) topRefs.current.set(menu.id, element); else topRefs.current.delete(menu.id); }}
        type="button" role="menuitem" aria-haspopup="menu" aria-expanded={openId === menu.id}
        className="sheet-menubar-button" data-open={openId === menu.id || undefined}
        onClick={event => {
          if (openId === menu.id) { closeMenus(); return; }
          anchorMenu(event.currentTarget, menu.id);
        }}
        onMouseEnter={() => { if (openId && openId !== menu.id) focusItem(menu.id); }}
        onKeyDown={event => {
          if (event.key === 'ArrowRight') { event.preventDefault(); moveTop(menu.id, 1); }
          else if (event.key === 'ArrowLeft') { event.preventDefault(); moveTop(menu.id, -1); }
          else if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') { event.preventDefault(); focusItem(menu.id); }
          else if (event.key === 'Escape' && openId) { event.preventDefault(); closeMenus(); }
        }}>{t(menu.label)}</button>)}
    </div>
    {openMenu && <div ref={panelRef} className="sheet-menu-panel" role="menu" aria-label={t(openMenu.label)} data-align={anchor.alignRight ? 'right' : 'left'}
      style={anchor.alignRight ? { left: 'auto', right: anchor.right } : { left: anchor.left }} onKeyDown={panelKeyDown}>
      {openMenu.items.map((item, index) => renderItem(item, index, openMenu.id))}
    </div>}
    {submenu && submenuItem && Array.isArray(submenuItem.items) && <div ref={submenuRef} className="sheet-menu-panel sheet-submenu-panel" role="menu" aria-label={t(submenuItem.label)}
      style={{ left: submenu.left, top: submenu.top }} onKeyDown={event => submenuKeyDown(event, submenu.key)}>
      {submenuItem.items.map((child, index) => renderItem(child, index, submenu.key, submenu.key))}
    </div>}
  </div>;
}

function SheetToolFinder({ anchor, entries, t, onClose }) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const inputRef = useRef(null);
  const results = useMemo(() => searchMenuEntries(entries, query), [entries, query]);
  useEffect(() => { inputRef.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => { setIndex(0); }, [query]);
  useEffect(() => {
    const close = event => { if (!(event.target instanceof Element) || !event.target.closest('.sheet-tool-finder')) onClose(); };
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('resize', onClose);
    return () => { window.removeEventListener('pointerdown', close, true); window.removeEventListener('resize', onClose); };
  }, [onClose]);
  function run(entry) { if (!entry || entry.disabled) return; onClose(); entry.onSelect(); }
  return <div className="sheet-tool-finder" role="dialog" aria-label={t('Menus')} style={{ left: anchor.left, top: anchor.top }}>
    <div className="sheet-tool-finder-field">
      <Search size={16} aria-hidden="true" />
      <input ref={inputRef} className="v-field" value={query} onChange={event => setQuery(event.target.value)} placeholder={t('Search the menus')} aria-label={t('Search the menus')}
        onKeyDown={event => {
          if (event.key === 'ArrowDown') { event.preventDefault(); setIndex(i => Math.min(Math.max(0, results.length - 1), i + 1)); }
          else if (event.key === 'ArrowUp') { event.preventDefault(); setIndex(i => Math.max(0, i - 1)); }
          else if (event.key === 'Enter') { event.preventDefault(); run(results[index]); }
          else if (event.key === 'Escape') { event.preventDefault(); onClose(); }
        }} />
    </div>
    {results.length > 0 && <ul className="sheet-tool-finder-results" role="listbox" aria-label={t('Menu results')}>
      {results.map((entry, i) => <li key={entry.id} role="option" aria-selected={i === index} data-active={i === index || undefined}>
        <button type="button" disabled={entry.disabled} onMouseEnter={() => setIndex(i)} onClick={() => run(entry)}>
          <span>{entry.label}</span><small>{entry.path}</small>
        </button>
      </li>)}
    </ul>}
  </div>;
}

function SheetContextItems({ items, t, onChoose, prefix = 'ctx' }) {
  return items.map((item, index) => {
    if (!item) return null;
    if (item.type === 'separator') return <div key={prefix + '-sep-' + index} className="sheet-menu-separator" role="separator" />;
    if (Array.isArray(item.items)) return <div key={prefix + '-sub-' + index} className="sheet-context-submenu-wrap">
      <button type="button" role="menuitem" aria-haspopup="menu" aria-expanded="false" className="sheet-menu-item" disabled={item.disabled}>
        <span className="sheet-menu-icon" aria-hidden="true">{item.icon ? <item.icon size={15} aria-hidden="true" /> : null}</span>
        <span className="sheet-menu-label">{t(item.label)}</span>
        <ChevronRight size={14} aria-hidden="true" className="sheet-menu-chevron" />
      </button>
      <div className="sheet-context-submenu" role="menu" aria-label={t(item.label)}>
        <SheetContextItems items={item.items} t={t} onChoose={onChoose} prefix={prefix + '-sub-' + index} />
      </div>
    </div>;
    return <button key={item.id || prefix + '-' + (item.label || index)} type="button" role="menuitem" className="sheet-menu-item" disabled={item.disabled}
      onClick={() => onChoose(item)}>
      <span className="sheet-menu-icon" aria-hidden="true">{item.checked ? <Check size={15} aria-hidden="true" /> : item.icon ? <item.icon size={15} aria-hidden="true" /> : item.swatch !== undefined ? <span className="sheet-swatch" style={{ background: item.swatch || 'transparent' }} aria-hidden="true" /> : null}</span>
      <span className="sheet-menu-label">{t(item.label, item.labelReplacements || {})}</span>
      {item.shortcut && <span className="sheet-menu-shortcut" aria-hidden="true">{shortcutLabel(item.shortcut)}</span>}
    </button>;
  });
}

function SheetEditor({ itemId, ctx, account, locale, t, client, filesClient, queryRoot }) {
  const copy = deviceImportCopy(locale);
  const [replacement, setReplacement] = useState(null);
  const [params, setParams] = useSearchParams();
  const { query, queryClient } = useNativeItem(client, queryRoot, itemId);
  const [content, setContent] = useState(null);
  const contentRef = useRef(null);
  const revisionRef = useRef(1);
  const [lastSaved, setLastSaved] = useState('');
  const [saveState, setSaveState] = useState('saved');
  const [message, setMessage] = useState('');
  const [values, setValues] = useState({});
  const [activeSheetId, setActiveSheetId] = useState('sheet-1');
  const [selected, setSelected] = useState({ sheetId: 'sheet-1', key: 'A1' });
  const [focusKey, setFocusKey] = useState('A1');
  const [editValue, setEditValue] = useState('');
  const [editingCell, setEditingCell] = useState(null);
  // Right-hand side panels: 'named' | 'comments' | 'history' | 'functions' | 'conditional' | 'validation' | 'chart'.
  const [panel, setPanel] = useState(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [destination, setDestination] = useState(null);
  const [imagePickerOpen, setImagePickerOpen] = useState(false);
  const [imageBusy, setImageBusy] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [chartEditorId, setChartEditorId] = useState(null);
  const [chartEdit, setChartEdit] = useState(null);
  const [conditionalDraft, setConditionalDraft] = useState({
    range: 'A1:B5', type: 'singleColor', operator: 'greaterThan', value: '', value2: '', fill: '#fee2e2', color: '#b3261e',
    bold: false, italic: false, underline: false, strikethrough: false,
    scalePreset: 'redGreen', minColor: '#f8696b', midColor: '#ffeb84', maxColor: '#63be7b', barColor: '#1a73e8',
  });
  const [conditionalAdding, setConditionalAdding] = useState(false);
  const [undoStack, setUndoStack] = useState([]);
  const [redoStack, setRedoStack] = useState([]);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [findReplace, setFindReplace] = useState('');
  const [findIndex, setFindIndex] = useState(0);
  const [findMatchCase, setFindMatchCase] = useState(false);
  const [findWholeCell, setFindWholeCell] = useState(false);
  const [findRegex, setFindRegex] = useState(false);
  const [findScope, setFindScope] = useState('sheet');
  const [namedRangeEdit, setNamedRangeEdit] = useState(null);
  const [namedAdding, setNamedAdding] = useState(false);
  const [namedDraft, setNamedDraft] = useState({ name: '', range: 'A1' });
  const [validationDraft, setValidationDraft] = useState({ range: 'A1', type: 'list', operator: 'greaterThan', value: '', value2: '', options: '', allowBlank: true, message: '', checkedValue: '', uncheckedValue: '' });
  const [validationAdding, setValidationAdding] = useState(false);
  const [borderStyle, setBorderStyle] = useState({ style: 'solid', width: 1, color: '#000000' });
  const [customFormatOpen, setCustomFormatOpen] = useState(false);
  const [customFormatDraft, setCustomFormatDraft] = useState('#,##0.00');
  const [noteEdit, setNoteEdit] = useState(null);
  const [linkEdit, setLinkEdit] = useState(null);
  const [printPreviewOpen, setPrintPreviewOpen] = useState(false);
  const [printOptions, setPrintOptions] = useState({ landscape: false, gridlines: true, selectionOnly: false });
  const [sortRangeOpen, setSortRangeOpen] = useState(false);
  const [sortRangeDraft, setSortRangeDraft] = useState({ range: 'A1:B2', hasHeaderRow: true, column: 'A', direction: 'asc', error: '' });
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [shortcutsQuery, setShortcutsQuery] = useState('');
  const [contextMenu, setContextMenu] = useState(null);
  const [titleDraft, setTitleDraft] = useState('');
  const [titleEditing, setTitleEditing] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const [sheetNameDraft, setSheetNameDraft] = useState('');
  const [renamingSheetId, setRenamingSheetId] = useState(null);
  const [zoom, setZoom] = useState(100);
  const [showFormulas, setShowFormulas] = useState(false);
  const [showGridlines, setShowGridlines] = useState(true);
  const [paintFormat, setPaintFormat] = useState(null);
  const [toolbarCollapsed, setToolbarCollapsed] = useState(false);
  const [toolFinder, setToolFinder] = useState(null);
  const [filterMenu, setFilterMenu] = useState(null);
  const [filterCondition, setFilterCondition] = useState({ op: 'contains', value: '' });
  const [nameDraft, setNameDraft] = useState('A1');
  const [nameFocused, setNameFocused] = useState(false);
  const [fillPreview, setFillPreview] = useState(null);
  const [busyAction, setBusyAction] = useState('');
  const cancelTitleRef = useRef(false);
  const titleInputRef = useRef(null);
  const findInputRef = useRef(null);
  const contextMenuRef = useRef(null);
  const nameInputRef = useRef(null);
  const cancelNameRef = useRef(false);
  const tablistRef = useRef(null);
  const toolFinderButtonRef = useRef(null);
  const dragSelectRef = useRef(null);
  const loaded = useRef(false);
  const saving = useRef(null);
  const pendingTitle = useRef(null);
  const lastSavedRef = useRef('');
  const blocked = useRef(false);
  const mounted = useRef(false);
  const writable = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const fileInput = useRef(null);
  const imageInput = useRef(null);
  const editSessionRef = useRef(null);
  const editOriginalRef = useRef(null);
  const printFrameRef = useRef(null);

  const activeSheet = content?.sheets?.find(sheet => sheet.id === activeSheetId) || content?.sheets?.[0];
  const sheetValues = values[activeSheet?.id] || {};
  const editable = query.data?.capabilities?.edit !== false;
  const canRenameWorkbook = editable && query.data?.capabilities?.rename !== false;
  useEffect(() => { writable.current = editable; }, [editable]);
  const formatVersion = Number(query.data?.capabilities?.sheetFormatVersion) || 0;
  const ruleVersion = Number(query.data?.capabilities?.sheetRuleVersion) || 0;
  const validationVersion = Number(query.data?.capabilities?.sheetValidationVersion) || 0;
  const chartVersion = Number(query.data?.capabilities?.sheetChartVersion) || 0;
  const chartAllowedTypes = chartVersion >= 2 ? CHART_TYPES.map(entry => entry.value) : LEGACY_CHART_TYPES;
  const selectionLabel = rangeLabel(selected.key, focusKey);
  const namedRangeHere = namedRangeForSelection(content?.namedRanges, activeSheet?.id, selected.key, focusKey);
  const selectedCell = activeSheet?.cells?.[selected.key] || {};
  useEffect(() => { setSheetNameDraft(activeSheet?.name || ''); }, [activeSheet?.id, activeSheet?.name]);
  useEffect(() => {
    if (!nameFocused) setNameDraft(namedRangeHere ? namedRangeHere.name : selectionLabel);
  }, [nameFocused, namedRangeHere, selectionLabel, activeSheet?.id]);
  useEffect(() => {
    const endDrag = () => { dragSelectRef.current = null; };
    window.addEventListener('mouseup', endDrag);
    return () => window.removeEventListener('mouseup', endDrag);
  }, []);
  useEffect(() => {
    if (!filterMenu) return undefined;
    const close = event => { if (!(event.target instanceof Element) || !event.target.closest('.sheet-filter-menu, .sheet-filter-funnel')) setFilterMenu(null); };
    const onResize = () => setFilterMenu(null);
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('resize', onResize);
    return () => { window.removeEventListener('pointerdown', close, true); window.removeEventListener('resize', onResize); };
  }, [filterMenu]);

  function syncSelection(sheet, key, extend = false) {
    if (!sheet) return;
    const resolved = mergedAnchorFor(sheet, key);
    if (extend && selected.sheetId === sheet.id) {
      setFocusKey(resolved);
    } else {
      setSelected({ sheetId: sheet.id, key: resolved });
      setFocusKey(resolved);
      setEditValue(rawOf(sheet.cells?.[resolved]));
    }
    setEditingCell(null);
    endSession();
  }
  function endSession() { editSessionRef.current = null; editOriginalRef.current = null; }
  function normalizeWorkbook(input) {
    const next = input && typeof input === 'object' ? JSON.parse(JSON.stringify(input)) : {};
    next.sheets = (Array.isArray(next.sheets) ? next.sheets : []).map(sheet => {
      const rowCount = sheet.rowCount || 60, colCount = sheet.colCount || 12;
      const normalized = {
        ...sheet, cells: sheet.cells || {}, charts: Array.isArray(sheet.charts) ? sheet.charts : [],
        frozenRows: sheet.frozenRows || 0, frozenCols: sheet.frozenCols || 0, rowCount, colCount,
      };
      const merges = normalizeMerges(sheet.merges, Math.min(rowCount, 200), Math.min(colCount, 26));
      if (merges.length) normalized.merges = merges; else delete normalized.merges;
      const validations = (Array.isArray(sheet.validations) ? sheet.validations : []).filter(rule => rule && typeof rule === 'object' && parseRange(rule.range)).slice(0, 30);
      if (validations.length) normalized.validations = validations; else delete normalized.validations;
      if (normalized.hidden === true) normalized.hidden = true; else delete normalized.hidden;
      const images = normalizeSheetImages(sheet.images, 20);
      if (images.length) normalized.images = images; else delete normalized.images;
      return normalized;
    });
    if (!next.sheets.length) next.sheets = [{ id: 'sheet-1', name: 'Sheet 1', rowCount: 60, colCount: 12, cells: {}, frozenRows: 0, frozenCols: 0, charts: [] }];
    if (next.sheets.every(sheet => sheet.hidden)) delete next.sheets[0].hidden;
    const requestedActive = next.sheets.find(sheet => sheet.id === next.activeSheetId);
    if (!requestedActive || requestedActive.hidden) next.activeSheetId = (next.sheets.find(sheet => !sheet.hidden) || next.sheets[0]).id;
    const namedRanges = (Array.isArray(next.namedRanges) ? next.namedRanges : [])
      .filter(row => row && isValidNamedRangeName(row.name) && normalizeRangeString(row.range))
      .map(row => ({ id: String(row.id || crypto.randomUUID()), name: String(row.name).trim(), sheetId: String(row.sheetId || next.sheets[0].id), range: normalizeRangeString(row.range) }))
      .filter(row => next.sheets.some(sheet => sheet.id === row.sheetId)).slice(0, 50);
    if (namedRanges.length) next.namedRanges = namedRanges; else delete next.namedRanges;
    return next;
  }
  function adoptWorkbook(nextInput, selectionKey = 'A1') {
    const next = normalizeWorkbook(nextInput);
    contentRef.current = next; setContent(next);
    const sheetId = next.activeSheetId;
    const sheet = next.sheets.find(row => row.id === sheetId) || next.sheets[0];
    setActiveSheetId(sheet.id);
    setSelected({ sheetId: sheet.id, key: selectionKey });
    setFocusKey(selectionKey);
    setEditValue(rawOf(sheet.cells?.[selectionKey]));
    setEditingCell(null);
    endSession();
  }
  useEffect(() => {
    if (!query.data || loaded.current) return;
    loaded.current = true;
    const next = normalizeWorkbook(query.data.content);
    contentRef.current = next; setContent(next); revisionRef.current = query.data.revision;
    lastSavedRef.current = JSON.stringify(next); setLastSaved(lastSavedRef.current); setSaveState('saved');
    setTitleDraft(query.data.item?.name || '');
    const { sheet, anchor, focus } = sheetSourceSelection(next, params);
    const key = mergedAnchorFor(sheet, anchor);
    setActiveSheetId(sheet.id);
    setSelected({ sheetId: sheet.id, key }); setFocusKey(focus); setEditValue(rawOf(sheet.cells?.[key])); setEditingCell(null);
    if (anchor !== 'A1') requestAnimationFrame(() => {
      gridRef.current?.querySelector('[data-cell="' + anchor + '"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
  }, [query.data, params]);
  useEffect(() => {
    if (!content) return undefined;
    const timer = setTimeout(async () => {
      try {
        const result = await client.evaluateSheets(expandNamedRangesInSheets(content.sheets, content.namedRanges));
        setValues(result.values || {});
      }
      catch (cause) { setMessage(cause?.message || t('Formulas could not be calculated.')); }
    }, 220);
    return () => clearTimeout(timer);
  }, [content?.sheets, content?.namedRanges, client]);
  function saveNow() {
    if (blocked.current) { setMessage(t('This workbook changed elsewhere. Reload before saving again.')); return Promise.resolve(false); }
    return flushAuthoring({ saving, pendingTitle, current: contentRef, committed: lastSavedRef, writable, blocked,
      rename: persistWorkbookTitle, persist: persistWorkbook });
  }
  async function persistWorkbook(next) {
    const json = JSON.stringify(next);
    setSaveState('saving');
    try {
      const result = await client.save(itemId, next, revisionRef.current);
      revisionRef.current = result.revision; lastSavedRef.current = json; setLastSaved(json);
      setSaveState(JSON.stringify(contentRef.current) === json ? 'saved' : 'saving');
      queryClient.setQueryData([...queryRoot, 'apps', 'item', itemId], result);
      return result;
    } catch (cause) {
      blocked.current = cause?.code === 'revision_conflict' || cause?.status === 409;
      setSaveState(blocked.current ? 'conflict' : 'error');
      setMessage(blocked.current ? t('This workbook changed elsewhere. Reload before saving again.') : t('Could not save. Your changes remain in this tab.'));
      return null;
    }
  }
  useEffect(() => {
    if (!loaded.current || !content || !editable || blocked.current) return undefined;
    const json = JSON.stringify(content);
    if (json === lastSaved) { if (!saving.current) setSaveState('saved'); return undefined; }
    setSaveState('saving');
    const timer = setTimeout(() => { void saveNow(); }, 850);
    return () => clearTimeout(timer);
  }, [content, lastSaved, editable]);
  useEffect(() => {
    if (!contextMenu) return undefined;
    const close = event => {
      if (event.type === 'pointerdown' && event.target instanceof Element && event.target.closest('.sheet-context-menu')) return;
      setContextMenu(null);
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    const frame = requestAnimationFrame(() => contextMenuRef.current?.querySelector('button:not(:disabled)')?.focus({ preventScroll: true }));
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [contextMenu]);

  function updateContent(next) {
    contentRef.current = next; setContent(next);
    setSaveState(!saving.current && JSON.stringify(next) === lastSaved ? 'saved' : 'saving');
  }
  function pushSnapshot(snapshot = contentRef.current) { setUndoStack(stack => [...stack.slice(-29), snapshot]); setRedoStack([]); }
  function beginSession(key, original = null) {
    if (editSessionRef.current === key) return;
    editSessionRef.current = key;
    editOriginalRef.current = original;
    pushSnapshot();
  }
  function applyWorkbookChange(next, options = {}) {
    if (!next) return;
    const { session = null, history = true } = options;
    if (session) {
      if (editSessionRef.current !== session) beginSession(session, options.original || null);
    } else if (history) {
      pushSnapshot();
      endSession();
    }
    updateContent(next);
  }
  function updateSheet(patch, options = {}) {
    const sheet = contentRef.current.sheets.find(row => row.id === activeSheet.id); if (!sheet) return;
    const next = { ...sheet, ...patch };
    if ('filter' in patch && patch.filter === undefined) delete next.filter;
    if ('color' in patch && patch.color === undefined) delete next.color;
    if ('columnWidths' in patch && patch.columnWidths === undefined) delete next.columnWidths;
    if ('rowHeights' in patch && patch.rowHeights === undefined) delete next.rowHeights;
    if ('conditionalFormats' in patch && patch.conditionalFormats === undefined) delete next.conditionalFormats;
    if ('merges' in patch && patch.merges === undefined) delete next.merges;
    if ('validations' in patch && patch.validations === undefined) delete next.validations;
    if ('images' in patch && patch.images === undefined) delete next.images;
    const nextContent = { ...contentRef.current, sheets: contentRef.current.sheets.map(row => row.id === activeSheet.id ? next : row) };
    applyWorkbookChange(nextContent, options);
  }
  function setCellRaw(sheetId, key, raw, extra = null, options = {}) {
    const current = contentRef.current;
    const sheet = current.sheets.find(row => row.id === sheetId); if (!sheet) return;
    const cells = { ...(sheet.cells || {}) };
    const existing = cells[key] || null;
    let nextCell = cellWithRaw(existing, raw);
    if (extra) nextCell = cleanCell({ ...nextCell, ...extra });
    if (!raw && !Object.keys(nextCell).length) delete cells[key];
    else cells[key] = nextCell;
    const next = { ...current, sheets: current.sheets.map(row => row.id === sheetId ? { ...row, cells } : row) };
    const sessionKey = options.session || null;
    if (sessionKey && editSessionRef.current !== sessionKey) {
      beginSession(sessionKey, { sheetId, key, cell: existing ? JSON.parse(JSON.stringify(existing)) : null, snapshot: current });
    } else if (!sessionKey && options.history !== false) {
      pushSnapshot(current); endSession();
    }
    updateContent(next);
  }
  function formatSelection(extra) {
    const sheet = activeSheet; if (!sheet) return;
    const keys = rangeCellKeys(selected.key, focusKey, Math.min(sheet.rowCount || 60, 200), Math.min(sheet.colCount || 12, 26));
    const cells = { ...(sheet.cells || {}) };
    for (const key of keys) {
      const merged = cleanCell({ ...(cells[key] || {}), ...extra });
      if (Object.keys(merged).length) cells[key] = merged; else delete cells[key];
    }
    updateSheet({ cells }, { history: true });
  }
  function cancelCellEdit() {
    const original = editOriginalRef.current;
    if (original?.snapshot) {
      const snapshot = original.snapshot;
      contentRef.current = snapshot; setContent(snapshot);
      setSaveState(!saving.current && JSON.stringify(snapshot) === lastSaved ? 'saved' : 'saving');
      setEditValue(rawOf(original.cell));
      setUndoStack(stack => { const last = stack[stack.length - 1]; return last === snapshot ? stack.slice(0, -1) : stack; });
    } else {
      const sheet = contentRef.current?.sheets?.find(row => row.id === activeSheet.id);
      setEditValue(rawOf(sheet?.cells?.[selected.key]));
    }
    setEditingCell(null);
    endSession();
  }
  function undo() {
    if (!undoStack.length) return;
    endSession();
    const current = contentRef.current;
    const previous = undoStack[undoStack.length - 1];
    setRedoStack(stack => [...stack, current]);
    setUndoStack(stack => stack.slice(0, -1));
    adoptWorkbook(previous, 'A1');
    setSaveState('saving');
  }
  function redo() {
    if (!redoStack.length) return;
    endSession();
    const current = contentRef.current;
    const next = redoStack[redoStack.length - 1];
    setUndoStack(stack => [...stack, current]);
    setRedoStack(stack => stack.slice(0, -1));
    adoptWorkbook(next, 'A1');
    setSaveState('saving');
  }
  function ensureCellSession(sheetId, key, sheetSnapshot = null) {
    const sessionKey = 'cell:' + sheetId + ':' + key;
    if (editSessionRef.current === sessionKey) return sessionKey;
    const current = contentRef.current;
    const sheet = current.sheets.find(row => row.id === sheetId);
    const existing = sheetSnapshot?.cells?.[key] || sheet?.cells?.[key];
    beginSession(sessionKey, { sheetId, key, cell: existing ? JSON.parse(JSON.stringify(existing)) : null, snapshot: current });
    return sessionKey;
  }
  function updateRaw(raw) {
    if (!editable) return;
    const key = selected.key;
    const session = ensureCellSession(activeSheet.id, key);
    setEditValue(raw);
    setCellRaw(activeSheet.id, key, raw, null, { session });
  }
  const gridRef = useRef(null);
  const focusGrid = useRef(false);
  useLayoutEffect(() => {
    if (!editingCell && focusGrid.current) {
      focusGrid.current = false;
      gridRef.current?.querySelector('button[tabindex="0"], a[tabindex="0"]')?.focus();
    }
  }, [editingCell, focusKey, selected]);
  function moveSelection(dRow, dCol, extend = false) {
    const baseKey = extend ? (focusKey || selected.key) : selected.key;
    const ref = cellRef(baseKey); if (!ref) return;
    const maxCols = Math.min(activeSheet.colCount || 12, 26);
    const mergeMap = mergeGridMap(activeSheet);
    const index = visibleRows.indexOf(ref.row);
    let row = visibleRows[Math.max(0, Math.min(visibleRows.length - 1, index + dRow))];
    let col = Math.max(0, Math.min(maxCols - 1, ref.col + dCol));
    let targetKey = cellKey(row, col);
    const coveredBy = mergeMap.covered.get(targetKey);
    if (coveredBy) {
      const box = mergeMap.anchors[coveredBy]?.box;
      if (box) {
        if (dRow > 0) row = visibleRows.find(value => value > box.r2) ?? visibleRows[visibleRows.length - 1];
        else if (dRow < 0) { const above = visibleRows.filter(value => value < box.r1); row = above[above.length - 1] ?? visibleRows[0]; }
        if (dCol > 0) col = Math.min(maxCols - 1, box.c2 + 1);
        else if (dCol < 0) col = Math.max(0, box.c1 - 1);
        targetKey = cellKey(row, col);
        const nested = mergeMap.covered.get(targetKey);
        if (nested) targetKey = nested;
      }
    }
    const key = mergedAnchorFor(activeSheet, targetKey);
    focusGrid.current = Boolean(editingCell || key !== baseKey);
    if (extend && selected.sheetId === activeSheet.id) { setFocusKey(key); setEditingCell(null); endSession(); }
    else syncSelection(activeSheet, key);
  }
  function selectCell(sheet, key, extend = false) { syncSelection(sheet, key, extend); }
  function startEditing(key, initial = null) {
    if (!editable) return;
    const current = contentRef.current;
    const sheet = current.sheets.find(row => row.id === activeSheet.id);
    const raw = initial !== null ? initial : rawOf(sheet?.cells?.[key]);
    setSelected({ sheetId: activeSheet.id, key });
    setFocusKey(key);
    setEditingCell(key);
    setEditValue(raw);
    if (initial !== null) {
      const session = ensureCellSession(activeSheet.id, key, sheet);
      setCellRaw(activeSheet.id, key, initial, null, { session });
    }
  }
  function inlineKeyDown(event) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter') { event.preventDefault(); endSession(); setEditingCell(null); moveSelection(event.shiftKey ? -1 : 1, 0); }
    else if (event.key === 'Tab') { event.preventDefault(); endSession(); setEditingCell(null); moveSelection(0, event.shiftKey ? -1 : 1); }
    else if (event.key === 'ArrowDown') { event.preventDefault(); endSession(); setEditingCell(null); moveSelection(1, 0); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); endSession(); setEditingCell(null); moveSelection(-1, 0); }
    else if (event.key === 'Escape') { event.preventDefault(); focusGrid.current = true; cancelCellEdit(); }
  }
  function clearKeysContent(keys) {
    if (!editable) return;
    const cells = { ...(activeSheet.cells || {}) };
    let changed = false;
    for (const key of keys) {
      if (!cells[key]) continue;
      const next = cleanCell({ ...cells[key] });
      delete next.f; delete next.v;
      const cleaned = cleanCell(next);
      if (Object.keys(cleaned).length) cells[key] = cleaned; else delete cells[key];
      changed = true;
    }
    if (changed) updateSheet({ cells }, { history: true });
  }
  function clearSelectionContent() {
    clearKeysContent(rangeCellKeys(selected.key, focusKey, Math.min(activeSheet.rowCount || 60, 200), Math.min(activeSheet.colCount || 12, 26)));
  }
  function clearRowContent(row) {
    const totalCols = Math.min(activeSheet.colCount || 12, 26);
    clearKeysContent(Array.from({ length: totalCols }, (_, c) => cellKey(row, c)));
  }
  function clearColumnContent(col) {
    const totalRows = Math.min(activeSheet.rowCount || 60, 200);
    clearKeysContent(Array.from({ length: totalRows }, (_, r) => cellKey(r, col)));
  }
  function selectedRangeRows() {
    const box = selectionBox(selected.key, focusKey); if (!box) return [];
    const rows = [];
    for (let r = box.r1; r <= box.r2; r++) {
      const row = [];
      for (let c = box.c1; c <= box.c2; c++) { const key = cellKey(r, c); row.push(rawOf(activeSheet.cells?.[key])); }
      rows.push(row);
    }
    return rows;
  }
  async function copySelection() {
    const rows = selectedRangeRows(); if (!rows.length) return;
    const tsv = serializeClipboardTable(rows);
    try {
      await navigator.clipboard.writeText(tsv);
      setMessage(t('Copied {count} cells.', { count: rows.length * (rows[0]?.length || 0) }));
    } catch { setMessage(t('Clipboard is unavailable in this browser.')); }
  }
  async function cutSelection() {
    const rows = selectedRangeRows(); if (!rows.length) return;
    try { await navigator.clipboard.writeText(serializeClipboardTable(rows)); clearSelectionContent(); }
    catch { setMessage(t('Clipboard is unavailable in this browser.')); }
  }
  async function pasteSelection(valuesOnly = false) {
    if (!editable) return;
    try {
      const text = await navigator.clipboard.readText();
      const rows = parseClipboardTable(text);
      if (!rows.length || !rows.some(row => row.some(cell => cell !== ''))) return;
      const anchor = cellRef(selected.key); if (!anchor) return;
      const sheet = activeSheet;
      const cells = { ...(sheet.cells || {}) };
      const maxRows = Math.min(sheet.rowCount || 60, 200), maxCols = Math.min(sheet.colCount || 12, 26);
      let pasted = 0, lastKey = selected.key;
      rows.forEach((row, r) => row.forEach((value, c) => {
        const rowIndex = anchor.row + r, colIndex = anchor.col + c;
        if (rowIndex >= maxRows || colIndex >= maxCols) return;
        const key = cellKey(rowIndex, colIndex);
        const existing = cells[key] || {};
        const literal = String(value ?? '');
        const nextCell = valuesOnly
          ? cleanCell({ ...sheetStyleOf(existing), ...cellWithRaw({}, literal.startsWith('=') ? "'" + literal : literal) })
          : cleanCell({ ...sheetStyleOf(existing), ...cellWithRaw(existing, literal) });
        if (Object.keys(nextCell).length) cells[key] = nextCell; else delete cells[key];
        pasted += 1; lastKey = key;
      }));
      const rowCount = Math.max(sheet.rowCount || 60, Math.min(200, anchor.row + rows.length + 8));
      const widest = rows.reduce((max, row) => Math.max(max, row.length), 0);
      const colCount = Math.max(sheet.colCount || 12, Math.min(26, anchor.col + widest + 1));
      updateSheet({ cells, rowCount, colCount }, { history: true });
      setSelected({ sheetId: activeSheet.id, key: lastKey }); setFocusKey(lastKey); setEditValue(rawOf(cells[lastKey]));
      setMessage(t('Pasted {count} cells.', { count: pasted }));
    } catch { setMessage(t('Clipboard access is unavailable.')); }
  }
  function selectUsedRange() {
    const cells = activeSheet.cells || {};
    let maxR = 0, maxC = 0, found = false;
    for (const key of Object.keys(cells)) { const ref = cellRef(key); if (!ref) continue; found = true; maxR = Math.max(maxR, ref.row); maxC = Math.max(maxC, ref.col); }
    if (!found) return;
    setSelected({ sheetId: activeSheet.id, key: 'A1' }); setFocusKey(cellKey(maxR, maxC)); setEditingCell(null); endSession();
  }
  function onGridKeyDown(event) {
    const target = event.target;
    if (target instanceof Element && target.closest('input, textarea, select')) return;
    if (event.nativeEvent.isComposing) return;
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (event.altKey && !mod && key === '/') { event.preventDefault(); openToolFinder(); return; }
    if (event.altKey && !mod && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      const visible = content.sheets.filter(row => !row.hidden);
      const index = visible.findIndex(row => row.id === activeSheet.id);
      const next = visible[(index + (event.key === 'ArrowDown' ? 1 : -1) + visible.length) % visible.length];
      if (next) { event.preventDefault(); switchActiveSheet(next); }
      return;
    }
    if (event.key === 'Escape' && paintFormat) { event.preventDefault(); setPaintFormat(null); return; }
    if (!editable && mod && ['x', 'v', 'z', 'y', 'b', 'i', 'u'].includes(key)) return;
    if (mod && key === 'z') { event.preventDefault(); if (event.shiftKey) redo(); else undo(); return; }
    if (mod && key === 'y') { event.preventDefault(); redo(); return; }
    if (mod && key === 'c') { event.preventDefault(); void copySelection(); return; }
    if (mod && key === 'x') { event.preventDefault(); void cutSelection(); return; }
    if (mod && key === 'v') { event.preventDefault(); void pasteSelection(event.shiftKey); return; }
    if (mod && key === 'a') { event.preventDefault(); selectUsedRange(); return; }
    if (mod && (key === 'f' || key === 'h')) { event.preventDefault(); openFind(); return; }
    if (mod && key === 's') { event.preventDefault(); void saveNow(); return; }
    if (mod && key === 'k') { event.preventDefault(); if (editable) openLinkEditor(); return; }
    if (mod && key === 'p') { event.preventDefault(); openPrintPreview(); return; }
    if (mod && (event.key === '`' || event.key === '~')) { event.preventDefault(); setShowFormulas(value => !value); return; }
    if (event.shiftKey && event.key === 'F2') { event.preventDefault(); openNoteEditor(); return; }
    if (event.shiftKey && event.key === 'F11') { event.preventDefault(); addSheet(); return; }
    if (mod && event.shiftKey && event.key === '4') { event.preventDefault(); if (editable) formatSelection({ numberFormat: 'currency' }); return; }
    if (mod && event.shiftKey && event.key === '5') { event.preventDefault(); if (editable) formatSelection({ numberFormat: 'percent' }); return; }
    if (mod && event.key === '\\') { event.preventDefault(); if (editable) clearFormatting(); return; }
    if (mod && ['b', 'i', 'u'].includes(key)) {
      event.preventDefault();
      if (key === 'b') toggleCellStyle('bold', !selectedCell.bold);
      else if (key === 'i') toggleCellStyle('italic', !selectedCell.italic);
      else toggleCellStyle('underline', !selectedCell.underline);
      return;
    }
    if (event.shiftKey && event.key === ' ' && !mod) { event.preventDefault(); selectRow(ref.row); return; }
    if (mod && event.key === ' ') { event.preventDefault(); selectColumn(ref.col); return; }
    if (event.key === 'ArrowDown') { event.preventDefault(); moveSelection(1, 0, event.shiftKey); return; }
    if (event.key === 'ArrowUp') { event.preventDefault(); moveSelection(-1, 0, event.shiftKey); return; }
    if (event.key === 'ArrowRight') { event.preventDefault(); moveSelection(0, 1, event.shiftKey); return; }
    if (event.key === 'ArrowLeft') { event.preventDefault(); moveSelection(0, -1, event.shiftKey); return; }
    if (event.key === 'Enter' || event.key === 'F2') { if (editable) { event.preventDefault(); startEditing(activeCell); } return; }
    if (event.key === 'Delete' || event.key === 'Backspace') { if (editable) { event.preventDefault(); clearSelectionContent(); } return; }
    if (editable && !mod && !event.altKey && event.key.length === 1) { event.preventDefault(); startEditing(activeCell, event.key); }
  }

  function toggleCellStyle(style, value) { formatSelection({ [style]: value }); }
  function addSheet() {
    if (!editable) return;
    const id = 'sheet-' + crypto.randomUUID();
    const sheet = { id, name: t('Sheet {number}', { number: content.sheets.length + 1 }), rowCount: 60, colCount: 12, cells: {}, frozenRows: 0, frozenCols: 0, charts: [] };
    applyWorkbookChange({ ...contentRef.current, sheets: [...contentRef.current.sheets, sheet], activeSheetId: id }, { history: true });
    setActiveSheetId(id); syncSelection(sheet, 'A1');
  }
  function duplicateSheet(sheetId = activeSheet.id) {
    if (!editable) return;
    const current = contentRef.current;
    const source = current?.sheets?.find(row => row.id === sheetId); if (!source) return;
    const id = 'sheet-' + crypto.randomUUID();
    const copy = {
      ...JSON.parse(JSON.stringify(source)), id, name: `${source.name} ${t('copy')}`.slice(0, 80),
      charts: (source.charts || []).map(chart => ({ ...chart, id: crypto.randomUUID() })),
    };
    delete copy.hidden;
    const index = current.sheets.findIndex(sheet => sheet.id === source.id);
    const sheets = [...current.sheets]; sheets.splice(index + 1, 0, copy);
    applyWorkbookChange({ ...current, sheets, activeSheetId: id }, { history: true });
    setActiveSheetId(id); syncSelection(copy, 'A1');
  }
  function removeSheet(sheetId = activeSheet.id) {
    if (!editable) return;
    const current = contentRef.current;
    if (!current || current.sheets.length <= 1) { setMessage(t('A workbook needs at least one sheet.')); return; }
    const index = current.sheets.findIndex(sheet => sheet.id === sheetId);
    if (index < 0) return;
    const sheets = current.sheets.filter(sheet => sheet.id !== sheetId);
    const nextActive = sheets[Math.max(0, index - 1)] || sheets[0];
    applyWorkbookChange({ ...current, sheets, activeSheetId: nextActive.id }, { history: true });
    setActiveSheetId(nextActive.id); syncSelection(nextActive, 'A1');
    setSheetNameDraft(nextActive.name || '');
    setRenamingSheetId(null); setContextMenu(null);
  }
  function moveSheet(direction, sheetId = activeSheet.id) {
    if (!editable) return;
    const current = contentRef.current;
    const sheets = [...current.sheets], index = sheets.findIndex(sheet => sheet.id === sheetId), target = index + direction;
    if (index < 0 || target < 0 || target >= sheets.length) return;
    [sheets[index], sheets[target]] = [sheets[target], sheets[index]];
    applyWorkbookChange({ ...current, sheets }, { history: true });
  }
  function switchActiveSheet(sheet) {
    if (!sheet) return;
    const current = contentRef.current;
    let target = sheet;
    if (sheet.hidden && editable && current) {
      target = { ...sheet }; delete target.hidden;
      applyWorkbookChange({ ...current, sheets: current.sheets.map(row => row.id === sheet.id ? target : row), activeSheetId: sheet.id }, { history: true });
    } else if (editable && current?.activeSheetId !== sheet.id) {
      applyWorkbookChange({ ...current, activeSheetId: sheet.id }, { history: false });
    }
    setActiveSheetId(target.id);
    syncSelection(target, 'A1');
    setFilterMenu(null);
  }
  function setSheetHidden(sheetId, hidden) {
    if (!editable) return;
    const current = contentRef.current;
    const target = current?.sheets?.find(row => row.id === sheetId); if (!target) return;
    if (hidden && current.sheets.filter(row => !row.hidden && row.id !== sheetId).length === 0) {
      setMessage(t('A workbook needs at least one visible sheet.'));
      return;
    }
    const sheets = current.sheets.map(row => {
      if (row.id !== sheetId) return row;
      const next = { ...row };
      if (hidden) next.hidden = true; else delete next.hidden;
      return next;
    });
    const nextActive = hidden && sheetId === activeSheet.id
      ? (sheets.find(row => row.id !== sheetId && !row.hidden) || sheets[0])
      : null;
    applyWorkbookChange({ ...current, sheets, ...(nextActive ? { activeSheetId: nextActive.id } : {}) }, { history: true });
    if (nextActive) { setActiveSheetId(nextActive.id); syncSelection(nextActive, 'A1'); setSheetNameDraft(nextActive.name || ''); }
    setContextMenu(null);
    setMessage(t(hidden ? 'Sheet hidden.' : 'Sheet unhidden.'));
  }
  function setSheetColor(sheetId, value) {
    if (!editable) return;
    const current = contentRef.current;
    const sheets = current.sheets.map(row => {
      if (row.id !== sheetId) return row;
      const next = { ...row };
      if (value) next.color = value; else delete next.color;
      return next;
    });
    applyWorkbookChange({ ...current, sheets }, { history: true });
  }
  function renameActiveSheet(value, sheetId = activeSheet.id) {
    if (!editable) return;
    const current = contentRef.current;
    const sheet = current?.sheets?.find(row => row.id === sheetId);
    if (!sheet) return;
    const sheetIndex = current.sheets.findIndex(row => row.id === sheet.id);
    const name = String(value ?? '').trim().slice(0, 80) || `Sheet ${sheetIndex + 1}`;
    if (name === sheet.name) { setSheetNameDraft(sheet.name); return; }
    if (current.sheets.some(row => row.id !== sheet.id && String(row.name || '').trim().toLowerCase() === name.toLowerCase())) {
      setMessage(t('A worksheet with this name already exists.'));
      setSheetNameDraft(sheet.name);
      return;
    }
    const sheets = renameSheetReferences(current.sheets, sheet.name, name)
      .map(row => row.id === sheet.id ? { ...row, name } : row);
    applyWorkbookChange({ ...current, sheets }, { history: true });
    setSheetNameDraft(name);
    setMessage(t('Worksheet renamed.'));
  }
  function sanitizeChartDraft(chart) {
    return { id: chart.id, title: chart.title || '', type: chart.type || 'bar', range: chart.range || 'A1:B5', showLegend: chart.showLegend !== false, error: '' };
  }
  function insertChartFromSelection() {
    if (!editable) return;
    const selectedBox = selectionBox(selected.key, focusKey);
    const range = selectedBox && (selectedBox.r1 !== selectedBox.r2 || selectedBox.c1 !== selectedBox.c2) ? rangeLabel(selected.key, focusKey) : 'A1:B5';
    const result = normalizeChartInput({ type: 'bar', range, title: '' }, crypto.randomUUID(), { fallbackTitle: t('Untitled chart'), allowedTypes: chartAllowedTypes });
    if (result.error) { setMessage(t(result.error)); return; }
    updateSheet({ charts: [...(activeSheet.charts || []), result.chart] }, { history: true });
    setChartEditorId(result.chart.id);
    setChartEdit(sanitizeChartDraft(result.chart));
    setPanel('chart');
  }
  function removeChart(id) {
    updateSheet({ charts: (activeSheet.charts || []).filter(chart => chart.id !== id) }, { history: true });
    if (chartEditorId === id) closeChartEditor();
  }
  function startChartEdit(chart) {
    if (!chart) return;
    setChartEditorId(chart.id);
    setChartEdit(sanitizeChartDraft(chart));
    setPanel('chart');
  }
  function closeChartEditor() {
    setChartEditorId(null); setChartEdit(null);
    setPanel(current => current === 'chart' ? null : current);
  }
  function saveChartEdit(event) {
    event.preventDefault();
    if (!editable || !chartEdit) return;
    const sheet = contentRef.current.sheets.find(row => row.id === activeSheet.id);
    if (!sheet) return;
    const existing = (sheet.charts || []).find(chart => chart.id === chartEdit.id);
    if (!existing) { setChartEdit(draft => draft ? { ...draft, error: 'Chart not found.' } : draft); return; }
    const result = normalizeChartInput(chartEdit, chartEdit.id, { base: existing, fallbackTitle: t('Untitled chart'), allowedTypes: chartAllowedTypes });
    if (result.error) { setChartEdit(draft => draft ? { ...draft, error: result.error } : draft); return; }
    updateSheet({ charts: (sheet.charts || []).map(chart => chart.id === chartEdit.id ? result.chart : chart) }, { history: true });
    setChartEdit(sanitizeChartDraft(result.chart));
    setMessage(t('Chart updated.'));
  }
  async function exportCsv() {
    const name = query.data?.item?.name || 'workbook';
    if (query.data?.capabilities?.sheetExport === true && !(content.namedRanges || []).length && activeSheet === content.sheets.find(sheet => sheet.id === content.activeSheetId)) {
      try {
        const { blob } = await client.sheetCsv(itemId);
        downloadBlob(blob, `${name} - ${activeSheet.name}.csv`);
        return;
      } catch { /* older services fall back to the browser CSV export */ }
    }
    downloadBlob(new Blob([csvRowsFromSheet(activeSheet, sheetValues, 200, 26, locale)], { type: 'text/csv;charset=utf-8' }), `${name} - ${activeSheet.name}.csv`);
  }
  function exportWorkbook(extension) {
    const name = query.data?.item?.name || 'workbook';
    const expanded = { ...content, sheets: expandNamedRangesInSheets(content.sheets, content.namedRanges) };
    if (extension === 'xlsx') {
      downloadBlob(new Blob([buildXlsxWorkbook(content, values)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${name}.xlsx`);
      return;
    }
    downloadBlob(new Blob([buildOdsWorkbook(expanded, values)], { type: 'application/vnd.oasis.opendocument.spreadsheet' }), `${name}.ods`);
  }
  async function importLocalFile(event) {
    const file = event.target.files?.[0]; event.target.value = '';
    if (!file || !editable || replacement) return;
    const format = sheetImportFormat(file.name, file.type);
    if (format === 'xlsx' || format === 'ods' || format === 'xls' || format === 'unknown') {
      if (busyAction) return;
      setBusyAction('import');
      try {
        if (file.size > 10 * 1024 * 1024) throw new SheetImportError('limit', t('Choose an Excel or OpenDocument file up to 10 MB.'));
        if (format !== 'xlsx' && format !== 'ods') throw new SheetImportError('unsupported', t('Choose an Excel (.xlsx), OpenDocument (.ods), CSV, TSV or text file.'));
        const bytes = new Uint8Array(await file.arrayBuffer());
        const title = file.name.replace(/\.[^.]+$/, '').trim() || t('Imported spreadsheet');
        const next = parseWorkbookFile(bytes, format).workbook;
        next.title = title;
        const issue = importIssue(title, next);
        if (issue) throw new DeviceImportError(issue);
        const created = await client.appCreate('sheets', title, next, undefined, query.data?.item?.parentId || null);
        queryClient.setQueryData([...queryRoot, 'apps', 'item', created.item.id], created);
        setParams({ item: created.item.id });
      } catch (cause) { setMessage(sheetImportErrorMessage(cause, copy, t)); }
      finally { setBusyAction(''); }
      return;
    }
    const snapshot = contentRef.current;
    try {
      let csv;
      if (/\.csv$/i.test(file.name) || file.type === 'text/csv') csv = await readDeviceCsv(file);
      else {
        let text;
        try { text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()); }
        catch { throw new DeviceImportError('encoding'); }
        if (!text.trim()) throw new DeviceImportError('empty');
        let rows;
        try { rows = /\.tsv$/i.test(file.name) ? parseClipboardTable(text) : parseCsv(text, { strict: true }); }
        catch (cause) { throw new DeviceImportError(cause instanceof RangeError ? 'csvLimit' : 'csv'); }
        const table = workbookFromTableRows(rows, { sheetName: 'Sheet 1' });
        csv = { cells: table.sheets[0].cells, rows: rows.length, columns: rows.reduce((max, row) => Math.max(max, row.length), 0) };
      }
      if (snapshot !== contentRef.current) throw new DeviceImportError('changed');
      const sheet = sheetReplacement(snapshot, activeSheet.id, csv, revisionRef.current);
      setReplacement({ snapshot, sheet, rows: csv.rows, name: file.name });
    } catch (error) {
      setMessage(error instanceof DeviceImportError ? copy[error.message] : copy.unreadable);
    }
  }
  function replaceCells() {
    setReplacement(null);
    if (!editable || replacement.snapshot !== contentRef.current || replacement.sheet.id !== activeSheet.id) {
      setMessage(copy.changed);
      return;
    }
    updateSheet(replacement.sheet, { history: true });
    setSelected({ sheetId: activeSheet.id, key: 'A1' }); setFocusKey('A1'); setEditValue(rawOf(replacement.sheet.cells.A1));
    setMessage(t('CSV imported: {count} rows.', { count: replacement.rows }));
  }
  function sortActiveColumn(direction = 'asc', col = null) {
    const targetCol = col === null ? cellRef(selected.key)?.col : col;
    if (targetCol === undefined || targetCol === null) return;
    const cells = sortSheetRows(activeSheet, targetCol, direction, locale, sheetValues);
    updateSheet({ cells }, { history: true });
    setMessage(t('Sorted by column {column}.', { column: colName(targetCol) }));
  }
  function toggleFilterMenu(col) {
    setFilterMenu(menu => menu?.col === col ? null : { col });
    setFilterCondition({ op: 'contains', value: '' });
  }
  function setFilterFromSelected(col = null, value = null) {
    const sheet = activeSheet; if (!sheet) return;
    const targetCol = col === null ? (cellRef(selected.key)?.col ?? 0) : col;
    let display;
    if (value !== null) display = String(value);
    else {
      const ref = cellRef(selected.key); if (!ref) return;
      const headerRows = Math.max(1, sheet.frozenRows || 0);
      if (ref.row < headerRows) return;
      const cell = sheet.cells?.[selected.key];
      const raw = sheetValues[selected.key] !== undefined ? sheetValues[selected.key] : cell?.v ?? cell?.f ?? '';
      display = String(formatCellValue(raw, cell, locale));
    }
    updateSheet({ filter: { col: targetCol, value: display, op: 'equal' } }, { history: true });
    setFilterMenu(null);
    setMessage(t('Filtered by {column} = {value}.', { column: colName(targetCol), value: display }));
  }
  function applyFilterCondition(col) {
    const op = filterCondition.op || 'contains';
    const value = String(filterCondition.value ?? '');
    if (!['empty', 'notEmpty'].includes(op)) {
      if (!value.trim()) { setMessage(t('Enter a value for this condition.')); return; }
      if (['greaterThan', 'greaterThanOrEqual', 'lessThan', 'lessThanOrEqual'].includes(op) && !Number.isFinite(Number(value))) {
        setMessage(t('Enter numbers for this condition.')); return;
      }
    }
    updateSheet({ filter: { col, value, op } }, { history: true });
    setFilterMenu(null);
    setMessage(t('Filter applied to column {column}.', { column: colName(col) }));
  }
  function clearFilter() { updateSheet({ filter: undefined }, { history: true }); setFilterMenu(null); }
  function openConditionalFormatting() {
    setConditionalDraft({
      range: rangeLabel(selected.key, focusKey) || 'A1:B5', type: 'singleColor', operator: 'greaterThan', value: '', value2: '', fill: '#fee2e2', color: '#b3261e',
      bold: false, italic: false, underline: false, strikethrough: false,
      scalePreset: 'redGreen', minColor: '#f8696b', midColor: '#ffeb84', maxColor: '#63be7b', barColor: '#1a73e8',
    });
    setConditionalAdding((activeSheet.conditionalFormats || []).length === 0);
    setPanel('conditional');
  }
  function addConditionalRule(event) {
    event.preventDefault();
    if (!editable) return;
    const range = String(conditionalDraft.range || '').trim().toUpperCase();
    if (!parseRange(range)) { setMessage(t('Enter a valid cell range such as A1:B5.')); return; }
    const type = ruleVersion >= 2 ? (conditionalDraft.type || 'singleColor') : 'singleColor';
    if (type === 'colorScale' || type === 'dataBar') {
      const rule = {
        id: crypto.randomUUID(), range, type,
        minColor: conditionalDraft.minColor || '#f8696b',
        midColor: conditionalDraft.midColor || '#ffeb84',
        maxColor: conditionalDraft.maxColor || '#63be7b',
      };
      if (type === 'dataBar') rule.color = conditionalDraft.barColor || '#1a73e8';
      updateSheet({ conditionalFormats: [...(activeSheet.conditionalFormats || []), rule].slice(0, 30) }, { history: true });
      setConditionalAdding(false);
      setMessage(t('Conditional formatting rule added.'));
      return;
    }
    const operator = conditionalDraft.operator;
    if (ruleVersion < 2 && !LEGACY_CONDITIONAL_OPERATORS.includes(operator)) { setMessage(t('This rule is unavailable on the current server.')); return; }
    const needsValue = !['notEmpty', 'empty'].includes(operator);
    const value = String(conditionalDraft.value ?? '').trim();
    const value2 = String(conditionalDraft.value2 ?? '').trim();
    if (needsValue && value === '') { setMessage(t('Enter a value for this condition.')); return; }
    if (['greaterThan', 'lessThan', 'greaterThanOrEqual', 'lessThanOrEqual', 'between', 'notBetween'].includes(operator)) {
      if (!Number.isFinite(Number(value)) || ((operator === 'between' || operator === 'notBetween') && !Number.isFinite(Number(value2)))) {
        setMessage(t('Enter numbers for this condition.')); return;
      }
    }
    const rule = {
      id: crypto.randomUUID(), range, operator,
      ...(needsValue ? { value } : {}),
      ...(operator === 'between' || operator === 'notBetween' ? { value2 } : {}),
      fill: conditionalDraft.fill || '#fee2e2', color: conditionalDraft.color || '#b3261e',
      ...(conditionalDraft.bold ? { bold: true } : {}), ...(conditionalDraft.italic ? { italic: true } : {}),
      ...(conditionalDraft.underline ? { underline: true } : {}), ...(conditionalDraft.strikethrough ? { strikethrough: true } : {}),
    };
    updateSheet({ conditionalFormats: [...(activeSheet.conditionalFormats || []), rule].slice(0, 30) }, { history: true });
    setConditionalDraft(draft => ({ ...draft, value: '', value2: '' }));
    setConditionalAdding(false);
    setMessage(t('Conditional formatting rule added.'));
  }
  function removeConditionalRule(id) {
    if (!editable) return;
    const next = (activeSheet.conditionalFormats || []).filter(rule => rule.id !== id);
    updateSheet({ conditionalFormats: next.length ? next : undefined }, { history: true });
  }
  function beginColumnResize(event, col, letter) {
    if (!editable) return;
    event.preventDefault(); event.stopPropagation();
    const startX = event.clientX, startWidth = columnWidthOf(activeSheet, col, SHEET_DEFAULT_COL_WIDTH);
    pushSnapshot(contentRef.current);
    const move = moveEvent => {
      const width = Math.max(40, Math.min(360, Math.round(startWidth + moveEvent.clientX - startX)));
      const latest = contentRef.current, sheet = latest.sheets.find(row => row.id === activeSheet.id);
      if (!sheet) return;
      const nextSheet = { ...sheet, columnWidths: { ...(sheet.columnWidths || {}), [letter]: width } };
      updateContent({ ...latest, sheets: latest.sheets.map(row => row.id === sheet.id ? nextSheet : row) });
    };
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  }
  function resizeColumnKey(event, col, letter) {
    if (!editable) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      const width = Math.max(40, Math.min(360, columnWidthOf(activeSheet, col, SHEET_DEFAULT_COL_WIDTH) + (event.key === 'ArrowLeft' ? -8 : 8)));
      updateSheet({ columnWidths: { ...(activeSheet.columnWidths || {}), [letter]: width } }, { history: true });
    } else if (event.key === 'Home' || event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      const next = { ...(activeSheet.columnWidths || {}) }; delete next[letter];
      updateSheet({ columnWidths: Object.keys(next).length ? next : undefined }, { history: true });
    }
  }
  function beginRowResize(event, row) {
    if (!editable) return;
    event.preventDefault(); event.stopPropagation();
    const startY = event.clientY, startHeight = rowHeightOf(activeSheet, row, SHEET_DEFAULT_ROW_HEIGHT);
    pushSnapshot(contentRef.current);
    const move = moveEvent => {
      const height = Math.max(20, Math.min(260, Math.round(startHeight + moveEvent.clientY - startY)));
      const latest = contentRef.current, sheet = latest.sheets.find(sheetRow => sheetRow.id === activeSheet.id);
      if (!sheet) return;
      const nextSheet = { ...sheet, rowHeights: { ...(sheet.rowHeights || {}), [String(row + 1)]: height } };
      updateContent({ ...latest, sheets: latest.sheets.map(sheetRow => sheetRow.id === sheet.id ? nextSheet : sheetRow) });
    };
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  }
  function resizeRowKey(event, row) {
    if (!editable) return;
    const key = String(row + 1);
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      const height = Math.max(20, Math.min(260, rowHeightOf(activeSheet, row, SHEET_DEFAULT_ROW_HEIGHT) + (event.key === 'ArrowUp' ? -4 : 4)));
      updateSheet({ rowHeights: { ...(activeSheet.rowHeights || {}), [key]: height } }, { history: true });
    } else if (event.key === 'Home' || event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      const next = { ...(activeSheet.rowHeights || {}) }; delete next[key];
      updateSheet({ rowHeights: Object.keys(next).length ? next : undefined }, { history: true });
    }
  }
  async function restored(result) {
    loaded.current = true;
    blocked.current = false; pendingTitle.current = null;
    revisionRef.current = result.revision; lastSavedRef.current = JSON.stringify(normalizeWorkbook(result.content)); setLastSaved(lastSavedRef.current); setSaveState('saved'); setPanel(null);
    setUndoStack([]); setRedoStack([]);
    adoptWorkbook(result.content, 'A1');
    queryClient.setQueryData([...queryRoot, 'apps', 'item', itemId], result);
  }

  function selectRow(row) {
    const sheet = activeSheet; if (!sheet) return;
    const columns = Math.min(sheet.colCount || 12, 26);
    const anchor = cellKey(row, 0), focus = cellKey(row, columns - 1);
    setSelected({ sheetId: sheet.id, key: anchor }); setFocusKey(focus); setEditValue(rawOf(sheet.cells?.[anchor]));
    setEditingCell(null); endSession();
  }
  function selectColumn(col) {
    const sheet = activeSheet; if (!sheet) return;
    const totalRows = Math.min(sheet.rowCount || 60, 200);
    const anchor = cellKey(0, col), focus = cellKey(totalRows - 1, col);
    setSelected({ sheetId: sheet.id, key: anchor }); setFocusKey(focus); setEditValue(rawOf(sheet.cells?.[anchor]));
    setEditingCell(null); endSession();
  }
  function openFind() {
    setFindOpen(true);
    requestAnimationFrame(() => { findInputRef.current?.focus(); findInputRef.current?.select(); });
  }
  function jumpToMatch(match) {
    if (!match) return;
    const key = typeof match === 'string' ? match : match.key;
    const sheetId = typeof match === 'string' ? activeSheet.id : match.sheetId || activeSheet.id;
    const current = contentRef.current;
    const target = current?.sheets?.find(row => row.id === sheetId) || activeSheet;
    if (!target || !key) return;
    if (target.id !== activeSheet.id) {
      if (editable && current?.activeSheetId !== target.id) applyWorkbookChange({ ...current, activeSheetId: target.id }, { history: false });
      setActiveSheetId(target.id);
    }
    syncSelection(target, key);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      gridRef.current?.querySelector(`[data-cell="${key}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }));
  }
  function replaceCurrentMatch() {
    if (!editable || !findMatches.length) return;
    const match = findMatches[Math.max(0, Math.min(findIndex, findMatches.length - 1))];
    if (!match) return;
    const options = { matchCase: findMatchCase, wholeCell: findWholeCell, regex: findRegex };
    const result = replaceWorkbookMatches(contentRef.current.sheets, [match], findQuery, findReplace, options);
    if (!result.changed) { setMessage(t('Replace only edits stored values and formulas, not calculated results.')); return; }
    applyWorkbookChange({ ...contentRef.current, sheets: result.sheets }, { history: true });
    setMessage(t('Replaced {count} occurrences.', { count: result.occurrences }));
    const changed = result.changedMatches[0];
    if (changed && changed.sheetId === activeSheet.id && changed.key === selected.key) {
      const sheet = result.sheets.find(row => row.id === changed.sheetId);
      setEditValue(rawOf(sheet?.cells?.[changed.key]));
    }
  }
  function replaceAllMatches() {
    if (!editable || !findMatches.length) return;
    const options = { matchCase: findMatchCase, wholeCell: findWholeCell, regex: findRegex };
    const result = replaceWorkbookMatches(contentRef.current.sheets, findMatches, findQuery, findReplace, options);
    if (!result.changed) {
      if (result.skipped) setMessage(t('Replace only edits stored values and formulas, not calculated results.'));
      return;
    }
    applyWorkbookChange({ ...contentRef.current, sheets: result.sheets }, { history: true });
    setMessage(t('Replaced {count} occurrences.', { count: result.occurrences }));
    const changedSelected = result.changedMatches.find(item => item.sheetId === activeSheet.id && item.key === selected.key);
    if (changedSelected) {
      const sheet = result.sheets.find(row => row.id === activeSheet.id);
      setEditValue(rawOf(sheet?.cells?.[changedSelected.key]));
    }
    setFindIndex(0);
  }
  function toggleCheckboxCell(key) {
    if (!editable) return;
    const sheet = contentRef.current.sheets.find(row => row.id === activeSheet.id); if (!sheet) return;
    const cells = { ...(sheet.cells || {}) };
    const existing = cells[key] || {};
    const rule = dataValidationRuleForCell(sheet, key);
    const next = cleanCell({ ...existing, v: checkboxCellNextValue(rule, existing) });
    delete next.f;
    cells[key] = next;
    updateSheet({ cells }, { history: true });
    setEditValue(rawOf(next));
  }
  function clearFormatting() {
    if (!editable) return;
    const extra = {};
    for (const key of SHEET_STYLE_KEYS) extra[key] = undefined;
    formatSelection(extra);
    setMessage(t('Formatting cleared.'));
  }
  function applyBorders(preset) {
    if (!editable) return;
    const result = applyBorderPreset(activeSheet, selected.key, focusKey, preset, borderStyle);
    if (result.error) { setMessage(t(result.error)); return; }
    updateSheet({ cells: result.cells }, { history: true });
    setMessage(t('Borders updated.'));
  }
  function saveCustomFormat(event) {
    event.preventDefault();
    if (!editable) return;
    const pattern = String(customFormatDraft || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 120);
    if (!pattern) { setMessage(t('Enter a number format pattern.')); return; }
    formatSelection({ numberFormat: 'custom', numberPattern: pattern, decimals: undefined });
    setCustomFormatOpen(false);
    setMessage(t('Number format applied.'));
  }
  function openNoteEditor(key = selected.key) {
    const cell = activeSheet?.cells?.[key];
    setNoteEdit({ key, text: typeof cell?.note === 'string' ? cell.note : '' });
  }
  function saveNote(event) {
    event.preventDefault();
    if (!editable || !noteEdit) return;
    const sheet = contentRef.current.sheets.find(row => row.id === activeSheet.id);
    if (!sheet) return;
    const key = noteEdit.key;
    const cells = { ...(sheet.cells || {}) };
    const existing = cells[key] || {};
    const next = cellWithNote(existing, noteEdit.text);
    if (Object.keys(next).length) cells[key] = next; else delete cells[key];
    updateSheet({ cells }, { history: true });
    setNoteEdit(null);
    setMessage(t(noteEdit.text.trim() ? 'Note saved.' : 'Note removed.'));
  }
  function removeNote(key = selected.key) {
    if (!editable) return;
    const sheet = contentRef.current.sheets.find(row => row.id === activeSheet.id);
    if (!sheet) return;
    const cells = { ...(sheet.cells || {}) };
    const existing = cells[key];
    if (!existing) return;
    const next = cellWithNote(existing, undefined);
    if (Object.keys(next).length) cells[key] = next; else delete cells[key];
    updateSheet({ cells }, { history: true });
    setNoteEdit(null);
    setMessage(t('Note removed.'));
  }
  function openLinkEditor(key = selected.key) {
    const cell = activeSheet?.cells?.[key];
    setLinkEdit({ key, url: typeof cell?.link === 'string' ? cell.link : '', error: '' });
  }
  function saveLink(event) {
    event.preventDefault();
    if (!editable || !linkEdit) return;
    const rawUrl = String(linkEdit.url || '').trim();
    const url = safeSheetLink(rawUrl);
    if (rawUrl && !url) { setLinkEdit(current => current ? { ...current, error: 'Enter a valid http, https or mailto link.' } : current); return; }
    const sheet = contentRef.current.sheets.find(row => row.id === activeSheet.id);
    if (!sheet) return;
    const key = linkEdit.key;
    const cells = { ...(sheet.cells || {}) };
    const existing = cells[key] || {};
    let next = cellWithLink(existing, url || undefined);
    if (url && next.v === undefined && next.f === undefined) next = cleanCell({ ...next, v: rawUrl });
    if (Object.keys(next).length) cells[key] = next; else delete cells[key];
    updateSheet({ cells }, { history: true });
    setLinkEdit(null);
    setMessage(t(url ? 'Link saved.' : 'Link removed.'));
  }
  function removeLink(key = selected.key) {
    if (!editable) return;
    const sheet = contentRef.current.sheets.find(row => row.id === activeSheet.id);
    if (!sheet) return;
    const cells = { ...(sheet.cells || {}) };
    const existing = cells[key];
    if (!existing) return;
    const next = cellWithLink(existing, undefined);
    if (Object.keys(next).length) cells[key] = next; else delete cells[key];
    updateSheet({ cells }, { history: true });
    setLinkEdit(null);
    setMessage(t('Link removed.'));
  }
  function toggleFullScreen() {
    try {
      if (document.fullscreenElement) void document.exitFullscreen?.();
      else void document.documentElement.requestFullscreen?.();
    } catch { /* full screen is unavailable in this browser context */ }
  }
  function openPrintPreview() {
    setPrintPreviewOpen(true);
  }
  function printWorkbook() { openPrintPreview(); }
  function printCurrentSheet() {
    const frame = printFrameRef.current;
    try {
      if (frame?.contentWindow && typeof frame.contentWindow.print === 'function') { frame.contentWindow.focus(); frame.contentWindow.print(); return; }
    } catch { /* fall through to the browser print dialog */ }
    window.print();
  }
  function openSortRangeDialog() {
    if (!editable) return;
    const range = normalizeRangeString(rangeLabel(selected.key, focusKey));
    const box = parseRange(range);
    const defaultRange = box && (box.r1 !== box.r2 || box.c1 !== box.c2) ? range : `A1:B${Math.min(Math.min(activeSheet.rowCount || 60, 60), Math.max(2, (cellRef(selected.key)?.row || 0) + 2))}`;
    const defaultBox = parseRange(defaultRange);
    const col = defaultBox ? colName(defaultBox.c1) : colName(cellRef(selected.key)?.col || 0);
    setSortRangeDraft({ range: defaultRange, hasHeaderRow: Boolean(activeSheet.frozenRows), column: col, direction: 'asc', error: '' });
    setSortRangeOpen(true);
  }
  function applySortRange(event) {
    event.preventDefault();
    if (!editable) return;
    const range = normalizeRangeString(sortRangeDraft.range);
    const box = parseRange(range);
    if (!range || !box || range.indexOf(':') < 0) { setSortRangeDraft(draft => ({ ...draft, error: 'Select a range with at least two rows to sort.' })); return; }
    const columnRef = cellRef(String(sortRangeDraft.column || '').trim().toUpperCase() + '1');
    if (!columnRef || columnRef.col < box.c1 || columnRef.col > box.c2) { setSortRangeDraft(draft => ({ ...draft, error: 'Choose a column inside the range.' })); return; }
    const [startLabel, endLabel] = range.split(':');
    const result = sortSheetRange(activeSheet, startLabel, endLabel, {
      hasHeaderRow: sortRangeDraft.hasHeaderRow, column: columnRef.col, direction: sortRangeDraft.direction, locale, values: sheetValues,
    });
    if (result.error) { setSortRangeDraft(draft => ({ ...draft, error: result.error })); return; }
    updateSheet({ cells: result.cells }, { history: true });
    setSortRangeOpen(false);
    setMessage(t('Range sorted by column {column}.', { column: colName(columnRef.col) }));
  }
  function adjustFontSize(delta) {
    if (!editable) return;
    const current = Number(selectedCell.fontSize) || 10;
    const sizes = SHEET_FONT_SIZES;
    let index = sizes.findIndex(size => size >= current);
    if (index === -1) index = sizes.length - 1;
    if (sizes[index] === current) index = Math.max(0, Math.min(sizes.length - 1, index + delta));
    else if (delta < 0) index = Math.max(0, index - 1);
    formatSelection({ fontSize: sizes[index] });
  }
  function mergeSelectedCells(mode = 'all') {
    if (!editable) return;
    const plan = mergePlan(activeSheet, selected.key, focusKey, mode);
    if (plan.error) { setMessage(t(plan.error)); return; }
    if (plan.already) { setMessage(t('Cells are already merged.')); return; }
    updateSheet({ merges: plan.merges.length ? plan.merges : undefined }, { history: true });
    setMessage(t('Cells merged.'));
  }
  function unmergeSelectedCells() {
    if (!editable) return;
    const plan = unmergePlan(activeSheet, selected.key);
    if (plan.error) { setMessage(t(plan.error)); return; }
    updateSheet({ merges: plan.merges.length ? plan.merges : undefined }, { history: true });
    setMessage(t('Cells unmerged.'));
  }
  function setFrozen(rowsCount, colsCount) {
    if (!editable) return;
    const maxRows = Math.max(0, Math.min(activeSheet.rowCount || 60, 200) - 1);
    const maxCols = Math.max(0, Math.min(activeSheet.colCount || 12, 26) - 1);
    updateSheet({ frozenRows: Math.max(0, Math.min(maxRows, Number(rowsCount) || 0)), frozenCols: Math.max(0, Math.min(maxCols, Number(colsCount) || 0)) }, { history: true });
  }
  function editStructure(transform, { select = null, axis = null, index = 0, mode = null } = {}) {
    if (!editable) return;
    const workbook = contentRef.current;
    const sheet = workbook.sheets.find(row => row.id === activeSheet.id); if (!sheet) return;
    const nextSheet = transform(sheet);
    const next = { ...workbook, sheets: workbook.sheets.map(row => row.id === sheet.id ? nextSheet : row) };
    if (Array.isArray(workbook.namedRanges) && workbook.namedRanges.length && axis && mode) {
      const namedRanges = workbook.namedRanges.map(row => row.sheetId === sheet.id ? { ...row, range: transformRangeString(row.range, axis, index, mode) } : row)
        .filter(row => row.range && parseRange(row.range));
      if (namedRanges.length) next.namedRanges = namedRanges; else delete next.namedRanges;
    }
    applyWorkbookChange(next, { history: true });
    const totalRows = Math.min(nextSheet.rowCount || 60, 200), totalCols = Math.min(nextSheet.colCount || 12, 26);
    const desired = cellRef(select) || cellRef(selected.key) || { row: 0, col: 0 };
    const key = mergedAnchorFor(nextSheet, cellKey(Math.max(0, Math.min(totalRows - 1, desired.row)), Math.max(0, Math.min(totalCols - 1, desired.col))));
    setSelected({ sheetId: sheet.id, key }); setFocusKey(key); setEditValue(rawOf(nextSheet.cells?.[key]));
    setEditingCell(null); endSession();
  }
  function insertRowAt(position, rowIndex = null) {
    if (!editable) return;
    const current = cellRef(selected.key) || { row: 0, col: 0 };
    const base = rowIndex === null ? current.row : rowIndex;
    const total = Math.min(activeSheet.rowCount || 60, 200);
    if (total >= 200) { setMessage(t('This sheet is at the row limit.')); return; }
    const at = position === 'above' ? base : base + 1;
    editStructure(sheet => insertSheetRow(sheet, at), { select: cellKey(base + (position === 'below' ? 0 : 1), current.col), axis: 'row', index: at, mode: 'insert' });
    setMessage(t(position === 'above' ? 'Row inserted above.' : 'Row inserted below.'));
  }
  function deleteRowAt(rowIndex = null) {
    if (!editable) return;
    const current = cellRef(selected.key) || { row: 0, col: 0 };
    const total = Math.min(activeSheet.rowCount || 60, 200);
    const at = Math.max(0, Math.min(total - 1, rowIndex === null ? current.row : rowIndex));
    editStructure(sheet => deleteSheetRow(sheet, at), { select: cellKey(Math.min(at, total - 1), current.col), axis: 'row', index: at, mode: 'delete' });
    setMessage(t('Row deleted.'));
  }
  function insertColumnAt(position, colIndexValue = null) {
    if (!editable) return;
    const current = cellRef(selected.key) || { row: 0, col: 0 };
    const base = colIndexValue === null ? current.col : colIndexValue;
    const total = Math.min(activeSheet.colCount || 12, 26);
    if (total >= 26) { setMessage(t('This sheet is at the column limit.')); return; }
    const at = position === 'left' ? base : base + 1;
    editStructure(sheet => insertSheetColumn(sheet, at), { select: cellKey(current.row, base + (position === 'right' ? 0 : 1)), axis: 'col', index: at, mode: 'insert' });
    setMessage(t(position === 'left' ? 'Column inserted left.' : 'Column inserted right.'));
  }
  function deleteColumnAt(colIndexValue = null) {
    if (!editable) return;
    const current = cellRef(selected.key) || { row: 0, col: 0 };
    const total = Math.min(activeSheet.colCount || 12, 26);
    const at = Math.max(0, Math.min(total - 1, colIndexValue === null ? current.col : colIndexValue));
    editStructure(sheet => deleteSheetColumn(sheet, at), { select: cellKey(current.row, Math.min(at, total - 1)), axis: 'col', index: at, mode: 'delete' });
    setMessage(t('Column deleted.'));
  }
  function jumpToRange(sheetId, range) {
    const target = contentRef.current?.sheets?.find(row => row.id === sheetId); const box = parseRange(range);
    if (!target || !box) return;
    const anchor = mergedAnchorFor(target, cellKey(box.r1, box.c1)), focus = cellKey(box.r2, box.c2);
    if (contentRef.current.activeSheetId !== target.id && editable) {
      applyWorkbookChange({ ...contentRef.current, activeSheetId: target.id }, { history: false });
    }
    setActiveSheetId(target.id);
    setSelected({ sheetId: target.id, key: anchor }); setFocusKey(focus);
    setEditValue(rawOf(target.cells?.[anchor])); setEditingCell(null); endSession();
  }
  function jumpToNamedRange(row) { if (row) jumpToRange(row.sheetId, row.range); }
  function createNamedRange(event = null) {
    event?.preventDefault();
    if (!editable) return;
    const name = namedDraft.name.trim();
    if (!isValidNamedRangeName(name)) { setMessage(t('Use letters, numbers and underscores for the name. Do not use a cell reference or function name.')); return; }
    const range = normalizeRangeString(namedDraft.range || rangeLabel(selected.key, focusKey));
    if (!range || !parseRange(range)) { setMessage(t('Enter a valid cell range such as A1:B5.')); return; }
    const current = contentRef.current;
    if ((current.namedRanges || []).some(row => String(row.name).toLowerCase() === name.toLowerCase())) { setMessage(t('A named range with this name already exists.')); return; }
    if ((current.namedRanges || []).length >= 50) { setMessage(t('A workbook can have up to 50 named ranges.')); return; }
    applyWorkbookChange({ ...current, namedRanges: [...(current.namedRanges || []), { id: crypto.randomUUID(), name, sheetId: activeSheet.id, range }] }, { history: true });
    setNamedDraft({ name: '', range: selectionLabel });
    setNamedAdding(false);
    setMessage(t('Named range created.'));
  }
  function deleteNamedRange(id) {
    if (!editable) return;
    const current = contentRef.current;
    const namedRanges = (current.namedRanges || []).filter(row => row.id !== id);
    const next = { ...current, namedRanges };
    if (!namedRanges.length) delete next.namedRanges;
    applyWorkbookChange(next, { history: true });
    setNamedRangeEdit(edit => edit?.id === id ? null : edit);
    setMessage(t('Named range deleted.'));
  }
  function startNamedRangeEdit(row) {
    if (!editable || !row) return;
    setNamedRangeEdit({ id: row.id, name: row.name || '', range: row.range || '', sheetId: row.sheetId || activeSheet.id });
  }
  function useSelectionForNamedRange() {
    const range = normalizeRangeString(rangeLabel(selected.key, focusKey));
    if (!range) return;
    if (namedRangeEdit) setNamedRangeEdit(edit => edit ? { ...edit, range, sheetId: activeSheet.id } : edit);
    else setNamedDraft(draft => ({ ...draft, range }));
  }
  function saveNamedRangeEdit(event) {
    event.preventDefault();
    if (!editable || !namedRangeEdit) return;
    const current = contentRef.current;
    const result = updateNamedRange(current.namedRanges || [], namedRangeEdit.id, {
      name: namedRangeEdit.name, range: namedRangeEdit.range, sheetId: namedRangeEdit.sheetId,
    });
    if (result.error) { setMessage(t(result.error)); return; }
    const sheets = result.renamed ? renameNamedRangeInSheets(current.sheets, result.previous.name, result.namedRange.name) : current.sheets;
    applyWorkbookChange({ ...current, sheets, namedRanges: result.namedRanges }, { history: true });
    setNamedRangeEdit(null);
    setMessage(t('Named range updated.'));
  }
  function openValidationDialog(type = 'list', forceOpen = false) {
    const range = normalizeRangeString(rangeLabel(selected.key, focusKey)) || 'A1';
    setValidationDraft({
      range, type,
      operator: type === 'number' ? 'greaterThan' : type === 'text' ? 'contains' : type === 'date' ? 'greaterThan' : type === 'checkbox' ? 'checkbox' : 'isOneOf',
      value: '', value2: '', options: '', allowBlank: true, message: '', checkedValue: '', uncheckedValue: '',
    });
    setValidationAdding(forceOpen || (activeSheet.validations || []).length === 0);
    setPanel('validation');
  }
  function addValidationRule(event) {
    event.preventDefault();
    if (!editable) return;
    const range = normalizeRangeString(validationDraft.range);
    if (!range) { setMessage(t('Enter a valid cell range such as A1:B5.')); return; }
    const type = validationDraft.type;
    if (validationVersion < 2 && !LEGACY_VALIDATION_TYPES.includes(type)) { setMessage(t('This validation type is unavailable on the current server.')); return; }
    const rule = { id: crypto.randomUUID(), range, type, allowBlank: validationDraft.allowBlank !== false };
    const customMessage = String(validationDraft.message || '').trim().slice(0, 200);
    if (customMessage) rule.message = customMessage;
    if (type === 'list') {
      const options = parseValidationOptions(validationDraft.options);
      if (!options.length) { setMessage(t('Add at least one list option.')); return; }
      rule.operator = 'isOneOf';
      rule.options = options;
    } else if (type === 'number' || type === 'date') {
      const operator = validationDraft.operator;
      if (validationVersion < 2 && !LEGACY_VALIDATION_OPERATORS.includes(operator)) { setMessage(t('This validation rule is unavailable on the current server.')); return; }
      if (type === 'number' && !LEGACY_VALIDATION_OPERATORS.includes(operator) && !['notBetween'].includes(operator)) { setMessage(t('Choose a supported condition.')); return; }
      if (type === 'date' && !['greaterThan', 'greaterThanOrEqual', 'lessThan', 'lessThanOrEqual', 'equal', 'notEqual', 'between', 'notBetween'].includes(operator)) { setMessage(t('Choose a supported condition.')); return; }
      const value = String(validationDraft.value ?? '').trim(), value2 = String(validationDraft.value2 ?? '').trim();
      const needsValue2 = operator === 'between' || operator === 'notBetween';
      if (value === '' || (needsValue2 && value2 === '')) { setMessage(t('Enter a value for this condition.')); return; }
      if (type === 'number') {
        if (!Number.isFinite(Number(value)) || (needsValue2 && !Number.isFinite(Number(value2)))) { setMessage(t('Enter numbers for this condition.')); return; }
      } else if (!parseSheetDateValue(value) || (needsValue2 && !parseSheetDateValue(value2))) {
        setMessage(t('Enter a valid date.')); return;
      }
      rule.operator = operator;
      rule.value = value;
      if (needsValue2) rule.value2 = value2;
    } else if (type === 'text') {
      const operator = validationDraft.operator || 'contains';
      if (!['contains', 'notContains', 'equal', 'notEqual', 'startsWith', 'endsWith'].includes(operator)) { setMessage(t('Choose a supported condition.')); return; }
      if (validationVersion < 2 && !LEGACY_VALIDATION_OPERATORS.includes(operator)) { setMessage(t('This validation rule is unavailable on the current server.')); return; }
      const value = String(validationDraft.value ?? '').trim();
      if (!value) { setMessage(t('Enter a value for this condition.')); return; }
      rule.operator = operator;
      rule.value = value.slice(0, 200);
    } else if (type === 'checkbox') {
      rule.operator = 'checkbox';
      const checkedValue = String(validationDraft.checkedValue ?? '').trim().slice(0, 120);
      const uncheckedValue = String(validationDraft.uncheckedValue ?? '').trim().slice(0, 120);
      if (checkedValue || uncheckedValue) {
        if (checkedValue) rule.checkedValue = checkedValue;
        if (uncheckedValue) rule.uncheckedValue = uncheckedValue;
      }
    }
    const box = parseRange(range);
    const remaining = (activeSheet.validations || []).filter(existingRule => {
      const other = parseRange(existingRule.range);
      if (!other || !box) return false;
      return box.r2 < other.r1 || box.r1 > other.r2 || box.c2 < other.c1 || box.c1 > other.c2;
    });
    updateSheet({ validations: [...remaining, rule].slice(0, 30) }, { history: true });
    setValidationDraft(draft => ({ ...draft, value: '', value2: '', options: '', message: '', checkedValue: '', uncheckedValue: '' }));
    setValidationAdding(false);
    setMessage(t('Data validation rule added.'));
  }
  function removeValidationRule(id) {
    if (!editable) return;
    const next = (activeSheet.validations || []).filter(rule => rule.id !== id);
    updateSheet({ validations: next.length ? next : undefined }, { history: true });
  }
  function applyCheckboxValidation() {
    if (!editable) return;
    const range = normalizeRangeString(rangeLabel(selected.key, focusKey));
    const box = parseRange(range);
    if (!range || !box) return;
    const existing = (activeSheet.validations || []).filter(rule => {
      const other = parseRange(rule.range);
      if (!other) return false;
      return box.r2 < other.r1 || box.r1 > other.r2 || box.c2 < other.c1 || box.c1 > other.c2;
    });
    const rule = { id: crypto.randomUUID(), range, type: 'checkbox', operator: 'checkbox', allowBlank: true };
    updateSheet({ validations: [...existing, rule].slice(0, 30) }, { history: true });
    setMessage(t('Checkboxes added.'));
  }
  function openNamedRanges() {
    setPanel(current => current === 'named' ? null : 'named');
    setNamedRangeEdit(null); setNamedAdding(false);
  }
  function openFunctionsPanel() { setPanel(current => current === 'functions' ? null : 'functions'); }
  function openValidationPanel() { openValidationDialog('list', true); }
  function toggleCommentsPanel() { setPanel(current => current === 'comments' ? null : 'comments'); }
  function openHistoryPanel() { setPanel(current => current === 'history' ? null : 'history'); }
  function openConditionalFromMenu() { openConditionalFormatting(); }
  async function goBack() {
    if (document.activeElement === titleInputRef.current) titleInputRef.current?.blur();
    if (await saveNow() && mounted.current && !blocked.current) setParams({});
  }
  function renameWorkbookTo(nextRaw) {
    const next = String(nextRaw ?? '').trim(), currentName = query.data?.item?.name || '';
    if (!next) { setTitleDraft(currentName); setMessage(t('A workbook name is required.')); return false; }
    if (!editable || query.data?.capabilities?.rename === false) return false;
    if (next === currentName && !pendingTitle.current) return true;
    pendingTitle.current = { name: next };
    return saveNow();
  }
  async function persistWorkbookTitle(next) {
    try {
      if (typeof client.renameItem === 'function') await client.renameItem(itemId, next);
      else await filesClient.rename(itemId, next);
      queryClient.setQueryData([...queryRoot, 'apps', 'item', itemId], previous => previous ? { ...previous, item: { ...previous.item, name: next } } : previous);
      const updated = { ...contentRef.current, title: next };
      contentRef.current = updated; setContent(updated);
      setTitleDraft(value => value.trim() === next ? next : value);
      setMessage(t('Workbook renamed.'));
      return true;
    } catch (cause) {
      if (cause?.code === 'revision_conflict' || cause?.status === 409) blocked.current = true;
      if (!renameOpen) setTitleEditing(true);
      setMessage(cause?.message || t('Rename failed'));
      return false;
    }
  }
  async function trashWorkbook() {
    if (busyAction || typeof client.trashItem !== 'function' || query.data?.capabilities?.trash !== true) return;
    setBusyAction('trash');
    try {
      await client.trashItem(itemId);
      queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps'] });
      setParams({});
    } catch (cause) { setMessage(cause?.message || t('Could not move this workbook to the bin.')); }
    finally { setBusyAction(''); }
  }
  async function commitTitle() {
    if (cancelTitleRef.current) { pendingTitle.current = null; cancelTitleRef.current = false; setTitleDraft(query.data?.item?.name || ''); setTitleEditing(false); return; }
    if (await renameWorkbookTo(titleDraft)) setTitleEditing(false);
  }
  function beginTitleEdit() {
    if (!editable) return;
    setTitleDraft(query.data?.item?.name || '');
    setTitleEditing(true);
    requestAnimationFrame(() => { titleInputRef.current?.focus(); titleInputRef.current?.select(); });
  }
  function openRenameDialog() {
    if (!editable) return;
    setRenameDraft(query.data?.item?.name || '');
    setRenameOpen(true);
  }
  async function submitRenameDialog(event) {
    event.preventDefault();
    if (await renameWorkbookTo(renameDraft)) setRenameOpen(false);
  }
  function cancelRenameDialog() {
    if (pendingTitle.current?.name === renameDraft.trim()) pendingTitle.current = null;
    setRenameOpen(false);
  }
  async function createNewWorkbook() {
    if (busyAction) return;
    setBusyAction('new');
    try {
      const name = `${t('Untitled')} ${t('spreadsheet')}`.slice(0, 180);
      const created = await client.appCreate('sheets', name, null);
      queryClient.setQueryData([...queryRoot, 'apps', 'item', created.item.id], created);
      setParams({ item: created.item.id });
    } catch (cause) { setMessage(cause?.message || t('Could not create item. Try again.')); }
    finally { setBusyAction(''); }
  }
  async function makeCopy() {
    if (busyAction) return;
    setBusyAction('copy');
    try {
      const name = `${query.data?.item?.name || t('Untitled')} ${t('copy')}`.slice(0, 180);
      const parentId = query.data?.item?.parentId || null;
      const created = await client.appCreate('sheets', name, copyWorkbookContent(contentRef.current), undefined, parentId);
      queryClient.setQueryData([...queryRoot, 'apps', 'item', created.item.id], created);
      setParams({ item: created.item.id });
    } catch (cause) { setMessage(cause?.message || t('Could not create item. Try again.')); }
    finally { setBusyAction(''); }
  }
  function openLinkedForm() {
    const linked = linkedFormForSheet(contentRef.current || content);
    if (!linked) { setMessage(t('This workbook is not linked to a form.')); return; }
    window.open('/dashboard/forms?item=' + encodeURIComponent(linked.id) + '&tab=responses', '_blank', 'noopener,noreferrer');
  }
  function addSheetImage(image) {
    if (!editable) return;
    const current = contentRef.current?.sheets?.find(sheet => sheet.id === activeSheet.id);
    const images = normalizeSheetImages([...(current?.images || []), image], 20);
    if (!images.length) { setMessage(t('Choose an image file.')); return; }
    updateSheet({ images }, { history: true });
    setMessage(t('Image added.'));
  }
  function pickSheetImage(file) {
    if (!file || typeof file.id !== 'string') return;
    if (!String(file.mimeType || '').startsWith('image/')) { setMessage(t('Choose an image file.')); return; }
    addSheetImage({ id: crypto.randomUUID(), itemId: file.id, name: file.name, mimeType: file.mimeType, anchor: selected.key, width: 240, height: 160 });
  }
  async function uploadSheetImage(event) {
    const file = event.target.files?.[0]; event.target.value = '';
    if (!file || !editable || imageBusy) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) { setMessage(t('Choose a PNG, JPEG or WebP image.')); return; }
    setImageBusy(true);
    try {
      const result = await filesClient.upload(file, { parentId: query.data?.item?.parentId || null });
      const uploaded = result?.item;
      if (!uploaded?.id) throw new Error(t('Could not add image.'));
      addSheetImage({ id: crypto.randomUUID(), itemId: uploaded.id, name: uploaded.name || file.name, mimeType: uploaded.mimeType || file.type, anchor: selected.key, width: 240, height: 160 });
    } catch (cause) { setMessage(cause?.message || t('Could not add image.')); }
    finally { setImageBusy(false); }
  }
  function removeSheetImage(id) {
    if (!editable) return;
    const current = contentRef.current?.sheets?.find(sheet => sheet.id === activeSheet.id);
    const images = normalizeSheetImages((current?.images || []).filter(image => image.id !== id), 20);
    updateSheet({ images: images.length ? images : undefined }, { history: true });
  }
  function downloadTsv() {
    const name = query.data?.item?.name || 'workbook';
    downloadBlob(new Blob([tsvRowsFromSheet(activeSheet, sheetValues)], { type: 'text/tab-separated-values;charset=utf-8' }), `${name} - ${activeSheet.name}.tsv`);
  }
  function openContextMenu(event, key) {
    event.preventDefault();
    const currentBox = selectionBox(selected.key, focusKey);
    const target = cellRef(key);
    if (!currentBox || !target || target.row < currentBox.r1 || target.row > currentBox.r2 || target.col < currentBox.c1 || target.col > currentBox.c2) {
      syncSelection(activeSheet, key);
    }
    const x = Math.max(8, Math.min(event.clientX, (typeof window !== 'undefined' ? window.innerWidth : 1200) - 420));
    const y = Math.max(8, Math.min(event.clientY, (typeof window !== 'undefined' ? window.innerHeight : 800) - 540));
    setFilterMenu(null);
    setContextMenu({ x, y, kind: 'cell', key });
  }
  function openHeaderMenu(event, kind, index) {
    event.preventDefault(); event.stopPropagation();
    if (kind === 'row') selectRow(index); else selectColumn(index);
    const x = Math.max(8, Math.min(event.clientX, (typeof window !== 'undefined' ? window.innerWidth : 1200) - 240));
    const y = Math.max(8, Math.min(event.clientY, (typeof window !== 'undefined' ? window.innerHeight : 800) - 420));
    setFilterMenu(null);
    setContextMenu({ x, y, kind, index });
  }
  function openTabContextMenu(event, sheet) {
    event.preventDefault(); event.stopPropagation();
    const x = Math.max(8, Math.min(event.clientX, (typeof window !== 'undefined' ? window.innerWidth : 1200) - 240));
    const y = Math.max(8, Math.min(event.clientY, (typeof window !== 'undefined' ? window.innerHeight : 800) - 580));
    setFilterMenu(null);
    setContextMenu({ x, y, kind: 'tab', sheetId: sheet.id });
  }
  function openToolFinder() {
    const rect = toolFinderButtonRef.current?.getBoundingClientRect?.();
    setToolFinder(rect ? { left: Math.max(8, rect.left), top: rect.bottom + 4 } : { left: 16, top: 96 });
  }
  function togglePaintFormat() {
    if (!editable) return;
    setPaintFormat(current => current ? null : { ...sheetStyleOf(selectedCell) });
  }
  function applyPaintFormatTo(key) {
    if (!paintFormat) return;
    const sheet = activeSheet; if (!sheet) return;
    const cells = { ...(sheet.cells || {}) };
    const base = { ...(cells[key] || {}) };
    for (const styleKey of SHEET_STYLE_KEYS) delete base[styleKey];
    const merged = cleanCell({ ...base, ...paintFormat });
    if (Object.keys(merged).length) cells[key] = merged; else delete cells[key];
    updateSheet({ cells }, { history: true });
    setPaintFormat(null);
  }
  function beginCellPointer(event, key) {
    if (event.button !== 0 || event.ctrlKey || event.metaKey) return;
    if (event.target instanceof Element && event.target.closest('input, select, textarea, .sheet-fill-handle, .sheet-filter-menu')) return;
    const anchorKey = mergedAnchorFor(activeSheet, key);
    if (paintFormat) { event.preventDefault(); applyPaintFormatTo(anchorKey); return; }
    if (event.shiftKey) { syncSelection(activeSheet, anchorKey, true); return; }
    dragSelectRef.current = { anchor: anchorKey, moved: false };
    if (selected.sheetId !== activeSheet.id || selected.key !== anchorKey || focusKey !== anchorKey) syncSelection(activeSheet, anchorKey);
    else { setEditingCell(null); endSession(); }
  }
  function extendPointerSelection(key) {
    if (!dragSelectRef.current) return;
    const resolved = mergedAnchorFor(activeSheet, key);
    if (resolved !== focusKey) { dragSelectRef.current.moved = true; setFocusKey(resolved); }
  }
  function selectAllCells() {
    const sheet = activeSheet; if (!sheet) return;
    const lastRow = Math.min(sheet.rowCount || 60, 200) - 1, lastCol = Math.min(sheet.colCount || 12, 26) - 1;
    setSelected({ sheetId: sheet.id, key: 'A1' }); setFocusKey(cellKey(lastRow, lastCol)); setEditingCell(null); endSession();
    setEditValue(rawOf(sheet.cells?.A1));
  }
  function beginFill(event) {
    if (!editable) return;
    event.preventDefault(); event.stopPropagation();
    const source = selectionBox(selected.key, focusKey);
    if (!source) return;
    const targetAt = moveEvent => {
      const element = document.elementFromPoint?.(moveEvent.clientX, moveEvent.clientY)?.closest?.('td[data-cell]');
      return cellRef(element?.getAttribute('data-cell'));
    };
    const move = moveEvent => {
      const target = targetAt(moveEvent);
      if (!target) return;
      const outR = target.row < source.r1 ? source.r1 - target.row : target.row > source.r2 ? target.row - source.r2 : 0;
      const outC = target.col < source.c1 ? source.c1 - target.col : target.col > source.c2 ? target.col - source.c2 : 0;
      if (!outR && !outC) { setFillPreview(null); return; }
      setFillPreview(outR >= outC
        ? { ...source, r1: Math.min(source.r1, target.row), r2: Math.max(source.r2, target.row) }
        : { ...source, c1: Math.min(source.c1, target.col), c2: Math.max(source.c2, target.col) });
    };
    const up = upEvent => {
      window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up);
      const target = targetAt(upEvent);
      setFillPreview(null);
      if (!target) return;
      const result = applyFill(activeSheet, selected.key, focusKey, cellKey(target.row, target.col));
      if (result.error) { if (!/Drag the fill handle/.test(result.error)) setMessage(t(result.error)); return; }
      updateSheet({ cells: result.cells }, { history: true });
      setFocusKey(cellKey(result.box.r2, result.box.c2));
    };
    window.addEventListener('mousemove', move); window.addEventListener('mouseup', up);
  }
  function submitNameBox() {
    const target = resolveNameBoxTarget(nameDraft, activeSheet, content.namedRanges);
    if (!target) {
      setNameDraft(namedRangeHere ? namedRangeHere.name : selectionLabel);
      if (nameDraft.trim()) setMessage(t('Enter a valid cell range or named range.'));
      return;
    }
    if (target.type === 'named') { jumpToRange(target.sheetId, target.range); return; }
    let sheetId = activeSheet.id;
    if (target.sheetName) {
      const match = content.sheets.find(row => String(row.name || '').toLowerCase() === target.sheetName.toLowerCase());
      if (!match) { setNameDraft(selectionLabel); setMessage(t('Enter a valid cell range or named range.')); return; }
      sheetId = match.id;
    }
    jumpToRange(sheetId, target.range);
  }
  function insertFunction(name) {
    if (!editable) return;
    const key = mergedAnchorFor(activeSheet, selected.key);
    startEditing(key, `=${name}()`);
    setEditValue(`=${name}(`);
  }
  function startSheetRename(sheet) {
    if (!editable || !sheet) return;
    setRenamingSheetId(sheet.id);
    setSheetNameDraft(sheet.name || '');
  }
  function commitSheetRename(sheet) {
    if (renamingSheetId !== sheet.id) return;
    setRenamingSheetId(null);
    renameActiveSheet(sheetNameDraft, sheet.id);
  }
  function pageKeyDown(event) {
    if (event.defaultPrevented || event.nativeEvent?.isComposing) return;
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (event.altKey && !mod && key === '/') { event.preventDefault(); openToolFinder(); return; }
    if (mod && (key === 'f' || key === 'h')) { event.preventDefault(); openFind(); return; }
    if (mod && key === 's') { event.preventDefault(); void saveNow(); return; }
    if (key === 'escape') {
      if (toolFinder) { event.preventDefault(); setToolFinder(null); return; }
      if (contextMenu) { event.preventDefault(); setContextMenu(null); return; }
      if (filterMenu) { event.preventDefault(); setFilterMenu(null); return; }
      if (paintFormat) { event.preventDefault(); setPaintFormat(null); }
    }
  }

  if (query.isPending || (!query.isError && !content)) return <div className="v-page v-apps-page v-sheet-page" lang={locale}>
    <WorkspaceSkeleton variant="editor" label={t('Loading…')} />
  </div>;
  if (!content || !activeSheet) return <div className="v-page v-apps-page v-sheet-page" lang={locale}>
    <StateMessage tone="error" headingLevel={1} title={t('Workbook unavailable')} detail={t('This item is no longer available.')}>
      <ProductAction onClick={() => setParams({})}>{t('Back to list')}</ProductAction>
      <ProductAction busy={query.isFetching} onClick={() => query.refetch()}>{t('Try again')}</ProductAction>
    </StateMessage>
  </div>;
  const rows = Math.min(activeSheet.rowCount || 60, 200);
  const cols = Math.min(activeSheet.colCount || 12, 26);
  const ref = cellRef(selected.key) || { row: 0, col: 0 };
  const box = selectionBox(selected.key, focusKey) || { r1: ref.row, r2: ref.row, c1: ref.col, c2: ref.col };
  const activeFilter = activeSheet.filter;
  const headerRows = Math.max(1, activeSheet.frozenRows || 0);
  const visibleRows = visibleRowIndicesForSheet(activeSheet, sheetValues, locale);
  const activeConditionalOperators = ruleVersion >= 2 ? CONDITIONAL_OPERATORS : CONDITIONAL_OPERATORS.filter(entry => LEGACY_CONDITIONAL_OPERATORS.includes(entry.value));
  const activeValidationTypes = validationVersion >= 2 ? DATA_VALIDATION_TYPES : DATA_VALIDATION_TYPES.filter(entry => LEGACY_VALIDATION_TYPES.includes(entry.value));
  const activeValidationOperators = validationVersion >= 2 ? DATA_VALIDATION_OPERATORS : DATA_VALIDATION_OPERATORS.filter(entry => LEGACY_VALIDATION_OPERATORS.includes(entry.value));
  const activeChartTypes = CHART_TYPES.filter(entry => chartAllowedTypes.includes(entry.value));
  const formatOptions = formatVersion >= 2 ? sheetNumberFormats : numberFormats;
  const printHtml = printPreviewOpen ? buildSheetPrintHtml({
    title: query.data?.item?.name || '', sheet: activeSheet, values: sheetValues, locale,
    options: { ...printOptions, box: selectionBox(selected.key, focusKey) || box },
  }) : '';
  const selectedDisplayRaw = sheetValues[selected.key] !== undefined ? sheetValues[selected.key] : selectedCell.v;
  const selectedDisplay = formatCellValue(selectedDisplayRaw, selectedCell, locale);
  const errorHelp = selectedCell.f ? formulaErrorHelp(selectedDisplay) : formulaErrorHelp(selectedDisplayRaw);
  const colWidths = COLS.slice(0, cols).map((_, c) => columnWidthOf(activeSheet, c, SHEET_DEFAULT_COL_WIDTH));
  const totalTableWidth = SHEET_ROW_HEADER_WIDTH + colWidths.reduce((sum, width) => sum + width, 0);
  const visibleSheets = content.sheets.filter(sheet => !sheet.hidden);
  const hiddenSheets = content.sheets.filter(sheet => sheet.hidden);
  const extendedFormulas = query.data?.capabilities?.sheetFormulaVersion === 2;
  const activeFormulaGroups = extendedFormulas ? formulaGroups : formulaGroups.map(group => ({ ...group, functions: group.functions.filter(name => CORE_SHEET_FUNCTIONS.has(name)) }));
  const activeFormulaFunctions = activeFormulaGroups.flatMap(group => group.functions);
  const fuzzyHints = editingCell ? formulaSuggestions(editValue, activeFormulaFunctions) : [];
  const merged = mergeGridMap(activeSheet);
  const activeCell = mergedAnchorFor(activeSheet, visibleRows.includes(cellRef(focusKey)?.row) ? focusKey : visibleRows.includes(ref.row) ? selected.key : 'A1');
  const handleKey = visibleRows.includes(cellRef(focusKey)?.row) ? mergedAnchorFor(activeSheet, focusKey) : selected.key;
  const freeze = frozenOffsets(activeSheet, activeSheet.frozenRows, activeSheet.frozenCols, rows, cols);
  const validationEntries = (activeSheet.validations || []).map(rule => ({ rule, box: parseRange(rule?.range) })).filter(entry => entry.box);
  const validationRuleAt = (r, c) => validationEntries.find(entry => r >= entry.box.r1 && r <= entry.box.r2 && c >= entry.box.c1 && c <= entry.box.c2)?.rule || null;
  const activeValidationIssue = validationIssueForCell(activeSheet, selected.key, rawOf(selectedCell), selectedDisplayRaw);
  const findOptions = { matchCase: findMatchCase, wholeCell: findWholeCell, regex: findRegex };
  const findMatcher = findOpen ? compileFindMatcher(findQuery, findOptions) : null;
  const findError = findOpen && findQuery && findMatcher && !findMatcher.ok ? findMatcher.error : '';
  const findMatches = findOpen && findQuery.trim() && findMatcher?.ok
    ? findWorkbookMatches(content.sheets, values, findQuery, locale, { ...findOptions, scope: findScope, sheetId: activeSheet.id })
    : [];
  const findPosition = findMatches.length ? Math.max(0, Math.min(findIndex, findMatches.length - 1)) : -1;
  const summary = summarizeSelection(activeSheet, selected.key, focusKey, sheetValues);
  const selectionInMerge = Boolean(merged.anchors[mergedAnchorFor(activeSheet, selected.key)]);
  const numberFormatValue = selectedCell.numberFormat || 'general';
  const selectedFontSize = Number(selectedCell.fontSize) || 10;
  const selectedFontFamily = selectedCell.fontFamily || '';
  const selectedAlign = selectedCell.align || 'left';
  const selectedVertical = selectedCell.verticalAlign || 'middle';
  const selectedWrap = selectedCell.textWrap || 'overflow';
  const separator = { type: 'separator' };
  const editDisabled = !editable;
  const freezeRowTarget = Math.max(1, Math.min(rows - 1, ref.row + 1));
  const freezeColTarget = Math.max(1, Math.min(cols - 1, ref.col + 1));
  const filterCol = filterMenu?.col ?? null;
  const filterValues = filterCol !== null ? filterValuesForColumn(activeSheet, sheetValues, filterCol, headerRows, locale) : [];
  const activeChart = chartEditorId ? (activeSheet.charts || []).find(chart => chart.id === chartEditorId) || null : null;
  const saveStatusLabel = saveState === 'error' ? 'Saving failed' : saveState === 'conflict' ? 'Changed elsewhere'
    : saveState === 'saving' ? 'Saving…' : saveState === 'dirty' ? 'Unsaved changes' : saveState === 'offline_queued' ? 'Saved on this device' : editable ? 'Saved' : 'Viewing';

  const linkedForm = linkedFormForSheet(content);
  const chatAvailable = typeof client.conversations === 'function' && typeof client.sendMessage === 'function';
  const quickFunctionItems = [
    ...SHEET_QUICK_FUNCTIONS.map(name => ({ id: 'fn-' + name, label: name, onSelect: () => insertFunction(name) })),
    separator,
    { label: 'More functions', icon: Sigma, onSelect: openFunctionsPanel },
  ];
  const menus = [
    {
      id: 'file', label: 'File', items: [
        { label: 'New', icon: FilePlus, onSelect: () => void createNewWorkbook(), disabled: Boolean(busyAction) },
        { label: 'Open', icon: FolderOpen, onSelect: goBack },
        ...(linkedForm ? [{ label: 'Open form', icon: Link2, onSelect: openLinkedForm }] : []),
        { label: 'Import', icon: Upload, onSelect: () => fileInput.current?.click(), disabled: editDisabled || Boolean(busyAction) },
        { label: 'Make a copy', icon: Copy, onSelect: () => void makeCopy(), disabled: Boolean(busyAction) },
        { label: 'Move', icon: FolderInput, onSelect: () => setDestination({ mode: 'move' }), disabled: editDisabled || Boolean(busyAction) },
        { label: 'Add shortcut', icon: CornerUpRight, onSelect: () => setDestination({ mode: 'shortcut' }), disabled: Boolean(busyAction) },
        separator,
        { label: 'Share', icon: Share2, onSelect: () => setShareOpen(true), disabled: query.data?.capabilities?.share !== true },
        { label: 'Share in Chat', icon: Send, onSelect: () => setChatOpen(true), disabled: !chatAvailable },
        separator,
        { label: 'Download', icon: Download, items: [
          { id: 'download-xlsx', label: 'Microsoft Excel (.xlsx)', icon: FileDown, onSelect: () => exportWorkbook('xlsx') },
          { id: 'download-ods', label: 'OpenDocument (.ods)', icon: FileDown, onSelect: () => exportWorkbook('ods') },
          { id: 'download-csv', label: 'CSV (current sheet)', icon: FileDown, onSelect: () => void exportCsv() },
          { id: 'download-tsv', label: 'TSV (current sheet)', icon: FileDown, onSelect: downloadTsv },
        ] },
        separator,
        { label: 'Rename', icon: Type, onSelect: openRenameDialog, disabled: editDisabled || !canRenameWorkbook },
        { label: 'Move to bin', icon: Trash2, onSelect: () => void trashWorkbook(), disabled: editDisabled || query.data?.capabilities?.trash !== true || typeof client.trashItem !== 'function' },
        separator,
        { label: 'Version history', icon: History, onSelect: openHistoryPanel },
        separator,
        { label: 'Print preview', icon: Printer, onSelect: openPrintPreview },
        { label: 'Print', icon: Printer, shortcut: 'Mod+P', onSelect: printWorkbook },
      ],
    },
    {
      id: 'edit', label: 'Edit', items: [
        { label: 'Undo', shortcut: 'Mod+Z', onSelect: undo, disabled: editDisabled || !undoStack.length },
        { label: 'Redo', shortcut: 'Mod+Y', onSelect: redo, disabled: editDisabled || !redoStack.length },
        separator,
        { label: 'Cut', icon: Scissors, shortcut: 'Mod+X', onSelect: () => void cutSelection(), disabled: editDisabled },
        { label: 'Copy', icon: Copy, shortcut: 'Mod+C', onSelect: () => void copySelection() },
        { label: 'Paste', icon: ClipboardPaste, shortcut: 'Mod+V', onSelect: () => void pasteSelection(), disabled: editDisabled },
        { label: 'Paste special', items: [
          { id: 'paste-values-only', label: 'Paste values only', shortcut: 'Mod+Shift+V', onSelect: () => void pasteSelection(true), disabled: editDisabled },
        ] },
        separator,
        { label: 'Delete', icon: Eraser, shortcut: 'Delete', onSelect: clearSelectionContent, disabled: editDisabled },
        { label: 'Select all', shortcut: 'Mod+A', onSelect: selectUsedRange },
        { label: 'Find and replace', icon: Search, shortcut: 'Mod+H', onSelect: openFind },
      ],
    },
    {
      id: 'view', label: 'View', items: [
        { label: 'Show', items: [
          { id: 'show-formulas', label: 'Formulas', checked: showFormulas, onSelect: () => setShowFormulas(value => !value) },
          { id: 'show-gridlines', label: 'Gridlines', checked: showGridlines, onSelect: () => setShowGridlines(value => !value) },
        ] },
        { label: 'Freeze', items: [
          { id: 'freeze-no-rows', label: 'No rows', checked: !(activeSheet.frozenRows || 0), onSelect: () => setFrozen(0, activeSheet.frozenCols || 0), disabled: editDisabled },
          { id: 'freeze-one-row', label: '1 row', checked: (activeSheet.frozenRows || 0) === 1, onSelect: () => setFrozen(1, activeSheet.frozenCols || 0), disabled: editDisabled || rows <= 1 },
          { id: 'freeze-up-row', label: 'Up to row {row}', labelReplacements: { row: freezeRowTarget }, checked: (activeSheet.frozenRows || 0) === freezeRowTarget, onSelect: () => setFrozen(freezeRowTarget, activeSheet.frozenCols || 0), disabled: editDisabled || rows <= 1 },
          separator,
          { id: 'freeze-no-cols', label: 'No columns', checked: !(activeSheet.frozenCols || 0), onSelect: () => setFrozen(activeSheet.frozenRows || 0, 0), disabled: editDisabled },
          { id: 'freeze-one-col', label: '1 column', checked: (activeSheet.frozenCols || 0) === 1, onSelect: () => setFrozen(activeSheet.frozenRows || 0, 1), disabled: editDisabled || cols <= 1 },
          { id: 'freeze-up-col', label: 'Up to column {column}', labelReplacements: { column: colName(freezeColTarget - 1) }, checked: (activeSheet.frozenCols || 0) === freezeColTarget, onSelect: () => setFrozen(activeSheet.frozenRows || 0, freezeColTarget), disabled: editDisabled || cols <= 1 },
        ] },
        { label: 'Comments', icon: MessageSquare, checked: panel === 'comments', onSelect: toggleCommentsPanel },
        ...(hiddenSheets.length ? [separator, { label: 'Hidden sheets', items: hiddenSheets.map(sheet => ({ id: 'unhide-' + sheet.id, label: 'Unhide {sheet}', labelReplacements: { sheet: sheet.name }, onSelect: () => setSheetHidden(sheet.id, false), disabled: editDisabled })) }] : []),
        { label: 'Zoom', items: SHEET_ZOOM_LEVELS.map(level => ({ id: 'view-zoom-' + level, label: `${level}%`, checked: zoom === level, onSelect: () => setZoom(level) })) },
        { label: 'Full screen', onSelect: toggleFullScreen },
      ],
    },
    {
      id: 'insert', label: 'Insert', items: [
        { label: 'Rows', icon: Rows3, items: [
          { id: 'row-above', label: 'Row above', onSelect: () => insertRowAt('above'), disabled: editDisabled || rows >= 200 },
          { id: 'row-below', label: 'Row below', onSelect: () => insertRowAt('below'), disabled: editDisabled || rows >= 200 },
        ] },
        { label: 'Columns', icon: Columns3, items: [
          { id: 'col-left', label: 'Column left', onSelect: () => insertColumnAt('left'), disabled: editDisabled || cols >= 26 },
          { id: 'col-right', label: 'Column right', onSelect: () => insertColumnAt('right'), disabled: editDisabled || cols >= 26 },
        ] },
        { label: 'Sheet', icon: Table2, onSelect: addSheet, disabled: editDisabled },
        separator,
        { label: 'Image', icon: ImageIcon, items: [
          { id: 'image-from-files', label: 'Image from Files', onSelect: () => setImagePickerOpen(true), disabled: editDisabled || imageBusy },
          { id: 'image-upload', label: 'Upload from computer', onSelect: () => imageInput.current?.click(), disabled: editDisabled || imageBusy },
        ] },
        { label: 'Chart', icon: BarChart3, onSelect: insertChartFromSelection, disabled: editDisabled },
        separator,
        { label: 'Function', icon: Sigma, items: quickFunctionItems },
        separator,
        { label: 'Link', icon: Link2, onSelect: () => openLinkEditor(), disabled: editDisabled },
        { label: 'Tick box', icon: CheckCheck, onSelect: applyCheckboxValidation, disabled: editDisabled },
        { label: 'Drop-down', onSelect: () => openValidationDialog('list', true), disabled: editDisabled },
        separator,
        { label: 'Comment', icon: MessageSquarePlus, onSelect: toggleCommentsPanel },
        { label: 'Note', icon: StickyNote, onSelect: () => openNoteEditor() },
      ],
    },
    {
      id: 'format', label: 'Format', items: [
        { label: 'Number', items: [
          ...formatOptions.map(format => ({
            id: 'num-' + format.value, label: format.label, checked: numberFormatValue === format.value, disabled: editDisabled,
            onSelect: () => {
              if (format.value === 'custom') {
                setCustomFormatDraft(selectedCell.numberPattern || '#,##0.00');
                setCustomFormatOpen(true);
              } else formatSelection({ numberFormat: format.value, decimals: undefined });
            },
          })),
          separator,
          { id: 'dec-dec', label: 'Decrease decimal places', onSelect: () => formatSelection(adjustCellDecimals(selectedCell, -1)), disabled: editDisabled },
          { id: 'dec-inc', label: 'Increase decimal places', onSelect: () => formatSelection(adjustCellDecimals(selectedCell, 1)), disabled: editDisabled },
        ] },
        separator,
        { label: 'Bold', icon: Bold, shortcut: 'Mod+B', checked: Boolean(selectedCell.bold), onSelect: () => toggleCellStyle('bold', !selectedCell.bold), disabled: editDisabled },
        { label: 'Italic', icon: Italic, shortcut: 'Mod+I', checked: Boolean(selectedCell.italic), onSelect: () => toggleCellStyle('italic', !selectedCell.italic), disabled: editDisabled },
        { label: 'Underline', icon: Underline, shortcut: 'Mod+U', checked: Boolean(selectedCell.underline), onSelect: () => toggleCellStyle('underline', !selectedCell.underline), disabled: editDisabled },
        { label: 'Strikethrough', icon: Strikethrough, checked: Boolean(selectedCell.strikethrough), onSelect: () => toggleCellStyle('strikethrough', !selectedCell.strikethrough), disabled: editDisabled },
        separator,
        { label: 'Font size', items: SHEET_FONT_SIZES.map(size => ({ id: 'size-' + size, label: String(size), checked: selectedFontSize === size, disabled: editDisabled, onSelect: () => formatSelection({ fontSize: size }) })) },
        { label: 'Font', items: SHEET_FONTS.map(([value, label]) => ({ id: 'font-' + (value || 'default'), label: value || label, checked: selectedFontFamily === value, disabled: editDisabled, onSelect: () => formatSelection({ fontFamily: value || undefined }) })) },
        separator,
        { label: 'Merge cells', icon: Merge, items: [
          { id: 'merge-all', label: 'Merge cells', onSelect: () => mergeSelectedCells('all'), disabled: editDisabled || selected.key === focusKey },
          { id: 'merge-vert', label: 'Merge vertically', onSelect: () => mergeSelectedCells('columns'), disabled: editDisabled || selected.key === focusKey },
          { id: 'merge-horiz', label: 'Merge horizontally', onSelect: () => mergeSelectedCells('rows'), disabled: editDisabled || selected.key === focusKey },
          separator,
          { id: 'merge-none', label: 'Unmerge', onSelect: unmergeSelectedCells, disabled: editDisabled || !selectionInMerge },
        ] },
        { label: 'Horizontal align', items: [['left', 'Left'], ['center', 'Center'], ['right', 'Right']].map(([value, label]) => ({ id: 'halign-' + value, label, checked: selectedAlign === value, disabled: editDisabled, onSelect: () => toggleCellStyle('align', value) })) },
        { label: 'Vertical align', items: [['top', 'Top'], ['middle', 'Middle'], ['bottom', 'Bottom']].map(([value, label]) => ({ id: 'valign-' + value, label, checked: selectedVertical === value, disabled: editDisabled, onSelect: () => toggleCellStyle('verticalAlign', value) })) },
        { label: 'Text wrapping', items: [['overflow', 'Overflow'], ['wrap', 'Wrap'], ['clip', 'Clip']].map(([value, label]) => ({ id: 'wrap-' + value, label, checked: selectedWrap === value, disabled: editDisabled, onSelect: () => toggleCellStyle('textWrap', value) })) },
        { label: 'Text rotation', items: SHEET_TEXT_ROTATIONS.map(entry => ({
          id: 'rotation-' + String(entry.value), label: entry.label, checked: (selectedCell.textRotation ?? 0) === entry.value, disabled: editDisabled,
          onSelect: () => formatSelection({ textRotation: entry.value || undefined }),
        })) },
        { label: 'Borders', items: SHEET_BORDER_PRESETS.map(preset => ({ id: 'border-' + preset.value, label: preset.label, disabled: editDisabled, onSelect: () => applyBorders(preset.value) })) },
        separator,
        { label: 'Conditional formatting', icon: Palette, onSelect: openConditionalFromMenu },
        { label: 'Clear formatting', icon: Eraser, onSelect: clearFormatting, disabled: editDisabled },
      ],
    },
    {
      id: 'data', label: 'Data', items: [
        { label: 'Sort range', onSelect: openSortRangeDialog, disabled: editDisabled },
        { label: 'Sort sheet', items: [
          { id: 'sort-az', label: 'Sort sheet by column {column}, A to Z', labelReplacements: { column: colName(ref.col) }, onSelect: () => sortActiveColumn('asc'), disabled: editDisabled },
          { id: 'sort-za', label: 'Sort sheet by column {column}, Z to A', labelReplacements: { column: colName(ref.col) }, onSelect: () => sortActiveColumn('desc'), disabled: editDisabled },
        ] },
        { label: 'Create a filter', icon: Filter, onSelect: () => toggleFilterMenu(activeFilter ? activeFilter.col : ref.col), disabled: editDisabled },
        { label: 'Clear filter', onSelect: clearFilter, disabled: editDisabled || !activeFilter },
        separator,
        { label: 'Named ranges', onSelect: openNamedRanges },
        { label: 'Data validation', onSelect: openValidationPanel },
      ],
    },
    {
      id: 'help', label: 'Help', items: [
        { label: 'Search the menus', icon: Search, shortcut: 'Alt+/', onSelect: openToolFinder },
        { label: 'Function list', icon: Sigma, onSelect: openFunctionsPanel },
        { label: 'Keyboard shortcuts', icon: Keyboard, shortcut: 'Mod+/', onSelect: () => setShortcutsOpen(true) },
      ],
    },
  ];
  const menuEntries = flattenMenuEntries(menus, t);

  const sheetMenuItems = sheet => [
    { label: 'Rename', icon: Pencil, onSelect: () => startSheetRename(sheet), disabled: editDisabled },
    { label: 'Duplicate', icon: Copy, onSelect: () => duplicateSheet(sheet.id), disabled: editDisabled },
    { label: 'Delete', icon: Trash2, onSelect: () => removeSheet(sheet.id), disabled: editDisabled || content.sheets.length <= 1 },
    separator,
    { label: 'Move left', icon: ChevronLeft, onSelect: () => moveSheet(-1, sheet.id), disabled: editDisabled || content.sheets.findIndex(row => row.id === sheet.id) === 0 },
    { label: 'Move right', icon: ChevronRight, onSelect: () => moveSheet(1, sheet.id), disabled: editDisabled || content.sheets.findIndex(row => row.id === sheet.id) === content.sheets.length - 1 },
    separator,
    ...sheetPalette.map(color => ({
      id: 'sheet-color-' + (color.value || 'none'), label: color.label, swatch: color.value || 'transparent', disabled: editDisabled,
      onSelect: () => setSheetColor(sheet.id, color.value || undefined),
    })),
    separator,
    { label: sheet.hidden ? 'Unhide sheet' : 'Hide sheet', onSelect: () => setSheetHidden(sheet.id, !sheet.hidden), disabled: editDisabled },
  ];
  const cellMenuItems = [
    { label: 'Cut', icon: Scissors, shortcut: 'Mod+X', onSelect: () => void cutSelection(), disabled: editDisabled },
    { label: 'Copy', icon: Copy, shortcut: 'Mod+C', onSelect: () => void copySelection() },
    { label: 'Paste', icon: ClipboardPaste, shortcut: 'Mod+V', onSelect: () => void pasteSelection(), disabled: editDisabled },
    { label: 'Paste values only', shortcut: 'Mod+Shift+V', onSelect: () => void pasteSelection(true), disabled: editDisabled },
    separator,
    { label: 'Insert link', icon: Link2, onSelect: () => openLinkEditor(), disabled: editDisabled },
    { label: 'Insert note', icon: StickyNote, onSelect: () => openNoteEditor() },
    { label: 'Insert comment', icon: MessageSquarePlus, onSelect: toggleCommentsPanel },
    { label: 'Text rotation', items: SHEET_TEXT_ROTATIONS.map(entry => ({
      id: 'ctx-rotation-' + String(entry.value), label: entry.label, checked: (selectedCell.textRotation ?? 0) === entry.value, disabled: editDisabled,
      onSelect: () => formatSelection({ textRotation: entry.value || undefined }),
    })) },
    separator,
    { label: 'Insert row above', icon: Rows3, onSelect: () => insertRowAt('above'), disabled: editDisabled || rows >= 200 },
    { label: 'Insert row below', icon: Rows3, onSelect: () => insertRowAt('below'), disabled: editDisabled || rows >= 200 },
    { label: 'Insert column left', icon: Columns3, onSelect: () => insertColumnAt('left'), disabled: editDisabled || cols >= 26 },
    { label: 'Insert column right', icon: Columns3, onSelect: () => insertColumnAt('right'), disabled: editDisabled || cols >= 26 },
    { label: 'Delete row', icon: Trash2, onSelect: () => deleteRowAt(), disabled: editDisabled },
    { label: 'Delete column', icon: Trash2, onSelect: () => deleteColumnAt(), disabled: editDisabled },
    separator,
    { label: 'Clear contents', icon: Eraser, onSelect: clearSelectionContent, disabled: editDisabled },
    { label: 'View more cell actions', items: [
      { id: 'more-tickbox', label: 'Tick box', onSelect: applyCheckboxValidation, disabled: editDisabled },
      { id: 'more-dropdown', label: 'Drop-down', onSelect: () => openValidationDialog('list', true), disabled: editDisabled },
      { id: 'more-validation', label: 'Data validation', onSelect: openValidationPanel },
      { id: 'more-conditional', label: 'Conditional formatting', onSelect: openConditionalFromMenu },
      { id: 'more-named', label: 'Define named range', onSelect: () => { setPanel('named'); setNamedDraft({ name: '', range: normalizeRangeString(rangeLabel(selected.key, focusKey)) || 'A1' }); setNamedAdding(true); setNamedRangeEdit(null); } },
    ] },
  ];
  const rowMenuItems = row => [
    { label: 'Cut', icon: Scissors, shortcut: 'Mod+X', onSelect: () => void cutSelection(), disabled: editDisabled },
    { label: 'Copy', icon: Copy, shortcut: 'Mod+C', onSelect: () => void copySelection() },
    { label: 'Paste', icon: ClipboardPaste, shortcut: 'Mod+V', onSelect: () => void pasteSelection(), disabled: editDisabled },
    separator,
    { label: 'Insert row above', icon: Rows3, onSelect: () => insertRowAt('above', row), disabled: editDisabled || rows >= 200 },
    { label: 'Insert row below', icon: Rows3, onSelect: () => insertRowAt('below', row), disabled: editDisabled || rows >= 200 },
    { label: 'Delete row', icon: Trash2, onSelect: () => deleteRowAt(row), disabled: editDisabled || rows <= 1 },
    { label: 'Clear row', icon: Eraser, onSelect: () => clearRowContent(row), disabled: editDisabled },
    separator,
    { label: 'Conditional formatting', icon: Palette, onSelect: openConditionalFromMenu },
  ];
  const colMenuItems = col => [
    { label: 'Cut', icon: Scissors, shortcut: 'Mod+X', onSelect: () => void cutSelection(), disabled: editDisabled },
    { label: 'Copy', icon: Copy, shortcut: 'Mod+C', onSelect: () => void copySelection() },
    { label: 'Paste', icon: ClipboardPaste, shortcut: 'Mod+V', onSelect: () => void pasteSelection(), disabled: editDisabled },
    separator,
    { label: 'Insert column left', icon: Columns3, onSelect: () => insertColumnAt('left', col), disabled: editDisabled || cols >= 26 },
    { label: 'Insert column right', icon: Columns3, onSelect: () => insertColumnAt('right', col), disabled: editDisabled || cols >= 26 },
    { label: 'Delete column', icon: Trash2, onSelect: () => deleteColumnAt(col), disabled: editDisabled || cols <= 1 },
    { label: 'Clear column', icon: Eraser, onSelect: () => clearColumnContent(col), disabled: editDisabled },
    separator,
    { label: 'Conditional formatting', icon: Palette, onSelect: openConditionalFromMenu },
  ];
  const activeContextItems = contextMenu
    ? (contextMenu.kind === 'row' ? rowMenuItems(contextMenu.index) : contextMenu.kind === 'col' ? colMenuItems(contextMenu.index)
      : contextMenu.kind === 'tab' ? sheetMenuItems(content.sheets.find(sheet => sheet.id === contextMenu.sheetId) || activeSheet) : cellMenuItems)
    : [];
  const contextMenuLabel = contextMenu?.kind === 'tab' ? 'Sheet options' : contextMenu?.kind === 'row' ? 'Row actions' : contextMenu?.kind === 'col' ? 'Column actions' : 'Cell actions';

  const shortcutGroups = [
    ['Common actions', [
      ['Undo', 'Mod+Z'], ['Redo', 'Mod+Y'], ['Copy', 'Mod+C'], ['Cut', 'Mod+X'], ['Paste', 'Mod+V'], ['Paste values only', 'Mod+Shift+V'],
      ['Find', 'Mod+F'], ['Find and replace', 'Mod+H'], ['Print', 'Mod+P'], ['Tool finder (formerly Search the menus)', 'Alt+/'],
      ['Show common keyboard shortcuts', 'Mod+/'], ['Insert new sheet', 'Shift+F11'], ['Rename sheet', 'Alt+1'],
    ]],
    ['Format cells', [
      ['Bold', 'Mod+B'], ['Italic', 'Mod+I'], ['Underline', 'Mod+U'], ['Strikethrough', 'Alt+Shift+5'],
      ['Center align', 'Mod+Shift+E'], ['Left align', 'Mod+Shift+L'], ['Right align', 'Mod+Shift+R'],
      ['Format as currency', 'Mod+Shift+4'], ['Format as percentage', 'Mod+Shift+5'], ['Clear formatting', 'Mod+\\'],
    ]],
    ['Navigate spreadsheet', [
      ['Move to beginning of sheet', 'Mod+Home'], ['Move to next sheet', 'Alt+ArrowDown'], ['Move to previous sheet', 'Alt+ArrowUp'],
      ['Display list of sheets', 'Alt+Shift+K'], ['Scroll to active cell', 'Mod+Backspace'],
    ]],
    ['Add or change rows and columns', [
      ['Insert rows above', 'Mod+Alt+='], ['Insert rows below', 'Alt+I'], ['Insert columns to the left', 'Alt+C'],
      ['Insert columns to the right', 'Alt+O'], ['Delete rows', 'Mod+Alt+-'], ['Delete columns', 'Alt+E'],
    ]],
    ['Use formulas', [
      ['Show all formulas', 'Mod+~'], ['Show/hide formula help', 'Shift+F1'], ['Absolute/relative references', 'F4'], ['Toggle formula range selection', 'F2'],
    ]],
    ['Edit notes and comments', [
      ['Insert/edit note', 'Shift+F2'], ['Insert/edit comment', 'Mod+Alt+M'], ['Insert link', 'Mod+K'],
    ]],
    ['Open a menu', [
      ['File menu', 'Alt+F'], ['Edit menu', 'Alt+E'], ['View menu', 'Alt+V'], ['Insert menu', 'Alt+I'],
      ['Format menu', 'Alt+O'], ['Data menu', 'Alt+D'], ['Help menu', 'Alt+H'],
    ]],
    ['Grid', [
      ['Edit cell', 'F2'], ['Clear contents', 'Delete'], ['Select all', 'Mod+A'], ['Select row', 'Shift+Space'], ['Select column', 'Mod+Space'], ['Save', 'Mod+S'],
    ]],
  ];
  const shortcutFilter = shortcutsQuery.trim().toLowerCase();
  const filteredShortcutGroups = shortcutGroups
    .map(([group, items]) => [group, items.filter(([label, shortcut]) => !shortcutFilter || `${t(group)} ${t(label)} ${shortcutLabel(shortcut)}`.toLowerCase().includes(shortcutFilter))])
    .filter(([, items]) => items.length > 0);

  function worksheetKeyDown(event) {
    const visible = content.sheets.filter(sheet => !sheet.hidden);
    const last = visible.length - 1;
    const index = visible.findIndex(sheet => sheet.id === activeSheet.id);
    const targetIndex = {
      Home: 0, End: last,
      ArrowRight: index === last ? 0 : index + 1,
      ArrowLeft: index ? index - 1 : last,
    }[event.key];
    if (targetIndex === undefined) return;
    event.preventDefault();
    switchActiveSheet(visible[targetIndex]);
    event.currentTarget.querySelectorAll('[role="tab"]')[targetIndex]?.focus();
  }

  return <div className="v-page v-apps-page v-apps-editor-page v-sheet-page" lang={locale} data-editing={editingCell ? 'cell' : 'grid'} data-paint-format={paintFormat ? 'true' : undefined} data-gridlines={showGridlines ? undefined : 'off'} onKeyDown={pageKeyDown}>
    <EditorHeader capabilities={query.data.capabilities} item={query.data.item} t={t} onBack={goBack} onShare={() => setShareOpen(true)} saveState={saveState}
      statusAction={<span className="sheet-save-state" data-state={saveState} role="status" title={t(saveStatusLabel)} aria-label={t(saveStatusLabel)}>
        <SheetSaveIcon state={saveState} /><span className="sr-only">{t(saveStatusLabel)}</span>
      </span>}
      titleEditor={canRenameWorkbook && titleEditing ? <>
        <h1 className="sr-only">{titleDraft || query.data.item?.name || t('Loading…')}</h1>
        <input ref={titleInputRef} className="sheet-title-input" value={titleDraft}
          onChange={event => setTitleDraft(event.target.value)} onBlur={() => void commitTitle()}
          onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); } if (event.key === 'Escape') { cancelTitleRef.current = true; event.preventDefault(); event.currentTarget.blur(); } }}
          aria-label={t('Workbook name')} maxLength={180} />
      </> : <>
        <h1 className="sr-only">{query.data.item?.name || t('Loading…')}</h1>
        {canRenameWorkbook
          ? <button type="button" className="sheet-title-button" onClick={beginTitleEdit} title={t('Rename')}>{query.data.item?.name || t('Loading…')}</button>
          : <span className="sheet-title-text">{query.data.item?.name || t('Loading…')}</span>}
      </>}>
      {linkedForm && <button type="button" className="sheet-linked-form" onClick={openLinkedForm}
        title={linkedForm.title ? t('Open form: {title}', { title: linkedForm.title }) : t('Open form')}
        aria-label={t('Open linked form')}>
        <Link2 size={15} aria-hidden="true" /><span className="sheet-linked-form-label">{t('Linked to form')}</span>
      </button>}
      <button type="button" className="sheet-head-icon" onClick={openHistoryPanel} aria-label={t('Version history')} title={t('Version history')} aria-pressed={panel === 'history'}><History size={20} aria-hidden="true" /></button>
      <button type="button" className="sheet-head-icon" onClick={toggleCommentsPanel} aria-label={t('Comments')} title={t('Comments')} aria-pressed={panel === 'comments'}><MessageSquare size={20} aria-hidden="true" /></button>
    </EditorHeader>
    {message && <div className="apps-notice sheet-notice" data-tone={saveState === 'error' ? 'error' : 'info'} role="status"><span>{message}</span><button type="button" onClick={() => setMessage('')} aria-label={t('Close')}><X size={15} aria-hidden="true" /></button></div>}
    <SheetMenuBar menus={menus} t={t} />
    <EditorToolbar className="sheet-toolbar sheet-google-toolbar" label={t('Spreadsheet tools')}>
      <button ref={toolFinderButtonRef} type="button" className="sheet-tool-finder-trigger" onClick={openToolFinder} aria-label={t('Menus')} title={t('Tool finder (formerly Search the menus)')}>
        <Search size={15} aria-hidden="true" /><span>{t('Menus')}</span>
      </button>
      <EditorHistory t={t} onUndo={editable && undoStack.length ? undo : undefined} onRedo={editable && redoStack.length ? redo : undefined} />
      {!toolbarCollapsed && <>
        <button type="button" className="apps-tool sheet-tool" onClick={printWorkbook} aria-label={t('Print')} title={t('Print')}><Printer size={17} aria-hidden="true" /></button>
        <button type="button" className="apps-tool sheet-tool" disabled={!editable} aria-pressed={Boolean(paintFormat)} onClick={togglePaintFormat} aria-label={t('Paint format')} title={t('Paint format')}><Paintbrush size={17} aria-hidden="true" /></button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild><button type="button" className="apps-tool sheet-tool sheet-zoom-trigger" aria-label={t('Zoom')} title={t('Zoom')}><span>{zoom}%</span><ChevronDown size={11} aria-hidden="true" /></button></DropdownMenuTrigger>
          <DropdownMenuContent align="start" sideOffset={6} className="files-action-menu">
            {SHEET_ZOOM_LEVELS.map(level => <DropdownMenuItem key={level} onSelect={() => setZoom(level)}>
              {zoom === level && <Check size={15} aria-hidden="true" />}{level}%
            </DropdownMenuItem>)}
          </DropdownMenuContent>
        </DropdownMenu>
        <span className="sheet-tool-divider" aria-hidden="true" />
        <EditorToolGroup label={t('Number format')}>
          <button type="button" className="apps-tool sheet-tool" disabled={!editable} aria-pressed={numberFormatValue === 'currency'} onClick={() => formatSelection({ numberFormat: 'currency' })} aria-label={t('Format as currency')} title={t('Format as currency')}><DollarSign size={17} aria-hidden="true" /></button>
          <button type="button" className="apps-tool sheet-tool" disabled={!editable} aria-pressed={numberFormatValue === 'percent'} onClick={() => formatSelection({ numberFormat: 'percent' })} aria-label={t('Format as per cent')} title={t('Format as per cent')}><Percent size={17} aria-hidden="true" /></button>
          <button type="button" className="apps-tool sheet-tool" disabled={!editable} onClick={() => formatSelection(adjustCellDecimals(selectedCell, -1))} aria-label={t('Decrease decimal places')} title={t('Decrease decimal places')}><span className="sheet-decimal-glyph" aria-hidden="true">.0<Minus size={9} /></span></button>
          <button type="button" className="apps-tool sheet-tool" disabled={!editable} onClick={() => formatSelection(adjustCellDecimals(selectedCell, 1))} aria-label={t('Increase decimal places')} title={t('Increase decimal places')}><span className="sheet-decimal-glyph" aria-hidden="true">.00<Plus size={9} /></span></button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><button type="button" className="apps-tool sheet-tool sheet-more-formats-trigger" disabled={!editable} aria-label={t('More formats')} title={t('More formats')}><span className="sheet-123-glyph" aria-hidden="true">123</span><ChevronDown size={11} aria-hidden="true" /></button></DropdownMenuTrigger>
            <DropdownMenuContent align="start" sideOffset={6} className="files-action-menu">
              {formatOptions.map(format => <DropdownMenuItem key={format.value} onSelect={() => {
                if (format.value === 'custom') {
                  setCustomFormatDraft(selectedCell.numberPattern || '#,##0.00');
                  setCustomFormatOpen(true);
                } else formatSelection({ numberFormat: format.value, decimals: undefined });
              }}>
                {numberFormatValue === format.value && <Check size={15} aria-hidden="true" />}{t(format.label)}
              </DropdownMenuItem>)}
            </DropdownMenuContent>
          </DropdownMenu>
        </EditorToolGroup>
        <span className="sheet-tool-divider" aria-hidden="true" />
        <EditorToolGroup label={t('Font')}>
          <select className="sheet-tool-select sheet-font-select" aria-label={t('Font')} title={t('Font')} disabled={!editable} value={selectedFontFamily} onChange={event => formatSelection({ fontFamily: event.target.value || undefined })}>
            {SHEET_FONTS.map(([value, label]) => <option key={label} value={value}>{value || t(label)}</option>)}
          </select>
          <span className="sheet-font-size-stepper">
            <button type="button" className="apps-tool sheet-tool sheet-tool-compact" disabled={!editable || selectedFontSize <= 8} onClick={() => adjustFontSize(-1)} aria-label={t('Decrease font size')} title={t('Decrease font size')}><Minus size={14} aria-hidden="true" /></button>
            <select className="sheet-tool-select sheet-font-size-select" aria-label={t('Font size')} title={t('Font size')} disabled={!editable} value={SHEET_FONT_SIZES.includes(selectedFontSize) ? selectedFontSize : 10} onChange={event => formatSelection({ fontSize: Number(event.target.value) })}>
              {SHEET_FONT_SIZES.map(size => <option key={size} value={size}>{size}</option>)}
            </select>
            <button type="button" className="apps-tool sheet-tool sheet-tool-compact" disabled={!editable || selectedFontSize >= 72} onClick={() => adjustFontSize(1)} aria-label={t('Increase font size')} title={t('Increase font size')}><Plus size={14} aria-hidden="true" /></button>
          </span>
          <button type="button" className="apps-tool sheet-tool" disabled={!editable} aria-pressed={Boolean(selectedCell.bold)} onClick={() => toggleCellStyle('bold', !selectedCell.bold)} aria-label={t('Bold')} title={t('Bold')}><Bold size={17} aria-hidden="true" /></button>
          <button type="button" className="apps-tool sheet-tool" disabled={!editable} aria-pressed={Boolean(selectedCell.italic)} onClick={() => toggleCellStyle('italic', !selectedCell.italic)} aria-label={t('Italic')} title={t('Italic')}><Italic size={17} aria-hidden="true" /></button>
          <button type="button" className="apps-tool sheet-tool" disabled={!editable} aria-pressed={Boolean(selectedCell.strikethrough)} onClick={() => toggleCellStyle('strikethrough', !selectedCell.strikethrough)} aria-label={t('Strikethrough')} title={t('Strikethrough')}><Strikethrough size={17} aria-hidden="true" /></button>
          <SheetColorMenu label={t('Text colour')} value={selectedCell.color || ''} icon={Type} disabled={!editable} onPick={color => formatSelection({ color })} onReset={() => formatSelection({ color: undefined })} t={t} />
          <SheetColorMenu label={t('Fill colour')} value={selectedCell.fill || ''} icon={PaintBucket} disabled={!editable} onPick={color => formatSelection({ fill: color })} onReset={() => formatSelection({ fill: undefined })} t={t} />
        </EditorToolGroup>
        <span className="sheet-tool-divider" aria-hidden="true" />
        <EditorToolGroup label={t('Merge and align')}>
          <span className="sheet-split-tool">
            <button type="button" className="apps-tool sheet-tool" disabled={!editable || (!selectionInMerge && selected.key === focusKey)} aria-pressed={selectionInMerge}
              onClick={() => selectionInMerge ? unmergeSelectedCells() : mergeSelectedCells('all')} aria-label={t(selectionInMerge ? 'Unmerge' : 'Merge cells')} title={t(selectionInMerge ? 'Unmerge' : 'Merge cells')}>
              {selectionInMerge ? <Split size={17} aria-hidden="true" /> : <Merge size={17} aria-hidden="true" />}
            </button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><button type="button" className="apps-tool sheet-tool sheet-split-caret" aria-label={t('Merge type')} title={t('Merge type')}><ChevronDown size={11} aria-hidden="true" /></button></DropdownMenuTrigger>
              <DropdownMenuContent align="start" sideOffset={6} className="files-action-menu">
                <DropdownMenuItem disabled={!editable || selected.key === focusKey} onSelect={() => mergeSelectedCells('all')}>{t('Merge cells')}</DropdownMenuItem>
                <DropdownMenuItem disabled={!editable || selected.key === focusKey} onSelect={() => mergeSelectedCells('columns')}>{t('Merge vertically')}</DropdownMenuItem>
                <DropdownMenuItem disabled={!editable || selected.key === focusKey} onSelect={() => mergeSelectedCells('rows')}>{t('Merge horizontally')}</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem disabled={!editable || !selectionInMerge} onSelect={unmergeSelectedCells}>{t('Unmerge')}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </span>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><button type="button" className="apps-tool sheet-tool" disabled={!editable} aria-label={t('Horizontal align')} title={t('Horizontal align')}>
              {selectedAlign === 'center' ? <AlignCenter size={17} aria-hidden="true" /> : selectedAlign === 'right' ? <AlignRight size={17} aria-hidden="true" /> : <AlignLeft size={17} aria-hidden="true" />}<ChevronDown size={11} aria-hidden="true" />
            </button></DropdownMenuTrigger>
            <DropdownMenuContent align="start" sideOffset={6} className="files-action-menu">
              {[['left', 'Left'], ['center', 'Center'], ['right', 'Right']].map(([value, label]) => <DropdownMenuItem key={value} onSelect={() => toggleCellStyle('align', value)}>
                {selectedAlign === value && <Check size={15} aria-hidden="true" />}{t(label)}
              </DropdownMenuItem>)}
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><button type="button" className="apps-tool sheet-tool" disabled={!editable} aria-label={t('Vertical align')} title={t('Vertical align')}>
              {selectedVertical === 'top' ? <AlignStartVertical size={17} aria-hidden="true" /> : selectedVertical === 'bottom' ? <AlignEndVertical size={17} aria-hidden="true" /> : <AlignCenterVertical size={17} aria-hidden="true" />}
              <ChevronDown size={11} aria-hidden="true" />
            </button></DropdownMenuTrigger>
            <DropdownMenuContent align="start" sideOffset={6} className="files-action-menu">
              {[['top', 'Top'], ['middle', 'Middle'], ['bottom', 'Bottom']].map(([value, label]) => <DropdownMenuItem key={value} onSelect={() => toggleCellStyle('verticalAlign', value)}>
                {selectedVertical === value && <Check size={15} aria-hidden="true" />}{t(label)}
              </DropdownMenuItem>)}
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><button type="button" className="apps-tool sheet-tool" disabled={!editable} aria-label={t('Text wrapping')} title={t('Text wrapping')} aria-pressed={selectedWrap === 'wrap'}>
              <WrapText size={17} aria-hidden="true" /><ChevronDown size={11} aria-hidden="true" />
            </button></DropdownMenuTrigger>
            <DropdownMenuContent align="start" sideOffset={6} className="files-action-menu">
              {[['overflow', 'Overflow'], ['wrap', 'Wrap'], ['clip', 'Clip']].map(([value, label]) => <DropdownMenuItem key={value} onSelect={() => toggleCellStyle('textWrap', value)}>
                {selectedWrap === value && <Check size={15} aria-hidden="true" />}{t(label)}
              </DropdownMenuItem>)}
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><button type="button" className="apps-tool sheet-tool" disabled={!editable} aria-label={t('Borders')} title={t('Borders')}>
              <Grid2x2 size={17} aria-hidden="true" /><ChevronDown size={11} aria-hidden="true" />
            </button></DropdownMenuTrigger>
            <DropdownMenuContent align="start" sideOffset={6} className="files-action-menu sheet-border-menu">
              <DropdownMenuLabel className="files-action-menu-label">{t('Borders')}</DropdownMenuLabel>
              {SHEET_BORDER_PRESETS.map(preset => <DropdownMenuItem key={preset.value} onSelect={() => applyBorders(preset.value)}>
                {t(preset.label)}
              </DropdownMenuItem>)}
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="files-action-menu-label">{t('Border style')}</DropdownMenuLabel>
              {SHEET_BORDER_STYLES.map(entry => <DropdownMenuItem key={entry.value} onSelect={event => { event.preventDefault(); setBorderStyle(current => ({ ...current, style: entry.value })); }}>
                {borderStyle.style === entry.value && <Check size={15} aria-hidden="true" />}{t(entry.label)}
              </DropdownMenuItem>)}
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="files-action-menu-label">{t('Border width')}</DropdownMenuLabel>
              {SHEET_BORDER_WIDTHS.map(entry => <DropdownMenuItem key={entry.value} onSelect={event => { event.preventDefault(); setBorderStyle(current => ({ ...current, width: entry.value })); }}>
                {borderStyle.width === entry.value && <Check size={15} aria-hidden="true" />}{t(entry.label)}
              </DropdownMenuItem>)}
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="files-action-menu-label">{t('Border colour')}</DropdownMenuLabel>
              <div className="sheet-border-colors" role="group" aria-label={t('Border colour')}>
                {SHEET_COLOR_ROWS[0].concat(SHEET_COLOR_ROWS[1].slice(0, 3)).map(color => <button key={color} type="button" className="sheet-color-swatch" style={{ background: color }}
                  aria-label={color} title={color} data-active={borderStyle.color === color || undefined}
                  onMouseDown={event => event.preventDefault()}
                  onClick={() => setBorderStyle(current => ({ ...current, color }))} />)}
                <input type="color" className="doc-color-field sheet-border-color-input" value={borderStyle.color} aria-label={t('Custom border colour')}
                  onChange={event => setBorderStyle(current => ({ ...current, color: event.target.value }))} />
              </div>
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><button type="button" className="apps-tool sheet-tool" disabled={!editable} aria-label={t('Text rotation')} title={t('Text rotation')}>
              <RotateCw size={17} aria-hidden="true" /><ChevronDown size={11} aria-hidden="true" />
            </button></DropdownMenuTrigger>
            <DropdownMenuContent align="start" sideOffset={6} className="files-action-menu">
              {SHEET_TEXT_ROTATIONS.map(entry => <DropdownMenuItem key={String(entry.value)} onSelect={() => formatSelection({ textRotation: entry.value || undefined })}>
                {(selectedCell.textRotation ?? 0) === entry.value && <Check size={15} aria-hidden="true" />}{t(entry.label)}
              </DropdownMenuItem>)}
            </DropdownMenuContent>
          </DropdownMenu>
        </EditorToolGroup>
        <span className="sheet-tool-divider" aria-hidden="true" />
        <EditorToolGroup label={t('Insert')}>
          <button type="button" className="apps-tool sheet-tool" disabled={!editable} onClick={() => openLinkEditor()} aria-label={t('Insert link')} title={t('Insert link')}><Link2 size={17} aria-hidden="true" /></button>
          <button type="button" className="apps-tool sheet-tool" onClick={toggleCommentsPanel} aria-pressed={panel === 'comments'} aria-label={t('Insert comment')} title={t('Insert comment')}><MessageSquarePlus size={17} aria-hidden="true" /></button>
          <button type="button" className="apps-tool sheet-tool" disabled={!editable} onClick={insertChartFromSelection} aria-label={t('Insert chart')} title={t('Insert chart')}><BarChart3 size={17} aria-hidden="true" /></button>
          <button type="button" className="apps-tool sheet-tool" disabled={!editable} onClick={() => toggleFilterMenu(activeFilter ? activeFilter.col : ref.col)} aria-pressed={Boolean(activeFilter)} aria-label={t('Create a filter')} title={t('Create a filter')}><Filter size={17} aria-hidden="true" /></button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><button type="button" className="apps-tool sheet-tool sheet-functions-trigger" aria-label={t('Functions')} title={t('Functions')}><Sigma size={17} aria-hidden="true" /><ChevronDown size={11} aria-hidden="true" /></button></DropdownMenuTrigger>
            <DropdownMenuContent align="start" sideOffset={6} className="files-action-menu">
              {SHEET_QUICK_FUNCTIONS.map(name => <DropdownMenuItem key={name} onSelect={() => insertFunction(name)}>{name}</DropdownMenuItem>)}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={openFunctionsPanel}><Sigma size={15} aria-hidden="true" />{t('More functions')}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </EditorToolGroup>
      </>}
      <span className="sheet-toolbar-spacer" />
      <button type="button" className="apps-tool sheet-tool sheet-toolbar-collapse" onClick={() => setToolbarCollapsed(collapsed => !collapsed)} aria-label={t(toolbarCollapsed ? 'Expand the menus' : 'Collapse the menus')} title={t(toolbarCollapsed ? 'Expand the menus' : 'Collapse the menus')} aria-expanded={!toolbarCollapsed}>
        {toolbarCollapsed ? <ChevronDown size={17} aria-hidden="true" /> : <ChevronUp size={17} aria-hidden="true" />}
      </button>
    </EditorToolbar>
    <input ref={fileInput} type="file" className="sr-only" accept=".xlsx,.ods,.csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.oasis.opendocument.spreadsheet" aria-hidden="true" tabIndex={-1} onChange={importLocalFile} />
    <input ref={imageInput} type="file" className="sr-only" accept="image/png,image/jpeg,image/webp" aria-hidden="true" tabIndex={-1} onChange={uploadSheetImage} />
    {toolFinder && <SheetToolFinder anchor={toolFinder} entries={menuEntries} t={t} onClose={() => setToolFinder(null)} />}
    {findOpen && <div className="sheet-find-bar" role="search" aria-label={t('Find and replace')}>
      <Search size={16} aria-hidden="true" />
      <input ref={findInputRef} className="v-field" value={findQuery} onChange={event => { setFindQuery(event.target.value); setFindIndex(0); }}
        aria-invalid={findError ? true : undefined} aria-describedby={findError ? 'sheet-find-error' : undefined}
        onKeyDown={event => {
          if (event.key === 'Enter') { event.preventDefault(); if (findMatches.length) { const next = (findPosition + (event.shiftKey ? -1 : 1) + findMatches.length) % findMatches.length; setFindIndex(next); jumpToMatch(findMatches[next]); } }
          else if (event.key === 'Escape') { event.preventDefault(); setFindOpen(false); }
        }}
        placeholder={t('Find')} aria-label={t('Find')} />
      <span className="sheet-find-count" role="status" aria-live="polite">{findError ? '' : findQuery.trim() ? (findMatches.length ? t('{index} of {count}', { index: findPosition + 1, count: findMatches.length }) : t('No matches')) : ''}</span>
      <button type="button" className="apps-icon-btn sheet-find-nav" disabled={!findMatches.length} onClick={() => { const next = (findPosition - 1 + findMatches.length) % findMatches.length; setFindIndex(next); jumpToMatch(findMatches[next]); }} aria-label={t('Previous match')} title={t('Previous match')}><ChevronLeft size={16} aria-hidden="true" /></button>
      <button type="button" className="apps-icon-btn sheet-find-nav" disabled={!findMatches.length} onClick={() => { const next = (findPosition + 1) % findMatches.length; setFindIndex(next); jumpToMatch(findMatches[next]); }} aria-label={t('Next match')} title={t('Next match')}><ChevronRight size={16} aria-hidden="true" /></button>
      <div className="sheet-find-options" role="group" aria-label={t('Search options')}>
        <label className="sheet-find-option"><input type="checkbox" checked={findMatchCase} onChange={event => { setFindMatchCase(event.target.checked); setFindIndex(0); }} />{t('Match case')}</label>
        <label className="sheet-find-option"><input type="checkbox" checked={findWholeCell} onChange={event => { setFindWholeCell(event.target.checked); setFindIndex(0); }} />{t('Match entire cell')}</label>
        <label className="sheet-find-option"><input type="checkbox" checked={findRegex} onChange={event => { setFindRegex(event.target.checked); setFindIndex(0); }} />{t('Regular expression')}</label>
        <label className="sheet-find-option"><span>{t('Search in')}</span>
          <select className="v-field sheet-find-scope" value={findScope} onChange={event => { setFindScope(event.target.value); setFindIndex(0); }} aria-label={t('Search in')}>
            <option value="sheet">{t('Current sheet')}</option>
            <option value="workbook">{t('All sheets')}</option>
          </select>
        </label>
      </div>
      {findError && <span id="sheet-find-error" className="sheet-find-error" role="alert">{t(findError)}</span>}
      {editable && <input className="v-field sheet-replace-input" value={findReplace} onChange={event => setFindReplace(event.target.value)} placeholder={t('Replace with')} aria-label={t('Replace with')} />}
      {editable && <button type="button" className="sheet-find-action" disabled={!findMatches.length} onClick={replaceCurrentMatch}>{t('Replace')}</button>}
      {editable && <button type="button" className="sheet-find-action" disabled={!findMatches.length || !findQuery.trim()} onClick={replaceAllMatches}>{t('Replace all')}</button>}
      <button type="button" className="apps-icon-btn sheet-find-nav" onClick={() => setFindOpen(false)} aria-label={t('Close')} title={t('Close')}><X size={16} aria-hidden="true" /></button>
    </div>}
    <Dialog open={Boolean(replacement)} onOpenChange={open => { if (!open) setReplacement(null); }}>
      <DialogContent className="files-dialog">
        <DialogHeader>
          <DialogTitle>{copy.replace}</DialogTitle>
          <DialogDescription>{copy.replaceNotice}</DialogDescription>
        </DialogHeader>
        <p className="apps-muted [overflow-wrap:anywhere]"><bdi>{replacement?.name}</bdi> → <strong><bdi>{replacement?.sheet.name}</bdi></strong></p>
        <DialogFooter className="files-dialog-actions">
          <ProductAction variant="quiet" onClick={() => setReplacement(null)}>{t('Cancel')}</ProductAction>
          <ProductAction variant="primary" disabled={!editable || !replacement} onClick={replaceCells}>{copy.replace}</ProductAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <Dialog open={renameOpen} onOpenChange={open => { if (!open) cancelRenameDialog(); }}>
      <DialogContent className="files-dialog sheet-rename-dialog">
        <DialogHeader><DialogTitle>{t('Rename')}</DialogTitle></DialogHeader>
        <form className="files-dialog-form" onSubmit={submitRenameDialog}>
          <label htmlFor="sheet-rename-input">{t('Name')}</label>
          <input id="sheet-rename-input" className="v-field" autoFocus value={renameDraft} maxLength={180} onChange={event => setRenameDraft(event.target.value)} />
          <DialogFooter className="files-dialog-actions">
            <ProductAction variant="quiet" type="button" onClick={cancelRenameDialog}>{t('Cancel')}</ProductAction>
            <ProductAction variant="primary" type="submit" disabled={!renameDraft.trim()}>{t('OK')}</ProductAction>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    <Dialog open={customFormatOpen} onOpenChange={setCustomFormatOpen}>
      <DialogContent className="files-dialog sheet-format-dialog">
        <DialogHeader>
          <DialogTitle>{t('Custom number format')}</DialogTitle>
          <DialogDescription>{t('Use spreadsheet number and date pattern tokens such as #,##0.00, 0.00%, yyyy-mm-dd or hh:mm.')}</DialogDescription>
        </DialogHeader>
        <form className="files-dialog-form" onSubmit={saveCustomFormat}>
          <label htmlFor="sheet-custom-format-input">{t('Format pattern')}</label>
          <input id="sheet-custom-format-input" className="v-field" autoFocus value={customFormatDraft} maxLength={120}
            onChange={event => setCustomFormatDraft(event.target.value)} placeholder="#,##0.00" />
          <p className="apps-muted sheet-format-preview">{t('Preview')}: {formatCellValue(1234.5, { numberFormat: 'custom', numberPattern: customFormatDraft }, locale)}</p>
          <DialogFooter className="files-dialog-actions">
            <ProductAction variant="quiet" type="button" onClick={() => setCustomFormatOpen(false)}>{t('Cancel')}</ProductAction>
            <ProductAction variant="primary" type="submit" disabled={!customFormatDraft.trim()}>{t('Apply')}</ProductAction>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    <Dialog open={sortRangeOpen} onOpenChange={setSortRangeOpen}>
      <DialogContent className="files-dialog sheet-sort-range-dialog">
        <DialogHeader>
          <DialogTitle>{t('Sort range')}</DialogTitle>
          <DialogDescription>{t('Sort the rows in a cell range by one column.')}</DialogDescription>
        </DialogHeader>
        <form className="files-dialog-form" onSubmit={applySortRange}>
          <label htmlFor="sheet-sort-range-range">{t('Range')}</label>
          <input id="sheet-sort-range-range" className="v-field" autoFocus value={sortRangeDraft.range}
            onChange={event => setSortRangeDraft(draft => ({ ...draft, range: event.target.value.toUpperCase(), error: '' }))} placeholder="A1:B10" />
          <label className="sheet-checkbox-field"><input type="checkbox" checked={sortRangeDraft.hasHeaderRow}
            onChange={event => setSortRangeDraft(draft => ({ ...draft, hasHeaderRow: event.target.checked }))} />{t('Header row')}</label>
          <label htmlFor="sheet-sort-range-column">{t('Sort by column')}</label>
          <input id="sheet-sort-range-column" className="v-field" value={sortRangeDraft.column} maxLength={3}
            onChange={event => setSortRangeDraft(draft => ({ ...draft, column: event.target.value.toUpperCase(), error: '' }))} placeholder="A" />
          <label htmlFor="sheet-sort-range-direction">{t('Order')}</label>
          <select id="sheet-sort-range-direction" className="v-field" value={sortRangeDraft.direction}
            onChange={event => setSortRangeDraft(draft => ({ ...draft, direction: event.target.value }))}>
            <option value="asc">{t('A to Z')}</option>
            <option value="desc">{t('Z to A')}</option>
          </select>
          {sortRangeDraft.error && <p className="sheet-chart-error" role="alert">{t(sortRangeDraft.error)}</p>}
          <DialogFooter className="files-dialog-actions">
            <ProductAction variant="quiet" type="button" onClick={() => setSortRangeOpen(false)}>{t('Cancel')}</ProductAction>
            <ProductAction variant="primary" type="submit" disabled={!editable}>{t('Sort')}</ProductAction>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    <Dialog open={Boolean(noteEdit)} onOpenChange={open => { if (!open) setNoteEdit(null); }}>
      <DialogContent className="files-dialog sheet-note-dialog">
        <DialogHeader>
          <DialogTitle>{t('Note')}</DialogTitle>
          <DialogDescription>{t('Cell {cell}', { cell: noteEdit?.key || '' })}</DialogDescription>
        </DialogHeader>
        <form className="files-dialog-form" onSubmit={saveNote}>
          <label htmlFor="sheet-note-input">{t('Note')}</label>
          <textarea id="sheet-note-input" className="v-field sheet-note-input" autoFocus rows={4} maxLength={2000} value={noteEdit?.text || ''} readOnly={!editable}
            onChange={event => setNoteEdit(current => current ? { ...current, text: event.target.value } : current)} placeholder={t('Add a note')} />
          <DialogFooter className="files-dialog-actions">
            {editable && activeSheet?.cells?.[noteEdit?.key]?.note && <ProductAction variant="quiet" type="button" onClick={() => removeNote(noteEdit?.key)}>{t('Remove')}</ProductAction>}
            <ProductAction variant="quiet" type="button" onClick={() => setNoteEdit(null)}>{t('Cancel')}</ProductAction>
            {editable && <ProductAction variant="primary" type="submit">{t('Save')}</ProductAction>}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    <Dialog open={Boolean(linkEdit)} onOpenChange={open => { if (!open) setLinkEdit(null); }}>
      <DialogContent className="files-dialog sheet-link-dialog">
        <DialogHeader>
          <DialogTitle>{t('Insert link')}</DialogTitle>
          <DialogDescription>{t('Cell {cell}', { cell: linkEdit?.key || '' })}</DialogDescription>
        </DialogHeader>
        <form className="files-dialog-form" onSubmit={saveLink}>
          <label htmlFor="sheet-link-url">{t('Link URL')}</label>
          <input id="sheet-link-url" className="v-field" autoFocus value={linkEdit?.url || ''} maxLength={2000}
            onChange={event => setLinkEdit(current => current ? { ...current, url: event.target.value, error: '' } : current)} placeholder="https://example.com" />
          <SheetLinkSearch key={linkEdit?.key || 'none'} client={client} filesClient={filesClient} t={t}
            onPick={({ url, text }) => setLinkEdit(current => current ? { ...current, url, text, error: '' } : current)} />
          {linkEdit?.error && <p className="sheet-chart-error" role="alert">{t(linkEdit.error)}</p>}
          <DialogFooter className="files-dialog-actions">
            {editable && activeSheet?.cells?.[linkEdit?.key]?.link && <ProductAction variant="quiet" type="button" onClick={() => removeLink(linkEdit?.key)}>{t('Remove link')}</ProductAction>}
            <ProductAction variant="quiet" type="button" onClick={() => setLinkEdit(null)}>{t('Cancel')}</ProductAction>
            {editable && <ProductAction variant="primary" type="submit">{t('Apply')}</ProductAction>}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    <Dialog open={printPreviewOpen} onOpenChange={setPrintPreviewOpen}>
      <DialogContent className="files-dialog sheet-print-preview-dialog">
        <DialogHeader>
          <DialogTitle>{t('Print preview')}</DialogTitle>
          <DialogDescription>{activeSheet?.name}</DialogDescription>
        </DialogHeader>
        <div className="sheet-print-options">
          <label className="sheet-checkbox-field"><input type="checkbox" checked={printOptions.landscape}
            onChange={event => setPrintOptions(options => ({ ...options, landscape: event.target.checked }))} />{t('Landscape')}</label>
          <label className="sheet-checkbox-field"><input type="checkbox" checked={printOptions.gridlines}
            onChange={event => setPrintOptions(options => ({ ...options, gridlines: event.target.checked }))} />{t('Show gridlines')}</label>
          <label className="sheet-checkbox-field"><input type="checkbox" checked={printOptions.selectionOnly}
            onChange={event => setPrintOptions(options => ({ ...options, selectionOnly: event.target.checked }))} />{t('Selection only')}</label>
        </div>
        <iframe ref={printFrameRef} title={t('Print preview')} srcDoc={printHtml} className="sheet-print-preview-frame" />
        <DialogFooter className="files-dialog-actions">
          <ProductAction variant="quiet" type="button" onClick={() => setPrintPreviewOpen(false)}>{t('Cancel')}</ProductAction>
          <ProductAction variant="primary" type="button" onClick={printCurrentSheet}><Printer size={15} aria-hidden="true" />{t('Print')}</ProductAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <div className="sheet-formula-dock">
      <div className="sheet-formula-bar">
        <span className="sheet-name-box">
          <input ref={nameInputRef} className="sheet-cell-name" value={nameDraft} aria-label={t('Name box')} title={namedRangeHere ? `${namedRangeHere.name} · ${selectionLabel}` : selectionLabel}
            onFocus={event => { setNameFocused(true); event.target.select(); }}
            onChange={event => setNameDraft(event.target.value)}
            onBlur={() => {
              setNameFocused(false);
              if (cancelNameRef.current) { cancelNameRef.current = false; setNameDraft(namedRangeHere ? namedRangeHere.name : selectionLabel); return; }
              if (nameDraft.trim() !== (namedRangeHere ? namedRangeHere.name : selectionLabel)) submitNameBox();
            }}
            onKeyDown={event => {
              if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); }
              else if (event.key === 'Escape') { event.preventDefault(); cancelNameRef.current = true; event.currentTarget.blur(); }
            }} />
          <DropdownMenu>
            <DropdownMenuTrigger asChild><button type="button" className="sheet-name-caret" aria-label={t('Show named ranges')} title={t('Named ranges')}><ChevronDown size={12} aria-hidden="true" /></button></DropdownMenuTrigger>
            <DropdownMenuContent align="start" sideOffset={4} className="files-action-menu">
              {(content.namedRanges || []).length === 0 ? <DropdownMenuLabel className="files-action-menu-label">{t('No named ranges yet.')}</DropdownMenuLabel>
                : (content.namedRanges || []).map(row => <DropdownMenuItem key={row.id} onSelect={() => jumpToNamedRange(row)}>
                  <strong>{row.name}</strong><span className="apps-muted">{row.range}</span>
                </DropdownMenuItem>)}
            </DropdownMenuContent>
          </DropdownMenu>
        </span>
        <span className="sheet-fx" aria-hidden="true">fx</span>
        <input className="v-field sheet-formula-input" value={editValue} disabled={!editable} aria-label={t('Formula or value for {cell}', { cell: selected.key })}
          onBlur={() => endSession()}
          onChange={event => updateRaw(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); endSession(); moveSelection(1, 0); } else if (event.key === 'Escape') { event.preventDefault(); cancelCellEdit(); } }} />
        {fuzzyHints.length > 0 && <div className="sheet-formula-hints" role="listbox" aria-label={t('Function suggestions')}>
          {fuzzyHints.map(name => <button key={name} type="button" role="option" aria-selected={false} onMouseDown={event => event.preventDefault()} onClick={() => { const next = applyFunctionSuggestion(editValue, name); updateRaw(next); }}>{name}</button>)}
        </div>}
      </div>
      {(errorHelp || activeValidationIssue) && <div className="sheet-error-help" data-tone={errorHelp ? 'error' : 'warning'} role="status"><HelpCircle size={15} aria-hidden="true" /><span>{t(errorHelp || activeValidationIssue.message)}</span></div>}
    </div>
    <div className={`sheet-layout ${panel ? 'has-side' : ''}`}>
      <div className="sheet-grid-wrap">
        <div id="sheet-panel" className="sheet-grid-scroll" role="tabpanel" aria-labelledby={'sheet-tab-' + activeSheet.id}
          data-frozen-row={Boolean(activeSheet.frozenRows) || undefined} data-frozen-column={Boolean(activeSheet.frozenCols) || undefined} style={{ zoom: zoom / 100 }}>
          <table className="sheet-grid" ref={gridRef} role="grid" aria-label={activeSheet.name} aria-multiselectable="true" onKeyDown={onGridKeyDown} style={{ width: totalTableWidth }}>
            <colgroup><col style={{ width: SHEET_ROW_HEADER_WIDTH }} />{colWidths.map((width, c) => <col key={c} style={{ width }} />)}</colgroup>
            <thead><tr>
              <th className="sheet-corner" aria-hidden="true" onClick={selectAllCells}><span className="sheet-select-all" /></th>
              {COLS.slice(0, cols).map((col, c) => <th key={col} scope="col" data-active={c >= box.c1 && c <= box.c2 || undefined}
                data-frozen-col={c < freeze.frozenCols || undefined} data-active-col={c === ref.col || undefined}
                style={{ width: colWidths[c], minWidth: colWidths[c], ...(c < freeze.frozenCols ? { position: 'sticky', left: freeze.colOffsets[c] } : {}) }}
                onClick={() => selectColumn(c)} onContextMenu={event => openHeaderMenu(event, 'col', c)}>
                {col}
                {(activeFilter?.col === c || filterCol === c) && <button type="button" className="sheet-filter-funnel" data-active={activeFilter?.col === c || undefined}
                  aria-label={t('Filter column {column}', { column: col })} title={t('Filter')} aria-expanded={filterCol === c}
                  onClick={event => { event.stopPropagation(); toggleFilterMenu(c); }}><Filter size={11} aria-hidden="true" /></button>}
                {filterCol === c && <div className="sheet-filter-bar sheet-filter-menu" role="dialog" aria-label={t('Filter')} onClick={event => event.stopPropagation()} onContextMenu={event => event.stopPropagation()}>
                  <strong className="sheet-filter-title">{t('Filter by values')}</strong>
                  {filterValues.length === 0 ? <p className="apps-muted">{t('No values to filter.')}</p> : <ul>
                    {filterValues.map(option => <li key={option}><button type="button" data-active={(activeFilter?.col === c && (!activeFilter?.op || activeFilter.op === 'equal') && activeFilter?.value === option) || undefined}
                      onClick={() => setFilterFromSelected(c, option)}><span>{option}</span>{activeFilter?.col === c && (!activeFilter?.op || activeFilter.op === 'equal') && activeFilter?.value === option && <Check size={13} aria-hidden="true" />}</button></li>)}
                  </ul>}
                  <div className="sheet-filter-condition">
                    <strong className="sheet-filter-title">{t('Filter by condition')}</strong>
                    <select className="v-field" value={filterCondition.op} aria-label={t('Filter condition')}
                      onChange={event => setFilterCondition(current => ({ ...current, op: event.target.value }))}>
                      {FILTER_CONDITIONS.map(entry => <option key={entry.value} value={entry.value}>{t(entry.label)}</option>)}
                    </select>
                    {!['empty', 'notEmpty'].includes(filterCondition.op) && <input className="v-field" value={filterCondition.value} placeholder={t('Value')} aria-label={t('Filter value')}
                      onChange={event => setFilterCondition(current => ({ ...current, value: event.target.value }))} />}
                    <button type="button" className="sheet-filter-clear" onClick={() => applyFilterCondition(c)}>{t('Apply')}</button>
                  </div>
                  <button type="button" className="sheet-filter-clear" disabled={!activeFilter} onClick={clearFilter}>{t('Clear filter')}</button>
                </div>}
                <span className="sheet-col-resize" role="separator" aria-orientation="vertical" aria-label={t('Resize column {column}', { column: col })} tabIndex={editable ? 0 : -1}
                  onPointerDown={event => beginColumnResize(event, c, col)} onKeyDown={event => resizeColumnKey(event, c, col)} onClick={event => event.stopPropagation()} />
              </th>)}
            </tr></thead>
            <tbody>
              {visibleRows.map(r => {
                const rowHeight = rowHeightOf(activeSheet, r, SHEET_DEFAULT_ROW_HEIGHT);
                const frozenRow = r < freeze.frozenRows;
                return <tr key={r} data-row={r + 1} style={{ height: rowHeight, '--sheet-row-h': `${rowHeight}px` }}>
                  <th scope="row" data-active={r >= box.r1 && r <= box.r2 || undefined} data-active-row={r === ref.row || undefined}
                    data-frozen-row={frozenRow || undefined}
                    style={{ height: rowHeight, ...(frozenRow ? { position: 'sticky', top: freeze.rowOffsets[r] } : {}) }}
                    onClick={() => selectRow(r)} onContextMenu={event => openHeaderMenu(event, 'row', r)}>
                    {r + 1}
                    <span className="sheet-row-resize" role="separator" aria-orientation="horizontal" aria-label={t('Resize row {row}', { row: r + 1 })} tabIndex={editable ? 0 : -1}
                      onPointerDown={event => beginRowResize(event, r)} onKeyDown={event => resizeRowKey(event, r)} onClick={event => event.stopPropagation()} />
                  </th>
                  {COLS.slice(0, cols).map((_, c) => {
                    const key = cellKey(r, c);
                    if (merged.covered.has(key)) return null;
                    const anchorMerge = merged.anchors[key];
                    const cell = activeSheet.cells?.[key];
                    const isAnchor = selected.key === key;
                    const inRange = r >= box.r1 && r <= box.r2 && c >= box.c1 && c <= box.c2;
                    const rawValue = sheetValues[key] !== undefined ? sheetValues[key] : cell?.v;
                    const displayValue = cell?.f && sheetValues[key] === undefined ? '' : rawValue;
                    const display = showFormulas && cell?.f
                      ? rawOf(cell)
                      : formatCellValue(displayValue === undefined || displayValue === null ? '' : displayValue, cell, locale);
                    const error = Boolean(cell?.f && formulaErrorHelp(String(display)));
                    const isEditing = editingCell === key;
                    const ruleStyle = conditionalStyleFor(activeSheet, key, rawValue, sheetValues);
                    const activeRule = validationRuleAt(r, c);
                    const validationMessage = activeRule ? validationIssue(activeRule, rawOf(cell), rawValue) : '';
                    const boldCell = Boolean(cell?.bold || ruleStyle?.bold);
                    const italicCell = Boolean(cell?.italic || ruleStyle?.italic);
                    const cellTextDecoration = [cell?.underline || ruleStyle?.underline ? 'underline' : null, cell?.strikethrough || ruleStyle?.strikethrough ? 'line-through' : null].filter(Boolean).join(' ') || undefined;
                    const cellAlign = cell?.align || 'left';
                    const cellVertical = cell?.verticalAlign || 'middle';
                    const textRotation = cell?.textRotation;
                    const rotationStyle = textRotation === 'stack'
                      ? { writingMode: 'vertical-rl', textOrientation: 'upright' }
                      : typeof textRotation === 'number' && textRotation !== 0
                        ? { transform: `rotate(${textRotation}deg)`, transformOrigin: 'center' }
                        : {};
                    const cellStyle = {
                      textAlign: cellAlign, fontWeight: boldCell ? 600 : undefined, fontStyle: italicCell ? 'italic' : undefined,
                      textDecoration: cellTextDecoration, color: ruleStyle?.color || cell?.color || undefined,
                      fontFamily: cell?.fontFamily || undefined, fontSize: cell?.fontSize ? `${cell.fontSize}pt` : undefined,
                      // Global control typography forces button/role font sizes with !important; a CSS variable + data-bold
                      // attribute keep per-cell font size and bold visible inside the grid.
                      '--cell-font-size': cell?.fontSize ? `${cell.fontSize}pt` : '10pt',
                      ...rotationStyle,
                    };
                    const wrapMode = cell?.textWrap || 'overflow';
                    const buttonStyle = {
                      ...cellStyle,
                      display: 'flex',
                      alignItems: cellVertical === 'top' ? 'flex-start' : cellVertical === 'bottom' ? 'flex-end' : 'center',
                      justifyContent: cellAlign === 'center' ? 'center' : cellAlign === 'right' ? 'flex-end' : 'flex-start',
                      whiteSpace: wrapMode === 'wrap' ? 'pre-wrap' : 'nowrap',
                      overflow: wrapMode === 'overflow' || wrapMode === 'clip' ? 'hidden' : undefined,
                      textOverflow: wrapMode === 'overflow' ? 'ellipsis' : wrapMode === 'clip' ? 'clip' : undefined,
                      lineHeight: wrapMode === 'wrap' ? 1.25 : undefined,
                    };
                    const cellVars = {};
                    if (cell?.fill) cellVars['--cell-fill'] = cell.fill;
                    if (ruleStyle?.fill) cellVars['--cell-rule-fill'] = ruleStyle.fill;
                    if (ruleStyle?.dataBar) {
                      cellVars['--cell-bar-color'] = ruleStyle.dataBar.color;
                      cellVars['--cell-bar-width'] = `${Math.round(ruleStyle.dataBar.ratio * 100)}%`;
                    }
                    const borderStyles = {};
                    if (cell?.borders) for (const [side, spec] of Object.entries(cell.borders)) {
                      borderStyles['border' + side.charAt(0).toUpperCase() + side.slice(1)] = `${spec.width}px ${spec.style} ${spec.color}`;
                    }
                    const frozenCol = c < freeze.frozenCols;
                    const stickyStyle = frozenRow || frozenCol ? {
                      position: 'sticky',
                      ...(frozenRow ? { top: freeze.rowOffsets[r] } : {}),
                      ...(frozenCol ? { left: freeze.colOffsets[c] } : {}),
                    } : null;
                    const tdStyle = Object.keys(cellVars).length || Object.keys(borderStyles).length || stickyStyle ? { ...cellVars, ...borderStyles, ...(stickyStyle || {}) } : undefined;
                    const isCheckbox = activeRule?.type === 'checkbox' && !isEditing;
                    const checkboxChecked = activeRule ? checkboxCellState(activeRule, cell) : false;
                    const ruleOptions = activeRule?.type === 'list' ? (Array.isArray(activeRule.options) ? activeRule.options.map(String) : parseValidationOptions(activeRule.options)) : [];
                    const ruleListValue = ruleOptions.includes(String(display)) ? String(display) : ruleOptions.includes(rawOf(cell)) ? rawOf(cell) : '';
                    const inFillPreview = fillPreview && r >= fillPreview.r1 && r <= fillPreview.r2 && c >= fillPreview.c1 && c <= fillPreview.c2 && !(r >= box.r1 && r <= box.r2 && c >= box.c1 && c <= box.c2);
                    const safeLink = typeof cell?.link === 'string' ? safeSheetLink(cell.link) : '';
                    return <td key={key} aria-selected={inRange} aria-invalid={validationMessage ? true : undefined}
                      data-cell={key} data-selected={isAnchor || undefined} data-in-range={inRange && !isAnchor || undefined} data-error={error || undefined}
                      data-invalid={validationMessage ? true : undefined} data-validation={activeRule?.type || undefined}
                      data-wrap={wrapMode !== 'overflow' ? wrapMode : undefined}
                      data-note={cell?.note ? true : undefined} data-link={safeLink ? true : undefined}
                      data-rotation={textRotation || undefined} data-bar={ruleStyle?.dataBar ? true : undefined}
                      data-frozen-row={frozenRow || undefined} data-frozen-col={frozenCol || undefined}
                      data-frozen={r === 0 && Boolean(activeSheet.frozenRows) || c === 0 && Boolean(activeSheet.frozenCols) || undefined}
                      data-fill={cell?.fill || undefined} data-rule-fill={ruleStyle?.fill || undefined} data-fill-preview={inFillPreview || undefined}
                      rowSpan={anchorMerge?.rowSpan} colSpan={anchorMerge?.colSpan}
                      title={validationMessage ? t(validationMessage) : undefined}
                      onMouseDown={event => beginCellPointer(event, key)} onMouseEnter={() => extendPointerSelection(key)}
                      onContextMenu={event => openContextMenu(event, key)}
                      style={tdStyle}>
                      {isCheckbox ? <button type="button" role="checkbox" aria-checked={checkboxChecked} tabIndex={activeCell === key ? 0 : -1} aria-disabled={!editable || undefined}
                        className="sheet-cell-checkbox" aria-label={t('Cell {cell}', { cell: key })}
                        onClick={event => { event.stopPropagation(); if (!isAnchor) selectCell(activeSheet, key); if (editable) toggleCheckboxCell(key); }}>
                        <span className="sheet-checkbox-box" aria-hidden="true">{checkboxChecked && <Check size={14} />}</span>
                      </button>
                      : isEditing ? <input autoFocus value={editValue} disabled={!editable} aria-label={t('Cell {cell}', { cell: key })} style={cellStyle} data-bold={boldCell || undefined}
                        onChange={event => updateRaw(event.target.value)} onKeyDown={inlineKeyDown}
                        onBlur={() => { if (editingCell === key) { setEditingCell(null); endSession(); } }} />
                        : <>
                          {safeLink
                            ? <a className="sheet-cell-link" href={safeLink} target="_blank" rel="noopener noreferrer" tabIndex={activeCell === key ? 0 : -1} style={buttonStyle} data-bold={boldCell || undefined}
                              aria-label={(display ? display + ', ' : '') + t('Cell {cell}', { cell: key })} onDoubleClick={event => { event.preventDefault(); startEditing(key); }}>{display}</a>
                            : <button type="button" tabIndex={activeCell === key ? 0 : -1} style={buttonStyle} data-bold={boldCell || undefined}
                              aria-label={(display ? display + ', ' : '') + t('Cell {cell}', { cell: key })}
                              onClick={event => { if (event.detail === 0) selectCell(activeSheet, key, event.shiftKey); }} onDoubleClick={() => startEditing(key)}>{display}</button>}
                          {cell?.note && !isEditing && <button type="button" className="sheet-cell-note" tabIndex={-1} aria-label={t('Edit note')} title={t(cell.note)}
                            onMouseDown={event => event.stopPropagation()}
                            onClick={event => { event.stopPropagation(); if (!isAnchor) selectCell(activeSheet, key); openNoteEditor(key); }}>
                            <StickyNote size={10} aria-hidden="true" />
                          </button>}
                          {activeRule?.type === 'list' && editable && <select className="sheet-cell-dropdown" tabIndex={-1} aria-label={t('Choose a value')} title={t('Choose a value')} value={ruleListValue}
                            onMouseDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}
                            onChange={event => { const session = ensureCellSession(activeSheet.id, key); setCellRaw(activeSheet.id, key, event.target.value, null, { session }); endSession(); }}>
                            <option value="" />
                            {ruleOptions.map(option => <option key={option} value={option}>{option}</option>)}
                          </select>}
                        </>}
                      {handleKey === key && !isEditing && <span className="sheet-fill-handle" aria-hidden="true" onMouseDown={beginFill} />}
                    </td>;
                  })}
                </tr>;
              })}
            </tbody>
          </table>
        </div>
        {(activeSheet.charts || []).length > 0 && <div className="sheet-chart-objects" aria-label={t('Charts')}>
          {(activeSheet.charts || []).map(chart => <button key={chart.id} type="button" className="sheet-chart-object" data-active={chartEditorId === chart.id || undefined} onClick={() => startChartEdit(chart)}
            aria-label={t('Edit chart: {title}', { title: chart.title || t('Untitled chart') })} title={t('Edit chart')}>
            <strong>{chart.title || t('Untitled chart')}</strong>
            <ChartSvg chart={chart} sheet={activeSheet} values={sheetValues} t={t} />
          </button>)}
        </div>}
        {(activeSheet.images || []).length > 0 && <div className="sheet-image-objects" aria-label={t('Images')}>
          {(activeSheet.images || []).map(image => <figure key={image.id} className="sheet-image-object" data-anchor={image.anchor || undefined}>
            <div className="sheet-image-frame">
              <SheetFileImage itemId={image.itemId} filesClient={filesClient} alt={image.name || t('Image')} t={t} />
            </div>
            <figcaption>
              <span dir="auto">{image.name || t('Image')}</span>
              {editable && <button type="button" className="sheet-image-remove" onClick={() => removeSheetImage(image.id)} aria-label={t('Remove image')} title={t('Remove image')}><X size={14} aria-hidden="true" /></button>}
            </figcaption>
          </figure>)}
        </div>}
        {summary.numericCount > 0 && <div className="sheet-quick-summary" role="status" aria-live="off">
          <span>{t('Sum')}: {formatCellValue(Number(summary.sum.toFixed(10)), {}, locale)}</span>
          <span>{t('Average')}: {formatCellValue(Number(summary.average.toFixed(4)), {}, locale)}</span>
          <span>{t('Min')}: {formatCellValue(summary.min, {}, locale)}</span>
          <span>{t('Max')}: {formatCellValue(summary.max, {}, locale)}</span>
          <span>{t('Count')}: {summary.count}</span>
        </div>}
        <div className="sheet-tabs-shim" aria-hidden="true" />
        <div className="sheet-tabs-bar">
          {editable && <button type="button" className="sheet-tab-add" onClick={addSheet} aria-label={t('Add sheet')} title={t('Add sheet')}><Plus size={18} aria-hidden="true" /></button>}
          <DropdownMenu>
            <DropdownMenuTrigger asChild><button type="button" className="sheet-all-sheets" aria-label={t('All Sheets')} title={t('All Sheets')}><List size={18} aria-hidden="true" /></button></DropdownMenuTrigger>
            <DropdownMenuContent align="start" sideOffset={6} className="files-action-menu sheet-all-sheets-menu">
              {content.sheets.map(sheet => <DropdownMenuItem key={sheet.id} onSelect={() => switchActiveSheet(sheet)}>
                {sheet.id === activeSheet.id && <Check size={15} aria-hidden="true" />}
                <span>{sheet.name}</span>{sheet.hidden && <span className="apps-muted"> · {t('Hidden')}</span>}
              </DropdownMenuItem>)}
              {hiddenSheets.length > 0 && <DropdownMenuSeparator />}
              {hiddenSheets.map(sheet => <DropdownMenuItem key={'unhide-' + sheet.id} disabled={!editable} onSelect={() => setSheetHidden(sheet.id, false)}>
                <span>{t('Unhide {sheet}', { sheet: sheet.name })}</span>
              </DropdownMenuItem>)}
            </DropdownMenuContent>
          </DropdownMenu>
          <div className="sheet-tablist-wrap">
            <button type="button" className="sheet-tab-scroll" onClick={() => tablistRef.current?.scrollBy({ left: -180, behavior: 'smooth' })} aria-label={t('Scroll sheet tabs left')}><ChevronLeft size={15} aria-hidden="true" /></button>
            <div ref={tablistRef} className="sheet-tablist" role="tablist" aria-label={t('Worksheets')} onKeyDown={worksheetKeyDown}>
              {visibleSheets.map(sheet => {
                const isActive = sheet.id === activeSheet.id;
                if (renamingSheetId === sheet.id) return <span key={sheet.id} className="sheet-tab-rename-wrap">
                  <input className="sheet-tab-rename" autoFocus value={sheetNameDraft} maxLength={80} aria-label={t('Rename sheet')}
                    onChange={event => setSheetNameDraft(event.target.value)}
                    onBlur={() => commitSheetRename(sheet)}
                    onKeyDown={event => {
                      if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); }
                      else if (event.key === 'Escape') { event.preventDefault(); setRenamingSheetId(null); setSheetNameDraft(activeSheet.name || ''); }
                    }} />
                </span>;
                return <div key={sheet.id} className="sheet-tab-item" data-active={isActive || undefined} onContextMenu={event => openTabContextMenu(event, sheet)}>
                  <button type="button" id={'sheet-tab-' + sheet.id} role="tab" aria-controls="sheet-panel" tabIndex={isActive ? 0 : -1} aria-selected={isActive}
                    className="sheet-tab" data-active={isActive || undefined}
                    onClick={() => switchActiveSheet(sheet)} onDoubleClick={() => startSheetRename(sheet)}>
                    {sheet.color && <span className="sheet-tab-dot" style={{ background: sheet.color }} aria-hidden="true" />}{sheet.name}
                  </button>
                  {isActive && <DropdownMenu>
                    <DropdownMenuTrigger asChild><button type="button" className="sheet-tab-caret" aria-label={t('Sheet options')} title={t('Sheet options')}><ChevronDown size={12} aria-hidden="true" /></button></DropdownMenuTrigger>
                    <DropdownMenuContent align="start" sideOffset={6} className="files-action-menu sheet-tab-menu">
                      {sheetMenuItems(sheet).map((item, index) => item.type === 'separator'
                        ? <DropdownMenuSeparator key={'tab-sep-' + index} />
                        : <DropdownMenuItem key={item.id || item.label} disabled={item.disabled} onSelect={item.onSelect}>
                          {item.icon && <item.icon size={15} aria-hidden="true" />}
                          {item.swatch !== undefined && <span className="sheet-swatch" style={{ background: item.swatch || 'transparent' }} aria-hidden="true" />}
                          {t(item.label, item.labelReplacements || {})}
                        </DropdownMenuItem>)}
                    </DropdownMenuContent>
                  </DropdownMenu>}
                </div>;
              })}
            </div>
            <button type="button" className="sheet-tab-scroll" onClick={() => tablistRef.current?.scrollBy({ left: 180, behavior: 'smooth' })} aria-label={t('Scroll sheet tabs right')}><ChevronRight size={15} aria-hidden="true" /></button>
          </div>
        </div>
      </div>
      {panel === 'chart' && chartEdit && <aside id="sheet-chart-panel" className="apps-side-panel sheet-chart-panel" aria-label={t('Edit chart')}>
        <header><h2><BarChart3 size={17} aria-hidden="true" />{t('Edit chart')}</h2><button type="button" className="sheet-panel-close" onClick={closeChartEditor} aria-label={t('Close')}><X size={18} aria-hidden="true" /></button></header>
        <div className="apps-side-scroll">
          {activeChart && <article className="sheet-chart-card sheet-chart-preview">
            <ChartSvg chart={activeChart} sheet={activeSheet} values={sheetValues} t={t} />
            <span className="apps-muted">{activeChart.range}</span>
          </article>}
          <form className="sheet-panel-form sheet-chart-edit-form" onSubmit={saveChartEdit}>
            <label>{t('Chart title')}<input className="v-field" value={chartEdit.title} maxLength={120} disabled={!editable}
              onChange={event => setChartEdit(draft => draft ? { ...draft, title: event.target.value, error: '' } : draft)} placeholder={t('Spending')} /></label>
            <label>{t('Data range')}<input className="v-field" value={chartEdit.range} maxLength={40} disabled={!editable}
              onChange={event => setChartEdit(draft => draft ? { ...draft, range: event.target.value.toUpperCase(), error: '' } : draft)} placeholder="A1:B5" /></label>
            <label>{t('Chart type')}<select className="v-field" value={chartEdit.type} disabled={!editable}
              onChange={event => setChartEdit(draft => draft ? { ...draft, type: event.target.value, error: '' } : draft)}>
              {activeChartTypes.map(entry => <option key={entry.value} value={entry.value}>{t(entry.label)}</option>)}
              {!activeChartTypes.some(entry => entry.value === chartEdit.type) && <option value={chartEdit.type}>{t('Chart')}: {chartEdit.type}</option>}
            </select></label>
            <label className="sheet-checkbox-field"><input type="checkbox" checked={chartEdit.showLegend !== false} disabled={!editable}
              onChange={event => setChartEdit(draft => draft ? { ...draft, showLegend: event.target.checked, error: '' } : draft)} />{t('Show legend')}</label>
            {chartEdit.error && <p className="sheet-chart-error" role="alert">{t(chartEdit.error)}</p>}
            {editable && <div className="sheet-panel-actions">
              <ProductAction variant="primary" type="submit">{t('Apply')}</ProductAction>
              <ProductAction variant="quiet" type="button" onClick={() => removeChart(chartEdit.id)}><Trash2 size={15} aria-hidden="true" />{t('Delete chart')}</ProductAction>
            </div>}
          </form>
        </div>
      </aside>}
      {panel === 'functions' && <aside id="sheet-functions-panel" className="apps-side-panel sheet-functions-panel sheet-functions-dialog" aria-label={t('Function list')}>
        <header><h2><Sigma size={17} aria-hidden="true" />{t('Function list')}</h2><button type="button" className="sheet-panel-close" onClick={() => setPanel(null)} aria-label={t('Close')}><X size={18} aria-hidden="true" /></button></header>
        <div className="apps-side-scroll">
          {activeFormulaGroups.map(group => <section key={group.label} className="sheet-function-group">
            <h3>{t(group.label)}</h3><p>{t(group.description)}</p>
            <div className="sheet-function-list">{group.functions.map(name => <code key={name}>{name}</code>)}</div>
          </section>)}
          <section className="sheet-function-group">
            <h3>{t('Formula error help')}</h3>
            <p>{t('Errors stay as spreadsheet codes and explain themselves in plain language when the cell is selected.')}</p>
            <div className="sheet-function-list">{['#DIV/0!', '#NAME?', '#VALUE!', '#REF!', '#CIRCULAR!', '#NUM!', '#N/A'].map(code => <code key={code}>{code}</code>)}</div>
          </section>
        </div>
      </aside>}
      {panel === 'named' && <aside id="sheet-named-panel" className="apps-side-panel sheet-named-panel" aria-label={t('Named ranges')}>
        <header><h2><Type size={17} aria-hidden="true" />{t('Named ranges')}</h2><button type="button" className="sheet-panel-close" onClick={() => setPanel(null)} aria-label={t('Close')}><X size={18} aria-hidden="true" /></button></header>
        <div className="apps-side-scroll">
          {(content.namedRanges || []).length === 0 ? <p className="apps-muted">{t('No named ranges yet.')}</p> : <ul className="sheet-named-list">
            {(content.namedRanges || []).map(row => namedRangeEdit?.id === row.id
              ? <li key={row.id} data-editing="true">
                <form className="sheet-named-edit" onSubmit={saveNamedRangeEdit}>
                  <label htmlFor={'sheet-named-edit-name-' + row.id}>{t('Name')}</label>
                  <input id={'sheet-named-edit-name-' + row.id} className="v-field" value={namedRangeEdit.name} maxLength={100} autoFocus
                    onChange={event => setNamedRangeEdit(draft => draft ? { ...draft, name: event.target.value } : draft)} placeholder={t('Quarterly sales')} />
                  <label htmlFor={'sheet-named-edit-range-' + row.id}>{t('Range')}</label>
                  <div className="sheet-named-edit-range">
                    <input id={'sheet-named-edit-range-' + row.id} className="v-field" value={namedRangeEdit.range} maxLength={40}
                      onChange={event => setNamedRangeEdit(draft => draft ? { ...draft, range: event.target.value.toUpperCase() } : draft)} placeholder="A1:B5" />
                    <button type="button" className="sheet-named-use-selection" onClick={useSelectionForNamedRange}>{t('Use selection')}</button>
                  </div>
                  <div className="sheet-named-edit-actions">
                    <ProductAction variant="primary" type="submit" disabled={!namedRangeEdit.name.trim() || !namedRangeEdit.range.trim()}>{t('Done')}</ProductAction>
                    <ProductAction variant="quiet" type="button" onClick={() => setNamedRangeEdit(null)}>{t('Cancel')}</ProductAction>
                  </div>
                </form>
              </li>
              : <li key={row.id}>
                <button type="button" className="sheet-named-target" onClick={() => jumpToNamedRange(row)}>
                  <strong>{row.name}</strong>
                  <span>{content.sheets.find(sheet => sheet.id === row.sheetId)?.name || ''}!{row.range}</span>
                </button>
                {editable && <button type="button" className="sheet-icon-btn sheet-named-edit-trigger" onClick={() => startNamedRangeEdit(row)} aria-label={t('Edit named range')} title={t('Edit named range')}><Pencil size={14} aria-hidden="true" /></button>}
                {editable && <button type="button" className="sheet-icon-btn" onClick={() => deleteNamedRange(row.id)} aria-label={t('Delete named range')} title={t('Delete named range')}><Trash2 size={14} aria-hidden="true" /></button>}
              </li>)}
          </ul>}
          {editable && !namedAdding && <button type="button" className="sheet-panel-add" onClick={() => { setNamedDraft({ name: '', range: normalizeRangeString(rangeLabel(selected.key, focusKey)) || 'A1' }); setNamedAdding(true); setNamedRangeEdit(null); }}><Plus size={15} aria-hidden="true" />{t('Add a range')}</button>}
          {editable && namedAdding && <form className="sheet-named-edit" onSubmit={createNamedRange}>
            <label htmlFor="sheet-named-new-name">{t('Name')}</label>
            <input id="sheet-named-new-name" className="v-field" value={namedDraft.name} maxLength={100} autoFocus onChange={event => setNamedDraft(draft => ({ ...draft, name: event.target.value }))} placeholder={t('Quarterly sales')} />
            <label htmlFor="sheet-named-new-range">{t('Range')}</label>
            <div className="sheet-named-edit-range">
              <input id="sheet-named-new-range" className="v-field" value={namedDraft.range} maxLength={40} onChange={event => setNamedDraft(draft => ({ ...draft, range: event.target.value.toUpperCase() }))} placeholder="A1:B5" />
              <button type="button" className="sheet-named-use-selection" onClick={useSelectionForNamedRange}>{t('Use selection')}</button>
            </div>
            <div className="sheet-named-edit-actions">
              <ProductAction variant="primary" type="submit" disabled={!namedDraft.name.trim() || !namedDraft.range.trim()}>{t('Done')}</ProductAction>
              <ProductAction variant="quiet" type="button" onClick={() => setNamedAdding(false)}>{t('Cancel')}</ProductAction>
            </div>
          </form>}
        </div>
      </aside>}
      {panel === 'conditional' && <aside id="sheet-conditional-panel" className="apps-side-panel sheet-conditional-panel" aria-label={t('Conditional format rules')}>
        <header><h2><Palette size={17} aria-hidden="true" />{t('Conditional format rules')}</h2><button type="button" className="sheet-panel-close" onClick={() => setPanel(null)} aria-label={t('Close')}><X size={18} aria-hidden="true" /></button></header>
        <div className="apps-side-scroll">
          {(activeSheet.conditionalFormats || []).length > 0 && <ul className="sheet-rule-list" aria-label={t('Conditional formatting rules')}>
            {(activeSheet.conditionalFormats || []).map(rule => {
              const operator = CONDITIONAL_OPERATORS.find(entry => entry.value === rule.operator) || CONDITIONAL_OPERATORS[0];
              const summary = rule.type === 'colorScale' ? t('Colour scale')
                : rule.type === 'dataBar' ? t('Data bar')
                  : `${t(operator.label)}${!['notEmpty', 'empty'].includes(rule.operator) ? ' · ' + (rule.value ?? '') + (rule.operator === 'between' || rule.operator === 'notBetween' ? ' – ' + (rule.value2 ?? '') : '') : ''}`;
              const swatch = rule.type === 'colorScale'
                ? `linear-gradient(90deg, ${rule.minColor || '#f8696b'}, ${rule.midColor || '#ffeb84'}, ${rule.maxColor || '#63be7b'})`
                : rule.type === 'dataBar' ? (rule.color || '#1a73e8') : (rule.fill || '#fee2e2');
              return <li key={rule.id}>
                <span className="sheet-rule-swatch" style={{ background: swatch, color: rule.type === 'colorScale' || rule.type === 'dataBar' ? '#202124' : (rule.color || '#b3261e') }} aria-hidden="true">Aa</span>
                <span className="sheet-rule-summary"><strong>{rule.range}</strong><small>{summary}</small></span>
                <button type="button" disabled={!editable} onClick={() => removeConditionalRule(rule.id)} aria-label={t('Remove conditional formatting rule')}><Trash2 size={14} aria-hidden="true" /></button>
              </li>;
            })}
          </ul>}
          {editable && !conditionalAdding && <button type="button" className="sheet-panel-add" onClick={() => setConditionalAdding(true)}><Plus size={15} aria-hidden="true" />{t('Add another rule')}</button>}
          {editable && conditionalAdding && <form className="sheet-rule-form" onSubmit={addConditionalRule}>
            <label>{t('Apply to range')}<input className="v-field" value={conditionalDraft.range} onChange={event => setConditionalDraft(draft => ({ ...draft, range: event.target.value.toUpperCase() }))} placeholder="A1:B5" /></label>
            {ruleVersion >= 2 && <label>{t('Rule type')}
              <select className="v-field" value={conditionalDraft.type || 'singleColor'} onChange={event => setConditionalDraft(draft => ({ ...draft, type: event.target.value, error: '' }))}>
                {CONDITIONAL_RULE_TYPES.map(entry => <option key={entry.value} value={entry.value}>{t(entry.label)}</option>)}
              </select>
            </label>}
            {(conditionalDraft.type || 'singleColor') === 'singleColor' && <>
              <label>{t('Format rules')}
                <select className="v-field" value={conditionalDraft.operator} onChange={event => setConditionalDraft(draft => ({ ...draft, operator: event.target.value, value: '', value2: '' }))}>
                  {activeConditionalOperators.map(entry => <option key={entry.value} value={entry.value}>{t(entry.label)}</option>)}
                </select>
              </label>
              {!['notEmpty', 'empty'].includes(conditionalDraft.operator) && <label>{conditionalDraft.operator === 'between' || conditionalDraft.operator === 'notBetween' ? t('Minimum') : t('Value')}
                <input className="v-field" value={conditionalDraft.value} onChange={event => setConditionalDraft(draft => ({ ...draft, value: event.target.value }))} placeholder={conditionalDraft.operator === 'contains' || conditionalDraft.operator === 'notContains' || conditionalDraft.operator === 'startsWith' || conditionalDraft.operator === 'endsWith' ? t('Text to find') : '10'} />
              </label>}
              {(conditionalDraft.operator === 'between' || conditionalDraft.operator === 'notBetween') && <label>{t('Maximum')}<input className="v-field" value={conditionalDraft.value2} onChange={event => setConditionalDraft(draft => ({ ...draft, value2: event.target.value }))} placeholder="50" /></label>}
              <div className="sheet-rule-colors">
                <label>{t('Fill colour')}<input type="color" className="doc-color-field" value={conditionalDraft.fill} onChange={event => setConditionalDraft(draft => ({ ...draft, fill: event.target.value }))} /></label>
                <label>{t('Text colour')}<input type="color" className="doc-color-field" value={conditionalDraft.color} onChange={event => setConditionalDraft(draft => ({ ...draft, color: event.target.value }))} /></label>
              </div>
              <div className="sheet-rule-text-styles" role="group" aria-label={t('Text style')}>
                {[['bold', 'Bold'], ['italic', 'Italic'], ['underline', 'Underline'], ['strikethrough', 'Strikethrough']].map(([field, label]) => <label key={field} className="sheet-checkbox-field">
                  <input type="checkbox" checked={Boolean(conditionalDraft[field])} onChange={event => setConditionalDraft(draft => ({ ...draft, [field]: event.target.checked }))} />{t(label)}
                </label>)}
              </div>
            </>}
            {(conditionalDraft.type || 'singleColor') === 'colorScale' && <>
              <label>{t('Colour scale')}
                <select className="v-field" value={conditionalDraft.scalePreset || 'custom'} onChange={event => {
                  const preset = COLOR_SCALE_PRESETS.find(entry => entry.value === event.target.value);
                  setConditionalDraft(draft => ({ ...draft, scalePreset: event.target.value, ...(preset ? { minColor: preset.min, midColor: preset.mid, maxColor: preset.max } : {}) }));
                }}>
                  {COLOR_SCALE_PRESETS.map(preset => <option key={preset.value} value={preset.value}>{t(preset.label)}</option>)}
                  <option value="custom">{t('Custom')}</option>
                </select>
              </label>
              <div className="sheet-rule-colors">
                <label>{t('Minimum colour')}<input type="color" className="doc-color-field" value={conditionalDraft.minColor || '#f8696b'} onChange={event => setConditionalDraft(draft => ({ ...draft, minColor: event.target.value, scalePreset: 'custom' }))} /></label>
                <label>{t('Midpoint colour')}<input type="color" className="doc-color-field" value={conditionalDraft.midColor || '#ffeb84'} onChange={event => setConditionalDraft(draft => ({ ...draft, midColor: event.target.value, scalePreset: 'custom' }))} /></label>
                <label>{t('Maximum colour')}<input type="color" className="doc-color-field" value={conditionalDraft.maxColor || '#63be7b'} onChange={event => setConditionalDraft(draft => ({ ...draft, maxColor: event.target.value, scalePreset: 'custom' }))} /></label>
              </div>
            </>}
            {(conditionalDraft.type || 'singleColor') === 'dataBar' && <div className="sheet-rule-colors">
              <label>{t('Bar colour')}<input type="color" className="doc-color-field" value={conditionalDraft.barColor || '#1a73e8'} onChange={event => setConditionalDraft(draft => ({ ...draft, barColor: event.target.value }))} /></label>
            </div>}
            <div className="sheet-panel-actions">
              <ProductAction variant="primary" type="submit">{t('Done')}</ProductAction>
              <ProductAction variant="quiet" type="button" onClick={() => setConditionalAdding(false)}>{t('Cancel')}</ProductAction>
            </div>
          </form>}
        </div>
      </aside>}
      {panel === 'validation' && <aside id="sheet-validation-panel" className="apps-side-panel sheet-validation-panel" aria-label={t('Data validation')}>
        <header><h2><CheckCheck size={17} aria-hidden="true" />{t('Data validation')}</h2><button type="button" className="sheet-panel-close" onClick={() => setPanel(null)} aria-label={t('Close')}><X size={18} aria-hidden="true" /></button></header>
        <div className="apps-side-scroll">
          {(activeSheet.validations || []).length > 0 && <ul className="sheet-rule-list" aria-label={t('Data validation rules')}>
            {(activeSheet.validations || []).map(rule => {
              const type = DATA_VALIDATION_TYPES.find(entry => entry.value === rule.type) || DATA_VALIDATION_TYPES[0];
              const operatorEntry = DATA_VALIDATION_OPERATORS.find(entry => entry.value === rule.operator);
              const detail = rule.type === 'list'
                ? (Array.isArray(rule.options) ? rule.options : parseValidationOptions(rule.options)).join(', ')
                : rule.type === 'checkbox' ? [rule.checkedValue, rule.uncheckedValue].filter(Boolean).join(' / ')
                  : [operatorEntry ? t(operatorEntry.label) : rule.operator, rule.value, rule.operator === 'between' || rule.operator === 'notBetween' ? rule.value2 : ''].filter(Boolean).join(' · ');
              return <li key={rule.id}>
                <span className="sheet-rule-swatch" aria-hidden="true">{rule.type === 'checkbox' ? '☑' : rule.type === 'list' ? '▾' : rule.type === 'number' ? '#' : rule.type === 'date' ? '📅' : 'Aa'}</span>
                <span className="sheet-rule-summary"><strong>{rule.range}</strong><small>{t(type.label)}{detail ? ' · ' + detail : ''}</small></span>
                <button type="button" disabled={!editable} onClick={() => removeValidationRule(rule.id)} aria-label={t('Remove data validation rule')}><Trash2 size={14} aria-hidden="true" /></button>
              </li>;
            })}
          </ul>}
          {editable && !validationAdding && <button type="button" className="sheet-panel-add" onClick={() => setValidationAdding(true)}><Plus size={15} aria-hidden="true" />{t('Add rule')}</button>}
          {editable && validationAdding && <form className="sheet-rule-form sheet-validation-form" onSubmit={addValidationRule}>
            <label>{t('Apply to range')}<input className="v-field" value={validationDraft.range} onChange={event => setValidationDraft(draft => ({ ...draft, range: event.target.value.toUpperCase() }))} placeholder="A1:B5" /></label>
            <label>{t('Criteria')}
              <select className="v-field" value={validationDraft.type} onChange={event => {
                const type = event.target.value;
                setValidationDraft(draft => ({ ...draft, type, operator: type === 'number' || type === 'date' ? 'greaterThan' : type === 'text' ? 'contains' : type === 'checkbox' ? 'checkbox' : 'isOneOf', value: '', value2: '', options: '' }));
              }}>
                {activeValidationTypes.map(type => <option key={type.value} value={type.value}>{t(type.label)}</option>)}
              </select>
            </label>
            {validationDraft.type === 'list' && <label className="sheet-validation-wide">{t('List options')}
              <textarea className="v-field" rows={3} value={validationDraft.options} onChange={event => setValidationDraft(draft => ({ ...draft, options: event.target.value }))} placeholder={t('One option per line')} />
            </label>}
            {(validationDraft.type === 'number' || validationDraft.type === 'text' || validationDraft.type === 'date') && <label>{t('Condition')}
              <select className="v-field" value={validationDraft.operator} onChange={event => setValidationDraft(draft => ({ ...draft, operator: event.target.value, value: '', value2: '' }))}>
                {activeValidationOperators.filter(entry => validationDraft.type === 'number' ? !['contains', 'notContains', 'startsWith', 'endsWith'].includes(entry.value)
                  : validationDraft.type === 'date' ? ['greaterThan', 'greaterThanOrEqual', 'lessThan', 'lessThanOrEqual', 'equal', 'notEqual', 'between', 'notBetween'].includes(entry.value)
                    : ['contains', 'notContains', 'equal', 'notEqual', 'startsWith', 'endsWith'].includes(entry.value))
                  .map(entry => <option key={entry.value} value={entry.value}>{t(entry.label)}</option>)}
              </select>
            </label>}
            {(validationDraft.type === 'number' || validationDraft.type === 'text' || validationDraft.type === 'date') && <label>{validationDraft.operator === 'between' || validationDraft.operator === 'notBetween' ? t('Minimum') : t('Value')}
              <input className="v-field" type={validationDraft.type === 'date' ? 'date' : undefined} value={validationDraft.value} onChange={event => setValidationDraft(draft => ({ ...draft, value: event.target.value }))} />
            </label>}
            {(validationDraft.type === 'number' || validationDraft.type === 'date') && (validationDraft.operator === 'between' || validationDraft.operator === 'notBetween') && <label>{t('Maximum')}
              <input className="v-field" type={validationDraft.type === 'date' ? 'date' : undefined} value={validationDraft.value2} onChange={event => setValidationDraft(draft => ({ ...draft, value2: event.target.value }))} placeholder="50" />
            </label>}
            {validationDraft.type === 'checkbox' && <>
              <label>{t('Checked value')}<input className="v-field" value={validationDraft.checkedValue || ''} maxLength={120} onChange={event => setValidationDraft(draft => ({ ...draft, checkedValue: event.target.value }))} placeholder="TRUE" /></label>
              <label>{t('Unchecked value')}<input className="v-field" value={validationDraft.uncheckedValue || ''} maxLength={120} onChange={event => setValidationDraft(draft => ({ ...draft, uncheckedValue: event.target.value }))} placeholder="FALSE" /></label>
            </>}
            <label className="sheet-validation-wide">{t('Custom validation message')}
              <input className="v-field" value={validationDraft.message} maxLength={200} onChange={event => setValidationDraft(draft => ({ ...draft, message: event.target.value }))} placeholder={t('Optional help text shown on invalid entries')} />
            </label>
            <label className="sheet-checkbox-field"><input type="checkbox" checked={validationDraft.allowBlank !== false} onChange={event => setValidationDraft(draft => ({ ...draft, allowBlank: event.target.checked }))} />{t('Allow blank cells')}</label>
            <div className="sheet-panel-actions">
              <ProductAction variant="primary" type="submit">{t('Done')}</ProductAction>
              <ProductAction variant="quiet" type="button" onClick={() => setValidationAdding(false)}>{t('Cancel')}</ProductAction>
            </div>
          </form>}
        </div>
      </aside>}
      {panel === 'comments' && <CommentsPanel itemId={itemId} client={client} queryRoot={queryRoot} t={t} locale={locale} currentUid={account?.id} activeBlockId={selected.key} describeBlock={id => t('Cell {cell}', { cell: id })}
        canComment={query.data.capabilities?.comment === true} canEdit={query.data.capabilities?.edit === true}
        commentLifecycle={query.data.capabilities?.commentLifecycle === true} commentReactions={query.data.capabilities?.commentReactions === true}
        commentAssignment={query.data.capabilities?.commentAssignment === true} onClose={() => setPanel(null)} />}
      {panel === 'history' && <VersionHistoryPanel canRestore={query.data.capabilities?.edit === true} itemId={itemId} client={client} onRestored={restored} t={t} locale={locale} onClose={() => setPanel(null)} />}
    </div>
    <ResourceShareDialog open={shareOpen} onOpenChange={setShareOpen} item={query.data.item} workspaceId={ctx?.workspaceId} accountId={account?.id} t={t} locale={locale} />
    {destination && <SheetDestinationDialog open onOpenChange={open => { if (!open) setDestination(null); }} mode={destination.mode}
      item={query.data.item} filesClient={filesClient} t={t}
      onDone={result => {
        if (result?.mode === 'move') {
          queryClient.setQueryData([...queryRoot, 'apps', 'item', itemId], previous => previous ? { ...previous, item: { ...previous.item, parentId: result.parentId ?? null } } : previous);
          setMessage(t('Workbook moved.'));
        } else {
          setMessage(t('Shortcut added.'));
        }
        void queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps'] });
      }} />}
    <FilesPickerDialog locale={locale} open={imagePickerOpen} onOpenChange={setImagePickerOpen} onPick={pickSheetImage} t={t}
      workspaceId={ctx?.workspaceId} accountId={account?.id} title={t('Choose an image from Files')}
      filter={file => String(file.mimeType || '').startsWith('image/')} />
    <SheetChatDialog open={chatOpen} onOpenChange={setChatOpen} item={query.data.item} client={client} t={t} />
    {shortcutsOpen && <div className="sheet-shortcuts-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setShortcutsOpen(false); }}>
      <div className="sheet-shortcuts-dialog" role="dialog" aria-modal="true" aria-labelledby="sheet-shortcuts-title">
        <header>
          <h2 id="sheet-shortcuts-title">{t('Keyboard shortcuts')}</h2>
          <button type="button" className="sheet-panel-close" onClick={() => setShortcutsOpen(false)} aria-label={t('Close')}><X size={18} aria-hidden="true" /></button>
        </header>
        <div className="sheet-shortcuts-search">
          <Search size={15} aria-hidden="true" />
          <input className="v-field" autoFocus value={shortcutsQuery} onChange={event => setShortcutsQuery(event.target.value)} placeholder={t('Search shortcuts')} aria-label={t('Search shortcuts')}
            onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); setShortcutsOpen(false); } else if (event.key === 'Enter') event.preventDefault(); }} />
        </div>
        <div className="sheet-shortcuts-scroll">
          {filteredShortcutGroups.length === 0 && <p className="apps-muted">{t('No shortcuts found.')}</p>}
          {filteredShortcutGroups.map(([group, items]) => <section key={group}>
            <h3>{t(group)}</h3>
            <dl>{items.map(([label, shortcut]) => <div key={label}><dt>{t(label)}</dt><dd><kbd>{shortcutLabel(shortcut)}</kbd></dd></div>)}</dl>
          </section>)}
        </div>
      </div>
    </div>}
    {contextMenu && <div ref={contextMenuRef} className="sheet-context-menu" role="menu" aria-label={t(contextMenuLabel)} style={{ left: contextMenu.x, top: contextMenu.y }}
      onKeyDown={event => {
        const nodes = [...(contextMenuRef.current?.querySelectorAll('[role="menuitem"]:not(:disabled)') || [])].filter(node => !node.closest('.sheet-context-submenu') || node.closest('.sheet-context-submenu-wrap:hover'));
        const index = nodes.indexOf(document.activeElement);
        if (event.key === 'Escape') { event.preventDefault(); setContextMenu(null); gridRef.current?.querySelector('button[tabindex="0"], a[tabindex="0"]')?.focus({ preventScroll: true }); }
        else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); if (!nodes.length) return; const next = event.key === 'ArrowDown' ? (index + 1 + nodes.length) % nodes.length : (index - 1 + nodes.length) % nodes.length; nodes[next]?.focus({ preventScroll: true }); }
        else if (event.key === 'Home') { event.preventDefault(); nodes[0]?.focus({ preventScroll: true }); }
        else if (event.key === 'End') { event.preventDefault(); nodes[nodes.length - 1]?.focus({ preventScroll: true }); }
      }}>
      <SheetContextItems items={activeContextItems} t={t} onChoose={item => { setContextMenu(null); item.onSelect?.(); }} />
    </div>}
  </div>;
}
