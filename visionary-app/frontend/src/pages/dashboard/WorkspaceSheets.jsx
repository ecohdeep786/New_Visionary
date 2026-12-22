import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlignCenter, AlignLeft, AlignRight, BarChart3, Bold, Check, ChevronLeft, ChevronRight, ClipboardCopy, ClipboardPaste, Copy, Download, FileUp, Filter, HelpCircle, Italic,
  Palette, Plus, Sigma, Table2, Trash2, Underline, Undo2, Redo2, Upload, X,
} from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { workspaceAppsCopy } from '@/lib/workspaceAppsCopy';
import { createWorkspaceAppsClient } from '@/services/workspaceAppsClient';
import { createWorkspaceFilesClient } from '@/services/workspaceFilesClient';
import ProductAction from '@/components/ui/ProductAction';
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
  applyFunctionSuggestion, cellKey, cellRef, colName, csvRowsFromSheet, formatCellValue, formulaErrorHelp, formulaGroups, formulaSuggestions,
  numberFormats, parseClipboardTable, parseCsv, parseRange, parseRaw, rangeCellKeys, rangeLabel, rawOf, selectionBox, serializeClipboardTable, sheetPalette, sortSheetRows,
} from '@/lib/sheetFormat';
import '@/styles/workspace-apps.css';

const COLS = Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i));
const STYLE_KEYS = ['bold', 'italic', 'underline', 'align', 'fill', 'color', 'numberFormat', 'decimals'];
function cleanCell(cell) {
  const out = { ...cell };
  for (const flag of ['bold', 'italic', 'underline']) if (out[flag] === false || out[flag] === undefined) delete out[flag];
  if (!out.align || out.align === 'left') delete out.align;
  if (!out.fill) delete out.fill;
  if (!out.color) delete out.color;
  if (!out.numberFormat || out.numberFormat === 'general') delete out.numberFormat;
  if (!Number.isInteger(out.decimals)) delete out.decimals;
  return out;
}
function styleOf(cell) {
  const out = {};
  for (const key of STYLE_KEYS) if (cell && cell[key] !== undefined) out[key] = cell[key];
  return out;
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
  if (chart.type === 'pie') {
    const total = data.reduce((sum, row) => sum + Math.abs(row.value), 0);
    if (!total) return <p className="apps-muted">{t('Choose a range with labels and numbers, for example A1:B5.')}</p>;
    const cx = 112, cy = 96, radius = 68;
    let angle = -Math.PI / 2;
    const slices = data.map((row, index) => {
      const sweep = Math.abs(row.value) / total * Math.PI * 2;
      const start = angle, end = angle + sweep;
      angle = end;
      const x1 = cx + radius * Math.cos(start), y1 = cy + radius * Math.sin(start);
      const x2 = cx + radius * Math.cos(end), y2 = cy + radius * Math.sin(end);
      return { path: `M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${radius} ${radius} 0 ${sweep > Math.PI ? 1 : 0} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`, color: colors[index % colors.length], label: row.label, value: row.value };
    });
    return <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={t('Chart: {title}', { title: chart.title || t('Untitled chart') })} className="sheet-chart-svg">
      {slices.map((slice, index) => <path key={index} d={slice.path} fill={slice.color} stroke="var(--v-surface)" strokeWidth="1.5" />)}
      {slices.slice(0, 6).map((slice, index) => <g key={index}>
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
  return <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={t('Chart: {title}', { title: chart.title || t('Untitled chart') })} className="sheet-chart-svg">
    <line x1={pad} y1={height - pad} x2={width - 8} y2={height - pad} stroke="currentColor" strokeOpacity=".2" />
    {chart.type === 'line' ? <>
      <polyline fill="none" stroke="#0071e3" strokeWidth="2.5" points={data.map((row, i) => `${pad + (i + 0.5) * ((width - pad - 12) / data.length)},${y(row.value)}`).join(' ')} />
      {data.map((row, i) => <circle key={i} cx={pad + (i + 0.5) * ((width - pad - 12) / data.length)} cy={y(row.value)} r="4" fill="#0071e3" />)}
    </> : data.map((row, i) => {
      const band = (width - pad - 12) / data.length, barW = Math.max(8, Math.min(36, band * 0.58));
      const x = pad + i * band + (band - barW) / 2, top = y(Math.max(row.value, 0)), base = y(Math.min(row.value, 0));
      return <rect key={i} x={x} y={Math.min(top, base)} width={barW} height={Math.max(2, Math.abs(base - top))} rx="4" fill={colors[i % colors.length]} />;
    })}
    {data.map((row, i) => <text key={i} x={pad + (i + 0.5) * ((width - pad - 12) / data.length)} y={height - 10} textAnchor="middle" fontSize="10" fill="currentColor" opacity=".7">{row.label.slice(0, 8)}</text>)}
  </svg>;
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
  const [importOpen, setImportOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState('');
  async function importFile(file) {
    if (importing) return;
    setImporting(true); setImportError('');
    try {
      const { blob } = await filesClient.content(file.id);
      const text = await blob.text();
      const rows = parseCsv(text);
      const cells = {};
      rows.forEach((row, r) => row.forEach((value, c) => { if (value !== '') cells[cellKey(r, c)] = parseRaw(value); }));
      const title = (String(file.name || 'Imported sheet').replace(/\.[^.]+$/, '') || 'Imported sheet').slice(0, 180);
      const widest = rows.reduce((max, row) => Math.max(max, row.length), 0);
      const content = {
        title, activeSheetId: 'sheet-1',
        sheets: [{
          id: 'sheet-1', name: title.slice(0, 80), rowCount: Math.min(200, Math.max(60, rows.length + 10)), colCount: Math.min(26, Math.max(12, widest + 2)),
          cells, frozenRows: rows.length > 1 ? 1 : 0, frozenCols: 0, charts: [],
        }],
      };
      const created = await client.appCreate('sheets', title, content);
      setImportOpen(false);
      navigate('?item=' + encodeURIComponent(created.item.id));
    } catch (cause) { setImportError(cause?.message || t('Import failed.')); }
    finally { setImporting(false); }
  }
  return <>
    <NativeAppLibrary app="sheets" title={t('Sheets')} Icon={Table2} t={t} client={client} queryRoot={queryRoot} locale={locale}
      description={t('Workbooks with formulas, charts and shareable data.')}
      templates={[
        { id: 'budget', label: t('Budget'), description: t('Income and expense tracker with totals'), content: name => budgetTemplate(name) },
        { id: 'marks', label: t('Marks sheet'), description: t('Student marks with average and highest score'), content: name => marksTemplate(name) },
        { id: 'tracker', label: t('Project tracker'), description: t('Tasks, owners, status, days and COUNTIF summaries'), content: name => trackerTemplate(name) },
        { id: 'gradebook', label: t('Gradebook'), description: t('Quiz and exam totals with averages and pass count'), content: name => gradebookTemplate(name) },
      ]}
      extraActions={<ProductAction variant="secondary" onClick={() => { setImportError(''); setImportOpen(true); }} disabled={importing}>
        <FileUp size={17} aria-hidden="true" />{importing ? t('Importing…') : t('Import from Files')}
      </ProductAction>} />
    {importError && <div className="files-notice v-sheet-import-notice" role="alert" style={{ margin: '0 auto 24px', maxWidth: 1080 }}>
      <span>{importError}</span><button type="button" className="files-icon-button" aria-label={t('Close')} onClick={() => setImportError('')}><X size={15} aria-hidden="true" /></button>
    </div>}
    <FilesPickerDialog importText open={importOpen} onOpenChange={open => { if (!importing) setImportOpen(open); }} onPick={file => void importFile(file)} t={t}
      workspaceId={client.workspaceId} accountId={client.accountId} title={t('Import CSV from Files')}
      filter={file => ['text/csv', 'text/plain'].includes(file.mimeType)} />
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
  const filesClient = useMemo(() => createWorkspaceFilesClient({ getAccountId: () => account?.id, workspaceId: ctx?.workspaceId }), [account?.id, ctx?.workspaceId]);
  const queryRoot = useMemo(() => ['account', account?.id, 'workspace-apps', ctx?.workspaceId], [account?.id, ctx?.workspaceId]);
  if (!itemId) return <SheetsLibrary client={client} queryRoot={queryRoot} locale={locale} t={t} filesClient={filesClient} />;
  return <SheetEditor key={itemId} itemId={itemId} ctx={ctx} account={account} locale={locale} t={t} client={client} queryRoot={queryRoot} />;
}

function SheetEditor({ itemId, ctx, account, locale, t, client, queryRoot }) {
  const [, setParams] = useSearchParams();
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
  const [panel, setPanel] = useState(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [chartRange, setChartRange] = useState('A1:B5');
  const [chartType, setChartType] = useState('bar');
  const [chartTitle, setChartTitle] = useState('');
  const [showCharts, setShowCharts] = useState(false);
  const [functionsOpen, setFunctionsOpen] = useState(false);
  const [undoStack, setUndoStack] = useState([]);
  const [redoStack, setRedoStack] = useState([]);
  const loaded = useRef(false);
  const saving = useRef(false);
  const fileInput = useRef(null);
  const editSessionRef = useRef(null);
  const editOriginalRef = useRef(null);

  const activeSheet = content?.sheets?.find(sheet => sheet.id === activeSheetId) || content?.sheets?.[0];
  const sheetValues = values[activeSheet?.id] || {};
  const editable = query.data?.capabilities?.edit !== false;

  function syncSelection(sheet, key, extend = false) {
    if (!sheet) return;
    if (extend && selected.sheetId === sheet.id) {
      setFocusKey(key);
    } else {
      setSelected({ sheetId: sheet.id, key });
      setFocusKey(key);
      setEditValue(rawOf(sheet.cells?.[key]));
    }
    setEditingCell(null);
    endSession();
  }
  function endSession() { editSessionRef.current = null; editOriginalRef.current = null; }
  function normalizeWorkbook(input) {
    const next = input && typeof input === 'object' ? JSON.parse(JSON.stringify(input)) : {};
    next.sheets = (Array.isArray(next.sheets) ? next.sheets : []).map(sheet => ({ ...sheet, cells: sheet.cells || {}, charts: Array.isArray(sheet.charts) ? sheet.charts : [], frozenRows: sheet.frozenRows || 0, frozenCols: sheet.frozenCols || 0, rowCount: sheet.rowCount || 60, colCount: sheet.colCount || 12 }));
    if (!next.sheets.length) next.sheets = [{ id: 'sheet-1', name: 'Sheet 1', rowCount: 60, colCount: 12, cells: {}, frozenRows: 0, frozenCols: 0, charts: [] }];
    if (!next.activeSheetId || !next.sheets.some(sheet => sheet.id === next.activeSheetId)) next.activeSheetId = next.sheets[0].id;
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
    setLastSaved(JSON.stringify(query.data.content)); setSaveState('saved');
    setActiveSheetId(next.activeSheetId || next.sheets[0]?.id || 'sheet-1');
    const sheet = next.sheets.find(row => row.id === (next.activeSheetId || next.sheets[0]?.id)) || next.sheets[0];
    setSelected({ sheetId: sheet.id, key: 'A1' }); setFocusKey('A1'); setEditValue(rawOf(sheet.cells?.A1)); setEditingCell(null);
  }, [query.data]);
  useEffect(() => {
    if (!content) return undefined;
    const timer = setTimeout(async () => {
      try { const result = await client.evaluateSheets(content.sheets); setValues(result.values || {}); }
      catch (cause) { setMessage(cause?.message || t('Formulas could not be calculated.')); }
    }, 220);
    return () => clearTimeout(timer);
  }, [content?.sheets, client]);
  async function saveNow(explicit = null) {
    const next = explicit || contentRef.current;
    if (!next || saving.current) return null;
    const json = JSON.stringify(next);
    if (json === lastSaved) return null;
    saving.current = true; setSaveState('saving');
    try {
      const result = await client.save(itemId, next, revisionRef.current);
      revisionRef.current = result.revision; setLastSaved(JSON.stringify(result.content)); setSaveState('saved');
      queryClient.setQueryData([...queryRoot, 'apps', 'item', itemId], result);
      return result;
    } catch (cause) {
      setSaveState('error');
      setMessage(cause?.code === 'revision_conflict' ? t('This workbook changed elsewhere. Reload before saving again.') : t('Could not save. Your changes remain in this tab.'));
      return null;
    } finally { saving.current = false; }
  }
  useEffect(() => {
    if (!loaded.current || !content) return undefined;
    const json = JSON.stringify(content);
    if (json === lastSaved) { setSaveState(state => state === 'saved' ? state : 'saved'); return undefined; }
    setSaveState('saving');
    const timer = setTimeout(() => { void saveNow(content); }, 850);
    return () => clearTimeout(timer);
  }, [content, lastSaved]);

  function updateContent(next) {
    contentRef.current = next; setContent(next);
    if (JSON.stringify(next) !== lastSaved) setSaveState('saving'); else setSaveState('saved');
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
    const nextSheet = { ...sheet, ...patch };
    if (patch.filter === undefined) delete nextSheet.filter;
    if (patch.color === undefined) delete nextSheet.color;
    const next = { ...contentRef.current, sheets: contentRef.current.sheets.map(row => row.id === activeSheet.id ? nextSheet : row) };
    applyWorkbookChange(next, options);
  }
  function setCellRaw(sheetId, key, raw, extra = null, options = {}) {
    const current = contentRef.current;
    const sheet = current.sheets.find(row => row.id === sheetId); if (!sheet) return;
    const cells = { ...(sheet.cells || {}) };
    const existing = cells[key] || null;
    const parsed = parseRaw(raw);
    let nextCell = { ...(existing || {}) };
    if (parsed) {
      if (parsed.f !== undefined) { nextCell.f = parsed.f; delete nextCell.v; }
      else { nextCell.v = parsed.v; delete nextCell.f; }
      if (parsed.numberFormat) nextCell.numberFormat = parsed.numberFormat;
    } else {
      delete nextCell.f; delete nextCell.v;
    }
    if (extra) Object.assign(nextCell, extra);
    nextCell = cleanCell(nextCell);
    if (!parsed && !Object.keys(nextCell).length) delete cells[key];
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
      setSaveState(JSON.stringify(snapshot) === lastSaved ? 'saved' : 'saving');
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
  function moveSelection(dRow, dCol, extend = false) {
    const baseKey = extend ? (focusKey || selected.key) : selected.key;
    const ref = cellRef(baseKey); if (!ref) return;
    const row = Math.max(0, Math.min((activeSheet.rowCount || 60) - 1, ref.row + dRow));
    const col = Math.max(0, Math.min(Math.min(activeSheet.colCount || 12, 26) - 1, ref.col + dCol));
    const key = cellKey(row, col);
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
    if (event.key === 'Enter') { event.preventDefault(); endSession(); setEditingCell(null); moveSelection(event.shiftKey ? -1 : 1, 0); }
    else if (event.key === 'Tab') { event.preventDefault(); endSession(); setEditingCell(null); moveSelection(0, event.shiftKey ? -1 : 1); }
    else if (event.key === 'ArrowDown') { event.preventDefault(); endSession(); setEditingCell(null); moveSelection(1, 0); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); endSession(); setEditingCell(null); moveSelection(-1, 0); }
    else if (event.key === 'Escape') { event.preventDefault(); cancelCellEdit(); }
  }
  function clearSelectionContent() {
    if (!editable) return;
    const keys = rangeCellKeys(selected.key, focusKey, Math.min(activeSheet.rowCount || 60, 200), Math.min(activeSheet.colCount || 12, 26));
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
  async function pasteSelection() {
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
        const parsed = parseRaw(String(value ?? ''));
        let nextCell = { ...styleOf(existing) };
        if (parsed) {
          if (parsed.f !== undefined) nextCell.f = parsed.f; else nextCell.v = parsed.v;
          if (parsed.numberFormat) nextCell.numberFormat = parsed.numberFormat;
        }
        nextCell = cleanCell(nextCell);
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
    const mod = event.ctrlKey || event.metaKey;
    if (mod && event.key.toLowerCase() === 'z') { event.preventDefault(); if (event.shiftKey) redo(); else undo(); return; }
    if (mod && event.key.toLowerCase() === 'y') { event.preventDefault(); redo(); return; }
    if (mod && event.key.toLowerCase() === 'c') { event.preventDefault(); void copySelection(); return; }
    if (mod && event.key.toLowerCase() === 'x') { event.preventDefault(); void cutSelection(); return; }
    if (mod && event.key.toLowerCase() === 'v') { event.preventDefault(); void pasteSelection(); return; }
    if (mod && event.key.toLowerCase() === 'a') { event.preventDefault(); selectUsedRange(); return; }
    if (event.key === 'ArrowDown') { event.preventDefault(); moveSelection(1, 0, event.shiftKey); return; }
    if (event.key === 'ArrowUp') { event.preventDefault(); moveSelection(-1, 0, event.shiftKey); return; }
    if (event.key === 'ArrowRight') { event.preventDefault(); moveSelection(0, 1, event.shiftKey); return; }
    if (event.key === 'ArrowLeft') { event.preventDefault(); moveSelection(0, -1, event.shiftKey); return; }
    if (event.key === 'Tab') { event.preventDefault(); moveSelection(0, event.shiftKey ? -1 : 1); return; }
    if (event.key === 'Enter' || event.key === 'F2') { if (editable) { event.preventDefault(); startEditing(selected.key); } return; }
    if (event.key === 'Delete' || event.key === 'Backspace') { if (editable) { event.preventDefault(); clearSelectionContent(); } return; }
    if (editable && !mod && !event.altKey && event.key.length === 1) { event.preventDefault(); startEditing(selected.key, event.key); }
  }

  function toggleCellStyle(style, value) { formatSelection({ [style]: value }); }
  const selectedCell = activeSheet?.cells?.[selected.key] || {};
  function addSheet() {
    const id = 'sheet-' + crypto.randomUUID();
    const sheet = { id, name: t('Sheet {number}', { number: content.sheets.length + 1 }), rowCount: 60, colCount: 12, cells: {}, frozenRows: 0, frozenCols: 0, charts: [] };
    applyWorkbookChange({ ...contentRef.current, sheets: [...contentRef.current.sheets, sheet], activeSheetId: id }, { history: true });
    setActiveSheetId(id); syncSelection(sheet, 'A1');
  }
  function duplicateSheet() {
    const source = activeSheet; if (!source) return;
    const id = 'sheet-' + crypto.randomUUID();
    const copy = {
      ...JSON.parse(JSON.stringify(source)), id, name: `${source.name} ${t('copy')}`.slice(0, 80),
      charts: (source.charts || []).map(chart => ({ ...chart, id: crypto.randomUUID() })),
    };
    const index = content.sheets.findIndex(sheet => sheet.id === source.id);
    const sheets = [...content.sheets]; sheets.splice(index + 1, 0, copy);
    applyWorkbookChange({ ...contentRef.current, sheets, activeSheetId: id }, { history: true });
    setActiveSheetId(id); syncSelection(copy, 'A1');
  }
  function removeSheet() {
    if (content.sheets.length <= 1) return;
    const sheets = content.sheets.filter(sheet => sheet.id !== activeSheet.id);
    const nextActive = sheets[Math.max(0, content.sheets.findIndex(sheet => sheet.id === activeSheet.id) - 1)] || sheets[0];
    applyWorkbookChange({ ...contentRef.current, sheets, activeSheetId: nextActive.id }, { history: true });
    setActiveSheetId(nextActive.id); syncSelection(nextActive, 'A1');
  }
  function moveSheet(direction) {
    const sheets = [...content.sheets], index = sheets.findIndex(sheet => sheet.id === activeSheet.id), target = index + direction;
    if (target < 0 || target >= sheets.length) return;
    [sheets[index], sheets[target]] = [sheets[target], sheets[index]];
    applyWorkbookChange({ ...contentRef.current, sheets }, { history: true });
  }
  function switchActiveSheet(sheet) {
    if (!sheet) return;
    setActiveSheetId(sheet.id);
    syncSelection(sheet, 'A1');
    if (contentRef.current?.activeSheetId !== sheet.id) {
      applyWorkbookChange({ ...contentRef.current, activeSheetId: sheet.id }, { history: false });
    }
  }
  function renameActiveSheet(value) {
    updateSheet({ name: value.slice(0, 80) }, { session: 'sheet-name:' + activeSheet.id, original: null });
  }
  function addChart() {
    const chart = { id: crypto.randomUUID(), type: chartType, range: chartRange || 'A1:B5', title: chartTitle.trim() || t('Untitled chart') };
    updateSheet({ charts: [...(activeSheet.charts || []), chart] }, { history: true }); setChartTitle(''); setShowCharts(true); setPanel(null);
  }
  function removeChart(id) { updateSheet({ charts: (activeSheet.charts || []).filter(chart => chart.id !== id) }, { history: true }); }
  function exportCsv() {
    downloadBlob(new Blob([csvRowsFromSheet(activeSheet, sheetValues)], { type: 'text/csv;charset=utf-8' }), `${query.data?.item?.name || 'workbook'}.csv`);
  }
  async function importCsv(event) {
    const file = event.target.files?.[0]; event.target.value = '';
    if (!file) return;
    const rows = parseCsv(await file.text());
    const cells = {};
    rows.forEach((row, r) => row.forEach((value, c) => { if (value !== '') cells[cellKey(r, c)] = parseRaw(value); }));
    const widest = rows.reduce((max, row) => Math.max(max, row.length), 0);
    updateSheet({ cells, rowCount: Math.max(activeSheet.rowCount || 60, Math.min(200, rows.length + 10)), colCount: Math.max(activeSheet.colCount || 12, Math.min(26, widest + 2)) }, { history: true });
    setSelected({ sheetId: activeSheet.id, key: 'A1' }); setFocusKey('A1'); setEditValue(rawOf(cells.A1));
    setMessage(t('CSV imported: {count} rows.', { count: rows.length }));
  }
  function sortActiveColumn(direction = 'asc') {
    const ref = cellRef(selected.key); if (!ref) return;
    const cells = sortSheetRows(activeSheet, ref.col, direction, locale, sheetValues);
    updateSheet({ cells }, { history: true });
    setMessage(t('Sorted by column {column}.', { column: colName(ref.col) }));
  }
  function setFilterFromSelected() {
    const ref = cellRef(selected.key); if (!ref) return;
    const headerRows = Math.max(1, activeSheet.frozenRows || 0);
    if (ref.row < headerRows) return;
    const cell = activeSheet.cells?.[selected.key];
    const raw = sheetValues[selected.key] !== undefined ? sheetValues[selected.key] : cell?.v ?? cell?.f ?? '';
    const display = formatCellValue(raw, cell, locale);
    updateSheet({ filter: { col: ref.col, value: String(display) } }, { history: true });
    setMessage(t('Filtered by {column} = {value}.', { column: colName(ref.col), value: display }));
  }
  function clearFilter() { updateSheet({ filter: undefined }, { history: true }); }
  async function restored(result) {
    loaded.current = true;
    revisionRef.current = result.revision; setLastSaved(JSON.stringify(result.content)); setSaveState('saved'); setPanel(null);
    setUndoStack([]); setRedoStack([]);
    adoptWorkbook(result.content, 'A1');
    queryClient.setQueryData([...queryRoot, 'apps', 'item', itemId], result);
  }

  if (query.isPending) return <div className="v-page v-apps-page apps-center-state" lang={locale} role="status">{t('Loading…')}</div>;
  if (query.isError || !content || !activeSheet) return <div className="v-page v-apps-page apps-center-state" lang={locale} role="alert"><h1>{t('Workbook unavailable')}</h1><ProductAction onClick={() => setParams({})}>{t('Back to list')}</ProductAction></div>;
  const rows = Math.min(activeSheet.rowCount || 60, 60);
  const cols = Math.min(activeSheet.colCount || 12, 26);
  const ref = cellRef(selected.key) || { row: 0, col: 0 };
  const box = selectionBox(selected.key, focusKey) || { r1: ref.row, r2: ref.row, c1: ref.col, c2: ref.col };
  const activeFilter = activeSheet.filter;
  const headerRows = Math.max(1, activeSheet.frozenRows || 0);
  const visibleRows = [];
  for (let r = 0; r < rows; r++) {
    if (activeFilter && r >= headerRows) {
      const key = cellKey(r, activeFilter.col);
      const cell = activeSheet.cells?.[key];
      const raw = sheetValues[key] !== undefined ? sheetValues[key] : cell?.v ?? cell?.f ?? '';
      const display = formatCellValue(raw, cell, locale);
      if (String(display) !== String(activeFilter.value) && String(raw) !== String(activeFilter.value)) continue;
    }
    visibleRows.push(r);
  }
  const selectedDisplayRaw = sheetValues[selected.key] !== undefined ? sheetValues[selected.key] : selectedCell.v;
  const selectedDisplay = formatCellValue(selectedDisplayRaw, selectedCell, locale);
  const errorHelp = selectedCell.f ? formulaErrorHelp(selectedDisplay) : formulaErrorHelp(selectedDisplayRaw);
  const chartPanelVisible = showCharts && !panel;
  const tabIndex = content.sheets.findIndex(sheet => sheet.id === activeSheet.id);
  const fuzzyHints = formulaSuggestions(editValue);

  return <div className="v-page v-apps-page v-apps-editor-page v-sheet-page" lang={locale} data-editing={editingCell ? 'cell' : 'grid'}>
    <EditorHeader item={query.data.item} t={t} onBack={() => { void saveNow(); setParams({}); }} onShare={() => setShareOpen(true)}
      onHistory={() => { setPanel(panel === 'history' ? null : 'history'); setShowCharts(false); }} onComments={() => { setPanel(panel === 'comments' ? null : 'comments'); setShowCharts(false); }} saveState={saveState} />
    {message && <div className="apps-notice" data-tone={saveState === 'error' ? 'error' : 'info'} role="status"><span>{message}</span><button type="button" onClick={() => setMessage('')} aria-label={t('Close')}><X size={15} aria-hidden="true" /></button></div>}
    <div className="sheet-toolbar" role="toolbar" aria-label={t('Spreadsheet tools')}>
      <button type="button" className="apps-tool" disabled={!editable || !undoStack.length} onClick={undo} aria-label={t('Undo')} title={t('Undo')}><Undo2 size={16} aria-hidden="true" /></button>
      <button type="button" className="apps-tool" disabled={!editable || !redoStack.length} onClick={redo} aria-label={t('Redo')} title={t('Redo')}><Redo2 size={16} aria-hidden="true" /></button>
      <button type="button" className="apps-tool" disabled={!editable} onClick={() => toggleCellStyle('bold', !selectedCell.bold)} aria-pressed={Boolean(selectedCell.bold)} aria-label={t('Bold')}><Bold size={16} aria-hidden="true" /></button>
      <button type="button" className="apps-tool" disabled={!editable} onClick={() => toggleCellStyle('italic', !selectedCell.italic)} aria-pressed={Boolean(selectedCell.italic)} aria-label={t('Italic')}><Italic size={16} aria-hidden="true" /></button>
      <button type="button" className="apps-tool" disabled={!editable} onClick={() => toggleCellStyle('underline', !selectedCell.underline)} aria-pressed={Boolean(selectedCell.underline)} aria-label={t('Underline')}><Underline size={16} aria-hidden="true" /></button>
      {['left', 'center', 'right'].map(align => <button key={align} type="button" className="apps-tool" disabled={!editable} aria-pressed={(selectedCell.align || 'left') === align} onClick={() => toggleCellStyle('align', align)}
        aria-label={t(align === 'left' ? 'Align left' : align === 'center' ? 'Align center' : 'Align right')}>{align === 'left' ? <AlignLeft size={16} aria-hidden="true" /> : align === 'center' ? <AlignCenter size={16} aria-hidden="true" /> : <AlignRight size={16} aria-hidden="true" />}</button>)}
      <DropdownMenu>
        <DropdownMenuTrigger asChild><button type="button" className="apps-tool" disabled={!editable} aria-label={t('Fill color')} title={t('Fill color')}><Palette size={16} aria-hidden="true" /></button></DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="files-action-menu sheet-palette-menu">
          <DropdownMenuLabel className="files-action-menu-label">{t('Fill color')}</DropdownMenuLabel>
          {sheetPalette.map(color => <DropdownMenuItem key={color.label} onSelect={() => formatSelection({ fill: color.value || undefined })}>
            <span className="sheet-swatch" style={{ background: color.value || 'transparent' }} aria-hidden="true" />{t(color.label)}
            {String(selectedCell.fill || '') === color.value && <Check size={14} aria-hidden="true" />}
          </DropdownMenuItem>)}
        </DropdownMenuContent>
      </DropdownMenu>
      <select className="apps-tool-select" aria-label={t('Number format')} disabled={!editable} value={selectedCell.numberFormat || 'general'} onChange={event => formatSelection({ numberFormat: event.target.value, decimals: undefined })}>
        {numberFormats.map(format => <option key={format.value} value={format.value}>{t(format.label)}</option>)}
      </select>
      <button type="button" className="apps-tool" disabled={!editable} onClick={() => updateSheet({ frozenRows: activeSheet.frozenRows ? 0 : 1 }, { history: true })} aria-pressed={Boolean(activeSheet.frozenRows)}>{t('Freeze first row')}</button>
      <button type="button" className="apps-tool" disabled={!editable} onClick={() => updateSheet({ frozenCols: activeSheet.frozenCols ? 0 : 1 }, { history: true })} aria-pressed={Boolean(activeSheet.frozenCols)}>{t('Freeze first column')}</button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><button type="button" className="apps-tool" disabled={!editable} aria-label={t('Sort and filter')} title={t('Sort and filter')}><Filter size={16} aria-hidden="true" />{t('Data')}</button></DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="files-action-menu">
          <DropdownMenuLabel className="files-action-menu-label">{t('Column')} {ref ? colName(ref.col) : 'A'}</DropdownMenuLabel>
          <DropdownMenuItem onSelect={() => sortActiveColumn('asc')}>{t('Sort A to Z')}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => sortActiveColumn('desc')}>{t('Sort Z to A')}</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={ref.row < headerRows} onSelect={setFilterFromSelected}><Filter size={15} aria-hidden="true" />{t('Filter rows by this cell')}</DropdownMenuItem>
          <DropdownMenuItem disabled={!activeFilter} onSelect={clearFilter}>{t('Clear filter')}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <button type="button" className="apps-tool" disabled={!editable} onClick={() => updateSheet({ rowCount: Math.min(200, (activeSheet.rowCount || 60) + 10) }, { history: true })}><Plus size={14} aria-hidden="true" />{t('Rows')}</button>
      <button type="button" className="apps-tool" disabled={!editable} onClick={() => updateSheet({ colCount: Math.min(26, (activeSheet.colCount || 12) + 2) }, { history: true })}><Plus size={14} aria-hidden="true" />{t('Columns')}</button>
      <button type="button" className="apps-tool" disabled={!editable} onClick={() => void copySelection()} aria-label={t('Copy cells')} title={t('Copy cells')}><ClipboardCopy size={16} aria-hidden="true" /></button>
      <button type="button" className="apps-tool" disabled={!editable} onClick={() => void pasteSelection()} aria-label={t('Paste cells')} title={t('Paste cells')}><ClipboardPaste size={16} aria-hidden="true" /></button>
      <button type="button" className="apps-tool" aria-pressed={showCharts} onClick={() => { setShowCharts(value => !value); setPanel(null); }}><BarChart3 size={16} aria-hidden="true" />{t('Charts')}</button>
      <button type="button" className="apps-tool" onClick={() => setFunctionsOpen(true)} aria-label={t('Functions')} title={t('Functions')}><Sigma size={16} aria-hidden="true" /><span>{t('Functions')}</span></button>
      <button type="button" className="apps-tool" onClick={exportCsv}><Download size={16} aria-hidden="true" />{t('CSV')}</button>
      <button type="button" className="apps-tool" disabled={!editable} onClick={() => fileInput.current?.click()}><Upload size={16} aria-hidden="true" />{t('Import CSV')}</button>
      <input ref={fileInput} type="file" className="sr-only" accept=".csv,text/csv" aria-hidden="true" tabIndex={-1} onChange={importCsv} />
      {panel === 'comments' && <span className="sheet-selected-hint">{t('Commenting on {cell}', { cell: rangeLabel(selected.key, focusKey) })}</span>}
    </div>
    <div className="sheet-formula-dock">
      <div className="sheet-formula-bar">
        <span className="sheet-cell-name" aria-label={t('Selected cell')}>{rangeLabel(selected.key, focusKey)}</span>
        <span className="sheet-fx" aria-hidden="true">fx</span>
        <input className="v-field" value={editValue} disabled={!editable} aria-label={t('Formula or value for {cell}', { cell: selected.key })} placeholder={t('Enter a value or =formula')}
          onBlur={() => endSession()}
          onChange={event => updateRaw(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); endSession(); moveSelection(1, 0); } else if (event.key === 'Escape') { event.preventDefault(); cancelCellEdit(); } }} />
        <button type="button" className="apps-icon-btn sheet-formula-help" onClick={() => setFunctionsOpen(true)} aria-label={t('Functions')} title={t('Functions')}><HelpCircle size={17} aria-hidden="true" /></button>
      </div>
      {fuzzyHints.length > 0 && <div className="sheet-formula-hints" role="listbox" aria-label={t('Function suggestions')}>
        {fuzzyHints.map(name => <button key={name} type="button" role="option" aria-selected={false} onMouseDown={event => event.preventDefault()} onClick={() => { const next = applyFunctionSuggestion(editValue, name); updateRaw(next); }}>{name}</button>)}
      </div>}
      {errorHelp && <div className="sheet-error-help" role="status"><HelpCircle size={15} aria-hidden="true" /><span>{t(errorHelp)}</span></div>}
      {activeFilter && <div className="sheet-filter-bar" role="status">
        <Filter size={15} aria-hidden="true" />
        <span>{t('Filter: {column} = {value}', { column: colName(activeFilter.col), value: activeFilter.value })}</span>
        <button type="button" onClick={clearFilter} aria-label={t('Clear filter')}><X size={15} aria-hidden="true" /></button>
      </div>}
    </div>
    <div className={`sheet-layout ${panel || chartPanelVisible ? 'has-side' : ''}`}>
      <div className="sheet-grid-wrap">
        <div className="sheet-grid-scroll" role="grid" aria-label={activeSheet.name} onKeyDown={onGridKeyDown}>
          <table className="sheet-grid">
            <thead><tr><th className="sheet-corner" aria-hidden="true" /><>{COLS.slice(0, cols).map((col, c) => <th key={col} data-active={c >= box.c1 && c <= box.c2 || undefined}>{col}</th>)}</></tr></thead>
            <tbody>
              {visibleRows.map(r => <tr key={r}>
                <th scope="row" data-active={r >= box.r1 && r <= box.r2 || undefined}>{r + 1}</th>
                {COLS.slice(0, cols).map((_, c) => {
                  const key = cellKey(r, c);
                  const cell = activeSheet.cells?.[key];
                  const isAnchor = selected.key === key;
                  const inRange = r >= box.r1 && r <= box.r2 && c >= box.c1 && c <= box.c2;
                  const rawValue = sheetValues[key] !== undefined ? sheetValues[key] : cell?.v;
                  const displayValue = cell?.f && sheetValues[key] === undefined ? '' : rawValue;
                  const display = formatCellValue(displayValue === undefined || displayValue === null ? '' : displayValue, cell, locale);
                  const error = Boolean(cell?.f && formulaErrorHelp(String(display)));
                  const isEditing = editingCell === key;
                  const cellStyle = { textAlign: cell?.align || 'left', fontWeight: cell?.bold ? 600 : undefined, fontStyle: cell?.italic ? 'italic' : undefined, textDecoration: cell?.underline ? 'underline' : undefined, color: cell?.color || undefined };
                  return <td key={key} data-selected={isAnchor || undefined} data-in-range={inRange && !isAnchor || undefined} data-error={error || undefined}
                    data-frozen={r === 0 && Boolean(activeSheet.frozenRows) || c === 0 && Boolean(activeSheet.frozenCols) || undefined}
                    data-fill={cell?.fill || undefined} style={{ ...(cell?.fill ? { '--cell-fill': cell.fill } : {}), ...(c === 0 && activeSheet.frozenCols ? { position: 'sticky', left: 44, zIndex: 1 } : {}) }}>
                    {isEditing ? <input autoFocus value={editValue} disabled={!editable} aria-label={t('Cell {cell}', { cell: key })} style={cellStyle}
                      onChange={event => updateRaw(event.target.value)} onKeyDown={inlineKeyDown}
                      onBlur={() => { if (editingCell === key) { setEditingCell(null); endSession(); } }} />
                      
                      : <button type="button" tabIndex={-1} style={cellStyle} onClick={event => selectCell(activeSheet, key, event.shiftKey)} onDoubleClick={() => startEditing(key)}>{display}</button>}
                  </td>;
                })}
              </tr>)}
            </tbody>
          </table>
        </div>
        <div className="sheet-tabs" role="tablist" aria-label={t('Worksheets')}>
          {content.sheets.map(sheet => <button key={sheet.id} type="button" role="tab" aria-selected={sheet.id === activeSheet.id} data-active={sheet.id === activeSheet.id || undefined}
            onClick={() => switchActiveSheet(sheet)}>
            {sheet.color && <span className="sheet-tab-dot" style={{ background: sheet.color }} aria-hidden="true" />}{sheet.name}
          </button>)}
          {editable && <button type="button" className="sheet-tab-add" onClick={addSheet} aria-label={t('Add worksheet')}><Plus size={15} aria-hidden="true" /></button>}
          {editable && <div className="sheet-tab-edit">
            <label className="sr-only" htmlFor="sheet-name">{t('Worksheet name')}</label>
            <input id="sheet-name" value={activeSheet.name} maxLength={80} onChange={event => renameActiveSheet(event.target.value)}
              onBlur={() => { endSession(); if (!activeSheet.name.trim()) updateSheet({ name: `Sheet ${tabIndex + 1}` }, { history: true }); }}
              aria-label={t('Worksheet name')} />
            <button type="button" onClick={() => moveSheet(-1)} aria-label={t('Move worksheet left')}><ChevronLeft size={15} aria-hidden="true" /></button>
            <button type="button" onClick={() => moveSheet(1)} aria-label={t('Move worksheet right')}><ChevronRight size={15} aria-hidden="true" /></button>
            <button type="button" onClick={duplicateSheet} aria-label={t('Duplicate worksheet')}><Copy size={14} aria-hidden="true" /></button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><button type="button" aria-label={t('Worksheet color')} title={t('Worksheet color')}><Palette size={14} aria-hidden="true" /></button></DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="files-action-menu sheet-palette-menu">
                <DropdownMenuLabel className="files-action-menu-label">{t('Worksheet color')}</DropdownMenuLabel>
                {sheetPalette.map(color => <DropdownMenuItem key={color.label} onSelect={() => updateSheet({ color: color.value || undefined }, { history: true })}>
                  <span className="sheet-swatch" style={{ background: color.value || 'transparent' }} aria-hidden="true" />{t(color.label)}
                  {String(activeSheet.color || '') === color.value && <Check size={14} aria-hidden="true" />}
                </DropdownMenuItem>)}
              </DropdownMenuContent>
            </DropdownMenu>
            <button type="button" disabled={content.sheets.length <= 1} onClick={removeSheet} aria-label={t('Delete worksheet')}><Trash2 size={14} aria-hidden="true" /></button>
          </div>}
        </div>
      </div>
      {chartPanelVisible && <aside className="apps-side-panel sheet-charts-panel" aria-label={t('Charts')}>
        <header><h2><BarChart3 size={17} aria-hidden="true" />{t('Charts')}</h2><button type="button" className="apps-icon-btn" onClick={() => setShowCharts(false)} aria-label={t('Close')}><X size={18} aria-hidden="true" /></button></header>
        <div className="apps-side-scroll">
          {editable && <div className="sheet-chart-form">
            <label>{t('Chart title')}<input className="v-field" value={chartTitle} onChange={event => setChartTitle(event.target.value)} placeholder={t('Spending')} /></label>
            <label>{t('Data range')}<input className="v-field" value={chartRange} onChange={event => setChartRange(event.target.value.toUpperCase())} placeholder="A1:B5" /></label>
            <label>{t('Chart type')}<select className="v-field" value={chartType} onChange={event => setChartType(event.target.value)}><option value="bar">{t('Bar chart')}</option><option value="line">{t('Line chart')}</option><option value="pie">{t('Pie chart')}</option></select></label>
            <ProductAction variant="primary" onClick={addChart}><Plus size={15} aria-hidden="true" />{t('Add chart')}</ProductAction>
          </div>}
          {(activeSheet.charts || []).map(chart => <article key={chart.id} className="sheet-chart-card">
            <header><strong>{chart.title}</strong><button type="button" onClick={() => removeChart(chart.id)} aria-label={t('Delete chart')}><Trash2 size={14} aria-hidden="true" /></button></header>
            <ChartSvg chart={chart} sheet={activeSheet} values={sheetValues} t={t} />
            <span className="apps-muted">{chart.range}</span>
          </article>)}
          {!(activeSheet.charts || []).length && !editable && <p className="apps-muted">{t('No charts yet.')}</p>}
        </div>
      </aside>}
      {panel === 'comments' && <CommentsPanel itemId={itemId} client={client} queryRoot={queryRoot} t={t} locale={locale} currentUid={account?.id} activeBlockId={selected.key} describeBlock={id => t('Cell {cell}', { cell: id })} onClose={() => setPanel(null)} />}
      {panel === 'history' && <VersionHistoryPanel itemId={itemId} client={client} onRestored={restored} t={t} locale={locale} onClose={() => setPanel(null)} />}
    </div>
    <ResourceShareDialog open={shareOpen} onOpenChange={setShareOpen} item={query.data.item} workspaceId={ctx?.workspaceId} accountId={account?.id} t={t} locale={locale} />
    <Dialog open={functionsOpen} onOpenChange={setFunctionsOpen}>
      <DialogContent className="files-dialog sheet-functions-dialog">
        <DialogHeader><DialogTitle>{t('Functions')}</DialogTitle><DialogDescription>{t('Use standard spreadsheet syntax in the formula bar, for example =SUM(A1:A5) or =SUMIF(A1:A5,">10",B1:B5).')}</DialogDescription></DialogHeader>
        <div className="sheet-functions-scroll">
          {formulaGroups.map(group => <section key={group.label}>
            <h3>{t(group.label)}</h3>
            <p>{t(group.description)}</p>
            <div className="sheet-function-list">{group.functions.map(name => <code key={name}>{name}</code>)}</div>
          </section>)}
          <section>
            <h3>{t('Formula error help')}</h3>
            <p>{t('Errors stay as spreadsheet codes and explain themselves in plain language when the cell is selected.')}</p>
            <div className="sheet-function-list">{['#DIV/0!', '#NAME?', '#VALUE!', '#REF!', '#CIRCULAR!', '#NUM!', '#N/A'].map(code => <code key={code}>{code}</code>)}</div>
          </section>
        </div>
        <DialogFooter className="files-dialog-actions"><ProductAction variant="primary" type="button" onClick={() => setFunctionsOpen(false)}>{t('Close')}</ProductAction></DialogFooter>
      </DialogContent>
    </Dialog>
  </div>;
}
