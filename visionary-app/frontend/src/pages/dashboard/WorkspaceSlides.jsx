import { workspacePeople } from '@/lib/workspacePresence';
import { flushAuthoring } from '@/lib/sheetSlideWrite';
import { libraryItems } from '@/lib/workspaceLibrary';
import { useEffect, useMemo, useRef, useState } from 'react';
import { sheetSourcePath } from '@/lib/sheetFormat';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft, BarChart3, Bold, Check, ChevronDown, ChevronLeft, ChevronRight, Copy, Droplet, EyeOff, FileText, FileUp, Film, Folder, FolderOpen, Highlighter, History, Image as ImageIcon, Italic,
  Keyboard, LayoutGrid, LayoutTemplate, Link as LinkIcon, List, ListOrdered, Maximize2, MessageSquare, MonitorPlay, MoreHorizontal, MousePointer2, Music, Paintbrush, Pause, Play, Plus,
  Presentation, Printer, RotateCcw, RotateCw, Search, Share2, Shapes, SlidersHorizontal, Table2, Timer, Trash2, Type, Underline, Upload, X,
  ZoomIn, ZoomOut,
} from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { workspaceAppsCopy } from '@/lib/workspaceAppsCopy';
import { createWorkspaceAppsClient } from '@/services/workspaceAppsClient';
import { createWorkspaceFilesClient } from '@/services/workspaceFilesClient';
import { cacheSlideViewPreference, readSlideViewPreference } from '@/services/continuityCache';
import ProductAction from '@/components/ui/ProductAction';
import {
  CommentsPanel, downloadBlob, FilesPickerDialog, formatWhen, LibraryControls, LibraryCreateMenu, ResourceShareDialog, RowTime, useNativeItem, VersionHistoryPanel,
} from '@/components/dashboard/WorkspaceAppsShared';
import {
  EditorPresentation, EditorHistory, EditorToolAction, EditorToolbar, EditorToolPanel,
} from '@/components/dashboard/EditorToolPanel';
import { DocumentCommandIcon, DocumentMenuBar, DocumentMenuSearch, shortcutHelpGroups } from '@/components/dashboard/DocumentMenuBar';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  CHART_TYPE_OPTIONS, LEGACY_CHART_TYPES, LEGACY_SHAPES, LEGACY_THEME_FONTS, SLIDE_ANIMATION_TRIGGERS, SLIDE_ANIMATIONS, SLIDE_ARROWS,
  SLIDE_AUTOFIT_OPTIONS, SLIDE_BASELINES, SLIDE_BULLET_STYLES, SLIDE_HEIGHT, SLIDE_LAYOUTS, SLIDE_LINE_PATHS, SLIDE_NUMBER_STYLES,
  SLIDE_SHAPE_OPTIONS, SLIDE_TEMPLATES, SLIDE_THEME_FONTS, SLIDE_THEMES, SLIDE_TRANSITION_DIRECTIONS, SLIDE_TRANSITIONS, SLIDE_WIDTH,
  TABLE_LIMITS, alignElements, animationStepFor, animationTriggerFor, applySlideLayout, applyTableCellStyle,
  arrowheadPoints, autoAdvanceForStep, autofitElementHeight, autofitTextSize, buildSlideHtmlExport, buildSlideOutline, centerElementsOnPage,
  clearTableCellStyles, createLayoutElements, createTableElement, createTemplateDeck, customThemeFrom, decorateListText, distributeElements,
  distributeTableColumns, distributeTableRows, duplicateDeckContent, duplicateElements, effectiveShapeId, elementAnimationFor, elementsInMarquee,
  expandGroupSelection, fontFamilyFor, formatElapsed, groupElements, hasEntranceAnimations, hasVisibleSlides, insertTableColumnAt, insertTableRowAt,
  layoutFor, lineGeometry, maxAnimationStep, mediaLabelFor, mergeTableCells, nextVisibleSlideIndex, normalizeAnimation, normalizeAnimationTrigger, normalizeArrow,
  normalizeAutofit, normalizeBaseline, normalizeCellRange, normalizeCustomThemes, normalizeLinePath, normalizeListStyle, normalizeSlideDeck,
  normalizeSlideViewMode, normalizeTable, orderElements, parseChartElement, parseMediaEmbed, pasteElements, presentPosition, presentStartIndex,
  recolorDeckForTheme, removeTableColumnAt, removeTableRowAt, reorderSlides, rotateElements,
  shapeFillRule, shapeOptionForId, shapeRadius, shapeSvgPath, shapeSvgPoints, slideBackgroundPalette, slideShowsNumber,
  slideSummaryTitle, slideTransitionFor, stepPresentIndex, stepSlideZoom, tableCellKey, tableCellStyleFor, tableCoveredCells, tableMergeAt,
  tableRowsOf, templateFor, themeFontFamily, themeFor, ungroupElements, unmergeTableCells, updateTableCell,
  visibleElementIdsForStep, visibleSlideIndexes,
} from '@/lib/slideFormat';
import {
  buildSlideOdp, buildSlidePdf, buildSlidePptx, buildSlideSvgSlides, buildSlideTextExport, createStoredZip, renderSlideDeckRaster, slideExportMime,
} from '@/lib/slideExport';
import { isImportableSlideFile, parseSlideDeck, SlideImportError, slideImportFormat, SLIDE_IMPORT_LIMITS } from '@/lib/slideImport';
import { deviceImportCopy } from '@/lib/deviceImportCopy';
import { buildSlideCommands, buildSlideMenus, SLIDE_INSERT_CHART_IDS, SLIDE_VISIONARY_EXPORTS, SLIDE_ZOOMS, SLIDE_ZOOM_LABELS } from '@/lib/slideCommands';
import { commandState, matchesShortcut, shortcutLabel } from '@/lib/documentCommands';
import { moveConsent } from '@/lib/fileMoveReview';
import {
  blobToDataUrl, linkedChartPatch, loadEmbeddedMediaBlob, loadSheetWorkbook, mediaKindForFile, normalizeSheetContent,
  resolveLinkedSheetChart, sheetChartOptions, sheetChartTypeToSlide,
} from '@/lib/slideInterconnect';
import { conversationName, sortConversations } from '@/lib/messageFormat';
import '@/styles/workspace-apps.css';
import '@/styles/document-suite.css';
import '@/styles/slides-google-material3.css';
import { SearchField, StateMessage, WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';

const W = SLIDE_WIDTH, H = SLIDE_HEIGHT;
const LEGACY_SHAPE_SET = new Set(LEGACY_SHAPES);
const LEGACY_CHART_SET = new Set(LEGACY_CHART_TYPES);
const LEGACY_FONT_SET = new Set(LEGACY_THEME_FONTS);

function clampValue(value, min, max) { return Math.max(min, Math.min(max, value)); }
function cssColor(value, fallback) { return /^#[0-9a-f]{6}$/i.test(String(value || '')) ? String(value) : fallback; }
function readableText(hex) {
  const value = /^#[0-9a-f]{6}$/i.test(String(hex || '')) ? parseInt(String(hex).slice(1), 16) : 0;
  const r = (value >> 16) & 255, g = (value >> 8) & 255, b = value & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? '#1d1d1f' : '#ffffff';
}
function safeFileName(name) { return (String(name || 'presentation').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim() || 'presentation').slice(0, 120); }
// When the files service is unavailable the deck title is saved in content with
// titleOverride; keep that display name across reloads instead of the stale item name.
function deckDisplayTitle(deck, itemName, fallback = 'Presentation') { return deck?.titleOverride && deck?.title ? deck.title : (itemName || deck?.title || fallback); }
function isFilesServiceUnavailable(error) {
  if (!error) return false;
  return [404, 405, 501, 503].includes(error.status) || ['files_unavailable', 'computer_files_503'].includes(error.code);
}
function presenceInitials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
function presenceModeLabel(mode, t) {
  if (mode === 'commenting') return t('Commenting');
  if (mode === 'viewing') return t('Viewing');
  return t('Editing');
}
function elementTypeLabel(type, t) {
  return t({ text: 'Text', shape: 'Shape', image: 'Image', chart: 'Chart', table: 'Table', line: 'Line' }[type] || 'Object');
}
function slideLabels(t) {
  return {
    title: t('Title'), subtitle: t('Subtitle'), body: t('Add text'), left: t('Column heading'), right: t('Column heading'),
    'left-body': t('Add details'), 'right-body': t('Add details'), quote: t('Add a quote'), author: t('Author'), number: '01', caption: t('Add a caption'),
  };
}
function newTextElement(theme, text = '') { return { id: crypto.randomUUID(), type: 'text', x: 140, y: 220, w: 640, h: 140, text, size: 32, weight: 500, color: theme?.foreground || '#1d1d1f', align: 'left' }; }
function newShapeElement(theme, kind = 'rect') {
  const option = shapeOptionForId(kind);
  const base = option?.base || option?.id || 'rect';
  const patch = option?.base ? { shape: base, shapeVariant: option.id } : { shape: base };
  return { id: crypto.randomUUID(), type: 'shape', ...patch, x: 180, y: 240, w: 340, h: 220, fill: theme?.accent || '#0071e3', color: '#ffffff', radius: shapeRadius(kind), text: '' };
}
function newChartElement(theme, chartType = 'bar') {
  return { id: crypto.randomUUID(), type: 'chart', chartType, x: 160, y: 200, w: 600, h: 340, labels: 'A,B,C', values: '12,24,18', fill: theme?.accent || '#0071e3', title: '', showLegend: true, showValues: false, gridlines: true };
}
function newImageElement() { return { id: crypto.randomUUID(), type: 'image', itemId: null, x: 300, y: 170, w: 480, h: 320, alt: '', fit: 'contain' }; }
function storedSlideViewMode() {
  return normalizeSlideViewMode(readSlideViewPreference());
}

function SlideFileImage({ itemId, src, filesClient, client, deckItemId, alt, fit = 'contain', radius = '0', decorative = false, t }) {
  const [url, setUrl] = useState(''); const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true, objectUrl = '';
    setUrl(''); setFailed(false);
    if (!itemId || src || decorative) return undefined;
    loadEmbeddedMediaBlob({ client, filesClient, deckItemId, itemId })
      .then(blob => { if (!alive) return; objectUrl = URL.createObjectURL(blob); setUrl(objectUrl); })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [itemId, src, client, filesClient, deckItemId, decorative]);
  if (src) return <img src={src} alt={alt || ''} draggable={false} style={{ objectFit: fit, borderRadius: radius }} />;
  if (!itemId) return <div className="slide-image-empty"><ImageIcon size={28} aria-hidden="true" /><span>{t('No image selected')}</span></div>;
  if (decorative) return <div className="slide-image-empty slide-image-decorative"><ImageIcon size={26} aria-hidden="true" /><span>{alt || t('Image')}</span></div>;
  if (failed) return <div className="slide-image-empty"><ImageIcon size={28} aria-hidden="true" /><span>{t('Image unavailable')}</span></div>;
  if (!url) return <div className="slide-image-empty"><span>{t('Loading…')}</span></div>;
  return <img src={url} alt={alt || ''} draggable={false} style={{ objectFit: fit, borderRadius: radius }} />;
}

function ShapeGraphic({ shape, fill, stroke, strokeWidth = 0, lineStyle = 'solid', linePath = 'straight', startArrow = 'none', endArrow = 'none', radius = '0', theme }) {
  const kind = shape || 'rect';
  const safeFill = fill || theme?.accent || '#0071e3';
  const hasBorder = strokeWidth > 0 && Boolean(stroke);
  const borderProps = hasBorder ? { stroke, strokeWidth, vectorEffect: 'non-scaling-stroke' } : {};
  const dash = lineStyle === 'dashed' ? '8 6' : lineStyle === 'dotted' ? '2 5' : undefined;
  if (kind === 'line') {
    const geometry = lineGeometry(linePath);
    const color = stroke || fill || theme?.accent || '#0071e3';
    const width = Math.max(2, strokeWidth || 4);
    const start = arrowheadPoints(startArrow, geometry.start), end = arrowheadPoints(endArrow, geometry.end);
    return <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="slide-shape-svg" aria-hidden="true">
      <path d={geometry.d} fill="none" stroke={color} strokeWidth={width} vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round" strokeDasharray={dash} />
      {start && <polygon points={start} fill={color} />}
      {end && <polygon points={end} fill={color} />}
    </svg>;
  }
  if (kind === 'circle') {
    return <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet" className="slide-shape-svg" aria-hidden="true">
      <circle cx="50" cy="50" r="48" fill={safeFill} {...borderProps} strokeDasharray={dash} />
    </svg>;
  }
  if (kind === 'ellipse') {
    return <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="slide-shape-svg" aria-hidden="true">
      <ellipse cx="50" cy="50" rx="48" ry="48" fill={safeFill} {...borderProps} strokeDasharray={dash} />
    </svg>;
  }
  if (kind === 'rect' || kind === 'pill') {
    const rx = kind === 'pill' ? 50 : clampValue(parseInt(radius || '0', 10) || 0, 0, 50);
    return <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="slide-shape-svg" aria-hidden="true">
      <rect x="2" y="2" width="96" height="96" rx={rx} ry={rx} fill={safeFill} {...borderProps} strokeDasharray={dash} />
    </svg>;
  }
  const points = shapeSvgPoints(kind), path = shapeSvgPath(kind);
  if (path) return <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="slide-shape-svg" aria-hidden="true">
    <path d={path} fill={safeFill} fillRule={shapeFillRule(kind) || 'nonzero'} {...borderProps} strokeDasharray={dash} />
  </svg>;
  if (points) return <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="slide-shape-svg" aria-hidden="true">
    <polygon points={points} fill={safeFill} {...borderProps} strokeDasharray={dash} />
  </svg>;
  return <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="slide-shape-svg" aria-hidden="true"><rect x="2" y="2" width="96" height="96" rx="8" fill={safeFill} {...borderProps} /></svg>;
}

function ShapeGlyph({ kind }) {
  return <span className="slide-shape-glyph" aria-hidden="true"><ShapeGraphic shape={kind} fill="currentColor" theme={{}} /></span>;
}

function MediaEmbedView({ el, t, interactive = false, posterOnly = false, filesClient = null, client = null, deckItemId = null }) {
  const kind = el.mediaKind === 'audio' ? 'audio' : 'video';
  const kindLabel = kind === 'audio' ? t('Audio') : t('Video');
  const label = mediaLabelFor(el, kindLabel);
  const fileItemId = el.itemId && !el.src ? el.itemId : null;
  const media = el.src ? parseMediaEmbed(el.src) : null;
  const [blobUrl, setBlobUrl] = useState(''); const [failed, setFailed] = useState(false); const [loading, setLoading] = useState(false);
  useEffect(() => {
    let alive = true, objectUrl = '';
    setBlobUrl(''); setFailed(false); setLoading(false);
    if (!fileItemId || posterOnly) return undefined;
    setLoading(true);
    loadEmbeddedMediaBlob({ client, filesClient, deckItemId, itemId: fileItemId })
      .then(blob => { if (!alive) return; objectUrl = URL.createObjectURL(blob); setBlobUrl(objectUrl); setLoading(false); })
      .catch(() => { if (alive) { setFailed(true); setLoading(false); } });
    return () => { alive = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [fileItemId, client, filesClient, deckItemId, posterOnly]);
  if (fileItemId) {
    if (posterOnly || failed || loading || !blobUrl) {
      return <div className="slide-media-empty slide-media-poster" data-kind={el.mediaKind} data-source="files">
        {kind === 'audio' ? <Music size={posterOnly ? 24 : 28} aria-hidden="true" /> : <Film size={posterOnly ? 24 : 28} aria-hidden="true" />}
        <span>{kindLabel}</span>
        <small>{failed ? t('Media unavailable') : loading ? t('Loading…') : label}</small>
        {failed && label !== kindLabel && <small>{label}</small>}
      </div>;
    }
    if (kind === 'audio') {
      return <div className="slide-media-audio">
        <Music size={22} aria-hidden="true" />
        <audio controls preload="metadata" src={blobUrl} style={{ pointerEvents: interactive ? 'auto' : 'none' }} />
      </div>;
    }
    return <video className="slide-media-video" controls preload="metadata" playsInline src={blobUrl} style={{ pointerEvents: interactive ? 'auto' : 'none' }} />;
  }
  if (!media || media.kind !== el.mediaKind) {
    return <div className="slide-media-empty">
      {el.mediaKind === 'audio' ? <Music size={28} aria-hidden="true" /> : <Film size={28} aria-hidden="true" />}
      <span>{el.mediaKind === 'audio' ? t('Audio') : t('Video')}</span>
      <small>{t('Paste a supported video or audio link.')}</small>
    </div>;
  }
  if (posterOnly) {
    return <div className="slide-media-empty slide-media-poster" data-kind={el.mediaKind}>
      {el.mediaKind === 'audio' ? <Music size={24} aria-hidden="true" /> : <Film size={24} aria-hidden="true" />}
      <span>{el.mediaKind === 'audio' ? t('Audio') : t('Video')}</span>
      <small>{String(el.alt || media.embedUrl || el.src).slice(0, 64)}</small>
    </div>;
  }
  if (media.provider === 'youtube' || media.provider === 'vimeo') {
    return <div className="slide-media-embed" data-provider={media.provider}>
      <iframe src={media.embedUrl} title={el.alt || media.title} loading="lazy" sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
        allow="accelerometer; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin"
        style={{ pointerEvents: interactive ? 'auto' : 'none' }} />
    </div>;
  }
  if (media.kind === 'audio') {
    return <div className="slide-media-audio">
      <Music size={22} aria-hidden="true" />
      <audio controls preload="metadata" src={media.src} style={{ pointerEvents: interactive ? 'auto' : 'none' }} />
    </div>;
  }
  return <video className="slide-media-video" controls preload="metadata" playsInline src={media.src} style={{ pointerEvents: interactive ? 'auto' : 'none' }} />;
}

function chartColors(fill) { return [fill || '#0071e3', '#34a853', '#f59e0b', '#8b5cf6', '#ec4899', '#06b6d4']; }

function ChartView({ el, theme, t }) {
  const { labels, values } = parseChartElement(el);
  const type = el.chartType || 'bar';
  const accent = el.fill || theme.accent || '#0071e3';
  const colors = chartColors(accent);
  const title = String(el.title || '').trim();
  const width = 400, height = 240;
  const titleNode = title ? <text x="12" y="18" fontSize="13" fontWeight="600" fill={theme.foreground}>{title}</text> : null;
  if (!values.length) return <div className="slide-chart-empty"><BarChart3 size={26} aria-hidden="true" /><span>{t('Add labels and numbers to draw the chart.')}</span></div>;
  const top = title ? 28 : 10;
  if (type === 'pie' || type === 'doughnut') {
    const total = values.reduce((sum, value) => sum + Math.abs(value), 0) || 1;
    const cx = 122, cy = 132, radius = 76, inner = type === 'doughnut' ? 42 : 0;
    let angle = -Math.PI / 2;
    const slices = values.map((value, index) => {
      const sweep = Math.abs(value) / total * Math.PI * 2, start = angle, end = angle + sweep; angle = end;
      const large = sweep > Math.PI ? 1 : 0, color = colors[index % 6];
      if (sweep >= Math.PI * 2 - 0.0001) return <circle key={index} cx={cx} cy={cy} r={(radius + inner) / 2} fill="none" stroke={color} strokeWidth={radius - inner} />;
      const x1 = cx + radius * Math.cos(start), y1 = cy + radius * Math.sin(start), x2 = cx + radius * Math.cos(end), y2 = cy + radius * Math.sin(end);
      const d = inner > 0
        ? `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${radius} ${radius} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} L ${(cx + inner * Math.cos(end)).toFixed(2)} ${(cy + inner * Math.sin(end)).toFixed(2)} A ${inner} ${inner} 0 ${large} 0 ${(cx + inner * Math.cos(start)).toFixed(2)} ${(cy + inner * Math.sin(start)).toFixed(2)} Z`
        : `M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${radius} ${radius} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;
      return <path key={index} d={d} fill={color} stroke={theme.background} strokeWidth="1.5" />;
    });
    const legend = el.showLegend === false ? null : values.slice(0, 5).map((value, index) => <g key={'legend-' + index}>
      <rect x="238" y={54 + index * 24} width="11" height="11" rx="2" fill={colors[index % 6]} />
      <text x="256" y={64 + index * 24} fontSize="12" fill={theme.foreground}>{(labels[index] || String(index + 1)).slice(0, 12)}{el.showValues ? ` · ${value}` : ''}</text>
    </g>);
    return <svg viewBox={`0 0 ${width} ${height}`} className="slide-el-chart" role="img" aria-label={title || t('Chart')}>{titleNode}{slices}{legend}</svg>;
  }
  const max = Math.max(...values.map(value => Math.abs(value)), 1), min = Math.min(...values, 0), span = Math.max(max - min, 1);
  const bottom = height - 32, left = 34, plotW = width - left - 16, plotH = bottom - top - 8;
  if (type === 'horizontalBar') {
    const rowH = plotH / Math.max(values.length, 1);
    return <svg viewBox={`0 0 ${width} ${height}`} className="slide-el-chart" role="img" aria-label={title || t('Chart')}>{titleNode}{values.map((value, index) => {
      const barW = Math.max(2, (Math.abs(value) / max) * (plotW - 48));
      const y = top + index * rowH + rowH * 0.18;
      return <g key={index}><text x={left + 36} y={y + rowH * 0.44} textAnchor="end" fontSize="11" fill={theme.foreground}>{(labels[index] || '').slice(0, 9)}</text>
        <rect x={left + 44} y={y} width={barW} height={rowH * 0.62} rx="5" fill={colors[index % 6]} />
        {el.showValues && <text x={left + 50 + barW} y={y + rowH * 0.44} fontSize="11" fontWeight="600" fill={theme.foreground}>{value}</text>}</g>;
    })}</svg>;
  }
  const yFor = value => bottom - ((value - min) / span) * plotH;
  const grid = el.gridlines === false ? null : [0, 0.5, 1].map(ratio => <line key={ratio} x1={left} y1={bottom - ratio * plotH} x2={width - 12} y2={bottom - ratio * plotH} stroke={theme.foreground} strokeOpacity=".12" />);
  if (type === 'line' || type === 'area') {
    const points = values.map((value, index) => `${(left + (index + 0.5) * (plotW / values.length)).toFixed(2)},${yFor(value).toFixed(2)}`);
    const area = type === 'area' ? <polygon points={`${left + 0.5 * (plotW / values.length)},${bottom} ${points.join(' ')} ${left + (values.length - 0.5) * (plotW / values.length)},${bottom}`} fill={accent} fillOpacity=".18" /> : null;
    return <svg viewBox={`0 0 ${width} ${height}`} className="slide-el-chart" role="img" aria-label={title || t('Chart')}>{titleNode}{grid}
      <line x1={left} y1={bottom} x2={width - 12} y2={bottom} stroke={theme.foreground} strokeOpacity=".22" />{area}
      <polyline fill="none" stroke={accent} strokeWidth="3" strokeLinejoin="round" points={points.join(' ')} />
      {values.map((value, index) => { const cx = left + (index + 0.5) * (plotW / values.length); return <g key={index}><circle cx={cx} cy={yFor(value)} r="4.5" fill={accent} />
        {el.showValues && <text x={cx} y={yFor(value) - 10} textAnchor="middle" fontSize="11" fontWeight="600" fill={theme.foreground}>{value}</text>}
        <text x={cx} y={height - 12} textAnchor="middle" fontSize="11" fill={theme.foreground}>{(labels[index] || '').slice(0, 8)}</text></g>; })}
    </svg>;
  }
  const slot = plotW / Math.max(values.length, 1);
  return <svg viewBox={`0 0 ${width} ${height}`} className="slide-el-chart" role="img" aria-label={title || t('Chart')}>{titleNode}{grid}
    <line x1={left} y1={bottom} x2={width - 12} y2={bottom} stroke={theme.foreground} strokeOpacity=".22" />
    {values.map((value, index) => {
      const barH = Math.max(2, (Math.abs(value) / max) * plotH);
      const x = left + index * slot + slot * 0.16, w = slot * 0.68;
      return <g key={index}><rect x={x} y={bottom - barH} width={w} height={barH} rx="5" fill={colors[index % 6]} />
        {el.showValues && <text x={x + w / 2} y={bottom - barH - 5} textAnchor="middle" fontSize="11" fontWeight="600" fill={theme.foreground}>{value}</text>}
        <text x={x + w / 2} y={height - 12} textAnchor="middle" fontSize="11" fill={theme.foreground}>{(labels[index] || '').slice(0, 8)}</text></g>;
    })}
  </svg>;
}

function TableView({ el, theme, interactive = false, selectedRange = null, editingCell = null, onCellPointerDown = null, onCellDoubleClick = null, onCellChange = null, onCellBlur = null }) {
  const table = normalizeTable(el);
  const rows = tableRowsOf(table);
  const covered = tableCoveredCells(table);
  const range = interactive && selectedRange ? normalizeCellRange(selectedRange, table) : null;
  const inRange = (r, c) => Boolean(range && r >= range.r && r <= range.r2 && c >= range.c && c <= range.c2);
  const headerFill = table.headerFill || theme.foreground;
  const fontScale = 100 / W;
  return <div className="slide-el-table-wrap" style={{ display: 'flex', flexDirection: 'column' }}>
    <table className="slide-el-table" style={{ fontSize: (((table.size || 20) * 100) / W) + 'cqw', color: table.color || theme.foreground, textAlign: table.align || 'left', tableLayout: 'fixed', '--slide-table-fill': table.fill || '#ffffff', '--slide-table-border': table.borderColor || '#d1d1d6', '--slide-table-border-width': `${table.borderWidth ?? 1}px`, '--slide-table-line-style': table.lineStyle || 'solid' }}>
      <colgroup>{table.colWidths.map((width, index) => <col key={index} style={{ width: `${width}%` }} />)}</colgroup>
      <tbody>
        {rows.map((row, r) => <tr key={r} style={{ height: `${table.rowHeights[r] || 100 / table.rows}%` }}>
          {row.map((cell, c) => {
            if (covered.has(tableCellKey(r, c))) return null;
            const header = table.header !== false && r === 0;
            const merge = table.merges.find(item => item.r === r && item.c === c);
            const style = tableCellStyleFor(table, r, c);
            const fill = style.fill || (header ? headerFill : (table.fill || '#ffffff'));
            const color = style.color || (header ? readableText(headerFill) : (table.color || theme.foreground));
            const borderColor = style.borderColor || table.borderColor || '#d1d1d6';
            const borderWidth = style.borderWidth !== undefined ? style.borderWidth : (table.borderWidth ?? 1);
            const isEditing = editingCell && editingCell.r === r && editingCell.c === c;
            const cellStyle = {
              background: fill, color,
              fontWeight: style.bold === true || (header && style.bold !== false) ? 700 : (table.weight || 500),
              fontStyle: style.italic ? 'italic' : 'normal',
              textDecoration: [style.underline ? 'underline' : '', style.strike ? 'line-through' : ''].filter(Boolean).join(' ') || 'none',
              textAlign: style.align || table.align || 'left',
              verticalAlign: style.verticalAlign || 'middle',
              fontSize: `${(style.size || table.size || 20) * fontScale}cqw`,
              border: `${borderWidth}px ${style.lineStyle || table.lineStyle || 'solid'} ${borderColor}`,
              padding: `${((table.cellPadding ?? 10) * fontScale).toFixed(3)}cqw`,
            };
            return <td key={c} data-header={header || undefined} data-row={r} data-col={c} data-selected={inRange(r, c) || undefined}
              rowSpan={merge?.rs > 1 ? merge.rs : undefined} colSpan={merge?.cs > 1 ? merge.cs : undefined} style={cellStyle}
              onPointerDown={event => { if (!interactive) return; event.stopPropagation(); if (onCellPointerDown) onCellPointerDown(r, c, event); }}
              onDoubleClick={event => { if (!interactive) return; event.stopPropagation(); if (onCellDoubleClick) onCellDoubleClick(r, c); }}>
              {isEditing && onCellChange
                ? <textarea className="slide-table-inline-input" autoFocus value={cell} maxLength={400} aria-label={`${String(r + 1)}, ${String(c + 1)}`}
                  onChange={event => onCellChange(r, c, event.target.value)} onBlur={() => onCellBlur?.()}
                  onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') { event.preventDefault(); event.currentTarget.blur(); } }}
                  onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()} />
                : cell}
            </td>;
          })}
        </tr>)}
      </tbody>
    </table>
  </div>;
}

function textStyleFor(el, theme) {
  const underline = el.underline ? 'underline' : '';
  const strike = el.strike ? 'line-through' : '';
  return {
    fontSize: (((autofitTextSize(el) || 32) * 100) / W) + 'cqw',
    fontWeight: el.weight || 500,
    fontStyle: el.italic ? 'italic' : 'normal',
    textDecoration: [underline, strike].filter(Boolean).join(' ') || 'none',
    fontFamily: fontFamilyFor(el.font || theme.font),
    lineHeight: el.lineHeight || 1.25,
    letterSpacing: el.letterSpacing !== undefined ? (((el.letterSpacing || 0) * 100) / W) + 'cqw' : undefined,
  };
}
function inlineTextStyleFor(el, theme, color, alignment, padding) {
  const style = textStyleFor(el, theme);
  return {
    ...style, color, textAlign: alignment, padding,
    '--slide-inline-family': style.fontFamily || 'inherit',
    '--slide-inline-size': style.fontSize,
    '--slide-inline-weight': style.fontWeight,
    '--slide-inline-leading': style.lineHeight,
    '--slide-inline-tracking': style.letterSpacing || 'normal',
    '--slide-inline-style': style.fontStyle,
  };
}

function TextBody({ el, t, liveLinks, hints }) {
  const text = decorateListText(el.text || '', el.list, el.listStyle, el.listStart);
  if (!text) {
    if (hints && el.placeholder) return <span className="slide-placeholder-hint">{t('Click to add text')}</span>;
    return null;
  }
  const baseline = normalizeBaseline(el.baseline);
  const baselineStyle = baseline === 'normal' ? undefined : { fontSize: '.72em', verticalAlign: baseline, lineHeight: 0.9 };
  const content = <span className="slide-el-text-content" style={{ background: el.highlight || undefined, boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone', ...baselineStyle }}>{text}</span>;
  if (liveLinks && el.link && /^(https?:|mailto:)/i.test(el.link)) {
    return <a className="slide-el-link" href={el.link} target="_blank" rel="noopener noreferrer" onClick={event => event.stopPropagation()}>{content}</a>;
  }
  return content;
}

function ElementView({ el, theme, filesClient, client = null, deckItemId = null, t, decorative = false, liveLinks = false, hints = false, tableProps = null, interactive = false, staticMedia = false }) {
  let content = null;
  if (el.type === 'text') {
    const style = textStyleFor(el, theme);
    content = <div className="slide-el-text" style={{ ...style, color: el.color || theme.foreground, textAlign: el.align || 'left', padding: (((el.padding || 0) * 100) / W) + 'cqw', justifyContent: el.verticalAlign === 'middle' ? 'center' : el.verticalAlign === 'bottom' ? 'flex-end' : 'flex-start', textShadow: el.shadow ? '0 2px 10px rgba(0, 0, 0, .28)' : undefined }}>
      <TextBody el={el} t={t} liveLinks={liveLinks} hints={hints} />
    </div>;
  } else if (el.type === 'shape' || el.type === 'line') {
    const kind = el.type === 'line' ? 'line' : effectiveShapeId(el);
    const fill = el.fill || theme.accent || '#0071e3';
    const textStyle = textStyleFor(el, theme);
    content = <div className="slide-el-shape-wrap" style={{ filter: el.shadow ? 'drop-shadow(0 8px 14px rgba(0, 0, 0, .25))' : undefined }}>
      <ShapeGraphic shape={kind} fill={fill} stroke={el.borderColor} strokeWidth={el.borderWidth || 0} lineStyle={el.lineStyle || 'solid'} linePath={el.linePath || 'straight'} startArrow={el.startArrow || 'none'} endArrow={el.endArrow || 'none'} radius={el.radius || shapeRadius(kind)} theme={theme} />
      <div className="slide-el-text slide-el-shape-text" style={{ ...textStyle, color: el.color || (kind === 'line' ? theme.foreground : readableText(fill)), textAlign: el.align || 'center', padding: '4%', textShadow: el.shadow ? '0 2px 10px rgba(0, 0, 0, .25)' : undefined }}>
        <TextBody el={el} t={t} liveLinks={false} hints={false} />
      </div>
    </div>;
  } else if (el.type === 'image') {
    content = el.mediaKind
      ? <div className="slide-el-media" style={{ borderRadius: el.radius || '0' }}><MediaEmbedView el={el} t={t} interactive={interactive} posterOnly={decorative || staticMedia} filesClient={filesClient} client={client} deckItemId={deckItemId} /></div>
      : <div className="slide-el-image" style={{ borderRadius: el.radius || '0' }}>
        <SlideFileImage itemId={el.itemId} src={el.src} filesClient={filesClient} client={client} deckItemId={deckItemId} alt={el.alt} fit={el.fit || 'contain'} radius={el.radius || '0'} decorative={decorative} t={t} />
      </div>;
  } else if (el.type === 'chart') {
    content = <ChartView el={el} theme={theme} t={t} />;
  } else if (el.type === 'table') {
    content = <TableView el={el} theme={theme} {...(tableProps || {})} />;
  }
  if (liveLinks && el.link && el.type !== 'text' && /^(https?:|mailto:)/i.test(el.link)) {
    return <a className="slide-el-link" href={el.link} target="_blank" rel="noopener noreferrer" onClick={event => event.stopPropagation()}>{content}</a>;
  }
  return content;
}

function SlideView({ slide, theme, filesClient, client = null, deckItemId = null, t, mini = false, decorative = false, presentStep = null, liveLinks = false, slideNumber = null, staticMedia = false }) {
  const shown = presentStep === null ? null : visibleElementIdsForStep(slide, presentStep);
  return <div className="slide-view" style={{ background: slide.background || theme.background, color: theme.foreground, fontFamily: themeFontFamily(theme) }}>
    {(slide.elements || []).map(el => {
      if (shown && !shown.has(el.id)) return null;
      const animation = elementAnimationFor(el);
      const animate = presentStep !== null && animation.effect !== 'none' && animationStepFor(el) <= presentStep;
      const style = {
        left: `${(el.x / W) * 100}%`, top: `${(el.y / H) * 100}%`, width: `${(el.w / W) * 100}%`, height: `${(el.h / H) * 100}%`,
        transform: el.rot ? `rotate(${el.rot}deg)` : undefined, opacity: el.opacity, '--slide-anim-duration': `${animation.duration}ms`, '--slide-anim-delay': `${animation.delay}ms`,
      };
      return <div key={el.id} className="slide-el slide-el-static" data-type={el.type} data-animate={animate ? animation.effect : undefined} style={style}>
        <ElementView el={el} theme={theme} filesClient={filesClient} client={client} deckItemId={deckItemId} t={t} mini={mini} decorative={decorative} liveLinks={liveLinks} interactive={liveLinks && Boolean(el.mediaKind)} staticMedia={staticMedia} />
      </div>;
    })}
    {slideNumber !== null && slideNumber !== undefined && <span className="slide-number" aria-hidden="true">{slideNumber}</span>}
  </div>;
}

function LayoutPreview({ layout, theme }) {
  return <span className="slide-layout-preview" style={{ background: theme.background }} aria-hidden="true">
    {layout.blocks.map((block, index) => <span key={block.role + index} className="slide-layout-block" data-role={block.role} data-image={block.role === 'image' || undefined}
      style={{ left: `${(block.x / W) * 100}%`, top: `${(block.y / H) * 100}%`, width: `${(block.w / W) * 100}%`, height: `${(block.h / H) * 100}%`, background: block.role === 'image' ? undefined : block.role === 'number' ? theme.accent : theme.foreground }} />)}
  </span>;
}

function Field({ label, children, className = '' }) {
  return <label className={`apps-field ${className}`}>{label}{children}</label>;
}
function PanelSection({ title, children, actions = null }) {
  return <section className="slide-section">
    <header><h3>{title}</h3>{actions}</header>
    <div className="slide-section-body">{children}</div>
  </section>;
}

function TemplateGalleryDialog({ open, onOpenChange, onPick, t, busy = false, returnFocus }) {
  const [category, setCategory] = useState('All');
  const categories = ['All', 'Work', 'Education', 'Personal'];
  const templates = useMemo(() => SLIDE_TEMPLATES.map(template => ({ template, deck: template.build() })), []);
  const visible = templates.filter(entry => category === 'All' || entry.template.category === category);
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="files-dialog slide-template-dialog" onCloseAutoFocus={event => {
      if (returnFocus?.current?.isConnected) { event.preventDefault(); returnFocus.current.focus(); }
    }}>
      <DialogHeader>
        <DialogTitle>{t('Template gallery')}</DialogTitle>
        <DialogDescription>{t('Choose a template to start a new presentation.')}</DialogDescription>
      </DialogHeader>
      <div className="slide-template-tabs" role="tablist" aria-label={t('Template categories')}>
        {categories.map(name => <button key={name} type="button" role="tab" aria-selected={category === name} onClick={() => setCategory(name)}>{t(name === 'All' ? 'All' : name)}</button>)}
      </div>
      <div className="slide-template-gallery" role="list">
        {visible.map(({ template, deck }) => <button key={template.id} type="button" role="listitem" className="slide-template-card" disabled={busy} onClick={() => onPick(template.id)}>
          <span className="slide-template-preview"><SlideView slide={deck.slides[0]} theme={themeFor(deck.theme)} filesClient={null} t={t} mini decorative /></span>
          <strong>{t(template.label)}</strong>
          <span>{t(template.category)}</span>
          <small>{t(template.description)}</small>
        </button>)}
      </div>
      <DialogFooter className="files-dialog-actions"><ProductAction variant="primary" type="button" onClick={() => onOpenChange(false)}>{t('Close')}</ProductAction></DialogFooter>
    </DialogContent>
  </Dialog>;
}

function slideImportErrorMessage(cause, t) {
  if (cause instanceof SlideImportError) {
    const messages = {
      unsupported: t('Choose a PowerPoint (.pptx) or OpenDocument (.odp) presentation.'),
      corrupt: t('This presentation could not be read. It may be damaged or in an unsupported format.'),
      limit: t('This presentation is too large to import.'),
      empty: t('This presentation has no slides to import.'),
      encoding: t('The presentation text could not be decoded.'),
      unsafe: t('This presentation contains unsafe content and cannot be imported.'),
    };
    return messages[cause.code] || t('Import failed.');
  }
  return cause?.message || t('Import failed.');
}

// Local-file import slot inside the shared picker. Mirrors the Sheets device
// import: parse on the client, then create a native deck. The original file
// never leaves the device.
function SlideDeckImport({ locale, t, client, onBusyChange, onImported }) {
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
      if (file.size > SLIDE_IMPORT_LIMITS.fileBytes) throw new SlideImportError('limit');
      if (slideImportFormat(file.name, file.type) === 'unknown') throw new SlideImportError('unsupported');
      const title = file.name.replace(/\.[^.]+$/, '').trim() || t('Untitled presentation');
      const { deck } = await parseSlideDeck(file, { name: file.name, mimeType: file.type, title, signal: controller.signal });
      controller.signal.throwIfAborted();
      const created = await client.appCreate('slides', title, deck, controller.signal);
      if (controller.signal.aborted) return;
      onImported?.(created);
    } catch (cause) {
      if (controller.signal.aborted) return;
      if (cause instanceof SlideImportError) setError(slideImportErrorMessage(cause, t));
      else if (cause?.status >= 400 && cause.status < 500) setError(copy.failed);
      else setError(copy.uncertain);
    } finally {
      if (!controller.signal.aborted) { pending.current = null; setBusy(false); onBusyChange?.(false); }
    }
  }
  return <div className="files-dialog-form slide-device-import">
    <input ref={input} hidden type="file" accept=".pptx,.odp,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.oasis.opendocument.presentation" onChange={choose} disabled={busy} />
    <ProductAction variant="secondary" disabled={busy} onClick={() => input.current?.click()}>
      <FileUp size={17} aria-hidden="true" />{busy ? copy.reading : copy.choose}
    </ProductAction>
    <p className="apps-muted" role="status">{busy ? copy.reading : t('PowerPoint (.pptx) and OpenDocument (.odp) files import as editable slides. Embedded images, charts and media are skipped. The original stays on your device.')}</p>
    {error && <p className="files-dialog-error" role="alert">{error}</p>}
  </div>;
}

function SlidesHome({ client, queryRoot, t, locale, filesClient, workspaceId, accountId }) {
  const [, setParams] = useSearchParams();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [importBusy, setImportBusy] = useState(false);
  const [layout, setLayout] = useState('grid');
  const [sort, setSort] = useState('modified');
  const starters = useMemo(() => SLIDE_TEMPLATES.slice(0, 4).map(template => ({ template, deck: template.build() })), []);
  const [homeTab, setHomeTab] = useState('recent');
  const [galleryOpen, setGalleryOpen] = useState(false);
  const galleryTrigger = useRef(null);
  const [renameTarget, setRenameTarget] = useState(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [emptyBinOpen, setEmptyBinOpen] = useState(false);
  const hasNativeLifecycle = typeof client.restoreItem === 'function' || typeof client.trashItem === 'function';
  const hasEmptyTrash = typeof client.emptyTrash === 'function';
  const listQuery = useQuery({
    queryKey: [...queryRoot, 'apps', 'slides', 'list'], retry: false,
    queryFn: ({ signal }) => client.appList('slides', {}, signal),
  });
  const binQuery = useQuery({
    queryKey: [...queryRoot, 'apps', 'slides', 'bin'], enabled: hasNativeLifecycle && homeTab === 'bin', retry: false,
    queryFn: ({ signal }) => client.appList('slides', { trash: 1 }, signal),
  });
  const activeQuery = homeTab === 'bin' ? binQuery : listQuery;
  const recentFirst = useWorkspace().ctx?.role === 'student' && (!listQuery.isSuccess || listQuery.data?.items?.length > 0);
  const items = libraryItems(activeQuery.data?.items, { search, sort, locale });
  async function createBlank() {
    if (busy) return;
    setBusy(true); setError('');
    try {
      const created = await client.appCreate('slides', t('Untitled presentation'), null);
      queryClient.setQueryData([...queryRoot, 'apps', 'item', created.item.id], created);
      void queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps', 'slides', 'list'] });
      setParams({ item: created.item.id });
    } catch (cause) { setError(cause?.message || t('Could not create a presentation.')); }
    finally { setBusy(false); }
  }
  async function createFromTemplate(templateId) {
    if (busy) return;
    const template = templateFor(templateId); if (!template) return;
    setBusy(true); setError('');
    try {
      const created = await client.appCreate('slides', t(template.label), createTemplateDeck(templateId, t(template.label)));
      queryClient.setQueryData([...queryRoot, 'apps', 'item', created.item.id], created);
      void queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps', 'slides', 'list'] });
      setGalleryOpen(false); setParams({ item: created.item.id });
    } catch (cause) { setError(cause?.message || t('Could not create a presentation.')); }
    finally { setBusy(false); }
  }
  async function renameItem() {
    if (!renameTarget) return;
    const next = renameDraft.trim();
    if (!next) { setError(t('A presentation name is required.')); return; }
    setBusy(true); setError('');
    try {
      await client.renameItem(renameTarget.id, next);
      await queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps', 'slides'] });
      queryClient.setQueryData([...queryRoot, 'apps', 'item', renameTarget.id], previous => previous ? { ...previous, item: { ...previous.item, name: next } } : previous);
      setRenameTarget(null);
    } catch (cause) { setError(cause?.message || t('Could not rename the presentation.')); }
    finally { setBusy(false); }
  }
  async function moveToBin(id) {
    setBusy(true); setError('');
    try {
      if (typeof client.trashItem === 'function') await client.trashItem(id);
      await queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps', 'slides'] });
    } catch (cause) { setError(cause?.message || t('Could not move this presentation to the bin.')); }
    finally { setBusy(false); }
  }
  async function restoreItem(id) {
    setBusy(true); setError('');
    try {
      await client.restoreItem(id);
      await queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps', 'slides'] });
    } catch (cause) { setError(cause?.message || t('Could not restore this presentation.')); }
    finally { setBusy(false); }
  }
  async function deleteForever() {
    if (!deleteTarget) return;
    setBusy(true); setError('');
    try {
      await client.deleteItemForever(deleteTarget.id);
      await queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps', 'slides'] });
      setDeleteTarget(null);
    } catch (cause) { setError(cause?.message || t('Could not delete this presentation permanently.')); }
    finally { setBusy(false); }
  }
  async function emptyBin() {
    setBusy(true); setError('');
    try {
      await client.emptyTrash('slides');
      await queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps', 'slides'] });
      setEmptyBinOpen(false);
    } catch (cause) { setError(cause?.message || t('Could not empty the bin.')); }
    finally { setBusy(false); }
  }
  function openItem(id) { setParams({ item: id }); }
  function openImportedDeck(created) {
    queryClient.setQueryData([...queryRoot, 'apps', 'item', created.item.id], created);
    void queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps', 'slides', 'list'] });
    setImportOpen(false);
    setParams({ item: created.item.id });
  }
  async function importFromFiles(file) {
    if (importBusy) return;
    setImportBusy(true); setError('');
    try {
      const { blob } = await filesClient.content(file.id);
      const title = String(file.name || '').replace(/\.[^.]+$/, '').trim() || t('Untitled presentation');
      const { deck } = await parseSlideDeck(blob, { name: file.name, mimeType: file.mimeType, title });
      const created = await client.appCreate('slides', title, deck);
      openImportedDeck(created);
    } catch (cause) {
      setError(slideImportErrorMessage(cause, t));
    } finally { setImportBusy(false); }
  }
  return <div className="v-page v-apps-page v-slides-home" lang={locale}>
    <header className="slide-home-head">
      <div className="slide-home-title"><h1>{t('Slides')}</h1></div>
      <div className="slide-home-actions">
        <SearchField className="slide-home-search" label={t('Search in Slides')} value={search}
          onValueChange={setSearch} clearLabel={t('Clear search')} />
        <ProductAction variant="secondary" busy={importBusy} disabled={busy || importBusy} onClick={() => { setError(''); setImportOpen(true); }}><FileUp size={16} aria-hidden="true" />{importBusy ? t('Importing…') : t('Import')}</ProductAction>
        {recentFirst ? <LibraryCreateMenu t={t} triggerRef={galleryTrigger} busy={busy} blankLabel={t('Blank presentation')}
          onBlank={() => void createBlank()} onGallery={() => setGalleryOpen(true)} />
          : (search.trim() || homeTab !== 'recent') && <ProductAction variant="primary" busy={busy} disabled={busy} onClick={() => void createBlank()}><Plus size={16} aria-hidden="true" />{t('New')}</ProductAction>}
      </div>
    </header>
    {error && <p className="files-dialog-error" role="alert">{error}</p>}
    {!recentFirst && !search.trim() && homeTab === 'recent' && <section className="slide-home-start" aria-labelledby="slide-home-start-title">
      <div className="slide-home-section-head">
        <h2 id="slide-home-start-title">{t('Start a new presentation')}</h2>
        <button ref={galleryTrigger} type="button" className="slide-home-gallery-link" onClick={() => setGalleryOpen(true)}>{t('Template gallery')}</button>
      </div>
      <div className="slide-home-template-strip">
        <button type="button" className="slide-home-blank" onClick={() => void createBlank()} disabled={busy} aria-label={t('Blank presentation')}>
          <span className="slide-home-blank-preview" aria-hidden="true"><Plus size={24} strokeWidth={1.6} /></span>
          <span>{t('Blank presentation')}</span>
        </button>
        {starters.map(({ template, deck }) => <button key={template.id} type="button" className="slide-home-blank slide-home-template-card" disabled={busy} onClick={() => void createFromTemplate(template.id)}>
          <span className="slide-template-preview" aria-hidden="true">
            <SlideView slide={deck.slides[0]} theme={themeFor(deck.theme)} filesClient={null} t={t} mini decorative />
          </span>
          <span>{t(template.label)}</span>
        </button>)}
      </div>
    </section>}
    <section className="slide-home-recent" aria-labelledby="slide-home-recent-title">
      <div className="library-collection">
        <h2 className={hasNativeLifecycle ? 'sr-only' : undefined} id="slide-home-recent-title">{t('Presentation library')}</h2>
        {hasNativeLifecycle && <div className="slide-home-tabs" role="tablist" aria-label={t('Presentation library')}>
          <button type="button" role="tab" aria-selected={homeTab === 'recent'} onClick={() => setHomeTab('recent')}>{t('Recent')}</button>
          <button type="button" role="tab" aria-selected={homeTab === 'bin'} onClick={() => setHomeTab('bin')}>{t('Bin')}</button>
        </div>}
        {items.length > 0 && <LibraryControls {...{ t, sort, setSort, layout, setLayout }} />}
        {homeTab === 'bin' && hasEmptyTrash && <ProductAction variant="quiet" disabled={busy || items.length === 0} onClick={() => setEmptyBinOpen(true)}><Trash2 size={15} aria-hidden="true" />{t('Empty bin')}</ProductAction>}
      </div>
      {activeQuery.isPending && <WorkspaceSkeleton label={t('Loading…')} />}
      {activeQuery.isError && <StateMessage tone="error" title={t('Could not load items.')}>
        <ProductAction onClick={() => activeQuery.refetch()}>{t('Try again')}</ProductAction>
      </StateMessage>}
      {!activeQuery.isPending && !activeQuery.isError && items.length === 0 && <StateMessage
        icon={Presentation} illustration={search.trim() ? undefined : 'slides'}
        title={t(search.trim() ? 'No results' : homeTab === 'bin' ? 'Bin is empty' : 'No presentations yet')}
        detail={search.trim() ? t('Try a different search.') : homeTab === 'bin' ? t('Deleted presentations appear here.') : undefined} />}
      {!activeQuery.isPending && !activeQuery.isError && items.length > 0 && <ul className="apps-card-grid slide-home-grid" data-layout={layout} aria-label={homeTab === 'bin' ? t('Bin') : t('Recent')}>
        {items.map(item => <li key={item.id} className="slide-home-card">
          {homeTab === 'bin'
            ? <div className="apps-card">
              <span className="apps-card-icon" aria-hidden="true"><Presentation size={22} strokeWidth={1.75} /></span>
              <span className="apps-card-copy">
                <strong dir="auto">{item.name}</strong>
                <span>{t('In bin')}{item.trashedAt ? ` · ${formatWhen(item.trashedAt, locale)}` : ''}{item.shared ? ` · ${t('Shared')}` : ''}</span>
              </span>
            </div>
            : <button type="button" className="apps-card" onClick={() => openItem(item.id)}>
              <span className="apps-card-icon" aria-hidden="true"><Presentation size={22} strokeWidth={1.75} /></span>
              <span className="apps-card-copy">
                <strong dir="auto">{item.name}</strong>
                <span><RowTime value={item.updatedAt} locale={locale} describe={when => t('Edited {when}', { when })} />{item.shared ? ` · ${t('Shared')}` : ''}</span>
              </span>
            </button>}
          {homeTab === 'recent' && hasNativeLifecycle && <details className="slide-home-card-menu">
            <summary aria-label={t('More actions')} title={t('More actions')}><MoreHorizontal size={17} aria-hidden="true" /></summary>
            <div role="menu" aria-label={t('More actions')}>
              <button type="button" role="menuitem" disabled={busy || typeof client.renameItem !== 'function'} onClick={() => { setRenameDraft(item.name); setRenameTarget(item); }}><Type size={14} aria-hidden="true" />{t('Rename')}</button>
              <button type="button" role="menuitem" disabled={busy} onClick={() => { setRenameTarget(null); void moveToBin(item.id); }}><Trash2 size={14} aria-hidden="true" />{t('Move to bin')}</button>
            </div>
          </details>}
          {homeTab === 'bin' && <div className="slide-home-bin-actions">
            <ProductAction variant="quiet" disabled={busy} onClick={() => void restoreItem(item.id)}>{t('Restore')}</ProductAction>
            <ProductAction variant="quiet" disabled={busy} onClick={() => setDeleteTarget(item)}>{t('Delete forever')}</ProductAction>
          </div>}
        </li>)}
      </ul>}
    </section>
    <TemplateGalleryDialog open={galleryOpen} onOpenChange={setGalleryOpen} returnFocus={galleryTrigger} onPick={id => void createFromTemplate(id)} t={t} busy={busy} />
    <FilesPickerDialog locale={locale} open={importOpen} onOpenChange={open => { if (!importBusy) setImportOpen(open); }} onPick={importFromFiles} t={t}
      workspaceId={workspaceId} accountId={accountId} title={deviceImportCopy(locale).slides} busy={importBusy}
      deviceImport={importOpen && <div className="slide-import-devices">
        <SlideDeckImport locale={locale} t={t} client={client} onBusyChange={setImportBusy} onImported={openImportedDeck} />
      </div>}
      filter={isImportableSlideFile} />
    <Dialog open={Boolean(renameTarget)} onOpenChange={open => { if (!open) setRenameTarget(null); }}>
      <DialogContent className="files-dialog slide-rename-dialog">
        <DialogHeader><DialogTitle>{t('Rename')}</DialogTitle><DialogDescription>{t('Enter a new name for this presentation.')}</DialogDescription></DialogHeader>
        <form className="files-dialog-form" onSubmit={event => { event.preventDefault(); void renameItem(); }}>
          <label className="apps-field">{t('Presentation name')}<input className="v-field" autoFocus maxLength={180} value={renameDraft} onChange={event => setRenameDraft(event.target.value)} /></label>
          <DialogFooter className="files-dialog-actions">
            <ProductAction variant="quiet" type="button" onClick={() => setRenameTarget(null)}>{t('Cancel')}</ProductAction>
            <ProductAction variant="primary" type="submit" busy={busy}>{t('Save')}</ProductAction>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    <Dialog open={Boolean(deleteTarget)} onOpenChange={open => { if (!open) setDeleteTarget(null); }}>
      <DialogContent className="files-dialog slide-delete-dialog">
        <DialogHeader><DialogTitle>{t('Delete forever?')}</DialogTitle><DialogDescription>{t('This presentation will be deleted permanently and cannot be restored.')}</DialogDescription></DialogHeader>
        <DialogFooter className="files-dialog-actions">
          <ProductAction variant="quiet" type="button" onClick={() => setDeleteTarget(null)}>{t('Cancel')}</ProductAction>
          <ProductAction variant="primary" type="button" busy={busy} onClick={() => void deleteForever()}>{t('Delete forever')}</ProductAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <Dialog open={emptyBinOpen} onOpenChange={setEmptyBinOpen}>
      <DialogContent className="files-dialog slide-delete-dialog">
        <DialogHeader><DialogTitle>{t('Empty bin?')}</DialogTitle><DialogDescription>{t('All presentations in the bin will be deleted permanently and cannot be restored.')}</DialogDescription></DialogHeader>
        <DialogFooter className="files-dialog-actions">
          <ProductAction variant="quiet" type="button" onClick={() => setEmptyBinOpen(false)}>{t('Cancel')}</ProductAction>
          <ProductAction variant="primary" type="button" busy={busy} onClick={() => void emptyBin()}>{t('Empty bin')}</ProductAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>;
}

export default function WorkspaceSlides() {
  const { ctx } = useWorkspace(); const { account } = useAuth(); const locale = ctx?.locale || 'en';
  const t = useMemo(() => workspaceAppsCopy(locale), [locale]);
  const [params] = useSearchParams(); const itemId = params.get('item');
  const client = useMemo(() => createWorkspaceAppsClient({ getAccountId: () => account?.id, workspaceId: ctx?.workspaceId }), [account?.id, ctx?.workspaceId]);
  const filesClient = useMemo(() => createWorkspaceFilesClient({ getAccountId: () => account?.id, workspaceId: ctx?.workspaceId, onlineOnly: true }), [account?.id, ctx?.workspaceId]);
  const queryRoot = useMemo(() => ['account', account?.id, 'workspace-apps', ctx?.workspaceId], [account?.id, ctx?.workspaceId]);
  if (!itemId) return <SlidesHome client={client} queryRoot={queryRoot} t={t} locale={locale} filesClient={filesClient} workspaceId={ctx?.workspaceId} accountId={account?.id} />;
  return <SlideEditor key={itemId} itemId={itemId} ctx={ctx} account={account} locale={locale} t={t} client={client} queryRoot={queryRoot} />;
}

const MEDIA_UPLOAD_ACCEPT = 'video/mp4,video/webm,audio/mpeg,audio/wav,.mp4,.webm,.mp3,.wav';

function sheetChartErrorMessage(cause, t) {
  if (cause?.code === 'sheet_unavailable') return t('The linked spreadsheet is no longer available.');
  if (cause?.code === 'chart_removed') return t('The linked chart was removed from the spreadsheet.');
  if (cause?.code === 'chart_no_data' || cause?.code === 'chart_range_invalid') return t('Choose a range with labels and numbers, for example A1:B5.');
  if (isFilesServiceUnavailable(cause)) return t('Workspace Files storage is not connected yet. This action is unavailable until file storage is enabled.');
  return cause?.message || t('Could not read the spreadsheet.');
}

function SlideDestinationDialog({ open, onOpenChange, mode, item, filesClient, queryRoot, t, onDone = null }) {
  const [folderId, setFolderId] = useState('');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [review, setReview] = useState(null);
  const [accepted, setAccepted] = useState(false);
  const foldersQuery = useQuery({
    queryKey: [...queryRoot, 'files', 'folders'], enabled: Boolean(open), retry: false,
    queryFn: ({ signal }) => filesClient.folders(signal),
  });
  useEffect(() => {
    if (!open) return;
    setFolderId(''); setQuery(''); setError(''); setBusy(false); setReview(null); setAccepted(false);
  }, [open]);
  const folderRows = useMemo(() => {
    const folders = foldersQuery.data || [];
    const byParent = new Map();
    for (const folder of folders) {
      const key = folder.parentId || '';
      if (!byParent.has(key)) byParent.set(key, []);
      byParent.get(key).push(folder);
    }
    const rows = [], seen = new Set();
    const walk = (parent, depth) => {
      for (const folder of (byParent.get(parent) || []).sort((a, b) => a.name.localeCompare(b.name))) {
        if (seen.has(folder.id)) continue;
        seen.add(folder.id);
        rows.push({ ...folder, depth });
        walk(folder.id, depth + 1);
      }
    };
    walk('', 0);
    for (const folder of folders) if (!seen.has(folder.id)) rows.push({ ...folder, depth: 0 });
    const term = query.trim().toLowerCase();
    return rows.filter(row => !term || row.name.toLowerCase().includes(term));
  }, [foldersQuery.data, query]);
  const unchanged = mode === 'move' && (item?.parentId || '') === folderId;
  const invalid = !item || unchanged;
  const consent = review ? moveConsent(review) : null;
  async function submit(event) {
    event.preventDefault();
    if (busy || invalid || !item) return;
    if (review && consent && !accepted) return;
    setBusy(true); setError('');
    try {
      if (mode === 'move') {
        let currentReview = review;
        if (!currentReview) {
          currentReview = await filesClient.reviewMove(item.id, folderId || null);
          if (moveConsent(currentReview) && !accepted) { setReview(currentReview); setBusy(false); return; }
        }
        if (currentReview) await filesClient.move(item.id, folderId || null, undefined, currentReview.expectedUpdatedAt, currentReview.audience, currentReview.sourceAudience, crypto.randomUUID());
        else await filesClient.move(item.id, folderId || null);
      } else {
        await filesClient.shortcut(item.id, folderId || null);
      }
      onDone?.(folderId || null);
      onOpenChange(false);
    } catch (cause) {
      setError(cause?.code === 'audience_changed'
        ? t('Sharing permissions would change. Review this move in Files before continuing.')
        : isFilesServiceUnavailable(cause)
          ? t('Workspace Files storage is not connected yet. This action is unavailable until file storage is enabled.')
          : cause?.message || t('Could not complete the action.'));
    } finally { setBusy(false); }
  }
  const title = mode === 'move' ? t('Move to') : t('Add shortcut to');
  return <Dialog open={open} onOpenChange={next => { if (!busy) onOpenChange(next); }}>
    <DialogContent className="files-dialog doc-destination-dialog slide-destination-dialog">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{item?.name}</DialogDescription>
      </DialogHeader>
      <form className="files-dialog-form" onSubmit={submit}>
        <SearchField label={t('Search folders')} value={query} onValueChange={setQuery} clearLabel={t('Clear search')} />
        <div className="doc-folder-picker" role="listbox" aria-label={t('Choose a folder')}>
          <button type="button" role="option" aria-selected={folderId === ''} className="doc-folder-pick" data-selected={folderId === '' || undefined} onClick={() => { setFolderId(''); setReview(null); setAccepted(false); }}>
            <FolderOpen size={17} aria-hidden="true" /><span><strong>{t('My files')}</strong><small>{t('Root folder')}</small></span>{folderId === '' && <Check size={16} aria-hidden="true" />}
          </button>
          {folderRows.map(folder => <button key={folder.id} type="button" role="option" aria-selected={folderId === folder.id}
            className="doc-folder-pick" data-selected={folderId === folder.id || undefined} style={{ '--folder-depth': folder.depth }}
            onClick={() => { setFolderId(folder.id); setReview(null); setAccepted(false); }}>
            <Folder size={17} aria-hidden="true" /><span><strong dir="auto">{folder.name}</strong>{folder.shared && <small>{t('Shared folder')}</small>}</span>{folderId === folder.id && <Check size={16} aria-hidden="true" />}
          </button>)}
          {foldersQuery.isError && isFilesServiceUnavailable(foldersQuery.error) && <p className="apps-muted">{t('Folders are unavailable because workspace Files storage is not connected yet.')}</p>}
          {foldersQuery.isError && !isFilesServiceUnavailable(foldersQuery.error) && <p className="files-dialog-error" role="alert">{foldersQuery.error?.message || t('Files could not be loaded.')}</p>}
          {!foldersQuery.isPending && !foldersQuery.isError && !folderRows.length && <p className="apps-muted">{t('No matching folders.')}</p>}
        </div>
        {consent && <div className="doc-move-review" role="status">
          <strong>{t('Sharing permissions will change')}</strong>
          <p>{t('This move changes who can open the selected presentation. Review the confirmed access change to continue.')}</p>
          <label><input type="checkbox" checked={accepted} onChange={event => setAccepted(event.target.checked)} />{t('Confirm access changes')}</label>
        </div>}
        {error && <p className="files-dialog-error" role="alert">{error}</p>}
        <DialogFooter className="files-dialog-actions">
          <ProductAction variant="quiet" type="button" disabled={busy} onClick={() => onOpenChange(false)}>{t('Cancel')}</ProductAction>
          <ProductAction variant="primary" type="submit" busy={busy} disabled={invalid || (Boolean(consent) && !accepted)}>{mode === 'move' ? t('Move here') : t('Add shortcut here')}</ProductAction>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}

function SheetChartDialog({ open, onOpenChange, client, queryRoot, t, supportsSlideV2 = true, onInsert }) {
  const [sheetId, setSheetId] = useState('');
  const [selection, setSelection] = useState('');
  const [tabId, setTabId] = useState('');
  const [rangeDraft, setRangeDraft] = useState('A1:B5');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const listQuery = useQuery({
    queryKey: [...queryRoot, 'apps', 'sheets', 'list'], enabled: Boolean(open), retry: false,
    queryFn: ({ signal }) => client.appList('sheets', {}, signal),
  });
  const sheets = listQuery.data?.items || [];
  useEffect(() => {
    if (!open) return;
    setSheetId(''); setSelection(''); setTabId(''); setRangeDraft('A1:B5'); setError(''); setBusy(false);
  }, [open]);
  useEffect(() => {
    if (!open || sheetId || !sheets.length) return;
    setSheetId(sheets[0].id);
  }, [open, sheetId, sheets]);
  const detailQuery = useQuery({
    queryKey: [...queryRoot, 'apps', 'sheets', 'chart-source', sheetId], enabled: Boolean(open && sheetId), retry: false,
    queryFn: ({ signal }) => loadSheetWorkbook(client, sheetId, signal),
  });
  const workbook = useMemo(() => normalizeSheetContent(detailQuery.data?.content), [detailQuery.data]);
  const options = useMemo(() => sheetChartOptions(detailQuery.data?.content), [detailQuery.data]);
  useEffect(() => {
    if (!workbook) return;
    setTabId(previous => workbook.sheets.some(sheet => sheet.id === previous) ? previous : workbook.activeSheetId);
    setSelection(previous => previous && (previous === 'range' || options.some(option => option.key === previous)) ? previous : (options[0]?.key || 'range'));
    if (options[0]) setRangeDraft(options[0].range);
  }, [workbook, options]);
  const selectedOption = options.find(option => option.key === selection) || null;
  async function submit(event) {
    event.preventDefault();
    if (busy || !sheetId) return;
    const sourceRange = (selectedOption ? selectedOption.range : rangeDraft).trim().toUpperCase();
    if (!/^[A-Z]{1,3}[1-9][0-9]{0,4}(?::[A-Z]{1,3}[1-9][0-9]{0,4})?$/.test(sourceRange)) { setError(t('Check the chart range.')); return; }
    setBusy(true); setError('');
    try {
      const resolved = await resolveLinkedSheetChart(client, {
        sourceSheetId: sheetId,
        sourceTabId: selectedOption ? selectedOption.sheetId : (tabId || workbook?.activeSheetId || ''),
        sourceRange,
        chartIndex: selectedOption ? selectedOption.chartIndex : null,
      }, { supportsSlideV2 });
      const patch = linkedChartPatch(resolved);
      const fallbackTitle = resolved.sheetName ? `${resolved.sheetName} (${resolved.sourceRange})` : resolved.sourceRange;
      onInsert({
        ...patch,
        chartType: patch.chartType || sheetChartTypeToSlide('column', supportsSlideV2),
        title: (patch.title || fallbackTitle).slice(0, 120),
      });
      onOpenChange(false);
    } catch (cause) { setError(sheetChartErrorMessage(cause, t)); }
    finally { setBusy(false); }
  }
  return <Dialog open={open} onOpenChange={next => { if (!busy) onOpenChange(next); }}>
    <DialogContent className="files-dialog slide-sheet-chart-dialog">
      <DialogHeader>
        <DialogTitle>{t('From Sheets')}</DialogTitle>
        <DialogDescription>{t('Insert a chart linked to a Visionary Sheets spreadsheet. You can refresh the snapshot later.')}</DialogDescription>
      </DialogHeader>
      <form className="files-dialog-form" onSubmit={submit}>
        {listQuery.isPending && <p className="apps-muted" role="status">{t('Loading…')}</p>}
        {listQuery.isError && <p className="files-dialog-error" role="alert">{t('Spreadsheets could not be loaded.')}</p>}
        {!listQuery.isPending && !listQuery.isError && !sheets.length && <p className="apps-muted">{t('No spreadsheets yet. Create one in Sheets first.')}</p>}
        {!!sheets.length && <Field label={t('Spreadsheet')}>
          <select className="v-field" value={sheetId} disabled={busy} onChange={event => { setSheetId(event.target.value); setSelection(''); setError(''); }}>
            {sheets.map(sheet => <option key={sheet.id} value={sheet.id}>{sheet.name}</option>)}
          </select>
        </Field>}
        {sheetId && detailQuery.isPending && <p className="apps-muted" role="status">{t('Loading…')}</p>}
        {detailQuery.isError && <p className="files-dialog-error" role="alert">{sheetChartErrorMessage(detailQuery.error, t)}</p>}
        {workbook && <>
          {workbook.sheets.length > 1 && <Field label={t('Sheet')}>
            <select className="v-field" value={tabId} disabled={busy || Boolean(selectedOption)} onChange={event => { setTabId(event.target.value); setSelection('range'); }}>
              {workbook.sheets.map(sheet => <option key={sheet.id} value={sheet.id}>{sheet.name}</option>)}
            </select>
          </Field>}
          <div className="slide-sheet-chart-options" role="radiogroup" aria-label={t('Chart source')}>
            {options.map(option => <label key={option.key} className="slide-sheet-chart-option">
              <input type="radio" name="slide-sheet-chart-source" checked={selection === option.key}
                onChange={() => { setSelection(option.key); setTabId(option.sheetId); setRangeDraft(option.range); setError(''); }} />
              <span><strong>{option.title || t('Untitled chart')}</strong><small>{option.sheetName ? `${option.sheetName} · ` : ''}{option.range}</small></span>
            </label>)}
            <label className="slide-sheet-chart-option">
              <input type="radio" name="slide-sheet-chart-source" checked={selection === 'range'} onChange={() => { setSelection('range'); setError(''); }} />
              <span><strong>{t('Use a range')}</strong><small>{t('Labels in the first column, numbers in the second.')}</small></span>
            </label>
          </div>
          <Field label={t('Range')}>
            <input className="v-field" maxLength={40} value={selectedOption ? selectedOption.range : rangeDraft} disabled={busy || Boolean(selectedOption)}
              placeholder="A1:B5" onChange={event => { setRangeDraft(event.target.value.toUpperCase()); setSelection('range'); setError(''); }} />
          </Field>
        </>}
        {error && <p className="files-dialog-error" role="alert">{error}</p>}
        <DialogFooter className="files-dialog-actions">
          <ProductAction variant="quiet" type="button" disabled={busy} onClick={() => onOpenChange(false)}>{t('Cancel')}</ProductAction>
          <ProductAction variant="primary" type="submit" busy={busy} disabled={!workbook || busy}><BarChart3 size={15} aria-hidden="true" />{t('Insert chart')}</ProductAction>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}

function ShareChatDialog({ open, onOpenChange, client, item, accountId, workspaceId, t, onShared = null }) {
  const [conversationId, setConversationId] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const conversationsQuery = useQuery({
    queryKey: ['apps-messages', accountId, workspaceId, 'conversations'], enabled: Boolean(open && accountId && workspaceId), retry: false,
    queryFn: ({ signal }) => client.conversations(signal),
  });
  const conversations = useMemo(() => sortConversations(conversationsQuery.data?.conversations || []), [conversationsQuery.data]);
  useEffect(() => { if (!open) return; setConversationId(''); setMessage(''); setError(''); setBusy(false); }, [open]);
  const link = typeof window !== 'undefined' && item?.id ? `${window.location.origin}/dashboard/slides?item=${encodeURIComponent(item.id)}` : '';
  async function submit(event) {
    event.preventDefault();
    if (busy || !conversationId) return;
    setBusy(true); setError('');
    try {
      const body = (message.trim() || `${item?.name || t('Presentation')}\n${link}`).slice(0, 4000);
      await client.sendMessage(conversationId, { body, attachmentItemId: item?.id || null });
      onOpenChange(false);
      onShared?.();
    } catch (cause) { setError(cause?.message || t('Could not share in Chat.')); }
    finally { setBusy(false); }
  }
  return <Dialog open={open} onOpenChange={next => { if (!busy) onOpenChange(next); }}>
    <DialogContent className="files-dialog slide-share-chat-dialog">
      <DialogHeader>
        <DialogTitle>{t('Share in Chat')}</DialogTitle>
        <DialogDescription>{item?.name}</DialogDescription>
      </DialogHeader>
      <form className="files-dialog-form" onSubmit={submit}>
        {conversationsQuery.isPending && <p className="apps-muted" role="status">{t('Loading…')}</p>}
        {conversationsQuery.isError && <p className="files-dialog-error" role="alert">{t('Conversations could not be loaded.')}</p>}
        {!conversationsQuery.isPending && !conversationsQuery.isError && !conversations.length && <p className="apps-muted">{t('No conversations yet.')}</p>}
        <Field label={t('Conversation')}>
          <select className="v-field" value={conversationId} disabled={busy} onChange={event => setConversationId(event.target.value)}>
            <option value="">{t('Choose a conversation')}</option>
            {conversations.map(conversation => <option key={conversation.id} value={conversation.id}>
              {conversationName(conversation, accountId, conversation.kind === 'direct' ? t('Direct message') : t('Conversation'))}
            </option>)}
          </select>
        </Field>
        <Field label={t('Message')}><textarea className="v-field" rows={3} maxLength={4000} disabled={busy} value={message} placeholder={t('Add a message (optional)')} onChange={event => setMessage(event.target.value)} /></Field>
        {error && <p className="files-dialog-error" role="alert">{error}</p>}
        <DialogFooter className="files-dialog-actions">
          <ProductAction variant="quiet" type="button" disabled={busy} onClick={() => onOpenChange(false)}>{t('Cancel')}</ProductAction>
          <ProductAction variant="primary" type="submit" busy={busy} disabled={!conversationId}>{t('Send')}</ProductAction>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}

function SlideEditor({ itemId, ctx, account, locale, t, client, queryRoot }) {
  const [, setParams] = useSearchParams();

  const { query, queryClient } = useNativeItem(client, queryRoot, itemId);
  const filesClient = useMemo(() => createWorkspaceFilesClient({ getAccountId: () => account?.id, workspaceId: ctx?.workspaceId, onlineOnly: true }), [account?.id, ctx?.workspaceId]);
  const [deck, setDeck] = useState(null);
  const deckRef = useRef(null); const revisionRef = useRef(1); const lastSavedRef = useRef('');
  const [lastSaved, setLastSaved] = useState(''); const [saveState, setSaveState] = useState('saved'); const [message, setMessage] = useState('');
  const [saveConflict, setSaveConflict] = useState(false); const [saveDialogDismissed, setSaveDialogDismissed] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const titleInputRef = useRef(null); const titleCancelRef = useRef(false);
  const [activeSlideId, setActiveSlideId] = useState(null); const [selectedIds, setSelectedIds] = useState([]);
  const [editingTextId, setEditingTextId] = useState(null);
  const [marquee, setMarquee] = useState(null);
  const [panel, setPanel] = useState(null); const [shareOpen, setShareOpen] = useState(false); const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerMode, setPickerMode] = useState('new');
  const [importOpen, setImportOpen] = useState(false); const [importBusy, setImportBusy] = useState(false);
  const [contextPanel, setContextPanel] = useState(null);
  const [mode, setMode] = useState('editing');
  const [railVisible, setRailVisible] = useState(true); const [showNotesEditor, setShowNotesEditor] = useState(false);
  const [viewMode, setViewMode] = useState(storedSlideViewMode);
  const [zoom, setZoom] = useState('fit'); const [fullScreen, setFullScreen] = useState(false);
  const [layoutDialog, setLayoutDialog] = useState(null); const [tableDialogOpen, setTableDialogOpen] = useState(false);
  const [tableDraft, setTableDraft] = useState({ rows: 3, cols: 3 }); const [tableHover, setTableHover] = useState(null);
  const [slideNumbersOpen, setSlideNumbersOpen] = useState(false); const [slideNumbersDraft, setSlideNumbersDraft] = useState(false); const [slideNumbersScope, setSlideNumbersScope] = useState('all'); const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [snapToCenter, setSnapToCenter] = useState(true);
  const [slideshowMenuOpen, setSlideshowMenuOpen] = useState(false); const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [newSlideMenuOpen, setNewSlideMenuOpen] = useState(false);
  const [paintFormat, setPaintFormat] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false); const [menuSearchOpen, setMenuSearchOpen] = useState(false);
  const [contextMenu, setContextMenu] = useState(null); const [snapGuides, setSnapGuides] = useState({ x: false, y: false });
  const [clipboardHas, setClipboardHas] = useState(false);
  const [linkDraft, setLinkDraft] = useState(''); const [imageUrlDraft, setImageUrlDraft] = useState('');
  const [dragOverSlideId, setDragOverSlideId] = useState(null);
  const [collabState, setCollabState] = useState({ connected: false, participants: [], you: null });
  const livePeople = useMemo(() => workspacePeople(collabState), [collabState]);
  const collabSocketRef = useRef(null); const pullRemoteRef = useRef(null);
  const [presenting, setPresentIndex] = useState(null); const [presenterMode, setPresenterMode] = useState(false);
  const [presentStep, setPresentStep] = useState(0); const [showNotes, setShowNotes] = useState(false);
  const [presentPickerOpen, setPresentPickerOpen] = useState(false); const [presentMenuOpen, setPresentMenuOpen] = useState(false);
  const [elapsed, setElapsed] = useState(0); const [blankScreen, setBlankScreen] = useState(null);
  const [timerPaused, setTimerPaused] = useState(false); const [laserPointer, setLaserPointer] = useState(false); const [laserPos, setLaserPos] = useState(null);
  const [presentHelpOpen, setPresentHelpOpen] = useState(false);
  const [themeNameDraft, setThemeNameDraft] = useState('');
  const [mediaDialog, setMediaDialog] = useState(null);
  const [mediaPickerOpen, setMediaPickerOpen] = useState(false);
  const [mediaPickerKind, setMediaPickerKind] = useState('video');
  const [mediaPickerMode, setMediaPickerMode] = useState('new');
  const [mediaUploading, setMediaUploading] = useState(false);
  const [destination, setDestination] = useState(null);
  const [sheetChartOpen, setSheetChartOpen] = useState(false);
  const [shareChatOpen, setShareChatOpen] = useState(false);
  const [chartBusy, setChartBusy] = useState(false);
  const [templateGalleryOpen, setTemplateGalleryOpen] = useState(false);
  const [tableSelection, setTableSelection] = useState(null); const [editingTableCell, setEditingTableCell] = useState(null);
  const [undoStack, setUndoStack] = useState([]); const [redoStack, setRedoStack] = useState([]);
  const pendingTitle = useRef(null);
  const blocked = useRef(false);
  const mounted = useRef(false);
  const writable = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const loaded = useRef(false); const saving = useRef(null); const dragRef = useRef(null);
  const stageRef = useRef(null); const imageInput = useRef(null); const uploadModeRef = useRef('new'); const linkInputRef = useRef(null);
  const mediaInput = useRef(null); const mediaUploadRef = useRef({ kind: 'video', mode: 'new' });
  const clipboardRef = useRef(null); const lastLayoutRef = useRef('title-content'); const slideDragRef = useRef(null);
  const marqueeRef = useRef(null); const pointerClickRef = useRef(null); const contextMenuRef = useRef(null);
  const paintFormatRef = useRef(null); const presentJumpRef = useRef(''); const presentJumpTimerRef = useRef(null);

  const commentsQuery = useQuery({
    queryKey: [...queryRoot, 'apps', 'comments', itemId], enabled: Boolean(itemId), retry: false,
    queryFn: ({ signal }) => client.comments(itemId, signal),
  });
  const editCapability = query.data?.capabilities?.edit !== false;
  const canCommentCapability = query.data?.capabilities?.comment === true;
  const effectiveMode = editCapability ? mode : 'viewing';
  const editable = editCapability && effectiveMode === 'editing';
  useEffect(() => { writable.current = editCapability; }, [editCapability]);
  const supportsSlideV2 = Number(query.data?.capabilities?.slideVersion) >= 2;
  const activeSlide = deck?.slides?.find(slide => slide.id === activeSlideId) || deck?.slides?.[0] || null;
  const activeSlideIndex = deck && activeSlide ? deck.slides.findIndex(slide => slide.id === activeSlide.id) : 0;
  const selectedElements = selectedIds.map(id => activeSlide?.elements?.find(el => el.id === id)).filter(Boolean);
  const selectedElement = selectedElements[selectedElements.length - 1] || null;
  const selectedElementId = selectedElement?.id || null;
  const selectedIdSet = new Set(selectedElements.map(el => el.id));
  const selectedCount = selectedElements.length;
  const canUngroup = selectedElements.some(el => Boolean(el.groupId));
  const theme = themeFor(deck?.theme);
  const activeLayoutId = activeSlide?.layout && SLIDE_LAYOUTS.some(layout => layout.id === activeSlide.layout) ? activeSlide.layout : 'blank';
  const activeTransition = slideTransitionFor(activeSlide);
  const animatedElements = (activeSlide?.elements || []).filter(el => normalizeAnimation(el.animation).effect !== 'none');
  const customThemes = normalizeCustomThemes(deck?.customThemes);
  const themeChoices = [...SLIDE_THEMES, ...customThemes.filter(custom => !SLIDE_THEMES.some(preset => preset.id === custom.id))];
  const themeFonts = supportsSlideV2 ? SLIDE_THEME_FONTS : SLIDE_THEME_FONTS.filter(font => LEGACY_FONT_SET.has(font.id));
  const shapeChoices = SLIDE_SHAPE_OPTIONS.filter(shape => supportsSlideV2 || (LEGACY_SHAPE_SET.has(shape.id) && !shape.base));
  const chartChoices = CHART_TYPE_OPTIONS.filter(chart => supportsSlideV2 || LEGACY_CHART_SET.has(chart.id));
  const insertChartChoices = chartChoices.filter(chart => SLIDE_INSERT_CHART_IDS.includes(chart.id));
  const openCommentThreads = useMemo(() => (commentsQuery.data?.comments || []).filter(comment => !comment.parentId && !comment.resolvedAt), [commentsQuery.data]);
  const slideCommentCounts = useMemo(() => {
    const counts = new Map();
    for (const comment of openCommentThreads) {
      const raw = String(comment.blockId || ''); if (!raw) continue;
      const slideId = raw.includes(':') ? raw.split(':')[0] : raw;
      counts.set(slideId, (counts.get(slideId) || 0) + 1);
    }
    return counts;
  }, [openCommentThreads]);
  const activeCommentCount = activeSlide ? slideCommentCounts.get(activeSlide.id) || 0 : 0;
  const activeTableRange = selectedElement?.type === 'table' && tableSelection?.elementId === selectedElement.id
    ? normalizeCellRange(tableSelection, normalizeTable(selectedElement))
    : selectedElement?.type === 'table' ? normalizeCellRange({ r: 0, c: 0, r2: 0, c2: 0 }, normalizeTable(selectedElement)) : null;
  const selectedAnimation = selectedElement ? { ...normalizeAnimation(selectedElement.animation), trigger: animationTriggerFor(selectedElement) } : null;
  const selectedMediaKind = selectedElement?.type === 'image' ? selectedElement.mediaKind : null;
  const hasNativeTrash = typeof client.trashItem === 'function';
  const canTrash = hasNativeTrash || typeof filesClient.trash === 'function';

  function setSavedJson(value) { lastSavedRef.current = value; setLastSaved(value); }
  function selectElement(id, additive = false) {
    const slide = currentSlideFromRef() || activeSlide;
    const group = expandGroupSelection(slide?.elements || [], id);
    if (!group.length) return;
    if (paintFormatRef.current && editable) {
      const source = paintFormatRef.current;
      if (source.sourceId !== id) {
        updateElement(id, source.patch);
        paintFormatRef.current = null; setPaintFormat(false);
      }
    }
    setSelectedIds(previous => {
      if (!additive) return group.length === previous.length && group.every(item => previous.includes(item)) ? previous : group;
      const exists = previous.includes(id);
      if (exists) return previous.filter(item => !group.includes(item));
      return [...previous, ...group.filter(item => !previous.includes(item))];
    });
    if (editingTextId && editingTextId !== id) setEditingTextId(null);
  }
  function selectAllElements() {
    const slide = currentSlideFromRef() || activeSlide;
    setSelectedIds((slide?.elements || []).map(el => el.id));
  }
  function openContextPanel(name) {
    if (!name) { setContextPanel(null); return; }
    setPanel(null);
    setContextPanel(previous => previous === name ? null : name);
  }
  function closeContextPanel() { setContextPanel(null); }
  function changeMode(next) {
    if (next === 'editing' && !editCapability) return;
    if (next === 'commenting' && (!editCapability || !canCommentCapability)) return;
    setMode(next);
    setSelectedIds([]); setEditingTextId(null); setContextMenu(null); setSlideshowMenuOpen(false); setMoreMenuOpen(false);
    if (next !== 'editing') setContextPanel(null);
    if (next === 'commenting') setPanel('comments');
    if (next === 'viewing') setPanel(null);
  }
  function togglePaintFormat() {
    if (!editable || !selectedElement) return;
    if (paintFormat) { paintFormatRef.current = null; setPaintFormat(false); return; }
    const keys = ['weight', 'italic', 'underline', 'strike', 'color', 'size', 'font', 'align', 'lineHeight', 'letterSpacing', 'highlight', 'shadow', 'fill', 'borderColor', 'borderWidth', 'lineStyle', 'radius', 'verticalAlign', 'baseline', 'autofit', 'listStyle', 'listStart', 'linePath', 'startArrow', 'endArrow'];
    const patch = {};
    for (const key of keys) if (selectedElement[key] !== undefined) patch[key] = selectedElement[key];
    paintFormatRef.current = { sourceId: selectedElement.id, patch };
    setPaintFormat(true);
  }
  function openSlideNumbers() { setSlideNumbersDraft(deckRef.current?.slideNumbers === true); setSlideNumbersScope('all'); setSlideNumbersOpen(true); }
  function openPreferences() { setPreferencesOpen(true); }
  function currentSlideFromRef() {
    const current = deckRef.current; if (!current) return null;
    return current.slides.find(slide => slide.id === activeSlideId) || current.slides[0];
  }
  function adoptDeck(input, { resetSelection = false } = {}) {
    const next = normalizeSlideDeck(input, query.data?.item?.name || 'Presentation');
    deckRef.current = next; setDeck(next);
    const slideExists = next.slides.some(slide => slide.id === activeSlideId);
    if (!slideExists) setActiveSlideId(next.slides[0].id);
    if (resetSelection) { setSelectedIds([]); setEditingTextId(null); }
    const activeNow = next.slides.find(slide => slide.id === (slideExists ? activeSlideId : next.slides[0].id)) || next.slides[0];
    if (!resetSelection) setSelectedIds(previous => {
      const kept = previous.filter(id => activeNow?.elements?.some(el => el.id === id));
      return kept.length === previous.length ? previous : kept;
    });
    if (editingTextId && !activeNow?.elements?.some(el => el.id === editingTextId)) setEditingTextId(null);
    setSaveState(!saving.current && JSON.stringify(next) === lastSavedRef.current ? 'saved' : 'saving');
  }
  function applyRemote(remote, announce = false) {
    const next = normalizeSlideDeck(remote.content, remote.item?.name || 'Presentation');
    const json = JSON.stringify(next);
    revisionRef.current = remote.revision; setSavedJson(json);
    deckRef.current = next; setDeck(next);
    setActiveSlideId(previous => next.slides.some(slide => slide.id === previous) ? previous : next.slides[0].id);
    setSelectedIds([]); setEditingTextId(null); setUndoStack([]); setRedoStack([]);
    pendingTitle.current = null; blocked.current = false; setSaveConflict(false); setSaveState('saved'); setTitleDraft(deckDisplayTitle(next, remote.item?.name, ''));
    setPresentIndex(null); setPresenterMode(false); setPresentStep(0);
    queryClient.setQueryData([...queryRoot, 'apps', 'item', itemId], remote);
    if (announce) setMessage(t('Loaded the latest version'));
  }
  async function reloadLatest() {
    try { const remote = await client.detail(itemId); applyRemote(remote, true); }
    catch (cause) { setMessage(cause?.message || t('Could not reload the latest version.')); }
  }
  async function pullRemote() {
    if (!loaded.current || saving.current || dragRef.current || saveConflict || pendingTitle.current || document.activeElement === titleInputRef.current) return;
    try {
      const remote = await client.detail(itemId);
      if (!remote || remote.revision <= revisionRef.current || saving.current || pendingTitle.current || document.activeElement === titleInputRef.current) return;
      const clean = JSON.stringify(deckRef.current) === lastSavedRef.current;
      if (!clean) { setSaveState('conflict'); blocked.current = true; setSaveConflict(true); setMessage(t('This deck changed elsewhere. Reload before saving again.')); return; }
      applyRemote(remote, false);
    } catch { /* polling is best effort */ }
  }
  pullRemoteRef.current = pullRemote;

  useEffect(() => {
    if (!query.data || loaded.current) return;
    loaded.current = true;
    const next = normalizeSlideDeck(query.data.content, query.data.item?.name || 'Presentation');
    const json = JSON.stringify(next);
    deckRef.current = next; setDeck(next); revisionRef.current = query.data.revision; setSavedJson(json); setSaveState('saved');
    setActiveSlideId(next.slides[0]?.id || null); setTitleDraft(deckDisplayTitle(next, query.data.item?.name, ''));
  }, [query.data]);
  useEffect(() => {
    if (!loaded.current || !deck || saveConflict || !editCapability) return undefined;
    const json = JSON.stringify(deck);
    if (json === lastSaved) { if (!saving.current) setSaveState('saved'); return undefined; }
    setSaveState(previous => previous === 'conflict' ? previous : 'saving');
    const timer = setTimeout(() => { void saveNow(); }, 850);
    return () => clearTimeout(timer);
  }, [deck, lastSaved, saveConflict, editCapability]);
  useEffect(() => {
    const timer = setInterval(() => { void pullRemoteRef.current?.(); }, 7000);
    return () => clearInterval(timer);
  }, [itemId]);
  useEffect(() => {
    if (!itemId || query.data?.capabilities?.collab !== true || typeof WebSocket === 'undefined') return undefined;
    let disposed = false, retryTimer = null, socket = null, attempt = 0;
    const schedule = () => {
      if (disposed) return;
      attempt = Math.min(attempt + 1, 5);
      retryTimer = setTimeout(() => { void connect(); }, attempt * 1200);
    };
    async function connect() {
      if (disposed) return;
      try {
        const ticket = await client.collabTicket(itemId);
        if (disposed || !ticket || ticket.protocol !== 'visionary.docs.collab.v1' || typeof ticket.path !== 'string' || typeof ticket.ticket !== 'string') return;
        const scheme = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        socket = new WebSocket(scheme + '//' + window.location.host + ticket.path, [ticket.protocol, 'ticket.' + ticket.ticket]);
        collabSocketRef.current = socket;
        socket.onopen = () => { attempt = 0; };
        socket.onmessage = event => {
          let incoming; try { incoming = JSON.parse(event.data); } catch { return; }
          if (!incoming || typeof incoming !== 'object') return;
          if (incoming.type === 'ready') { if (!disposed) setCollabState({ connected: true, participants: Array.isArray(incoming.participants) ? incoming.participants : [], you: incoming.you || null }); return; }
          if (incoming.type === 'presence') { if (!disposed) setCollabState(previous => ({ ...previous, connected: true, participants: Array.isArray(incoming.participants) ? incoming.participants : [] })); return; }
          if (incoming.type === 'document-changed') { void pullRemoteRef.current?.(); return; }
          if (['comment-added', 'comment-updated', 'comment-deleted', 'comment-reaction'].includes(incoming.type)) void queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps', 'comments', itemId] });
        };
        socket.onclose = () => {
          if (collabSocketRef.current === socket) collabSocketRef.current = null;
          socket = null;
          if (!disposed) { setCollabState(previous => ({ ...previous, connected: false, participants: [] })); schedule(); }
        };
        socket.onerror = () => { try { socket?.close(); } catch { /* close handles scheduling */ } };
      } catch { schedule(); }
    }
    void connect();
    return () => {
      disposed = true; clearTimeout(retryTimer);
      if (collabSocketRef.current) { try { collabSocketRef.current.close(); } catch { /* ignore */ } collabSocketRef.current = null; }
      setCollabState({ connected: false, participants: [], you: null });
    };
  }, [itemId, query.data?.capabilities?.collab, client, queryRoot, queryClient]);
  useEffect(() => {
    const socket = collabSocketRef.current;
    if (!socket || socket.readyState !== 1) return;
    try { socket.send(JSON.stringify({ type: 'presence', presence: { blockId: activeSlideId || null, mode: effectiveMode } })); } catch { /* presence is best effort */ }
  }, [activeSlideId, effectiveMode, collabState.connected]);
  useEffect(() => {
    if (presenting === null || timerPaused) return undefined;
    const timer = setInterval(() => setElapsed(value => value + 1), 1000);
    return () => clearInterval(timer);
  }, [presenting, timerPaused]);
  useEffect(() => {
    const onChange = () => { if (!document.fullscreenElement) setFullScreen(false); };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  useEffect(() => {
    setLinkDraft(typeof selectedElement?.link === 'string' ? selectedElement.link : '');
    setImageUrlDraft(typeof selectedElement?.src === 'string' ? selectedElement.src : '');
  }, [selectedElement?.id]);
  useEffect(() => {
    if (selectedElement?.type !== 'table') { setTableSelection(null); setEditingTableCell(null); return; }
    setTableSelection(previous => previous?.elementId === selectedElement.id ? previous : { elementId: selectedElement.id, r: 0, c: 0, r2: 0, c2: 0 });
    setEditingTableCell(previous => previous?.elementId === selectedElement.id ? previous : null);
  }, [selectedElementId, activeSlideId]);
  useEffect(() => {
    if (presenting === null) return undefined;
    const slide = deckRef.current?.slides?.[presenting]; if (!slide) return undefined;
    const max = maxAnimationStep(slide);
    if (presentStep >= max) return undefined;
    const next = autoAdvanceForStep(slide, presentStep);
    if (!next.auto || blankScreen || presentHelpOpen || presentPickerOpen || presentMenuOpen) return undefined;
    const timer = setTimeout(() => setPresentStep(step => Math.min(max, step + 1)), next.delay || 80);
    return () => clearTimeout(timer);
  }, [presenting, presentStep, blankScreen, presentHelpOpen, presentPickerOpen, presentMenuOpen]);
  useEffect(() => {
    cacheSlideViewPreference(viewMode);
  }, [viewMode]);
  useEffect(() => {
    if (!contextMenu) return undefined;
    const insideMenu = event => event.target instanceof Element && Boolean(event.target.closest('.slide-context-menu'));
    const onPointerDown = event => { if (!insideMenu(event)) setContextMenu(null); };
    const onKey = event => { if (event.key === 'Escape') setContextMenu(null); };
    const onScroll = event => { if (!insideMenu(event)) setContextMenu(null); };
    const frame = requestAnimationFrame(() => contextMenuRef.current?.querySelector('[role="menuitem"]:not(:disabled)')?.focus({ preventScroll: true }));
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [contextMenu]);
  useEffect(() => {
    if (!slideshowMenuOpen && !moreMenuOpen && !newSlideMenuOpen) return undefined;
    const onPointer = event => {
      if (!(event.target instanceof Element)) return;
      if (!event.target.closest('.slide-slideshow-split') && !event.target.closest('.slide-more-split')) { setSlideshowMenuOpen(false); setMoreMenuOpen(false); }
      if (!event.target.closest('.slide-new-split')) setNewSlideMenuOpen(false);
    };
    const onKey = event => { if (event.key === 'Escape') { setSlideshowMenuOpen(false); setMoreMenuOpen(false); setNewSlideMenuOpen(false); } };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onPointer); document.removeEventListener('keydown', onKey); };
  }, [slideshowMenuOpen, moreMenuOpen, newSlideMenuOpen]);
  useEffect(() => {
    if (!message) return undefined;
    const timer = setTimeout(() => setMessage(''), 4000);
    return () => clearTimeout(timer);
  }, [message]);

  function saveNow() {
    if (blocked.current) { setSaveDialogDismissed(false); return Promise.resolve(false); }
    return flushAuthoring({ saving, pendingTitle, current: deckRef, committed: lastSavedRef, writable, blocked,
      rename: persistDeckTitle, persist: persistDeck });
  }
  async function persistDeck(next) {
    const json = JSON.stringify(next);
    setSaveState('saving'); setSaveDialogDismissed(false);
    try {
      const result = await client.save(itemId, next, revisionRef.current);
      revisionRef.current = result.revision; setSavedJson(json); blocked.current = false; setSaveConflict(false); setSaveDialogDismissed(false);
      setSaveState(JSON.stringify(deckRef.current) === json ? 'saved' : 'saving');
      queryClient.setQueryData([...queryRoot, 'apps', 'item', itemId], result); return result;
    } catch (cause) {
      if (cause?.code === 'revision_conflict' || cause?.status === 409) { setSaveState('conflict'); blocked.current = true; setSaveConflict(true); setSaveDialogDismissed(false); setMessage(t('This deck changed elsewhere. Reload before saving again.')); }
      else { setSaveState('error'); setSaveDialogDismissed(false); setMessage(t('Could not save. Your changes remain in this tab.')); }
      return null;
    }
  }
  function pushSnapshot(snapshot = deckRef.current) { setUndoStack(stack => [...stack.slice(-29), snapshot]); setRedoStack([]); }
  function setDeckNext(next, history = true) {
    if (!next) return;
    if (history && deckRef.current) pushSnapshot();
    deckRef.current = next; setDeck(next);
    setSaveState(previous => previous === 'conflict' ? previous : (JSON.stringify(next) === lastSavedRef.current ? 'saved' : 'saving'));
  }
  function undo() {
    if (!undoStack.length) return;
    const current = deckRef.current; const previous = undoStack[undoStack.length - 1];
    setRedoStack(stack => [...stack, current]); setUndoStack(stack => stack.slice(0, -1));
    adoptDeck(previous, { resetSelection: true });
  }
  function redo() {
    if (!redoStack.length) return;
    const current = deckRef.current; const next = redoStack[redoStack.length - 1];
    setUndoStack(stack => [...stack, current]); setRedoStack(stack => stack.slice(0, -1));
    adoptDeck(next, { resetSelection: true });
  }
  function updateSlide(patch, history = true) {
    const current = deckRef.current; const slide = currentSlideFromRef(); if (!current || !slide) return;
    setDeckNext({ ...current, slides: current.slides.map(row => row.id === slide.id ? { ...row, ...patch } : row) }, history);
  }
  function updateElement(id, patch, history = true) {
    const current = deckRef.current; const slide = currentSlideFromRef(); if (!current || !slide) return;
    const elements = (slide.elements || []).map(el => el.id === id ? { ...el, ...patch } : el);
    setDeckNext({ ...current, slides: current.slides.map(row => row.id === slide.id ? { ...row, elements } : row) }, history);
  }
  function updateElementsById(patches, history = true) {
    const current = deckRef.current; const slide = currentSlideFromRef(); if (!current || !slide) return;
    const elements = (slide.elements || []).map(el => patches.has(el.id) ? { ...el, ...patches.get(el.id) } : el);
    setDeckNext({ ...current, slides: current.slides.map(row => row.id === slide.id ? { ...row, elements } : row) }, history);
  }
  function updateSelected(patch) {
    if (!editable || !selectedElements.length) return;
    updateElementsById(new Map(selectedElements.map(el => {
      const nextPatch = { ...patch };
      if (patch.autofit === 'resize' || (patch.autofit === 'resize' && el.autofit === 'resize')) nextPatch.h = autofitElementHeight({ ...el, ...nextPatch });
      return [el.id, nextPatch];
    })));
  }
  function updateElementText(id, text) {
    const slide = currentSlideFromRef(); const el = slide?.elements?.find(row => row.id === id);
    if (!slide || !el) return;
    const patch = { text };
    if (normalizeAutofit(el.autofit) === 'resize') patch.h = autofitElementHeight({ ...el, text });
    updateElement(id, patch, false);
  }
  function addSlide(layoutId = lastLayoutRef.current) {
    if (!editable) return;
    const current = deckRef.current; if (!current) return;
    const palette = themeFor(current.theme); const layout = layoutFor(layoutId).id; lastLayoutRef.current = layout;
    const active = currentSlideFromRef();
    const slide = {
      id: crypto.randomUUID(), hidden: false, layout, background: active?.background || palette.background, notes: '',
      transition: { ...slideTransitionFor(active) }, elements: createLayoutElements(layout, palette, {}, slideLabels(t)),
    };
    const index = active ? current.slides.findIndex(row => row.id === active.id) : current.slides.length - 1;
    const slides = [...current.slides]; slides.splice(index + 1, 0, slide);
    setDeckNext({ ...current, slides }); setActiveSlideId(slide.id); setSelectedIds([]); setEditingTextId(null);
  }
  function duplicateSlide() {
    if (!editable) return;
    const current = deckRef.current; const active = currentSlideFromRef(); if (!current || !active) return;
    const copy = cloneSlide(active);
    const index = current.slides.findIndex(row => row.id === active.id); const slides = [...current.slides]; slides.splice(index + 1, 0, copy);
    setDeckNext({ ...current, slides }); setActiveSlideId(copy.id); setSelectedIds([]); setEditingTextId(null);
  }
  function cloneSlideDataSafe(slide) {
    return {
      ...JSON.parse(JSON.stringify(slide || {})), id: crypto.randomUUID(), hidden: Boolean(slide?.hidden), notes: slide?.notes || '',
      elements: (slide?.elements || []).map(el => ({ ...JSON.parse(JSON.stringify(el)), id: crypto.randomUUID() })),
    };
  }
  function cloneSlide(slide) { return cloneSlideDataSafe(slide); }
  function deleteSlide() {
    if (!editable) return;
    const current = deckRef.current; if (!current || current.slides.length <= 1) return;
    const active = currentSlideFromRef(); if (!active) return;
    const index = current.slides.findIndex(row => row.id === active.id); const slides = current.slides.filter(row => row.id !== active.id);
    setDeckNext({ ...current, slides }); const next = slides[Math.max(0, Math.min(slides.length - 1, index - 1))]; setActiveSlideId(next.id); setSelectedIds([]); setEditingTextId(null);
  }
  function moveSlideTo(index, direction) {
    if (!editable) return;
    const current = deckRef.current; if (!current) return;
    const target = index + direction; if (target < 0 || target >= current.slides.length) return;
    const slides = [...current.slides]; [slides[index], slides[target]] = [slides[target], slides[index]];
    setDeckNext({ ...current, slides });
  }
  function toggleHidden() {
    if (!editable || !activeSlide) return;
    updateSlide({ hidden: !activeSlide.hidden });
    setMessage(activeSlide.hidden ? t('Slide is visible again.') : t('Slide hidden from the presentation.'));
  }
  function setSlideLayout(layoutId) {
    if (!editable || !activeSlide) return;
    const nextSlide = applySlideLayout(activeSlide, layoutId, theme, slideLabels(t));
    updateSlide({ layout: nextSlide.layout, elements: nextSlide.elements });
    setSelectedIds([]); setEditingTextId(null);
  }
  function setSlideTransition(type) {
    if (!editable || !activeSlide) return;
    updateSlide({ transition: { ...activeTransition, type } });
  }
  function applyTransitionToAll() {
    if (!editable || !activeSlide) return;
    const current = deckRef.current; const transition = { ...activeTransition };
    setDeckNext({ ...current, slides: current.slides.map(slide => ({ ...slide, transition: { ...transition } })) });
    setMessage(t('Transition applied to all slides.'));
  }
  function applyBackgroundToAll() {
    if (!editable || !activeSlide) return;
    const current = deckRef.current; const background = activeSlide.background || current.theme?.background || '#ffffff';
    setDeckNext({ ...current, slides: current.slides.map(slide => ({ ...slide, background })) });
    setMessage(t('Background applied to all slides.'));
  }
  function applyTheme(themeId) {
    if (!editable) return;
    const current = deckRef.current; if (!current) return;
    const picked = [...SLIDE_THEMES, ...normalizeCustomThemes(current.customThemes)].find(row => row.id === themeId) || SLIDE_THEMES[0];
    const nextTheme = { ...picked, font: supportsSlideV2 || LEGACY_FONT_SET.has(picked.font) ? picked.font : 'system' };
    const recolored = recolorDeckForTheme(current, nextTheme);
    setDeckNext({ ...recolored, customThemes: normalizeCustomThemes(current.customThemes) });
    setMessage(t('Theme applied.'));
  }
  function applyCustomTheme(patch) {
    if (!editable || !deckRef.current) return;
    const current = deckRef.current; const palette = themeFor(current.theme);
    const existing = palette.id && String(palette.id).startsWith('custom');
    const nextTheme = customThemeFrom({
      ...palette, ...patch,
      id: existing ? palette.id : `custom-${String(palette.id || 'theme').slice(0, 18)}`,
      label: existing ? palette.label : t('Custom theme'),
    });
    const recolored = recolorDeckForTheme(current, nextTheme);
    setDeckNext({ ...recolored, customThemes: normalizeCustomThemes(current.customThemes) });
  }
  function saveCustomTheme() {
    if (!editable || !deckRef.current) return;
    const current = deckRef.current; const palette = themeFor(current.theme);
    const label = themeNameDraft.trim() || t('Custom theme');
    const saved = customThemeFrom({
      ...palette, label,
      id: `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    });
    const customThemes = normalizeCustomThemes([...(current.customThemes || []).filter(row => row.id !== saved.id), saved]).slice(-8);
    setDeckNext({ ...recolorDeckForTheme(current, saved), customThemes });
    setThemeNameDraft('');
    setMessage(t('Theme saved.'));
  }
  function deleteCustomTheme(themeId) {
    if (!editable || !deckRef.current) return;
    const current = deckRef.current;
    const customThemes = normalizeCustomThemes((current.customThemes || []).filter(row => row.id !== themeId));
    const next = themeFor(current.theme).id === themeId
      ? { ...recolorDeckForTheme(current, SLIDE_THEMES[0]), customThemes }
      : { ...current, customThemes };
    setDeckNext(next);
    setMessage(t('Theme deleted.'));
  }
  function setThemeFont(font) {
    if (!editable || !deckRef.current) return;
    const current = deckRef.current;
    setDeckNext({ ...current, theme: { ...themeFor(current.theme), font } });
  }
  function clearSlideAnimations() {
    if (!editable || !activeSlide) return;
    updateSlide({ elements: (activeSlide.elements || []).map(el => ({ ...el, animation: undefined })) });
  }
  function toggleSlideNumbers() {
    if (!editable || !deckRef.current) return;
    setDeckNext({ ...deckRef.current, slideNumbers: !deckRef.current.slideNumbers });
  }
  function insertElement(type, extra = {}) {
    if (!editable) return;
    const current = deckRef.current; const slide = currentSlideFromRef(); if (!current || !slide) return;
    const palette = themeFor(current.theme); const offset = ((slide.elements?.length || 0) % 6) * 18;
    let el = null;
    if (type === 'text') { el = { ...newTextElement(palette, extra.text ?? t('Add text')), x: 140 + offset, y: 190 + offset }; }
    else if (type === 'shape') {
      const requested = extra.shapeVariant || extra.shape || 'rect';
      el = newShapeElement(palette, requested);
      const { shape: _shape, shapeVariant: _shapeVariant, ...rest } = extra;
      el = { ...el, ...rest };
      if (el.shape === 'line' || requested === 'line') {
        el.type = 'shape'; el.shape = 'line'; el.shapeVariant = undefined;
        el.fill = palette.foreground; el.borderColor = rest.borderColor || palette.foreground; el.borderWidth = rest.borderWidth ?? 4;
        el.linePath = rest.linePath || 'straight'; el.startArrow = rest.startArrow || 'none'; el.endArrow = rest.endArrow || 'none';
      }
      el.x = 170 + offset; el.y = 210 + offset;
      if (el.shape === 'line' && (el.linePath === 'elbow' || el.linePath === 'curved')) el.h = 90;
    }
    else if (type === 'chart') {
      const { chartType = 'bar', ...rest } = extra;
      el = { ...newChartElement(palette, chartType), ...rest };
      if (rest.x === undefined) el.x = 160 + offset;
      if (rest.y === undefined) el.y = 190 + offset;
    }
    else if (type === 'image') {
      const { x, y, w, h, ...rest } = extra;
      el = { ...newImageElement(), ...rest, ...(x !== undefined ? { x } : {}), ...(y !== undefined ? { y } : {}), ...(w !== undefined ? { w } : {}), ...(h !== undefined ? { h } : {}) };
      if (x === undefined) el.x = 230 + offset;
      if (y === undefined) el.y = 150 + offset;
    }
    else if (type === 'table') {
      el = {
        ...createTableElement({ rows: extra.rows || 3, cols: extra.cols || 3 }), x: 160 + offset, y: 170 + offset,
        fill: palette.id === 'light' ? '#ffffff' : (palette.surface || palette.background), color: palette.foreground, headerFill: palette.foreground,
      };
    }
    if (!el) return;
    el.x = clampValue(el.x, 0, Math.max(0, W - Math.min(el.w, 120)));
    el.y = clampValue(el.y, 0, Math.max(0, H - Math.min(el.h, 80)));
    updateSlide({ elements: [...(slide.elements || []), el] });
    setSelectedIds([el.id]);
  }
  function insertTable(rows, cols) {
    if (!supportsSlideV2) return;
    insertElement('table', { rows, cols });
    setTableHover(null);
    setMessage(t('Table inserted.'));
  }
  function deleteElement() {
    if (!editable || !selectedElements.length) return;
    const slide = currentSlideFromRef(); if (!slide) return;
    updateSlide({ elements: (slide.elements || []).filter(el => !selectedIdSet.has(el.id)) });
    setSelectedIds([]); setEditingTextId(null);
  }
  function duplicateElement() {
    if (!editable || !selectedElements.length || !activeSlide) return;
    const { copies, ids } = duplicateElements(activeSlide.elements || [], selectedElements.map(el => el.id), 28);
    if (!copies.length) return;
    updateSlide({ elements: [...(activeSlide.elements || []), ...copies] });
    setSelectedIds(ids);
  }
  function copySelection() {
    if (!selectedElements.length) return;
    clipboardRef.current = JSON.parse(JSON.stringify(selectedElements)); setClipboardHas(true);
    setMessage(selectedElements.length > 1 ? t('{count} objects copied.', { count: selectedElements.length }) : t('Object copied.'));
  }
  function cutSelection() {
    if (!selectedElements.length) return;
    copySelection(); deleteElement();
  }
  function pasteClipboard() {
    if (!editable || !Array.isArray(clipboardRef.current) || !clipboardRef.current.length || !activeSlide) return;
    const copies = pasteElements(clipboardRef.current, 28);
    if (!copies.length) return;
    updateSlide({ elements: [...(activeSlide.elements || []), ...copies] }); setSelectedIds(copies.map(el => el.id));
    setMessage(copies.length > 1 ? t('{count} objects pasted.', { count: copies.length }) : t('Object pasted.'));
  }
  function duplicateSelection() { if (selectedElements.length) duplicateElement(); else duplicateSlide(); }
  function deleteSelection() { if (selectedElements.length) deleteElement(); }
  function layerElement(direction) {
    if (!editable || !selectedElements.length || !activeSlide) return;
    const next = orderElements(activeSlide.elements || [], selectedElements.map(el => el.id), direction);
    updateSlide({ elements: next });
  }
  function alignElement(mode) {
    if (!editable || !selectedElements.length || !activeSlide) return;
    const next = alignElements(activeSlide.elements || [], selectedElements.map(el => el.id), mode);
    updateSlide({ elements: next });
  }
  function distributeSelected(axis) {
    if (!editable || selectedElements.length < 3 || !activeSlide) return;
    const next = distributeElements(activeSlide.elements || [], selectedElements.map(el => el.id), axis);
    updateSlide({ elements: next });
  }
  function centerSelected(axis) {
    if (!editable || !selectedElements.length || !activeSlide) return;
    updateSlide({ elements: centerElementsOnPage(activeSlide.elements || [], selectedElements.map(el => el.id), axis) });
  }
  function moveSlideToEdge(edge) {
    if (!editable) return;
    const current = deckRef.current; if (!current || !current.slides.length) return;
    const from = current.slides.findIndex(slide => slide.id === activeSlideId);
    if (from < 0) return;
    const to = edge === 'start' ? 0 : current.slides.length - 1;
    if (from === to) return;
    setDeckNext({ ...current, slides: reorderSlides(current.slides, from, to) });
  }
  function addAnimationToSelected() {
    if (!editable || !selectedElement || !activeSlide) return;
    const order = Math.min(20, maxAnimationStep(activeSlide) + 1);
    updateElement(selectedElement.id, { animation: { effect: 'fade', order, duration: 500, delay: 0 } });
  }
  function groupSelection() {
    if (!editable || selectedElements.length < 2 || !activeSlide) return;
    updateSlide({ elements: groupElements(activeSlide.elements || [], selectedElements.map(el => el.id), crypto.randomUUID()) });
    setMessage(t('Objects grouped.'));
  }
  function ungroupSelection() {
    if (!editable || !activeSlide) return;
    const ids = selectedElements.filter(el => el.groupId).map(el => el.id);
    if (!ids.length) return;
    updateSlide({ elements: ungroupElements(activeSlide.elements || [], ids) });
    setMessage(t('Objects ungrouped.'));
  }
  function rotateElement(delta) {
    if (!editable || !selectedElements.length || !activeSlide) return;
    updateSlide({ elements: rotateElements(activeSlide.elements || [], selectedElements.map(el => el.id), delta) });
  }
  function toggleBold() { if (selectedElement) updateSelected({ weight: (selectedElement.weight || 500) >= 650 ? 400 : 700 }); }
  function toggleItalic() { if (selectedElement) updateSelected({ italic: !selectedElement.italic }); }
  function toggleUnderline() { if (selectedElement) updateSelected({ underline: !selectedElement.underline }); }
  function toggleStrike() { if (selectedElement) updateSelected({ strike: !selectedElement.strike }); }
  function stepFontSize(delta) {
    if (!selectedElements.length) return;
    const patches = new Map(selectedElements.map(el => {
      const current = el.type === 'table' ? (el.size || 20) : (el.size || 32);
      return [el.id, { size: clampValue(current + delta, 8, el.type === 'table' ? 80 : 240) }];
    }));
    updateElementsById(patches);
  }
  function startEditingElement(el) {
    if (!editable || !el) return;
    if (!(el.type === 'text' || (el.type === 'shape' && (el.shape || 'rect') !== 'line'))) return;
    setSelectedIds([el.id]); if (editingTextId !== el.id) pushSnapshot();
    setEditingTextId(el.id);
  }
  function openImagePicker(mode = 'new') { setPickerMode(mode); setPickerOpen(true); }
  function uploadImage(mode = 'new') { uploadModeRef.current = mode; imageInput.current?.click(); }
  function insertImageWithFile(file) {
    if (!editable || !activeSlide) return;
    const count = activeSlide.elements?.length || 0;
    const el = { ...newImageElement(), itemId: file.id, alt: file.name || '', fit: 'contain', radius: '14px', x: 240 + (count % 4) * 24, y: 140 + (count % 4) * 20 };
    updateSlide({ elements: [...(activeSlide.elements || []), el] });
    setSelectedIds([el.id]);
  }
  function pickImage(file) {
    if (pickerMode === 'replace' && selectedElement?.type === 'image') {
      updateElement(selectedElement.id, { itemId: file.id, src: undefined, alt: selectedElement.alt || file.name || '', fit: selectedElement.fit || 'contain' });
    } else insertImageWithFile(file);
    setPickerOpen(false);
  }
  async function onImageFile(event) {
    const file = event.target.files?.[0]; event.target.value = '';
    if (!file) return;
    if (!String(file.type || '').startsWith('image/')) { setMessage(t('Choose an image file.')); return; }
    const mode = uploadModeRef.current; const target = selectedElement;
    setMessage(t('Uploading image…'));
    try {
      const result = await filesClient.upload(file, { parentId: null });
      if (mode === 'replace' && target?.type === 'image') updateElement(target.id, { itemId: result.item.id, src: undefined, alt: target.alt || file.name });
      else insertImageWithFile({ id: result.item.id, name: file.name });
      setMessage(t('Image uploaded'));
    } catch { setMessage(t('Image could not be uploaded.')); }
  }
  function applyImageUrl() {
    if (!editable || !selectedElement || selectedElement.type !== 'image') return;
    const value = imageUrlDraft.trim();
    if (!value) { updateElement(selectedElement.id, { src: undefined }); return; }
    if (!/^https?:\/\//i.test(value) || value.length > 2000) { setMessage(t('Enter a valid http or https image link.')); return; }
    updateElement(selectedElement.id, { src: value, itemId: null, alt: selectedElement.alt || '' });
    setMessage(t('Image link applied.'));
  }
  function commitLink() {
    if (!editable || !selectedElement) return;
    const value = linkDraft.trim();
    if (value && !/^(https?:|mailto:)/i.test(value)) { setMessage(t('Only http, https and mailto links are allowed.')); return; }
    if (value.length > 2000) { setMessage(t('This link is too long.')); return; }
    if ((selectedElement.link || '') !== value) updateElement(selectedElement.id, { link: value || undefined });
  }
  function startDrag(event, el, mode = 'move') {
    if (!editable || editingTextId === el.id || event.button !== 0) return;
    if (event.target instanceof Element && event.target.closest('.slide-inline-text')) return;
    event.preventDefault(); event.stopPropagation();
    event.currentTarget.closest('.slide-el')?.focus?.({ preventScroll: true });
    const rect = stageRef.current?.getBoundingClientRect(); if (!rect) return;
    const slide = currentSlideFromRef(); if (!slide) return;
    let ids;
    if (selectedIdSet.has(el.id) && selectedElements.length) ids = selectedElements.map(item => item.id);
    else { ids = expandGroupSelection(slide.elements || [], el.id); setSelectedIds(ids); }
    const idSet = new Set(ids);
    const origins = (slide.elements || []).filter(item => idSet.has(item.id)).map(item => ({ id: item.id, x: item.x, y: item.y, w: item.w, h: item.h }));
    const dragOrigins = origins.length ? origins : [{ id: el.id, x: el.x, y: el.y, w: el.w, h: el.h }];
    dragRef.current = {
      id: el.id, mode, startX: event.clientX, startY: event.clientY, x: el.x, y: el.y, w: el.w, h: el.h, origins: dragOrigins,
      scaleX: W / rect.width, scaleY: H / rect.height, baseDeck: deckRef.current, snapshotPushed: false,
    };
    try { event.currentTarget.setPointerCapture?.(event.pointerId); } catch { /* pointer capture is optional */ }
  }
  function moveDrag(event) {
    const drag = dragRef.current; if (!drag) return;
    const dx = (event.clientX - drag.startX) * drag.scaleX, dy = (event.clientY - drag.startY) * drag.scaleY;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
    if (!drag.snapshotPushed) { pushSnapshot(drag.baseDeck); drag.snapshotPushed = true; }
    if (pointerClickRef.current) pointerClickRef.current.moved = true;
    if (drag.mode === 'resize') {
      updateElement(drag.id, { w: Math.max(40, Math.round(drag.w + dx)), h: Math.max(30, Math.round(drag.h + dy)) }, false);
      return;
    }
    const primary = drag.origins.find(item => item.id === drag.id) || drag.origins[0] || { x: drag.x, y: drag.y, w: drag.w, h: drag.h };
    const rawX = Math.round(primary.x + dx), rawY = Math.round(primary.y + dy);
    const centerX = (W - primary.w) / 2, centerY = (H - primary.h) / 2;
    const snapX = snapToCenter && Math.abs(rawX - centerX) <= 8, snapY = snapToCenter && Math.abs(rawY - centerY) <= 8;
    let appliedDx = dx, appliedDy = dy;
    if (snapX) appliedDx += centerX - rawX;
    if (snapY) appliedDy += centerY - rawY;
    const targetX = clampValue(Math.round(primary.x + appliedDx), 0, Math.max(0, W - 40));
    const targetY = clampValue(Math.round(primary.y + appliedDy), 0, Math.max(0, H - 30));
    appliedDx += targetX - Math.round(primary.x + appliedDx);
    appliedDy += targetY - Math.round(primary.y + appliedDy);
    setSnapGuides(previous => previous.x === snapX && previous.y === snapY ? previous : { x: snapX, y: snapY });
    const current = deckRef.current; const slide = currentSlideFromRef(); if (!current || !slide) return;
    const originMap = new Map(drag.origins.map(item => [item.id, item]));
    const elements = (slide.elements || []).map(el => {
      const origin = originMap.get(el.id); if (!origin) return el;
      return { ...el, x: clampValue(Math.round(origin.x + appliedDx), 0, Math.max(0, W - 40)), y: clampValue(Math.round(origin.y + appliedDy), 0, Math.max(0, H - 30)) };
    });
    setDeckNext({ ...current, slides: current.slides.map(row => row.id === slide.id ? { ...row, elements } : row) }, false);
  }
  function endDrag() { dragRef.current = null; setSnapGuides(previous => previous.x || previous.y ? { x: false, y: false } : previous); }
  function startMarquee(event) {
    if (event.button !== 0) return;
    const rect = stageRef.current?.getBoundingClientRect(); if (!rect) return;
    const x = clampValue((event.clientX - rect.left) * (W / rect.width), 0, W);
    const y = clampValue((event.clientY - rect.top) * (H / rect.height), 0, H);
    marqueeRef.current = { startX: event.clientX, startY: event.clientY, originX: x, originY: y, currentX: x, currentY: y, additive: event.shiftKey || event.metaKey || event.ctrlKey, moved: false };
    setMarquee({ x, y, w: 0, h: 0 });
    try { event.currentTarget.setPointerCapture?.(event.pointerId); } catch { /* pointer capture is optional */ }
  }
  function moveMarquee(event) {
    const active = marqueeRef.current; if (!active) return;
    const rect = stageRef.current?.getBoundingClientRect(); if (!rect) return;
    const x = clampValue((event.clientX - rect.left) * (W / rect.width), 0, W);
    const y = clampValue((event.clientY - rect.top) * (H / rect.height), 0, H);
    const moved = active.moved || Math.abs(event.clientX - active.startX) > 3 || Math.abs(event.clientY - active.startY) > 3;
    marqueeRef.current = { ...active, currentX: x, currentY: y, moved };
    if (moved) setMarquee({ x: Math.min(active.originX, x), y: Math.min(active.originY, y), w: Math.abs(x - active.originX), h: Math.abs(y - active.originY) });
  }
  function finishMarquee() {
    const active = marqueeRef.current; marqueeRef.current = null; setMarquee(null);
    if (!active) return;
    if (!active.moved) { if (!active.additive) { setSelectedIds([]); setEditingTextId(null); } return; }
    const slide = currentSlideFromRef();
    const box = { x: Math.min(active.originX, active.currentX), y: Math.min(active.originY, active.currentY), w: Math.abs(active.currentX - active.originX), h: Math.abs(active.currentY - active.originY) };
    const direct = elementsInMarquee(slide?.elements || [], box);
    const expanded = new Set(direct);
    for (const id of direct) for (const member of expandGroupSelection(slide?.elements || [], id)) expanded.add(member);
    const hits = [...expanded];
    setSelectedIds(previous => active.additive ? [...new Set([...previous, ...hits])] : hits);
  }
  function handleStagePointerMove(event) { if (marqueeRef.current) { moveMarquee(event); return; } moveDrag(event); }
  function handleStagePointerUp() { if (marqueeRef.current) { finishMarquee(); return; } endDrag(); }
  function handleStagePointerCancel() { marqueeRef.current = null; setMarquee(null); endDrag(); }
  function handleElementClick(event, el) {
    event.stopPropagation(); setContextMenu(null);
    const info = pointerClickRef.current; pointerClickRef.current = null;
    if (!info || info.id !== el.id || info.moved) return;
    if (event.shiftKey || event.metaKey || event.ctrlKey) return;
    if (selectedIdSet.has(el.id) && selectedCount > 1) selectElement(el.id);
  }
  function startPresenting(presenter = false, fromIndex = null) {
    const current = deckRef.current; if (!current) return;
    const baseIndex = fromIndex === null ? current.slides.findIndex(slide => slide.id === activeSlideId) : fromIndex;
    const index = presentStartIndex(current.slides, baseIndex);
    if (index === null) { setMessage(t('Show at least one slide before presenting.')); return; }
    setShowNotes(false); setBlankScreen(null); setPresenterMode(Boolean(presenter)); setPresentStep(0); setElapsed(0); setPresentIndex(index);
    setTimerPaused(false); setLaserPointer(false); setLaserPos(null); setPresentHelpOpen(false);
    setPresentPickerOpen(false); setPresentMenuOpen(false); presentJumpRef.current = '';
    setContextMenu(null); setEditingTextId(null); setSlideshowMenuOpen(false);
    try { if (!document.fullscreenElement && document.documentElement.requestFullscreen) void document.documentElement.requestFullscreen().catch(() => {}); } catch { /* fullscreen is optional */ }
  }
  function exitPresenting() {
    setPresentIndex(null); setPresenterMode(false); setPresentStep(0); setBlankScreen(null); setShowNotes(false);
    setPresentPickerOpen(false); setPresentMenuOpen(false); presentJumpRef.current = '';
    setTimerPaused(false); setLaserPointer(false); setLaserPos(null); setPresentHelpOpen(false);
    if (presentJumpTimerRef.current) clearTimeout(presentJumpTimerRef.current);
    try { if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => {}); } catch { /* ignore */ }
  }
  function advancePresent(direction) {
    const slides = deckRef.current?.slides || []; if (presenting === null) return;
    setPresentPickerOpen(false); setPresentMenuOpen(false); presentJumpRef.current = '';
    const slide = slides[presenting]; const max = maxAnimationStep(slide);
    if (direction > 0) {
      if (presentStep < max) { setPresentStep(presentStep + 1); return; }
      const next = stepPresentIndex(slides, presenting, 1);
      if (next !== presenting) { setPresentIndex(next); setPresentStep(0); setBlankScreen(null); }
    } else {
      if (presentStep > 0) { setPresentStep(presentStep - 1); return; }
      const previous = stepPresentIndex(slides, presenting, -1);
      if (previous !== presenting) { setPresentIndex(previous); setPresentStep(0); setBlankScreen(null); }
    }
  }
  async function togglePresentFullscreen() {
    try { if (document.fullscreenElement) await document.exitFullscreen?.(); else await document.documentElement.requestFullscreen?.(); } catch { /* ignore */ }
  }
  async function toggleFullScreen() {
    const next = !fullScreen; setFullScreen(next);
    try {
      if (next) { if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.(); }
      else if (document.fullscreenElement) await document.exitFullscreen?.();
    } catch { /* keep the in-app full screen state */ }
  }
  function toggleRail() {
    if (railVisible && viewMode === 'grid') setViewMode('filmstrip');
    setRailVisible(value => !value);
  }
  function toggleNotesEditor() { setShowNotesEditor(value => !value); }
  async function goBack() {
    if (document.activeElement === titleInputRef.current) titleInputRef.current?.blur();
    if (!await saveNow() || !mounted.current || blocked.current) return;
    setPresentIndex(null); setEditingTextId(null); setParams({});
  }
  async function newPresentation() {
    if (!await saveNow()) return;
    try {
      const created = await client.appCreate('slides', t('Untitled presentation'), null, undefined, query.data?.item?.parentId || null);
      queryClient.setQueryData([...queryRoot, 'apps', 'item', created.item.id], created);
      void queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps', 'slides', 'list'] });
      setParams({ item: created.item.id });
    } catch (cause) { setMessage(cause?.message || t('Could not create a presentation.')); }
  }
  async function openImportedDeck(created) {
    queryClient.setQueryData([...queryRoot, 'apps', 'item', created.item.id], created);
    void queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps', 'slides', 'list'] });
    if (!await saveNow()) return;
    setParams({ item: created.item.id });
  }
  async function importFromFiles(file) {
    if (importBusy) return;
    setImportBusy(true); setMessage('');
    try {
      const { blob } = await filesClient.content(file.id);
      const title = String(file.name || '').replace(/\.[^.]+$/, '').trim() || t('Untitled presentation');
      const { deck } = await parseSlideDeck(blob, { name: file.name, mimeType: file.mimeType, title });
      const created = await client.appCreate('slides', title, deck, undefined, query.data?.item?.parentId || null);
      await openImportedDeck(created);
    } catch (cause) {
      setMessage(slideImportErrorMessage(cause, t));
    } finally { setImportBusy(false); }
  }
  function openImport() { setImportOpen(true); }
  function openShare() { setShareOpen(true); }
  function openHistory() { setContextPanel(null); setPanel(panel === 'history' ? null : 'history'); setLayoutDialog(null); }
  function toggleComments() { setContextPanel(null); setPanel(panel === 'comments' ? null : 'comments'); }
  function openComments() { setContextPanel(null); setPanel('comments'); }
  function closeComments() { setPanel(previous => previous === 'comments' ? null : previous); }
  function openMenuSearch() { setMenuSearchOpen(true); }
  function openShortcuts() { setShortcutsOpen(true); }
  function renameDeck() { titleInputRef.current?.focus(); titleInputRef.current?.select(); }
  function commitTitle() {
    const next = titleDraft.trim(); const currentName = deckDisplayTitle(deckRef.current, query.data?.item?.name, '');
    if (titleCancelRef.current) { pendingTitle.current = null; titleCancelRef.current = false; setTitleDraft(currentName); return; }
    if (!editable || query.data?.capabilities?.rename === false) return;
    if (!next) { setTitleDraft(currentName); setMessage(t('A presentation name is required.')); return; }
    if (next === currentName && !pendingTitle.current) return;
    pendingTitle.current = { name: next };
    return saveNow();
  }
  async function persistDeckTitle(next) {
    const nativeRename = typeof client.renameItem === 'function';
    let local = false;
    try {
      if (nativeRename) await client.renameItem(itemId, next);
      else await filesClient.rename(itemId, next);
    } catch (cause) {
      if (!nativeRename && isFilesServiceUnavailable(cause) && deckRef.current) local = true;
      else {
        if (cause?.code === 'revision_conflict' || cause?.status === 409) {
          blocked.current = true; setSaveConflict(true); setSaveDialogDismissed(false);
        }
        setMessage(cause?.message || t('Could not rename the presentation.'));
        return false;
      }
    }
    const updated = { ...deckRef.current, title: next };
    if (local) updated.titleOverride = true;
    else delete updated.titleOverride;
    setDeckNext(updated, false);
    queryClient.setQueryData([...queryRoot, 'apps', 'item', itemId], previous => previous ? { ...previous, item: { ...previous.item, name: next } } : previous);
    setMessage(t('Presentation renamed'));
    return true;
  }
  function printDeck() { if (typeof window !== 'undefined') window.print(); }
  async function exportDeck(format) {
    const current = deckRef.current; if (!current) return;
    const name = safeFileName(deckDisplayTitle(current, query.data?.item?.name, 'presentation'));
    try {
      if (format === 'json') downloadBlob(new Blob([JSON.stringify(current, null, 2)], { type: 'application/json' }), name + '.json');
      else if (format === 'html') {
        const mediaUrls = {};
        for (const slide of current.slides || []) {
          for (const el of slide.elements || []) {
            if (el?.type === 'image' && el.mediaKind && el.itemId && !el.src) {
              try {
                const blob = await loadEmbeddedMediaBlob({ client, filesClient, deckItemId: itemId, itemId: el.itemId });
                mediaUrls[el.id] = await blobToDataUrl(blob);
              } catch { /* The exported HTML keeps a poster with the media name. */ }
            }
          }
        }
        downloadBlob(new Blob([buildSlideHtmlExport(current, { title: name, lang: locale, notesLabel: t('Speaker notes'), mediaUrls })], { type: 'text/html;charset=utf-8' }), name + '.html');
      }
      else if (format === 'md') downloadBlob(new Blob([buildSlideOutline(current)], { type: 'text/markdown;charset=utf-8' }), name + '.md');
      else if (format === 'txt') downloadBlob(new Blob([buildSlideTextExport(current)], { type: slideExportMime.txt }), name + '.txt');
      else if (format === 'pptx') downloadBlob(new Blob([buildSlidePptx(current)], { type: slideExportMime.pptx }), name + '.pptx');
      else if (format === 'odp') downloadBlob(new Blob([buildSlideOdp(current)], { type: slideExportMime.odp }), name + '.odp');
      else if (format === 'pdf') downloadBlob(new Blob([buildSlidePdf(current)], { type: slideExportMime.pdf }), name + '.pdf');
      else if (format === 'svg') {
        const files = buildSlideSvgSlides(current);
        if (files.length === 1) downloadBlob(new Blob([files[0].svg], { type: slideExportMime.svg }), name + '.svg');
        else downloadBlob(new Blob([createStoredZip(files.map(file => ({ name: file.name, data: file.svg })))], { type: slideExportMime.zip }), name + '-svg.zip');
      } else if (format === 'png' || format === 'jpeg') {
        const files = await renderSlideDeckRaster(current, format);
        if (files.length === 1) downloadBlob(files[0].blob, name + '.' + (format === 'jpeg' ? 'jpg' : 'png'));
        else {
          const entries = [];
          for (const file of files) entries.push({ name: file.name, data: new Uint8Array(await file.blob.arrayBuffer()) });
          downloadBlob(new Blob([createStoredZip(entries)], { type: slideExportMime.zip }), name + '-' + format + '.zip');
        }
      } else if (format === 'print') printDeck();
    } catch (cause) { setMessage(cause?.message || t('Could not export the presentation.')); }
  }
  async function makeCopy() {
    const current = deckRef.current; if (!current) return;
    if (!await saveNow()) return;
    const copyTitle = t('Copy of {title}', { title: deckDisplayTitle(current, query.data?.item?.name, 'Presentation') });
    try {
      const created = await client.appCreate('slides', copyTitle, duplicateDeckContent(current, copyTitle), undefined, query.data?.item?.parentId || null);
      queryClient.setQueryData([...queryRoot, 'apps', 'item', created.item.id], created);
      void queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps', 'slides', 'list'] });
      setParams({ item: created.item.id });
    } catch (cause) { setMessage(cause?.message || t('Could not copy the presentation.')); }
  }
  async function trashDeck() {
    if (!await saveNow()) return;
    try {
      if (typeof client.trashItem === 'function') await client.trashItem(itemId);
      else await filesClient.trash(itemId);
      void queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps', 'slides'] });
      setParams({});
    } catch (cause) { setMessage(cause?.message || t('Could not move this presentation to the bin.')); }
  }
  async function createFromTemplate(templateId) {
    const template = templateFor(templateId); if (!template) return;
    if (!await saveNow()) return;
    try {
      const label = t(template.label);
      const created = await client.appCreate('slides', label, createTemplateDeck(templateId, label), undefined, query.data?.item?.parentId || null);
      queryClient.setQueryData([...queryRoot, 'apps', 'item', created.item.id], created);
      void queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps', 'slides', 'list'] });
      setTemplateGalleryOpen(false); setParams({ item: created.item.id });
    } catch (cause) { setMessage(cause?.message || t('Could not create a presentation.')); }
  }
  function openTemplateGallery() { setTemplateGalleryOpen(true); }
  function openLinkEditor() {
    if (!editable || !selectedElement) return;
    setPanel(null); setContextPanel('format');
    requestAnimationFrame(() => { linkInputRef.current?.focus(); linkInputRef.current?.select?.(); });
  }
  function openMediaDialog(kind) { setMediaDialog({ kind, url: '', error: '' }); }
  function mediaElementBox(kind) { return kind === 'audio' ? { x: 330, y: 300, w: 560, h: 96 } : { x: 320, y: 180, w: 640, h: 360 }; }
  function openMediaPicker(kind, mode = 'new') {
    if (!editable) return;
    setMediaPickerKind(kind); setMediaPickerMode(mode); setMediaPickerOpen(true);
  }
  function insertMediaFromFile(file, kind, mode = 'new', targetId = null) {
    if (!editable || !activeSlide) return false;
    if (mediaKindForFile(file) !== kind) {
      setMessage(t(kind === 'audio' ? 'Choose an audio file.' : 'Choose a video file.'));
      return false;
    }
    const patch = {
      mediaKind: kind, itemId: file.id, name: String(file.name || '').slice(0, 180),
      alt: String(file.name || (kind === 'audio' ? t('Audio') : t('Video'))).slice(0, 300), src: undefined,
    };
    if (mode === 'replace') {
      const target = targetId ? (activeSlide.elements || []).find(el => el.id === targetId) : selectedElement;
      if (!target || target.type !== 'image' || target.mediaKind !== kind) return false;
      updateElement(target.id, patch);
    } else {
      insertElement('image', { ...patch, ...mediaElementBox(kind), fit: 'contain' });
    }
    return true;
  }
  function pickMedia(file) {
    const inserted = insertMediaFromFile(file, mediaPickerKind, mediaPickerMode);
    if (inserted) {
      setMediaDialog(null); setMediaPickerOpen(false);
      return;
    }
    const error = t(mediaPickerKind === 'audio' ? 'Choose an audio file.' : 'Choose a video file.');
    setMediaDialog(previous => previous ? { ...previous, error } : previous);
  }
  function uploadMedia(kind, mode = 'new') {
    mediaUploadRef.current = { kind, mode, targetId: mode === 'replace' ? selectedElement?.id : null };
    mediaInput.current?.click();
  }
  async function onMediaFile(event) {
    const file = event.target.files?.[0]; event.target.value = '';
    if (!file) return;
    const target = mediaUploadRef.current;
    if (mediaKindForFile({ name: file.name, type: file.type }) !== target.kind) {
      const error = t(target.kind === 'audio' ? 'Choose an audio file.' : 'Choose a video file.');
      setMessage(error);
      setMediaDialog(previous => previous ? { ...previous, error } : previous);
      return;
    }
    setMediaUploading(true);
    setMessage(t('Uploading media…'));
    setMediaDialog(previous => previous ? { ...previous, error: '' } : previous);
    try {
      const result = await filesClient.upload(file, { parentId: null });
      const uploaded = { ...result.item, name: file.name || result.item?.name, mimeType: result.item?.mimeType || file.type };
      if (!insertMediaFromFile(uploaded, target.kind, target.mode, target.targetId)) throw new Error('Media kind mismatch.');
      setMediaDialog(null); setMessage(t('Media uploaded'));
    } catch (cause) {
      const error = cause?.code === 'unsupported_type' ? t('This media file type is not supported.')
        : cause?.code === 'too_large' ? t('This file is too large.') : t('Media could not be uploaded.');
      setMessage(error);
      setMediaDialog(previous => previous ? { ...previous, error } : previous);
    } finally { setMediaUploading(false); }
  }
  function openDestination(mode) {
    if (!query.data?.item) return;
    setDestination({ mode, item: query.data.item });
  }
  function finishDestination(mode, folderId) {
    if (mode === 'move') {
      queryClient.setQueryData([...queryRoot, 'apps', 'item', itemId], previous => previous ? { ...previous, item: { ...previous.item, parentId: folderId || null } } : previous);
      void queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps', 'slides', 'list'] });
      setMessage(t('Presentation moved'));
    } else if (mode === 'shortcut') {
      setMessage(t('Shortcut added'));
    }
    void queryClient.invalidateQueries({ queryKey: [...queryRoot, 'files'] });
  }
  async function updateLinkedChart(el) {
    if (!editable || !el || el.type !== 'chart' || !el.sourceSheetId) return;
    setChartBusy(true); setMessage(t('Updating chart…'));
    try {
      const resolved = await resolveLinkedSheetChart(client, el, { supportsSlideV2 });
      updateElement(el.id, linkedChartPatch(resolved));
      setMessage(t('Chart updated.'));
    } catch (cause) { setMessage(sheetChartErrorMessage(cause, t)); }
    finally { setChartBusy(false); }
  }
  function applyMediaUrl() {
    if (!editable || !selectedElement || selectedElement.type !== 'image' || !selectedElement.mediaKind) return;
    const kind = selectedElement.mediaKind; const value = imageUrlDraft.trim(); const parsed = parseMediaEmbed(value);
    if (!parsed || parsed.kind !== kind) { setMessage(t(kind === 'audio' ? 'Enter a valid audio URL.' : 'Enter a valid video URL.')); return; }
    updateElement(selectedElement.id, { src: parsed.src, itemId: null, name: undefined, alt: selectedElement.alt || (kind === 'audio' ? t('Audio') : t('Video')) });
    setMessage(t('Media link applied.'));
  }
  function submitMediaDialog(event) {
    event.preventDefault();
    if (!mediaDialog || mediaUploading) return;
    const parsed = parseMediaEmbed(mediaDialog.url);
    if (!parsed || parsed.kind !== mediaDialog.kind) {
      setMediaDialog(previous => previous ? { ...previous, error: t(previous.kind === 'audio' ? 'Enter a valid audio URL.' : 'Enter a valid video URL.') } : previous);
      return;
    }
    insertElement('image', {
      mediaKind: mediaDialog.kind, src: parsed.src, alt: mediaDialog.kind === 'audio' ? t('Audio') : t('Video'),
      ...mediaElementBox(mediaDialog.kind), fit: 'contain',
    });
    setMediaDialog(null);
  }
  function mutateTable(mutator, nextRange = null) {
    if (!editable || !selectedElement || selectedElement.type !== 'table') return;
    const current = normalizeTable(selectedElement);
    const range = activeTableRange || { r: 0, c: 0, r2: 0, c2: 0 };
    const next = normalizeTable(mutator(current, range));
    updateElement(selectedElement.id, next);
    setTableSelection({ elementId: selectedElement.id, ...(normalizeCellRange(nextRange, next) || normalizeCellRange(range, next)) });
    if (editingTableCell && (editingTableCell.r >= next.rows || editingTableCell.c >= next.cols)) setEditingTableCell(null);
  }
  function restored(result) {
    loaded.current = true;
    const next = normalizeSlideDeck(result.content, result.item?.name || 'Presentation');
    const json = JSON.stringify(next);
    pendingTitle.current = null; revisionRef.current = result.revision; setSavedJson(json); setSaveState('saved'); blocked.current = false; setSaveConflict(false); setSaveDialogDismissed(false);
    deckRef.current = next; setDeck(next); setActiveSlideId(next.slides[0]?.id || null); setTitleDraft(deckDisplayTitle(next, result.item?.name, ''));
    setSelectedIds([]); setEditingTextId(null); setPanel(null); setContextPanel(null); setUndoStack([]); setRedoStack([]); setMarquee(null);
    setPresentIndex(null); setPresenterMode(false); setPresentStep(0); setBlankScreen(null); setContextMenu(null);
    queryClient.setQueryData([...queryRoot, 'apps', 'item', itemId], result);
  }

  const commandCtx = {
    t, canEdit: editable, canEditCapability: editCapability, mode: effectiveMode, setMode: changeMode,
    supportsV2: supportsSlideV2, deck, activeSlide, selected: selectedElement, selectedCount, canUngroup, slideIndex: activeSlideIndex,
    canUndo: undoStack.length > 0, canRedo: redoStack.length > 0, clipboardHas, panel, railVisible,
    showNotesEditor, fullScreen, zoom, themeId: theme.id, layoutId: activeLayoutId, transitionType: activeTransition.type,
    slideNumbers: Boolean(deck?.slideNumbers),
    canPresent: deck ? hasVisibleSlides(deck.slides) : false, canShare: query.data?.capabilities?.share === true,
    canShareChat: query.data?.capabilities?.share === true && typeof client.conversations === 'function' && typeof client.sendMessage === 'function',
    canHistory: query.data?.capabilities?.history === true, canComment: query.data?.capabilities?.comment === true,
    canTrash, canMakeCopy: true, canMove: true, canInsertSheetChart: true,
    goBack, newPresentation, openShare, openShareChat: () => setShareChatOpen(true), renameDeck, openHistory, toggleComments, openComments, closeComments, exportDeck, printDeck, undo, redo, cutSelection, copySelection,
    pasteClipboard, duplicateSelection, deleteSelection, selectAllElements, startPresenting, toggleRail, toggleNotesEditor, toggleFullScreen,
    setZoom, insertElement, openImagePicker, uploadImage, insertTable, toggleBold, toggleItalic, toggleUnderline, toggleStrike, updateSelected,
    stepFontSize, applyTheme, layerElement, alignElement, centerElements: centerSelected, rotateElement, distributeElements: distributeSelected, groupSelection, ungroupSelection,
    addSlide, setSlideLayout, duplicateSlide, deleteSlide, toggleHidden,
    moveSlideTo, moveSlideToEdge, applyBackgroundToAll, applyTransitionToAll, setSlideTransition, toggleSlideNumbers,
    openTableDialog: () => { setTableDraft({ rows: 3, cols: 3 }); setTableHover(null); setTableDialogOpen(true); },
    openSlideNumbers, openPreferences, setLayoutDialog, openContextPanel, openShortcuts, openMenuSearch,
    makeCopy, trashDeck, openTemplateGallery, openImport, openMediaDialog, openLink: openLinkEditor,
    openDestination, openSheetChartDialog: () => setSheetChartOpen(true),
  };
  const commands = buildSlideCommands(commandCtx);
  const commandsById = new Map(commands.map(command => [command.id, command]));
  const menus = buildSlideMenus(commandCtx, commands);

  useEffect(() => {
    function onKey(event) {
      if (event.defaultPrevented || event.isComposing) return;
      if (presenting !== null) return;
      if (event.key === 'Escape' && fullScreen) { event.preventDefault(); setFullScreen(false); return; }
      const target = event.target;
      const typing = target instanceof Element && Boolean(target.closest('input, textarea, select, [contenteditable="true"]'));
      const dialogOpen = typeof document !== 'undefined' && Boolean(document.querySelector('[role="dialog"][data-state="open"], dialog[open]'));
      if (dialogOpen) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's' && !event.shiftKey) { event.preventDefault(); void saveNow(); return; }
      if (typing) return;
      if ((event.ctrlKey || event.metaKey) && event.key === 'F5') { event.preventDefault(); startPresenting(false); return; }
      if (event.key === '?' && !event.ctrlKey && !event.metaKey && !event.altKey) { event.preventDefault(); setShortcutsOpen(true); return; }
      for (const command of commands) {
        const shortcuts = [command.shortcut, command.alternateShortcut].filter(Boolean);
        if (!shortcuts.length) continue;
        if (!shortcuts.some(shortcut => matchesShortcut(event, shortcut))) continue;
        const state = commandState(command);
        if (!state.available) continue;
        event.preventDefault();
        if (!state.disabled) command.execute();
        return;
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [commands, presenting, fullScreen]);
  useEffect(() => {
    if (presenting === null) return undefined;
    function onKey(event) {
      if (event.defaultPrevented || event.isComposing) return;
      const target = event.target;
      if (target instanceof Element && target.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (event.key === ' ' && target instanceof HTMLButtonElement) return;
      const key = event.key;
      const lower = key.toLowerCase();
      if (blankScreen) {
        event.preventDefault();
        if (key === 'Escape') exitPresenting();
        else if (lower === 'b' || key === '.') setBlankScreen(blankScreen === 'black' ? null : 'black');
        else if (lower === 'w' || key === ',') setBlankScreen(blankScreen === 'white' ? null : 'white');
        else setBlankScreen(null);
        return;
      }
      if (/^[0-9]$/.test(key)) {
        event.preventDefault();
        presentJumpRef.current = (presentJumpRef.current + key).slice(-4);
        if (presentJumpTimerRef.current) clearTimeout(presentJumpTimerRef.current);
        presentJumpTimerRef.current = setTimeout(() => { presentJumpRef.current = ''; }, 1500);
        return;
      }
      if (key === 'Enter' && presentJumpRef.current) {
        event.preventDefault();
        const wanted = Number(presentJumpRef.current);
        presentJumpRef.current = '';
        const visible = visibleSlideIndexes(deckRef.current?.slides || []);
        if (wanted >= 1 && wanted <= visible.length) { setPresentIndex(visible[wanted - 1]); setPresentStep(0); setBlankScreen(null); }
        return;
      }
      if (key === 'ArrowRight' || key === ' ' || key === 'PageDown' || key === 'Enter') { event.preventDefault(); advancePresent(1); return; }
      if (key === 'ArrowLeft' || key === 'PageUp') { event.preventDefault(); advancePresent(-1); return; }
      if (key === 'Home' || key === 'End') {
        const visible = visibleSlideIndexes(deckRef.current?.slides || []);
        if (visible.length) { setPresentIndex(key === 'Home' ? visible[0] : visible[visible.length - 1]); setPresentStep(0); setBlankScreen(null); }
        event.preventDefault(); return;
      }
      if (lower === 's') { event.preventDefault(); setShowNotes(value => !value); return; }
      if (lower === 'l') { event.preventDefault(); setLaserPointer(value => !value); setLaserPos(null); return; }
      if (key === '?' || key === 'F1') { event.preventDefault(); setPresentHelpOpen(value => !value); return; }
      if (lower === 'b' || key === '.') { event.preventDefault(); setBlankScreen(value => value === 'black' ? null : 'black'); return; }
      if (lower === 'w' || key === ',') { event.preventDefault(); setBlankScreen(value => value === 'white' ? null : 'white'); return; }
      if (lower === 'f') { event.preventDefault(); void togglePresentFullscreen(); return; }
      if (key === 'Escape') { event.preventDefault(); if (presentHelpOpen) setPresentHelpOpen(false); else exitPresenting(); }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [presenting, presentStep, blankScreen, presentHelpOpen]);
  useEffect(() => {
    if (!selectedElements.length || !editable || presenting !== null || editingTextId) return undefined;
    function onKey(event) {
      if (event.defaultPrevented || document.activeElement?.isContentEditable) return;
      const target = event.target;
      if (target instanceof Element && target.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (document.activeElement !== document.body && !stageRef.current?.contains(document.activeElement)) return;
      const step = event.shiftKey ? 1 : 10;
      if (event.key === 'Escape') { event.preventDefault(); setSelectedIds([]); setEditingTextId(null); return; }
      const delta = event.key === 'ArrowLeft' ? [-step, 0] : event.key === 'ArrowRight' ? [step, 0] : event.key === 'ArrowUp' ? [0, -step] : event.key === 'ArrowDown' ? [0, step] : null;
      if (!delta) return;
      event.preventDefault();
      const current = deckRef.current; const slide = currentSlideFromRef(); if (!current || !slide) return;
      const idSet = new Set(selectedElements.map(el => el.id));
      const elements = (slide.elements || []).map(el => idSet.has(el.id) ? {
        ...el, x: clampValue((el.x || 0) + delta[0], 0, Math.max(0, W - 40)), y: clampValue((el.y || 0) + delta[1], 0, Math.max(0, H - 30)),
      } : el);
      updateSlide({ elements });
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedIds, activeSlideId, editable, presenting, editingTextId]);

  if (query.isPending || (!query.isError && !deck)) return <div className="v-page v-apps-page v-slides-page" lang={locale}>
    <WorkspaceSkeleton variant="editor" label={t('Loading…')} />
  </div>;
  if (!deck || !activeSlide) return <div className="v-page v-apps-page v-slides-page" lang={locale}>
    <StateMessage tone="error" headingLevel={1} title={t('Deck unavailable')} detail={t('This item is no longer available.')}>
      <ProductAction onClick={() => setParams({})}>{t('Back to list')}</ProductAction>
      <ProductAction busy={query.isFetching} onClick={() => query.refetch()}>{t('Try again')}</ProductAction>
    </StateMessage>
  </div>;

  const canPresent = hasVisibleSlides(deck.slides);
  const presentSlide = presenting !== null ? deck.slides[presenting] : null;
  const position = presenting !== null ? presentPosition(deck.slides, presenting) : { index: 0, total: 0 };
  const presentTransition = presentSlide ? slideTransitionFor(presentSlide) : null;
  const nextIndex = presenting !== null ? nextVisibleSlideIndex(deck.slides, presenting) : null;
  const nextSlide = nextIndex !== null && nextIndex !== presenting ? deck.slides[nextIndex] : null;
  const contextPanelVisible = Boolean(contextPanel) && !panel;
  const liveOnActive = collabState.connected ? livePeople.filter(person => person.connectionId !== collabState.you?.connectionId && person.blockId === activeSlide.id) : [];
  const hasTextSelection = selectedElements.some(el => ['text', 'shape', 'table'].includes(el.type));
  const animationOfSelected = normalizeAnimation(selectedElement?.animation);
  const selectedTable = selectedElement?.type === 'table' ? normalizeTable(selectedElement) : null;
  const activeCellStyle = selectedTable && activeTableRange ? tableCellStyleFor(selectedTable, activeTableRange.r, activeTableRange.c) : {};
  const textableSelected = Boolean(selectedElement && (selectedElement.type === 'text' || selectedElement.type === 'shape'));
  const shapeSelected = Boolean(selectedElement && (selectedElement.type === 'shape' || selectedElement.type === 'line'));
  const presentVisibleIndexes = presenting !== null ? visibleSlideIndexes(deck.slides) : [];
  const presentControls = <div className="slide-present-controls" data-presenter={presenterMode || undefined}>
    <button type="button" className="slide-present-nav" onClick={() => advancePresent(-1)} disabled={position.index <= 1 && presentStep === 0} aria-label={t('Previous slide')} title={t('Previous slide')}><ChevronLeft size={18} aria-hidden="true" /></button>
    <div className="slide-present-picker-wrap">
      <button type="button" className="slide-present-counter" aria-haspopup="menu" aria-expanded={presentPickerOpen} aria-label={t('Slides')} title={t('Slides')}
        onClick={() => { setPresentPickerOpen(value => !value); setPresentMenuOpen(false); }}>
        <span>{position.index} / {position.total}</span><ChevronDown size={13} aria-hidden="true" />
      </button>
      {presentPickerOpen && <div className="slide-present-picker" role="menu" aria-label={t('Slides')}>
        {presentVisibleIndexes.map((slideIndex, index) => <button key={deck.slides[slideIndex].id} type="button" role="menuitem" aria-current={slideIndex === presenting ? 'true' : undefined}
          onClick={() => { setPresentIndex(slideIndex); setPresentStep(0); setBlankScreen(null); setPresentPickerOpen(false); }}>
          <span>{index + 1}</span><span>{slideSummaryTitle(deck.slides[slideIndex]) || t('Slide {number}', { number: index + 1 })}</span>
        </button>)}
      </div>}
    </div>
    <button type="button" className="slide-present-nav" onClick={() => advancePresent(1)} disabled={position.index >= position.total && presentSlide && presentStep >= maxAnimationStep(presentSlide)} aria-label={t('Next slide')} title={t('Next slide')}><ChevronRight size={18} aria-hidden="true" /></button>
    {presentSlide && hasEntranceAnimations(presentSlide) && <small className="slide-present-build">{t('Build {step} of {total}', { step: presentStep, total: maxAnimationStep(presentSlide) })}</small>}
    <div className="slide-present-overflow-wrap">
      <button type="button" className="slide-present-options" aria-label={t('Options')} title={t('Options')} aria-haspopup="menu" aria-expanded={presentMenuOpen}
        onClick={() => { setPresentMenuOpen(value => !value); setPresentPickerOpen(false); }}><MoreHorizontal size={17} aria-hidden="true" /></button>
      {presentMenuOpen && <div className="slide-present-menu" role="menu" aria-label={t('Options')}>
        <button type="button" role="menuitemcheckbox" aria-checked={showNotes} onClick={() => { setShowNotes(value => !value); setPresentMenuOpen(false); }}>
          <FileText size={15} aria-hidden="true" />{t('Speaker notes')}
        </button>
        <button type="button" role="menuitemcheckbox" aria-checked={laserPointer} onClick={() => { setLaserPointer(value => !value); setLaserPos(null); setPresentMenuOpen(false); }}>
          <MousePointer2 size={15} aria-hidden="true" />{t('Laser pointer')}
        </button>
        <button type="button" role="menuitem" onClick={() => { setPresentHelpOpen(true); setPresentMenuOpen(false); }}>
          <Keyboard size={15} aria-hidden="true" />{t('Keyboard shortcuts')}
        </button>
      </div>}
    </div>
  </div>;

  const zoomIndex = SLIDE_ZOOMS.findIndex(level => String(level) === String(zoom));
  const contextItems = contextMenu ? (contextMenu.elementId
    ? ['edit.cut', 'edit.copy', 'edit.paste', 'edit.duplicate', 'edit.delete', null, 'insert.link', 'insert.animation', 'insert.comment', null, 'arrange.front', 'arrange.forward', 'arrange.backward', 'arrange.back', null, 'arrange.rotateLeft', 'arrange.rotateRight', null, 'arrange.group', 'arrange.ungroup', null, 'format.options', 'format.tableOptions', 'format.replaceImage', 'format.altText']
    : ['slide.new', 'slide.duplicate', 'slide.delete', null, 'slide.background', 'slide.layout', 'slide.theme', 'slide.transition', null, 'slide.moveUp', 'slide.moveDown', 'slide.moveFirst', 'slide.moveLast', null, 'slide.hidden']) : [];
  const menuLeft = contextMenu && typeof window !== 'undefined' ? Math.max(8, Math.min(contextMenu.x, window.innerWidth - 236)) : 0;
  const menuTop = contextMenu && typeof window !== 'undefined' ? Math.max(8, Math.min(contextMenu.y, window.innerHeight - 440)) : 0;
  function handleContextMenuKeyDown(event) {
    const nodes = [...(contextMenuRef.current?.querySelectorAll('[role="menuitem"]:not(:disabled)') || [])];
    if (!nodes.length) return;
    const index = nodes.indexOf(document.activeElement);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const next = event.key === 'ArrowDown' ? (index + 1 + nodes.length) % nodes.length : (index - 1 + nodes.length) % nodes.length;
      nodes[next]?.focus({ preventScroll: true });
    } else if (event.key === 'Home') { event.preventDefault(); nodes[0]?.focus({ preventScroll: true }); }
    else if (event.key === 'End') { event.preventDefault(); nodes[nodes.length - 1]?.focus({ preventScroll: true }); }
  }

  return <div className="v-page v-apps-page v-apps-editor-page v-slides-page" lang={locale} data-mode={effectiveMode} data-fullscreen={fullScreen || undefined}>
    <input ref={imageInput} type="file" className="sr-only" accept="image/png,image/jpeg,image/webp,image/gif" aria-hidden="true" tabIndex={-1} onChange={onImageFile} />
    <input ref={mediaInput} type="file" className="sr-only" accept={MEDIA_UPLOAD_ACCEPT} aria-hidden="true" tabIndex={-1} onChange={onMediaFile} />
    {fullScreen && <button type="button" className="slide-fullscreen-exit" onClick={() => { setFullScreen(false); if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => {}); }}><X size={15} aria-hidden="true" />{t('Exit')}</button>}
    <header className="apps-editor-head slide-editor-head">
      <div className="apps-editor-head-left">
        <button type="button" className="apps-back" onClick={goBack} aria-label={t('Back to list')} title={t('Back to list')}><ArrowLeft size={19} aria-hidden="true" /></button>
        <div className="apps-editor-title">
          {editable && query.data?.capabilities?.rename !== false ? <input ref={titleInputRef} className="doc-title-input" value={titleDraft} aria-label={t('Presentation name')} maxLength={180}
            onChange={event => setTitleDraft(event.target.value)} onBlur={() => void commitTitle()}
            onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); } if (event.key === 'Escape') { titleCancelRef.current = true; event.preventDefault(); event.currentTarget.blur(); } }} />
            : <h1 dir="auto">{deckDisplayTitle(deck, query.data.item?.name, t('Loading…'))}</h1>}
        </div>
      </div>
      <div className="apps-editor-head-actions slide-editor-head-actions">
        {collabState.connected && livePeople.length > 0 && <div className="doc-presence-stack" role="group" aria-label={livePeople.length === 1 ? t('One person in this presentation') : t('{count} people in this presentation', { count: livePeople.length })}>
          {livePeople.slice(0, 6).map(person => {
            const self = person.connectionId === collabState.you?.connectionId;
            const label = `${person.displayName}${self ? ' · ' + t('You') : ''} · ${presenceModeLabel(person.mode, t)}`;
            return <span key={person.connectionId} className="doc-presence-avatar" style={{ background: person.color || '#0071e3' }} title={label} aria-label={label}>{presenceInitials(person.displayName)}</span>;
          })}
          {livePeople.length > 6 && <span className="doc-presence-more">+{livePeople.length - 6}</span>}
        </div>}
        {query.data.capabilities?.history === true && <button type="button" className="apps-tool slide-header-icon" title={t('Version history')} aria-label={t('Version history')} onClick={openHistory}><History size={18} aria-hidden="true" /></button>}
        {query.data.capabilities?.comment === true && <button type="button" className="apps-tool slide-header-icon slide-header-comments" title={t('Comments')} aria-label={t('Comments')} onClick={toggleComments}>
          <MessageSquare size={18} aria-hidden="true" />{openCommentThreads.length > 0 && <span className="apps-head-count" aria-label={t('{count} open comments', { count: openCommentThreads.length })}>{openCommentThreads.length > 99 ? '99+' : openCommentThreads.length}</span>}
        </button>}
        {canPresent && <div className="slide-slideshow-split">
          <button type="button" className="slide-slideshow-main" title={t('Slideshow')} onClick={() => startPresenting(false)}><MonitorPlay size={15} aria-hidden="true" /><span>{t('Slideshow')}</span></button>
          <button type="button" className="slide-slideshow-caret" aria-label={t('Slideshow options')} title={t('Slideshow options')} aria-haspopup="menu" aria-expanded={slideshowMenuOpen}
            onClick={() => { setSlideshowMenuOpen(value => !value); setMoreMenuOpen(false); }}><ChevronDown size={15} aria-hidden="true" /></button>
          {slideshowMenuOpen && <div className="slide-header-menu slide-slideshow-menu" role="menu" aria-label={t('Slideshow options')}>
            <button type="button" role="menuitem" onClick={() => { setSlideshowMenuOpen(false); startPresenting(true); }}><Play size={15} aria-hidden="true" />{t('Presenter view')}</button>
            <button type="button" role="menuitem" onClick={() => { setSlideshowMenuOpen(false); startPresenting(false, 0); }}><MonitorPlay size={15} aria-hidden="true" />{t('Present from beginning')}</button>
            <button type="button" role="menuitem" onClick={() => { setSlideshowMenuOpen(false); startPresenting(false); }}><MonitorPlay size={15} aria-hidden="true" />{t('Start slideshow')}</button>
          </div>}
        </div>}
        {query.data.capabilities?.share === true && <button type="button" className="slide-share-btn" title={t('Share')} onClick={openShare}><Share2 size={16} aria-hidden="true" /><span>{t('Share')}</span></button>}
        <div className="slide-more-split">
          <button type="button" className="apps-tool slide-header-icon" title={t('Visionary exports')} aria-label={t('Visionary exports')} aria-haspopup="menu" aria-expanded={moreMenuOpen}
            onClick={() => { setMoreMenuOpen(value => !value); setSlideshowMenuOpen(false); }}><MoreHorizontal size={18} aria-hidden="true" /></button>
          {moreMenuOpen && <div className="slide-header-menu slide-more-menu" role="menu" aria-label={t('Visionary exports')}>
            <span className="slide-menu-caption">{t('Visionary exports')}</span>
            {SLIDE_VISIONARY_EXPORTS.map(([format, label, icon]) => <button key={format} type="button" role="menuitem" onClick={() => { setMoreMenuOpen(false); exportDeck(format); }}>
              <DocumentCommandIcon name={icon} size={15} />{t(label)}
            </button>)}
          </div>}
        </div>
      </div>
    </header>
    <DocumentMenuBar menus={menus} t={t} hidden={fullScreen || presenting !== null} searchOpen={menuSearchOpen} />
    <EditorToolbar className="slide-toolbar slide-google-toolbar" label={t('Presentation tools')}>
      <button type="button" className="slide-menus-pill" onClick={openMenuSearch} title={t('Menus')} aria-label={t('Menus')}>
        <Search size={16} aria-hidden="true" /><span>{t('Menus')}</span>
      </button>
      {editable && <EditorHistory t={t} onUndo={undoStack.length ? undo : undefined} onRedo={redoStack.length ? redo : undefined} />}
      <button type="button" className="apps-tool" onClick={printDeck} aria-label={t('Print')} title={t('Print')}><Printer size={17} aria-hidden="true" /></button>
      {editable && <button type="button" className="apps-tool" disabled={!selectedElement} aria-pressed={paintFormat} onClick={togglePaintFormat} aria-label={t('Paint format')} title={t('Paint format')}><Paintbrush size={17} aria-hidden="true" /></button>}
      <span className="slide-zoom-controls" role="group" aria-label={t('Zoom')}>
        <button type="button" className="apps-tool slide-zoom-btn" disabled={zoomIndex <= 0} onClick={() => setZoom(stepSlideZoom(zoom, -1, SLIDE_ZOOMS))} aria-label={t('Zoom out')} title={t('Zoom out')}><ZoomOut size={16} aria-hidden="true" /></button>
        <label className="slide-toolbar-zoom"><span className="sr-only">{t('Zoom')}</span>
          <select className="v-field" value={String(zoom)} aria-label={t('Zoom')} title={t('Zoom')} onChange={event => setZoom(event.target.value === 'fit' ? 'fit' : Number(event.target.value))}>
            {SLIDE_ZOOMS.map(level => <option key={level} value={String(level)}>{t(SLIDE_ZOOM_LABELS[level])}</option>)}
          </select>
        </label>
        <button type="button" className="apps-tool slide-zoom-btn" disabled={zoomIndex >= SLIDE_ZOOMS.length - 1} onClick={() => setZoom(stepSlideZoom(zoom, 1, SLIDE_ZOOMS))} aria-label={t('Zoom in')} title={t('Zoom in')}><ZoomIn size={16} aria-hidden="true" /></button>
      </span>
      {editable && <>
        <span className="slide-tool-sep" aria-hidden="true" />
        <button type="button" className="apps-tool" onClick={() => { setSelectedIds([]); setEditingTextId(null); }} aria-label={t('Select')} title={t('Select')} aria-pressed={!editingTextId}><MousePointer2 size={17} aria-hidden="true" /></button>
        <button type="button" className="apps-tool" onClick={() => insertElement('text')} aria-label={t('Text box')} title={t('Text box')}><Type size={17} aria-hidden="true" /></button>
        <EditorToolPanel label={t('Image')} closeLabel={t('Close')} icon={ImageIcon} disabled={!editable}>
          <EditorToolAction onClick={() => uploadImage('new')}><Upload size={16} aria-hidden="true" />{t('Upload from computer')}</EditorToolAction>
          <EditorToolAction onClick={() => openImagePicker('new')}><ImageIcon size={16} aria-hidden="true" />{t('Choose from Files')}</EditorToolAction>
        </EditorToolPanel>
        <EditorToolPanel label={t('Shape')} closeLabel={t('Close')} icon={Shapes} disabled={!editable}>
          <div className="slide-shape-grid">
            {shapeChoices.filter(shape => shape.id !== 'line').map(shape => <EditorToolAction key={shape.id} className="slide-shape-tile" title={t(shape.label)} aria-label={t(shape.label)} onClick={() => insertElement('shape', shape.base ? { shape: shape.base, shapeVariant: shape.id } : { shape: shape.id })}>
              <ShapeGlyph kind={shape.id} /><span>{t(shape.label)}</span>
            </EditorToolAction>)}
          </div>
        </EditorToolPanel>
        <button type="button" className="apps-tool" onClick={() => insertElement('shape', { shape: 'line' })} aria-label={t('Line')} title={t('Line')}><span className="slide-line-glyph" aria-hidden="true" /></button>
        {supportsSlideV2 && <button type="button" className="apps-tool" onClick={() => commandCtx.openTableDialog()} aria-label={t('Table')} title={t('Table')}><Table2 size={17} aria-hidden="true" /></button>}
        <EditorToolPanel label={t('Chart')} closeLabel={t('Close')} icon={BarChart3} disabled={!editable}>
          <div className="slide-chart-grid">
            {insertChartChoices.map(chart => <EditorToolAction key={chart.id} className="slide-chart-tile" onClick={() => insertElement('chart', { chartType: chart.id })}>
              <BarChart3 size={16} aria-hidden="true" /><span>{t(chart.label)}</span>
            </EditorToolAction>)}
            <EditorToolAction className="slide-chart-tile slide-chart-tile-sheets" onClick={() => setSheetChartOpen(true)}>
              <Table2 size={16} aria-hidden="true" /><span>{t('From Sheets')}</span>
            </EditorToolAction>
          </div>
        </EditorToolPanel>
        {canCommentCapability && <button type="button" className="apps-tool" onClick={openComments} aria-label={t('Add comment')} title={t('Add comment')}><MessageSquare size={17} aria-hidden="true" /></button>}
        <button type="button" className="apps-tool" disabled={!selectedElement} onClick={openLinkEditor} aria-label={t('Link')} title={t('Link')}><LinkIcon size={17} aria-hidden="true" /></button>
        <span className="slide-tool-sep" aria-hidden="true" />
        <label className="slide-toolbar-font" title={t('Font')}>
          <span className="sr-only">{t('Font')}</span>
          <select className="v-field" aria-label={t('Font')} disabled={!hasTextSelection || selectedElement?.type === 'table'} value={selectedElement?.font || 'system'} onChange={event => updateSelected({ font: event.target.value })}>
            {selectedElement?.font && !themeFonts.some(font => font.id === selectedElement.font) && <option value={selectedElement.font}>{selectedElement.font}</option>}
            {themeFonts.map(font => <option key={font.id} value={font.id}>{t(font.label)}</option>)}
          </select>
        </label>
        <label className="slide-toolbar-size" title={t('Size')}>
          <span className="sr-only">{t('Size')}</span>
          <input type="number" className="v-field" aria-label={t('Size')} min="8" max={selectedElement?.type === 'table' ? 80 : 240} disabled={!hasTextSelection}
            value={selectedElement?.type === 'table' ? (selectedTable?.size || 20) : (selectedElement?.size || 32)}
            onChange={event => updateSelected({ size: clampValue(Number(event.target.value) || 32, 8, selectedElement?.type === 'table' ? 80 : 240) })} />
        </label>
        <span className="slide-tool-sep" aria-hidden="true" />
        <label className="apps-tool slide-color-tool" title={t('Text color')}>
          <Droplet size={16} aria-hidden="true" /><input type="color" className="slide-tool-color-input" aria-label={t('Text color')} disabled={!hasTextSelection} value={cssColor(selectedElement?.color, theme.foreground)} onChange={event => updateSelected({ color: event.target.value })} />
        </label>
        <label className="apps-tool slide-color-tool" title={t('Highlight color')}>
          <Highlighter size={16} aria-hidden="true" /><input type="color" className="slide-tool-color-input" aria-label={t('Highlight color')} disabled={!hasTextSelection} value={cssColor(selectedElement?.highlight, '#fde68a')} onChange={event => updateSelected({ highlight: event.target.value })} />
        </label>
        <label className="apps-tool slide-color-tool" title={t('Fill color')}>
          <Paintbrush size={16} aria-hidden="true" /><input type="color" className="slide-tool-color-input" aria-label={t('Fill color')} disabled={!selectedElement || ['text', 'image'].includes(selectedElement.type)} value={cssColor(selectedElement?.fill, theme.accent)} onChange={event => updateSelected({ fill: event.target.value })} />
        </label>
        <label className="apps-tool slide-color-tool" title={t('Border color')}>
          <span className="slide-border-glyph" aria-hidden="true" /><input type="color" className="slide-tool-color-input" aria-label={t('Border color')} disabled={!selectedElement || !['shape', 'line', 'table'].includes(selectedElement.type)} value={cssColor(selectedElement?.borderColor, theme.foreground)} onChange={event => updateSelected({ borderColor: event.target.value, borderWidth: selectedElement?.borderWidth || 1 })} />
        </label>
        <span className="slide-tool-sep" aria-hidden="true" />
        <button type="button" className="apps-tool" disabled={!hasTextSelection} aria-pressed={Boolean(selectedElement && (selectedElement.weight || 500) >= 650)} aria-label={t('Bold')} title={t('Bold')} onClick={toggleBold}><Bold size={17} aria-hidden="true" /></button>
        <button type="button" className="apps-tool" disabled={!hasTextSelection} aria-pressed={Boolean(selectedElement?.italic)} aria-label={t('Italic')} title={t('Italic')} onClick={toggleItalic}><Italic size={17} aria-hidden="true" /></button>
        <button type="button" className="apps-tool" disabled={!hasTextSelection} aria-pressed={Boolean(selectedElement?.underline)} aria-label={t('Underline')} title={t('Underline')} onClick={toggleUnderline}><Underline size={17} aria-hidden="true" /></button>
        {[['left', 'Align left'], ['center', 'Align center'], ['right', 'Align right']].map(([align, label]) => <button key={align} type="button" className="apps-tool" disabled={!hasTextSelection} aria-pressed={(selectedElement?.align || 'left') === align} aria-label={t(label)} title={t(label)} onClick={() => updateSelected({ align })}>
          <span className="slide-align-glyph" data-align={align} aria-hidden="true" />
        </button>)}
        <button type="button" className="apps-tool" disabled={!hasTextSelection || selectedElement?.type === 'table'} aria-pressed={selectedElement?.list === 'bullet'} aria-label={t('Bulleted list')} title={t('Bulleted list')} onClick={() => updateSelected({ list: selectedElement?.list === 'bullet' ? 'none' : 'bullet' })}><List size={17} aria-hidden="true" /></button>
        <button type="button" className="apps-tool" disabled={!hasTextSelection || selectedElement?.type === 'table'} aria-pressed={selectedElement?.list === 'number'} aria-label={t('Numbered list')} title={t('Numbered list')} onClick={() => updateSelected({ list: selectedElement?.list === 'number' ? 'none' : 'number' })}><ListOrdered size={17} aria-hidden="true" /></button>
        <span className="slide-tool-sep" aria-hidden="true" />
        <button type="button" className="apps-tool" aria-pressed={contextPanel === 'format'} onClick={() => openContextPanel('format')} aria-label={t('Format options')} title={t('Format options')}><SlidersHorizontal size={17} aria-hidden="true" /></button>
      </>}
      {editable && <button type="button" className="apps-tool slide-fullscreen-btn" aria-label={t('Full screen')} title={t('Full screen')} aria-pressed={fullScreen} onClick={() => void toggleFullScreen()}><Maximize2 size={17} aria-hidden="true" /></button>}
    </EditorToolbar>
    <div className={`slides-layout ${panel ? 'has-panel' : contextPanelVisible ? 'has-context-panel' : ''} ${railVisible ? '' : 'rail-hidden'} ${viewMode === 'grid' ? 'is-grid-view' : ''}`} data-view={viewMode}>
      {railVisible && <aside className={`slide-rail ${viewMode === 'grid' ? 'slide-rail-grid' : 'slide-filmstrip'}`} aria-label={viewMode === 'grid' ? t('Slide sorter') : t('Slides')}>
        <ol className={`slide-thumbs ${viewMode === 'grid' ? 'slide-sorter-grid' : ''}`}>
          {deck.slides.map((slide, index) => {
            return <li key={slide.id} data-hidden={slide.hidden || undefined} data-drop-target={dragOverSlideId === slide.id || undefined} draggable={editable}
              onDragStart={event => { if (!editable) return; slideDragRef.current = index; event.dataTransfer.effectAllowed = 'move'; try { event.dataTransfer.setData('text/plain', String(index)); } catch { /* ignore */ } }}
              onDragOver={event => { if (!editable || slideDragRef.current === null) return; event.preventDefault(); setDragOverSlideId(slide.id); }}
              onDragLeave={() => setDragOverSlideId(previous => previous === slide.id ? null : previous)}
              onDrop={event => { if (!editable) return; event.preventDefault(); const from = slideDragRef.current; slideDragRef.current = null; setDragOverSlideId(null); if (from === null || from === index) return; setDeckNext({ ...deckRef.current, slides: reorderSlides(deckRef.current.slides, from, index) }); }}
              onDragEnd={() => { slideDragRef.current = null; setDragOverSlideId(null); }}>
              <div role="button" tabIndex={0} className="slide-thumb" aria-current={slide.id === activeSlide.id ? 'true' : undefined} aria-label={t('Slide {number}', { number: index + 1 }) + (slideSummaryTitle(slide) ? ': ' + slideSummaryTitle(slide) : '')}
                onClick={() => { setActiveSlideId(slide.id); setSelectedIds([]); setEditingTextId(null); }}
                onDoubleClick={() => { if (viewMode !== 'grid') return; setActiveSlideId(slide.id); setSelectedIds([]); setEditingTextId(null); setViewMode('filmstrip'); }}
                onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setActiveSlideId(slide.id); setSelectedIds([]); setEditingTextId(null); } }}
                onContextMenu={event => { event.preventDefault(); event.stopPropagation(); setActiveSlideId(slide.id); setSelectedIds([]); setEditingTextId(null); setContextMenu({ x: event.clientX, y: event.clientY, slideId: slide.id, elementId: null }); }}>
                <span className="slide-thumb-number">{index + 1}</span>
                <span className="slide-thumb-canvas" style={{ background: slide.background || theme.background }}>
                  <SlideView slide={slide} theme={theme} filesClient={filesClient} client={client} deckItemId={itemId} t={t} mini decorative slideNumber={slideShowsNumber(deck, slide) ? index + 1 : null} />
                  {slide.hidden && <span className="slide-hidden-icon"><EyeOff size={13} aria-hidden="true" /></span>}
                </span>
                {slide.hidden && <span className="sr-only">{t('Hidden slide')}</span>}
              </div>
            </li>;
          })}
        </ol>
        {editable && <div className="slide-new-controls">
          <button type="button" className="slide-new-button" onClick={() => addSlide()} aria-label={t('New slide')} title={t('New slide')}><Plus size={18} aria-hidden="true" /></button>
          <div className="slide-new-split">
            <button type="button" className="slide-new-caret" aria-label={t('New slide with layout')} title={t('New slide with layout')} aria-haspopup="menu" aria-expanded={newSlideMenuOpen}
              onClick={() => setNewSlideMenuOpen(value => !value)}><ChevronDown size={14} aria-hidden="true" /></button>
            {newSlideMenuOpen && <div className="slide-header-menu slide-new-menu" role="menu" aria-label={t('New slide with layout')}>
              {SLIDE_LAYOUTS.map(layout => <button key={layout.id} type="button" role="menuitem" onClick={() => { setNewSlideMenuOpen(false); addSlide(layout.id); }}>{t(layout.label)}</button>)}
            </div>}
          </div>
        </div>}
      </aside>}
      <div className="slide-stage-wrap">
        <div className="slide-canvas-scroll">
          <div className="slide-stage-shell" style={{ width: zoom === 'fit' ? '100%' : `${Number(zoom)}%` }}>
            <div ref={stageRef} className="slide-stage" style={{ background: activeSlide.background || theme.background, color: theme.foreground, fontFamily: themeFontFamily(theme) }}
              onPointerDown={event => { if (event.target === event.currentTarget && event.button === 0) startMarquee(event); }}
              onPointerMove={handleStagePointerMove} onPointerUp={handleStagePointerUp} onPointerCancel={handleStagePointerCancel}
              onContextMenu={event => { if (event.target !== event.currentTarget) return; event.preventDefault(); setSelectedIds([]); setEditingTextId(null); setContextMenu({ x: event.clientX, y: event.clientY, slideId: activeSlide.id, elementId: null }); }}>
              {snapGuides.x && <span className="slide-snap-line slide-snap-line-x" aria-hidden="true" />}
              {snapGuides.y && <span className="slide-snap-line slide-snap-line-y" aria-hidden="true" />}
              {marquee && marquee.w > 0 && marquee.h > 0 && <span className="slide-marquee" aria-hidden="true" style={{ left: `${(marquee.x / W) * 100}%`, top: `${(marquee.y / H) * 100}%`, width: `${(marquee.w / W) * 100}%`, height: `${(marquee.h / H) * 100}%` }} />}
              {slideShowsNumber(deck, activeSlide) && <span className="slide-number" aria-hidden="true">{activeSlideIndex + 1}</span>}
              {(activeSlide.elements || []).map(el => <div key={el.id} className="slide-el" data-type={el.type} data-selected={selectedIdSet.has(el.id) || undefined} data-editing={editingTextId === el.id || undefined}
                style={{ left: `${(el.x / W) * 100}%`, top: `${(el.y / H) * 100}%`, width: `${(el.w / W) * 100}%`, height: `${(el.h / H) * 100}%`, transform: el.rot ? `rotate(${el.rot}deg)` : undefined, opacity: el.opacity }}
                role="button" tabIndex={0} aria-pressed={selectedIdSet.has(el.id)} aria-label={el.text || el.alt || el.title || elementTypeLabel(el.type, t)}
                onKeyDown={event => {
                  if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); selectElement(el.id, event.shiftKey); }
                  if (event.key === 'F2') { event.preventDefault(); startEditingElement(el); }
                }}
                onClick={event => handleElementClick(event, el)}
                onDoubleClick={event => {
                  event.stopPropagation();
                  if (el.type === 'table') {
                    if (!editable) return;
                    setSelectedIds([el.id]);
                    const td = event.target instanceof Element ? event.target.closest('td[data-row]') : null;
                    const r = Number(td?.getAttribute('data-row') || 0), c = Number(td?.getAttribute('data-col') || 0);
                    setTableSelection({ elementId: el.id, r, c, r2: r, c2: c });
                    setEditingTableCell({ elementId: el.id, r, c });
                    setEditingTextId(null);
                  } else if (el.type === 'text' || (el.type === 'shape' && (el.shape || 'rect') !== 'line')) startEditingElement(el);
                  else if (selectedCount > 1) setSelectedIds([el.id]);
                }}
                onContextMenu={event => { event.preventDefault(); event.stopPropagation(); if (!selectedIdSet.has(el.id)) selectElement(el.id); setEditingTextId(null); setContextMenu({ x: event.clientX, y: event.clientY, slideId: activeSlide.id, elementId: el.id }); }}
                onPointerDown={event => {
                  if (editingTextId === el.id) return;
                  pointerClickRef.current = { id: el.id, moved: false };
                  event.stopPropagation();
                  const additive = event.shiftKey || event.metaKey || event.ctrlKey;
                  if (additive) { selectElement(el.id, true); return; }
                  if (!selectedIdSet.has(el.id)) selectElement(el.id);
                  if (!editable) return;
                  startDrag(event, el, 'move');
                }}>
                {editingTextId === el.id ? (el.type === 'shape'
                  ? <div className="slide-el-shape-wrap"><ShapeGraphic shape={el.shape || 'rect'} fill={el.fill || theme.accent} stroke={el.borderColor} strokeWidth={el.borderWidth || 0} lineStyle={el.lineStyle || 'solid'} radius={el.radius || shapeRadius(el.shape)} theme={theme} />
                    <textarea className="slide-inline-text slide-inline-shape-text" autoFocus value={el.text || ''} maxLength={6000} aria-label={t('Edit text')}
                      style={inlineTextStyleFor(el, theme, el.color || readableText(el.fill || theme.accent), el.align || 'center', '4%')}
                      onChange={event => updateElementText(el.id, event.target.value)} onBlur={() => setEditingTextId(null)}
                      onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') { event.preventDefault(); event.currentTarget.blur(); } }} onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()} /></div>
                  : <textarea className="slide-inline-text" autoFocus value={el.text || ''} maxLength={6000} aria-label={t('Edit text')}
                    style={inlineTextStyleFor(el, theme, el.color || theme.foreground, el.align || 'left', (((el.padding || 0) * 100) / W) + 'cqw')}
                    onChange={event => updateElementText(el.id, event.target.value)} onBlur={() => setEditingTextId(null)}
                    onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') { event.preventDefault(); event.currentTarget.blur(); } }} onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()} />)
                  : <ElementView el={el} theme={theme} filesClient={filesClient} client={client} deckItemId={itemId} t={t} hints={editable && selectedElementId === el.id}
                    tableProps={el.type === 'table' ? {
                      interactive: editable && selectedElementId === el.id && !editingTextId,
                      selectedRange: tableSelection?.elementId === el.id ? tableSelection : null,
                      editingCell: editingTableCell?.elementId === el.id ? editingTableCell : null,
                      onCellPointerDown: (r, c, event) => {
                        setEditingTextId(null);
                        setTableSelection(previous => {
                          if (event.shiftKey && previous?.elementId === el.id) return { elementId: el.id, ...normalizeCellRange({ r: previous.r, c: previous.c, r2: r, c2: c }, normalizeTable(el)) };
                          return { elementId: el.id, r, c, r2: r, c2: c };
                        });
                        if (editingTableCell && (editingTableCell.r !== r || editingTableCell.c !== c)) setEditingTableCell(null);
                      },
                      onCellDoubleClick: (r, c) => { if (!editable) return; setSelectedIds([el.id]); setTableSelection({ elementId: el.id, r, c, r2: r, c2: c }); setEditingTableCell({ elementId: el.id, r, c }); },
                      onCellChange: (r, c, value) => updateElement(el.id, updateTableCell(normalizeTable(el), r, c, value), false),
                      onCellBlur: () => setEditingTableCell(null),
                    } : null} />}
                {selectedCount === 1 && selectedIdSet.has(el.id) && editable && editingTextId !== el.id && <span className="slide-resize-handle" onPointerDown={event => { event.stopPropagation(); startDrag(event, el, 'resize'); }} aria-hidden="true" />}
              </div>)}
            </div>
            {activeCommentCount > 0 && <button type="button" className="slide-comment-pin" onClick={() => setPanel('comments')} aria-label={t('{count} open comments', { count: activeCommentCount })} title={t('{count} open comments', { count: activeCommentCount })}>
              <MessageSquare size={15} aria-hidden="true" /><span>{activeCommentCount}</span>
            </button>}
          </div>
        </div>
        {editable && (showNotesEditor
          ? <section className="slide-notes-panel" aria-labelledby="slide-speaker-notes-label">
            <div className="slide-notes-head">
              <label id="slide-speaker-notes-label" htmlFor="slide-speaker-notes">{t('Speaker notes')}</label>
              <button type="button" className="slide-notes-close" onClick={toggleNotesEditor} aria-label={t('Hide speaker notes')} title={t('Hide speaker notes')}><ChevronDown size={16} aria-hidden="true" /></button>
            </div>
            <textarea id="slide-speaker-notes" rows={3} maxLength={6000} value={activeSlide.notes || ''} placeholder={t('Click to add speaker notes')} aria-labelledby="slide-speaker-notes-label" onChange={event => updateSlide({ notes: event.target.value }, false)} />
          </section>
          : <button type="button" className="slide-notes-collapsed" onClick={toggleNotesEditor}>{t('Click to add speaker notes')}</button>)}
        {liveOnActive.length > 0 && <div className="slide-live-presence" role="status">{liveOnActive.map(person => <span key={person.connectionId} style={{ background: person.color || '#0071e3' }} title={`${person.displayName} · ${presenceModeLabel(person.mode, t)}`}>{person.displayName}</span>)}</div>}
      </div>
      {contextPanelVisible && <aside id="slide-context-panel" className="apps-side-panel slide-context-panel" aria-label={contextPanel === 'format' ? t('Format options') : contextPanel === 'theme' ? t('Change theme') : contextPanel === 'background' ? t('Change background') : t('Motion')}>
        <header>
          <h2>{contextPanel === 'format' ? t('Format options') : contextPanel === 'theme' ? t('Change theme') : contextPanel === 'background' ? t('Change background') : t('Motion')}</h2>
          <button type="button" className="apps-icon-btn slide-panel-close" onClick={closeContextPanel} aria-label={t('Close')}><X size={18} aria-hidden="true" /></button>
        </header>
        <div className="apps-side-scroll">
          {contextPanel === 'theme' && <>
            <PanelSection title={t('Theme')}>
              <div className="slide-theme-grid" role="group" aria-label={t('Theme')}>
                {themeChoices.map(item => <button key={item.id} type="button" className="slide-theme-option" data-selected={theme.id === item.id || undefined} aria-pressed={theme.id === item.id} disabled={!editable} onClick={() => applyTheme(item.id)} title={t(item.label)}>
                  <span className="slide-theme-swatch" style={{ background: item.background, borderColor: item.surface }}><i style={{ background: item.foreground }} /><b style={{ background: item.accent }} /><em style={{ background: item.surface }} /></span>
                  <span>{t(item.label)}</span>
                </button>)}
              </div>
              <Field label={t('Theme font')}><select className="v-field" value={themeFonts.some(font => font.id === theme.font) ? theme.font : 'system'} disabled={!editable} onChange={event => setThemeFont(event.target.value)}>
                {themeFonts.map(font => <option key={font.id} value={font.id}>{t(font.label)}</option>)}
              </select></Field>
            </PanelSection>
            <PanelSection title={t('Custom theme')}>
              <div className="slide-custom-theme-colors">
                <Field label={t('Background')}><input type="color" className="doc-color-field" disabled={!editable} value={cssColor(theme.background, '#ffffff')} onChange={event => applyCustomTheme({ background: event.target.value })} /></Field>
                <Field label={t('Text color')}><input type="color" className="doc-color-field" disabled={!editable} value={cssColor(theme.foreground, '#1d1d1f')} onChange={event => applyCustomTheme({ foreground: event.target.value })} /></Field>
                <Field label={t('Accent')}><input type="color" className="doc-color-field" disabled={!editable} value={cssColor(theme.accent, '#0071e3')} onChange={event => applyCustomTheme({ accent: event.target.value })} /></Field>
                <Field label={t('Surface')}><input type="color" className="doc-color-field" disabled={!editable} value={cssColor(theme.surface, '#f5f5f7')} onChange={event => applyCustomTheme({ surface: event.target.value })} /></Field>
              </div>
              <div className="slide-inline-field">
                <input className="v-field" maxLength={60} disabled={!editable} placeholder={t('Theme name')} aria-label={t('Theme name')} value={themeNameDraft} onChange={event => setThemeNameDraft(event.target.value)} />
                <ProductAction variant="quiet" type="button" disabled={!editable} onClick={saveCustomTheme}>{t('Save theme')}</ProductAction>
              </div>
              {customThemes.length > 0 && <ul className="slide-custom-theme-list">
                {customThemes.map(item => <li key={item.id}>
                  <button type="button" className="slide-custom-theme-pick" aria-pressed={theme.id === item.id} onClick={() => applyTheme(item.id)}>{item.label}</button>
                  <button type="button" className="apps-icon-btn" aria-label={t('Delete theme')} title={t('Delete theme')} onClick={() => deleteCustomTheme(item.id)}><X size={14} aria-hidden="true" /></button>
                </li>)}
              </ul>}
            </PanelSection>
          </>}
          {contextPanel === 'background' && <>
            <PanelSection title={t('Color')}>
              <div className="slide-bg-row">
                <Field label={t('Color')}><input type="color" className="doc-color-field" value={cssColor(activeSlide.background, theme.background)} disabled={!editable} onChange={event => updateSlide({ background: event.target.value })} /></Field>
              </div>
              <div className="slide-bg-swatches" role="group" aria-label={t('Background presets')}>
                {slideBackgroundPalette.map(item => <button key={item.value} type="button" disabled={!editable} aria-label={t(item.label)} title={t(item.label)} aria-pressed={String(activeSlide.background || '').toLowerCase() === item.value.toLowerCase()}
                  className="slide-bg-swatch" style={{ background: item.value }} onClick={() => updateSlide({ background: item.value })} />)}
              </div>
              {editable && <ProductAction variant="quiet" onClick={applyBackgroundToAll}><Copy size={15} aria-hidden="true" />{t('Apply background to all slides')}</ProductAction>}
              <ProductAction variant="primary" type="button" onClick={closeContextPanel}>{t('Done')}</ProductAction>
            </PanelSection>
          </>}
          {contextPanel === 'motion' && <>
            <PanelSection title={t('Slide transition')}>
              <div className="apps-field-row">
                <Field label={t('Effect')}><select className="v-field" value={activeTransition.type} disabled={!editable} onChange={event => setSlideTransition(event.target.value)}>
                  {SLIDE_TRANSITIONS.map(row => <option key={row.id} value={row.id}>{t(row.label)}</option>)}
                </select></Field>
                <Field label={t('Direction')}><select className="v-field" value={activeTransition.direction} disabled={!editable || !['slide', 'push'].includes(activeTransition.type)} onChange={event => updateSlide({ transition: { ...activeTransition, direction: event.target.value } })}>
                  {SLIDE_TRANSITION_DIRECTIONS.map(row => <option key={row.id} value={row.id}>{t(row.label)}</option>)}
                </select></Field>
              </div>
              <Field label={t('Duration')}><div className="slide-range-field">
                <input type="range" min="100" max="3000" step="100" value={activeTransition.duration} disabled={!editable || activeTransition.type === 'none'} onPointerDown={() => { if (editable) pushSnapshot(); }} aria-label={t('Transition duration')}
                  onChange={event => updateSlide({ transition: { ...activeTransition, duration: Number(event.target.value) } }, false)} />
                <span>{activeTransition.duration} ms</span>
              </div></Field>
              {editable && <ProductAction variant="quiet" onClick={applyTransitionToAll}><Copy size={15} aria-hidden="true" />{t('Apply to all slides')}</ProductAction>}
            </PanelSection>
            <PanelSection title={t('Object animations')}>
              {animatedElements.length > 0 ? <ul className="slide-animation-list">
                {animatedElements.map(el => {
                  const animation = normalizeAnimation(el.animation);
                  const label = String(el.text || el.title || '').trim().slice(0, 32) || elementTypeLabel(el.type, t);
                  const triggerLabel = SLIDE_ANIMATION_TRIGGERS.find(row => row.id === animationTriggerFor(el))?.label || 'On click';
                  return <li key={el.id}><button type="button" onClick={() => selectElement(el.id)}><strong>{label}</strong><small>{t(SLIDE_ANIMATIONS.find(row => row.id === animation.effect)?.label || 'None')} · {t(triggerLabel)} · {animationStepFor(el)}</small></button></li>;
                })}
              </ul> : <p className="apps-muted slide-panel-empty">{t('No animations yet.')}</p>}
              {editable && selectedElement && animationOfSelected.effect === 'none' && <ProductAction variant="quiet" onClick={addAnimationToSelected}><Plus size={15} aria-hidden="true" />{t('Add animation')}</ProductAction>}
              {editable && animatedElements.length > 0 && <ProductAction variant="quiet" onClick={clearSlideAnimations}><X size={15} aria-hidden="true" />{t('Clear animations')}</ProductAction>}
            </PanelSection>
            <PanelSection title={t('Animation')}>
              {selectedElement && selectedAnimation ? <>
                <div className="apps-field-row">
                  <Field label={t('Effect')}><select className="v-field" value={selectedAnimation.effect} disabled={!editable} onChange={event => updateElement(selectedElement.id, { animation: { ...selectedAnimation, effect: event.target.value } })}>
                    {SLIDE_ANIMATIONS.map(row => <option key={row.id} value={row.id}>{t(row.label)}</option>)}
                  </select></Field>
                  <Field label={t('Start')}><select className="v-field" value={selectedAnimation.trigger} disabled={!editable || selectedAnimation.effect === 'none'} onChange={event => updateElement(selectedElement.id, { animation: { ...selectedAnimation, trigger: normalizeAnimationTrigger(event.target.value) } })}>
                    {SLIDE_ANIMATION_TRIGGERS.map(row => <option key={row.id} value={row.id}>{t(row.label)}</option>)}
                  </select></Field>
                </div>
                <div className="apps-field-row">
                  <Field label={t('Order')}><input type="number" className="v-field" min="1" max="20" value={selectedAnimation.order} disabled={!editable || selectedAnimation.effect === 'none'} onChange={event => updateElement(selectedElement.id, { animation: { ...selectedAnimation, order: clampValue(Math.round(Number(event.target.value) || 1), 1, 20) } })} /></Field>
                  <Field label={t('Duration')}><input type="number" className="v-field" min="100" max="3000" step="50" value={selectedAnimation.duration} disabled={!editable || selectedAnimation.effect === 'none'} onChange={event => updateElement(selectedElement.id, { animation: { ...selectedAnimation, duration: clampValue(Number(event.target.value) || 500, 100, 3000) } })} /></Field>
                </div>
                <div className="apps-field-row">
                  <Field label={t('Delay')}><input type="number" className="v-field" min="0" max="5000" step="50" value={selectedAnimation.delay} disabled={!editable || selectedAnimation.effect === 'none'} onChange={event => updateElement(selectedElement.id, { animation: { ...selectedAnimation, delay: clampValue(Number(event.target.value) || 0, 0, 5000) } })} /></Field>
                </div>
                {selectedAnimation.effect !== 'none' && <ProductAction variant="quiet" type="button" onClick={() => startPresenting(false, activeSlideIndex)}><Play size={15} aria-hidden="true" />{t('Preview animation')}</ProductAction>}
              </> : <p className="apps-muted slide-panel-empty">{t('Select an object to animate.')}</p>}
            </PanelSection>
          </>}
          {contextPanel === 'format' && (!selectedElement
            ? <p className="apps-muted slide-panel-empty">{t('Select an object on the slide.')}</p>
            : selectedCount > 1 ? <>
            <div className="slide-panel-heading"><span>{t('{count} selected', { count: selectedCount })}</span></div>
            <PanelSection title={t('Multiple objects')}>
              <p className="apps-muted slide-multi-hint">{t('Align, distribute, group or arrange the selected objects together.')}</p>
              <div className="slide-align-grid" role="group" aria-label={t('Align selected objects')}>
                {[['left', 'Left'], ['center', 'Center'], ['right', 'Right'], ['top', 'Top'], ['middle', 'Middle'], ['bottom', 'Bottom']].map(([mode, label]) => <button key={mode} type="button" className="slide-mini-btn" disabled={!editable} onClick={() => alignElement(mode)}>{t(label)}</button>)}
              </div>
              <div className="slide-arrange-grid">
                <ProductAction variant="quiet" disabled={!editable || selectedCount < 3} onClick={() => distributeSelected('horizontal')}>{t('Distribute horizontally')}</ProductAction>
                <ProductAction variant="quiet" disabled={!editable || selectedCount < 3} onClick={() => distributeSelected('vertical')}>{t('Distribute vertically')}</ProductAction>
                <ProductAction variant="quiet" disabled={!editable || selectedCount < 2} onClick={groupSelection}>{t('Group')}</ProductAction>
                <ProductAction variant="quiet" disabled={!editable || !canUngroup} onClick={ungroupSelection}>{t('Ungroup')}</ProductAction>
              </div>
            </PanelSection>
            <PanelSection title={t('Arrange')}>
              <div className="slide-arrange-grid">
                <ProductAction variant="quiet" disabled={!editable} onClick={duplicateElement}><Copy size={15} aria-hidden="true" />{t('Duplicate')}</ProductAction>
                <ProductAction variant="quiet" disabled={!editable} onClick={() => layerElement('front')}>{t('Bring to front')}</ProductAction>
                <ProductAction variant="quiet" disabled={!editable} onClick={() => layerElement('forward')}>{t('Bring forward')}</ProductAction>
                <ProductAction variant="quiet" disabled={!editable} onClick={() => layerElement('backward')}>{t('Send backward')}</ProductAction>
                <ProductAction variant="quiet" disabled={!editable} onClick={() => layerElement('back')}>{t('Send to back')}</ProductAction>
                <ProductAction variant="quiet" disabled={!editable} onClick={() => rotateElement(90)}><RotateCcw size={15} aria-hidden="true" />{t('Rotate left')}</ProductAction>
                <ProductAction variant="quiet" disabled={!editable} onClick={() => rotateElement(-90)}><RotateCw size={15} aria-hidden="true" />{t('Rotate right')}</ProductAction>
                <ProductAction variant="quiet" disabled={!editable} onClick={deleteElement}><Trash2 size={15} aria-hidden="true" />{t('Delete')}</ProductAction>
              </div>
            </PanelSection>
          </> : <>
            <div className="slide-panel-heading"><span>{elementTypeLabel(selectedElement.type, t)}</span></div>
            <PanelSection title={t('Position and size')}>
              <div className="apps-field-row">
                <Field label="X"><input type="number" className="v-field" value={Math.round(selectedElement.x)} disabled={!editable} onChange={event => updateElement(selectedElement.id, { x: clampValue(Number(event.target.value) || 0, -5000, 5000) })} /></Field>
                <Field label="Y"><input type="number" className="v-field" value={Math.round(selectedElement.y)} disabled={!editable} onChange={event => updateElement(selectedElement.id, { y: clampValue(Number(event.target.value) || 0, -5000, 5000) })} /></Field>
              </div>
              <div className="apps-field-row">
                <Field label="W"><input type="number" className="v-field" min="20" value={Math.round(selectedElement.w)} disabled={!editable} onChange={event => updateElement(selectedElement.id, { w: Math.max(20, Number(event.target.value) || 20) })} /></Field>
                <Field label="H"><input type="number" className="v-field" min="20" value={Math.round(selectedElement.h)} disabled={!editable} onChange={event => updateElement(selectedElement.id, { h: Math.max(20, Number(event.target.value) || 20) })} /></Field>
              </div>
              <div className="apps-field-row">
                <Field label={t('Rotation')}><input type="number" className="v-field" min="-180" max="180" value={Math.round(selectedElement.rot || 0)} disabled={!editable} onChange={event => updateElement(selectedElement.id, { rot: clampValue(Number(event.target.value) || 0, -180, 180) })} /></Field>
                <Field label={t('Opacity')}><input type="number" className="v-field" min="5" max="100" value={Math.round((selectedElement.opacity ?? 1) * 100)} disabled={!editable} onChange={event => updateElement(selectedElement.id, { opacity: clampValue(Number(event.target.value) || 100, 5, 100) / 100 })} /></Field>
              </div>
              <div className="slide-align-grid" role="group" aria-label={t('Align to slide')}>
                {[['left', 'Left'], ['center', 'Center'], ['right', 'Right'], ['top', 'Top'], ['middle', 'Middle'], ['bottom', 'Bottom']].map(([mode, label]) => <button key={mode} type="button" className="slide-mini-btn" disabled={!editable} onClick={() => alignElement(mode)}>{t(label)}</button>)}
              </div>
            </PanelSection>
            {textableSelected && <PanelSection title={selectedElement.type === 'shape' ? t('Shape text') : t('Text')}>
              <Field label={t('Text')}><textarea className="v-field" rows={4} maxLength={6000} value={selectedElement.text || ''} disabled={!editable} onChange={event => updateElementText(selectedElement.id, event.target.value)} /></Field>
              <div className="apps-field-row">
                <Field label={t('Font')}><select className="v-field" value={themeFonts.some(font => font.id === selectedElement.font) ? selectedElement.font : 'system'} disabled={!editable} onChange={event => updateElement(selectedElement.id, { font: event.target.value })}>
                  {selectedElement.font && !themeFonts.some(font => font.id === selectedElement.font) && <option value={selectedElement.font}>{selectedElement.font}</option>}
                  {themeFonts.map(font => <option key={font.id} value={font.id}>{t(font.label)}</option>)}
                </select></Field>
                <Field label={t('Size')}><input type="number" className="v-field" min="8" max="240" value={selectedElement.size || 32} disabled={!editable} onChange={event => updateElement(selectedElement.id, { size: clampValue(Number(event.target.value) || 32, 8, 240) })} /></Field>
              </div>
              <div className="apps-field-row">
                <Field label={t('Weight')}><select className="v-field" value={selectedElement.weight || 500} disabled={!editable} onChange={event => updateElement(selectedElement.id, { weight: Number(event.target.value) })}>
                  <option value="400">{t('Regular')}</option><option value="500">{t('Medium')}</option><option value="600">{t('Semibold')}</option><option value="700">{t('Bold')}</option>
                </select></Field>
                <Field label={t('Color')}><input type="color" className="doc-color-field" value={cssColor(selectedElement.color, theme.foreground)} disabled={!editable} onChange={event => updateElement(selectedElement.id, { color: event.target.value })} /></Field>
              </div>
              <div className="slide-check-row">
                <label className="slide-check"><input type="checkbox" checked={Boolean(selectedElement.italic)} disabled={!editable} onChange={toggleItalic} />{t('Italic')}</label>
                <label className="slide-check"><input type="checkbox" checked={Boolean(selectedElement.underline)} disabled={!editable} onChange={toggleUnderline} />{t('Underline')}</label>
                <label className="slide-check"><input type="checkbox" checked={Boolean(selectedElement.strike)} disabled={!editable} onChange={toggleStrike} />{t('Strikethrough')}</label>
              </div>
              <div className="apps-field-row">
                <Field label={t('Align')}><select className="v-field" value={selectedElement.align || 'left'} disabled={!editable} onChange={event => updateElement(selectedElement.id, { align: event.target.value })}>
                  <option value="left">{t('Left')}</option><option value="center">{t('Center')}</option><option value="right">{t('Right')}</option>
                </select></Field>
                <Field label={t('Vertical align')}><select className="v-field" value={selectedElement.verticalAlign || 'top'} disabled={!editable} onChange={event => updateElement(selectedElement.id, { verticalAlign: event.target.value })}>
                  <option value="top">{t('Top')}</option><option value="middle">{t('Middle')}</option><option value="bottom">{t('Bottom')}</option>
                </select></Field>
              </div>
              <div className="apps-field-row">
                <Field label={t('Line spacing')}><input type="number" className="v-field" min="0.8" max="3" step="0.05" value={selectedElement.lineHeight || 1.25} disabled={!editable} onChange={event => updateElement(selectedElement.id, { lineHeight: clampValue(Number(event.target.value) || 1.25, 0.8, 3) })} /></Field>
                <Field label={t('Letter spacing')}><input type="number" className="v-field" min="-2" max="30" step="0.5" value={selectedElement.letterSpacing || 0} disabled={!editable} onChange={event => updateElement(selectedElement.id, { letterSpacing: clampValue(Number(event.target.value) || 0, -2, 30) })} /></Field>
              </div>
              <div className="apps-field-row">
                <Field label={t('Baseline')}><select className="v-field" value={normalizeBaseline(selectedElement.baseline)} disabled={!editable} onChange={event => updateElement(selectedElement.id, { baseline: event.target.value === 'normal' ? undefined : event.target.value })}>
                  {SLIDE_BASELINES.map(row => <option key={row.id} value={row.id}>{t(row.label)}</option>)}
                </select></Field>
                <Field label={t('Text fitting')}><select className="v-field" value={normalizeAutofit(selectedElement.autofit)} disabled={!editable} onChange={event => updateSelected({ autofit: event.target.value })}>
                  {SLIDE_AUTOFIT_OPTIONS.map(row => <option key={row.id} value={row.id}>{t(row.label)}</option>)}
                </select></Field>
              </div>
              {selectedElement.type === 'text' && <div className="apps-field-row">
                <Field label={t('Padding')}><input type="number" className="v-field" min="0" max="80" value={selectedElement.padding || 0} disabled={!editable} onChange={event => updateElement(selectedElement.id, { padding: clampValue(Number(event.target.value) || 0, 0, 80) })} /></Field>
                <Field label={t('List')}><select className="v-field" value={selectedElement.list || 'none'} disabled={!editable} onChange={event => updateElement(selectedElement.id, { list: event.target.value, listStyle: normalizeListStyle(event.target.value, selectedElement.listStyle) })}>
                  <option value="none">{t('None')}</option><option value="bullet">{t('Bulleted list')}</option><option value="number">{t('Numbered list')}</option>
                </select></Field>
              </div>}
              {selectedElement.type === 'text' && selectedElement.list && selectedElement.list !== 'none' && <div className="apps-field-row">
                <Field label={selectedElement.list === 'number' ? t('Number style') : t('Bullet style')}>
                  <select className="v-field" value={normalizeListStyle(selectedElement.list, selectedElement.listStyle)} disabled={!editable} onChange={event => updateElement(selectedElement.id, { listStyle: event.target.value })}>
                    {(selectedElement.list === 'number' ? SLIDE_NUMBER_STYLES : SLIDE_BULLET_STYLES).map(row => <option key={row.id} value={row.id}>{t(row.label)}</option>)}
                  </select>
                </Field>
                {selectedElement.list === 'number' && <Field label={t('Start at')}><input type="number" className="v-field" min="1" max="99" value={selectedElement.listStart || 1} disabled={!editable} onChange={event => updateElement(selectedElement.id, { listStart: clampValue(Math.round(Number(event.target.value) || 1), 1, 99) })} /></Field>}
              </div>}
              <div className="slide-check-row">
                <label className="slide-check"><input type="checkbox" checked={Boolean(selectedElement.highlight)} disabled={!editable} onChange={event => updateElement(selectedElement.id, { highlight: event.target.checked ? '#fde68a' : undefined })} />{t('Highlight')}</label>
                {selectedElement.highlight && <input type="color" className="doc-color-field" aria-label={t('Highlight color')} value={cssColor(selectedElement.highlight, '#fde68a')} disabled={!editable} onChange={event => updateElement(selectedElement.id, { highlight: event.target.value })} />}
                <label className="slide-check"><input type="checkbox" checked={Boolean(selectedElement.shadow)} disabled={!editable} onChange={event => updateElement(selectedElement.id, { shadow: event.target.checked })} />{t('Shadow')}</label>
              </div>
            </PanelSection>}
            {shapeSelected && <PanelSection title={selectedElement.type === 'line' || selectedElement.shape === 'line' ? t('Line') : t('Shape')}>
              {selectedElement.type !== 'line' && selectedElement.shape !== 'line' && <Field label={t('Shape')}><select className="v-field" value={effectiveShapeId(selectedElement)} disabled={!editable} onChange={event => {
                const option = shapeOptionForId(event.target.value);
                const patch = option?.base ? { shape: option.base, shapeVariant: option.id } : { shape: event.target.value, shapeVariant: undefined };
                updateElement(selectedElement.id, { ...patch, radius: shapeRadius(event.target.value) });
              }}>
                {shapeChoices.some(shape => shape.id === effectiveShapeId(selectedElement)) ? null : <option value={effectiveShapeId(selectedElement)}>{effectiveShapeId(selectedElement)}</option>}
                <optgroup label={t('Shapes')}>
                  {shapeChoices.filter(shape => !shape.base && shape.id !== 'line').map(shape => <option key={shape.id} value={shape.id}>{t(shape.label)}</option>)}
                </optgroup>
                {shapeChoices.some(shape => shape.base) && <optgroup label={t('More shapes')}>
                  {shapeChoices.filter(shape => shape.base).map(shape => <option key={shape.id} value={shape.id}>{t(shape.label)}</option>)}
                </optgroup>}
              </select></Field>}
              <div className="apps-field-row">
                <Field label={t('Fill')}><input type="color" className="doc-color-field" value={cssColor(selectedElement.fill, theme.accent)} disabled={!editable || selectedElement.shape === 'line' || selectedElement.type === 'line'} onChange={event => updateElement(selectedElement.id, { fill: event.target.value })} /></Field>
                <Field label={t('Border')}><input type="color" className="doc-color-field" value={cssColor(selectedElement.borderColor, theme.foreground)} disabled={!editable} onChange={event => updateElement(selectedElement.id, { borderColor: event.target.value })} /></Field>
              </div>
              <div className="apps-field-row">
                <Field label={t('Border width')}><input type="number" className="v-field" min="0" max="24" value={selectedElement.borderWidth || 0} disabled={!editable} onChange={event => updateElement(selectedElement.id, { borderWidth: clampValue(Number(event.target.value) || 0, 0, 24), ...(Number(event.target.value) > 0 && !selectedElement.borderColor ? { borderColor: theme.foreground } : {}) })} /></Field>
                <Field label={t('Line style')}><select className="v-field" value={selectedElement.lineStyle || 'solid'} disabled={!editable} onChange={event => updateElement(selectedElement.id, { lineStyle: event.target.value })}>
                  <option value="solid">{t('Solid')}</option><option value="dashed">{t('Dashed')}</option><option value="dotted">{t('Dotted')}</option>
                </select></Field>
              </div>
              {(selectedElement.type === 'line' || selectedElement.shape === 'line') && <>
                <Field label={t('Line path')}><select className="v-field" value={normalizeLinePath(selectedElement.linePath)} disabled={!editable} onChange={event => updateElement(selectedElement.id, { linePath: normalizeLinePath(event.target.value) })}>
                  {SLIDE_LINE_PATHS.map(row => <option key={row.id} value={row.id}>{t(row.label)}</option>)}
                </select></Field>
                <div className="apps-field-row">
                  <Field label={t('Start arrow')}><select className="v-field" value={normalizeArrow(selectedElement.startArrow)} disabled={!editable} onChange={event => updateElement(selectedElement.id, { startArrow: normalizeArrow(event.target.value) })}>
                    {SLIDE_ARROWS.map(row => <option key={row.id} value={row.id}>{t(row.label)}</option>)}
                  </select></Field>
                  <Field label={t('End arrow')}><select className="v-field" value={normalizeArrow(selectedElement.endArrow)} disabled={!editable} onChange={event => updateElement(selectedElement.id, { endArrow: normalizeArrow(event.target.value) })}>
                    {SLIDE_ARROWS.map(row => <option key={row.id} value={row.id}>{t(row.label)}</option>)}
                  </select></Field>
                </div>
              </>}
            </PanelSection>}
            {selectedElement.type === 'image' && selectedMediaKind && <PanelSection title={selectedMediaKind === 'audio' ? t('Audio') : t('Video')}>
              <div className="slide-image-actions">
                <ProductAction variant="secondary" disabled={!editable || mediaUploading} onClick={() => openMediaPicker(selectedMediaKind, 'replace')}><ImageIcon size={15} aria-hidden="true" />{t('Choose from Files')}</ProductAction>
                <ProductAction variant="quiet" disabled={!editable || mediaUploading} onClick={() => uploadMedia(selectedMediaKind, 'replace')}><Upload size={15} aria-hidden="true" />{t('Upload from computer')}</ProductAction>
              </div>
              {selectedElement.itemId && !selectedElement.src && <p className="apps-muted">{t('Using media from Files.')}</p>}
              <Field label={t('Media link')}><div className="slide-inline-field">
                <input className="v-field" type="url" maxLength={2000} value={imageUrlDraft} disabled={!editable} placeholder="https://…" onChange={event => setImageUrlDraft(event.target.value)} />
                <ProductAction variant="quiet" type="button" disabled={!editable} onClick={applyMediaUrl}>{t('Apply')}</ProductAction>
              </div></Field>
              <p className="apps-muted">{t('Paste a supported video or audio link.')}</p>
              <Field label={t('Alt text')}><input className="v-field" maxLength={300} value={selectedElement.alt || ''} disabled={!editable} placeholder={t('Describe the image for screen readers')} onChange={event => updateElement(selectedElement.id, { alt: event.target.value }, false)} /></Field>
            </PanelSection>}
            {selectedElement.type === 'image' && !selectedMediaKind && <PanelSection title={t('Image')}>
              <div className="slide-image-actions">
                <ProductAction variant="secondary" disabled={!editable} onClick={() => openImagePicker('replace')}><ImageIcon size={15} aria-hidden="true" />{t('Choose image from Files')}</ProductAction>
                <ProductAction variant="quiet" disabled={!editable} onClick={() => uploadImage('replace')}><Upload size={15} aria-hidden="true" />{t('Upload image')}</ProductAction>
              </div>
              <Field label={t('Image link')}><div className="slide-inline-field">
                <input className="v-field" type="url" maxLength={2000} value={imageUrlDraft} disabled={!editable} placeholder="https://…" onChange={event => setImageUrlDraft(event.target.value)} />
                <ProductAction variant="quiet" type="button" disabled={!editable} onClick={applyImageUrl}>{t('Apply')}</ProductAction>
              </div></Field>
              {selectedElement.itemId && !selectedElement.src && <p className="apps-muted">{t('Using an image from Files.')}</p>}
              <Field label={t('Alt text')}><input className="v-field" maxLength={300} value={selectedElement.alt || ''} disabled={!editable} placeholder={t('Describe the image for screen readers')} onChange={event => updateElement(selectedElement.id, { alt: event.target.value }, false)} /></Field>
              <div className="apps-field-row">
                <Field label={t('Fit')}><select className="v-field" value={selectedElement.fit || 'contain'} disabled={!editable} onChange={event => updateElement(selectedElement.id, { fit: event.target.value })}>
                  <option value="contain">{t('Contain')}</option><option value="cover">{t('Cover')}</option>
                </select></Field>
                <Field label={t('Corner radius')}><input type="number" className="v-field" min="0" max="240" value={parseInt(selectedElement.radius || '0', 10) || 0} disabled={!editable} onChange={event => updateElement(selectedElement.id, { radius: clampValue(Number(event.target.value) || 0, 0, 240) + 'px' })} /></Field>
              </div>
            </PanelSection>}
            {selectedElement.type === 'chart' && <PanelSection title={t('Chart')}>
              <Field label={t('Chart type')}><select className="v-field" value={selectedElement.chartType || 'bar'} disabled={!editable} onChange={event => updateElement(selectedElement.id, { chartType: event.target.value })}>
                {chartChoices.some(chart => chart.id === (selectedElement.chartType || 'bar')) ? null : <option value={selectedElement.chartType}>{selectedElement.chartType}</option>}
                {chartChoices.map(chart => <option key={chart.id} value={chart.id}>{t(chart.label)}</option>)}
              </select></Field>
              <Field label={t('Chart title')}><input className="v-field" maxLength={120} value={selectedElement.title || ''} disabled={!editable} onChange={event => updateElement(selectedElement.id, { title: event.target.value }, false)} /></Field>
              <Field label={t('Labels')}><input className="v-field" maxLength={1000} value={selectedElement.labels || ''} disabled={!editable} placeholder="A, B, C" onChange={event => updateElement(selectedElement.id, { labels: event.target.value }, false)} /></Field>
              <Field label={t('Values')}><input className="v-field" maxLength={1000} value={selectedElement.values || ''} disabled={!editable} placeholder="12, 24, 18" onChange={event => updateElement(selectedElement.id, { values: event.target.value }, false)} /></Field>
              <Field label={t('Fill')}><input type="color" className="doc-color-field" value={cssColor(selectedElement.fill, theme.accent)} disabled={!editable} onChange={event => updateElement(selectedElement.id, { fill: event.target.value })} /></Field>
              <div className="slide-check-row">
                <label className="slide-check"><input type="checkbox" checked={selectedElement.showLegend !== false} disabled={!editable} onChange={event => updateElement(selectedElement.id, { showLegend: event.target.checked })} />{t('Legend')}</label>
                <label className="slide-check"><input type="checkbox" checked={Boolean(selectedElement.showValues)} disabled={!editable} onChange={event => updateElement(selectedElement.id, { showValues: event.target.checked })} />{t('Show values')}</label>
                {!['pie', 'doughnut'].includes(selectedElement.chartType || 'bar') && <label className="slide-check"><input type="checkbox" checked={selectedElement.gridlines !== false} disabled={!editable} onChange={event => updateElement(selectedElement.id, { gridlines: event.target.checked })} />{t('Gridlines')}</label>}
              </div>
              {selectedElement.sourceSheetId && <div className="slide-linked-chart" role="group" aria-label={t('Linked chart')}>
                <p className="apps-muted">{t('Linked to Sheets')}{selectedElement.sourceRange ? ` · ${selectedElement.sourceRange}` : ''}</p>
                <div className="slide-image-actions">
                  <ProductAction variant="quiet" disabled={!editable || chartBusy} onClick={() => void updateLinkedChart(selectedElement)}><RotateCw size={15} aria-hidden="true" />{chartBusy ? t('Updating…') : t('Update')}</ProductAction>
                  <ProductAction variant="quiet" type="button" onClick={() => window.open(sheetSourcePath(selectedElement), '_blank', 'noopener,noreferrer')}>{t('Open spreadsheet')}</ProductAction>
                </div>
              </div>}
            </PanelSection>}
            {selectedTable && <PanelSection title={t('Table')}>
              <div className="slide-table-tools">
                <span>{t('{rows} rows × {cols} columns', { rows: selectedTable.rows, cols: selectedTable.cols })}</span>
                <span className="slide-table-range-badge">{t('Row {row}, column {column}', { row: (activeTableRange?.r || 0) + 1, column: (activeTableRange?.c || 0) + 1 })}</span>
              </div>
              <div className="slide-inspector-actions slide-table-structure-actions">
                <ProductAction variant="quiet" disabled={!editable || selectedTable.rows >= TABLE_LIMITS.maxRows} onClick={() => mutateTable((table, range) => insertTableRowAt(table, range.r))}>{t('Insert row above')}</ProductAction>
                <ProductAction variant="quiet" disabled={!editable || selectedTable.rows >= TABLE_LIMITS.maxRows} onClick={() => mutateTable((table, range) => insertTableRowAt(table, range.r2 + 1))}>{t('Insert row below')}</ProductAction>
                <ProductAction variant="quiet" disabled={!editable || selectedTable.rows <= 1} onClick={() => mutateTable((table, range) => removeTableRowAt(table, range.r))}>{t('Delete row')}</ProductAction>
                <ProductAction variant="quiet" disabled={!editable || selectedTable.cols >= TABLE_LIMITS.maxCols} onClick={() => mutateTable((table, range) => insertTableColumnAt(table, range.c))}>{t('Insert column left')}</ProductAction>
                <ProductAction variant="quiet" disabled={!editable || selectedTable.cols >= TABLE_LIMITS.maxCols} onClick={() => mutateTable((table, range) => insertTableColumnAt(table, range.c2 + 1))}>{t('Insert column right')}</ProductAction>
                <ProductAction variant="quiet" disabled={!editable || selectedTable.cols <= 1} onClick={() => mutateTable((table, range) => removeTableColumnAt(table, range.c))}>{t('Delete column')}</ProductAction>
              </div>
              <div className="slide-inspector-actions slide-table-merge-actions">
                <ProductAction variant="quiet" disabled={!editable || !activeTableRange || (activeTableRange.r === activeTableRange.r2 && activeTableRange.c === activeTableRange.c2)} onClick={() => mutateTable((table, range) => mergeTableCells(table, range))}>{t('Merge cells')}</ProductAction>
                <ProductAction variant="quiet" disabled={!editable || !activeTableRange || !tableMergeAt(selectedTable, activeTableRange.r, activeTableRange.c)} onClick={() => mutateTable((table, range) => unmergeTableCells(table, range.r, range.c))}>{t('Unmerge')}</ProductAction>
                <ProductAction variant="quiet" disabled={!editable} onClick={() => mutateTable(table => distributeTableRows(table))}>{t('Distribute rows')}</ProductAction>
                <ProductAction variant="quiet" disabled={!editable} onClick={() => mutateTable(table => distributeTableColumns(table))}>{t('Distribute columns')}</ProductAction>
                <ProductAction variant="quiet" disabled={!editable || !activeTableRange} onClick={() => mutateTable((table, range) => clearTableCellStyles(table, range))}>{t('Clear cell formatting')}</ProductAction>
              </div>
              <div className="slide-table-cell-grid" style={{ gridTemplateColumns: `repeat(${selectedTable.cols}, minmax(0, 1fr))` }} role="group" aria-label={t('Table cells')}>
                {tableRowsOf(selectedTable).map((row, r) => row.map((cell, c) => {
                  const selected = activeTableRange && r >= activeTableRange.r && r <= activeTableRange.r2 && c >= activeTableRange.c && c <= activeTableRange.c2;
                  return <input key={`${r}-${c}`} className="v-field" data-selected={selected || undefined} maxLength={400} value={cell} disabled={!editable}
                    aria-label={t('Row {row}, column {column}', { row: r + 1, column: c + 1 })}
                    onFocus={() => setTableSelection({ elementId: selectedElement.id, r, c, r2: r, c2: c })}
                    onChange={event => updateElement(selectedElement.id, updateTableCell(selectedTable, r, c, event.target.value), false)} />;
                }))}
              </div>
              <p className="apps-muted slide-table-hint">{t('Select cells on the slide or in the grid, then format them below.')}</p>
              <div className="slide-table-cell-section">
                <h4>{t('Cell formatting')}</h4>
                <div className="slide-check-row">
                  <label className="slide-check"><input type="checkbox" checked={activeCellStyle.bold === true} disabled={!editable} onChange={event => mutateTable((table, range) => applyTableCellStyle(table, range, { bold: event.target.checked ? true : undefined }))} />{t('Bold')}</label>
                  <label className="slide-check"><input type="checkbox" checked={activeCellStyle.italic === true} disabled={!editable} onChange={event => mutateTable((table, range) => applyTableCellStyle(table, range, { italic: event.target.checked ? true : undefined }))} />{t('Italic')}</label>
                  <label className="slide-check"><input type="checkbox" checked={activeCellStyle.underline === true} disabled={!editable} onChange={event => mutateTable((table, range) => applyTableCellStyle(table, range, { underline: event.target.checked ? true : undefined }))} />{t('Underline')}</label>
                  <label className="slide-check"><input type="checkbox" checked={activeCellStyle.strike === true} disabled={!editable} onChange={event => mutateTable((table, range) => applyTableCellStyle(table, range, { strike: event.target.checked ? true : undefined }))} />{t('Strikethrough')}</label>
                </div>
                <div className="apps-field-row">
                  <Field label={t('Cell fill')}><input type="color" className="doc-color-field" value={cssColor(activeCellStyle.fill, selectedTable.fill || '#ffffff')} disabled={!editable} onChange={event => mutateTable((table, range) => applyTableCellStyle(table, range, { fill: event.target.value }))} /></Field>
                  <Field label={t('Cell text color')}><input type="color" className="doc-color-field" value={cssColor(activeCellStyle.color, selectedTable.color || theme.foreground)} disabled={!editable} onChange={event => mutateTable((table, range) => applyTableCellStyle(table, range, { color: event.target.value }))} /></Field>
                </div>
                <div className="apps-field-row">
                  <Field label={t('Align')}><select className="v-field" value={activeCellStyle.align || selectedTable.align || 'left'} disabled={!editable} onChange={event => mutateTable((table, range) => applyTableCellStyle(table, range, { align: event.target.value }))}>
                    <option value="left">{t('Left')}</option><option value="center">{t('Center')}</option><option value="right">{t('Right')}</option>
                  </select></Field>
                  <Field label={t('Vertical align')}><select className="v-field" value={activeCellStyle.verticalAlign || 'middle'} disabled={!editable} onChange={event => mutateTable((table, range) => applyTableCellStyle(table, range, { verticalAlign: event.target.value }))}>
                    <option value="top">{t('Top')}</option><option value="middle">{t('Middle')}</option><option value="bottom">{t('Bottom')}</option>
                  </select></Field>
                </div>
                <div className="apps-field-row">
                  <Field label={t('Size')}><input type="number" className="v-field" min="8" max="80" value={activeCellStyle.size || selectedTable.size || 20} disabled={!editable} onChange={event => mutateTable((table, range) => applyTableCellStyle(table, range, { size: clampValue(Number(event.target.value) || 20, 8, 80) }))} /></Field>
                  <Field label={t('Cell border')}><input type="color" className="doc-color-field" value={cssColor(activeCellStyle.borderColor, selectedTable.borderColor || '#d1d1d6')} disabled={!editable} onChange={event => mutateTable((table, range) => applyTableCellStyle(table, range, { borderColor: event.target.value }))} /></Field>
                </div>
                <div className="apps-field-row">
                  <Field label={t('Border width')}><input type="number" className="v-field" min="0" max="24" value={activeCellStyle.borderWidth ?? selectedTable.borderWidth ?? 1} disabled={!editable} onChange={event => mutateTable((table, range) => applyTableCellStyle(table, range, { borderWidth: clampValue(Number(event.target.value) || 0, 0, 24) }))} /></Field>
                  <Field label={t('Line style')}><select className="v-field" value={activeCellStyle.lineStyle || selectedTable.lineStyle || 'solid'} disabled={!editable} onChange={event => mutateTable((table, range) => applyTableCellStyle(table, range, { lineStyle: event.target.value }))}>
                    <option value="solid">{t('Solid')}</option><option value="dashed">{t('Dashed')}</option><option value="dotted">{t('Dotted')}</option>
                  </select></Field>
                </div>
              </div>
              <label className="slide-check"><input type="checkbox" checked={selectedTable.header !== false} disabled={!editable} onChange={event => updateElement(selectedElement.id, { ...selectedTable, header: event.target.checked })} />{t('Header row')}</label>
              <div className="apps-field-row">
                <Field label={t('Fill')}><input type="color" className="doc-color-field" value={cssColor(selectedTable.fill, '#ffffff')} disabled={!editable} onChange={event => updateElement(selectedElement.id, { ...selectedTable, fill: event.target.value })} /></Field>
                <Field label={t('Header fill')}><input type="color" className="doc-color-field" value={cssColor(selectedTable.headerFill, theme.foreground)} disabled={!editable} onChange={event => updateElement(selectedElement.id, { ...selectedTable, headerFill: event.target.value })} /></Field>
              </div>
              <div className="apps-field-row">
                <Field label={t('Text color')}><input type="color" className="doc-color-field" value={cssColor(selectedTable.color, theme.foreground)} disabled={!editable} onChange={event => updateElement(selectedElement.id, { ...selectedTable, color: event.target.value })} /></Field>
                <Field label={t('Border')}><input type="color" className="doc-color-field" value={cssColor(selectedTable.borderColor, '#d1d1d6')} disabled={!editable} onChange={event => updateElement(selectedElement.id, { ...selectedTable, borderColor: event.target.value })} /></Field>
              </div>
              <div className="apps-field-row">
                <Field label={t('Border width')}><input type="number" className="v-field" min="0" max="24" value={selectedTable.borderWidth ?? 1} disabled={!editable} onChange={event => updateElement(selectedElement.id, { ...selectedTable, borderWidth: clampValue(Number(event.target.value) || 0, 0, 24) })} /></Field>
                <Field label={t('Line style')}><select className="v-field" value={selectedTable.lineStyle || 'solid'} disabled={!editable} onChange={event => updateElement(selectedElement.id, { ...selectedTable, lineStyle: event.target.value })}>
                  <option value="solid">{t('Solid')}</option><option value="dashed">{t('Dashed')}</option><option value="dotted">{t('Dotted')}</option>
                </select></Field>
              </div>
              <div className="apps-field-row">
                <Field label={t('Size')}><input type="number" className="v-field" min="8" max="80" value={selectedTable.size || 20} disabled={!editable} onChange={event => updateElement(selectedElement.id, { ...selectedTable, size: clampValue(Number(event.target.value) || 20, 8, 80) })} /></Field>
                <Field label={t('Align')}><select className="v-field" value={selectedTable.align || 'left'} disabled={!editable} onChange={event => updateElement(selectedElement.id, { ...selectedTable, align: event.target.value })}>
                  <option value="left">{t('Left')}</option><option value="center">{t('Center')}</option><option value="right">{t('Right')}</option>
                </select></Field>
              </div>
            </PanelSection>}
            <PanelSection title={t('Link')}>
              <Field label={t('Link')}><input ref={linkInputRef} className="v-field" type="url" value={linkDraft} disabled={!editable} placeholder="https://…" onChange={event => setLinkDraft(event.target.value)} onBlur={commitLink}
                onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); } if (event.key === 'Escape') { setLinkDraft(selectedElement.link || ''); event.currentTarget.blur(); } }} /></Field>
              {selectedElement.link && editable && <ProductAction variant="quiet" onClick={() => updateElement(selectedElement.id, { link: undefined })}><X size={15} aria-hidden="true" />{t('Remove link')}</ProductAction>}
            </PanelSection>
            <PanelSection title={t('Arrange')}>
              <div className="slide-arrange-grid">
                <ProductAction variant="quiet" disabled={!editable} onClick={duplicateElement}><Copy size={15} aria-hidden="true" />{t('Duplicate')}</ProductAction>
                <ProductAction variant="quiet" disabled={!editable} onClick={() => layerElement('front')}>{t('Bring to front')}</ProductAction>
                <ProductAction variant="quiet" disabled={!editable} onClick={() => layerElement('forward')}>{t('Bring forward')}</ProductAction>
                <ProductAction variant="quiet" disabled={!editable} onClick={() => layerElement('backward')}>{t('Send backward')}</ProductAction>
                <ProductAction variant="quiet" disabled={!editable} onClick={() => layerElement('back')}>{t('Send to back')}</ProductAction>
                <ProductAction variant="quiet" disabled={!editable} onClick={() => rotateElement(90)}><RotateCcw size={15} aria-hidden="true" />{t('Rotate left')}</ProductAction>
                <ProductAction variant="quiet" disabled={!editable} onClick={() => rotateElement(-90)}><RotateCw size={15} aria-hidden="true" />{t('Rotate right')}</ProductAction>
                <ProductAction variant="quiet" disabled={!editable} onClick={deleteElement}><Trash2 size={15} aria-hidden="true" />{t('Delete')}</ProductAction>
              </div>
            </PanelSection>
          </>)}
        </div>
      </aside>}
      {panel === 'comments' && <CommentsPanel itemId={itemId} client={client} queryRoot={queryRoot} t={t} locale={locale} currentUid={account?.id} activeBlockId={activeSlide.id}
        describeBlock={id => { const slide = deck.slides.find(row => row.id === id); return slide ? t('Slide {number}', { number: deck.slides.indexOf(slide) + 1 }) : ''; }}
        canComment={query.data.capabilities?.comment === true} canEdit={query.data.capabilities?.edit === true} defaultKind="comment" initialFilter="all"
        commentLifecycle={query.data.capabilities?.commentLifecycle === true} commentReactions={query.data.capabilities?.commentReactions === true}
        commentAssignment={query.data.capabilities?.commentAssignment === true} commentPlaceholder={t('Comment on this slide.')} onClose={() => setPanel(null)} />}
      {panel === 'history' && <VersionHistoryPanel canRestore={query.data.capabilities?.edit === true} itemId={itemId} client={client} onRestored={restored} t={t} locale={locale} onClose={() => setPanel(null)} />}
    </div>
    <div className="slide-bottom-controls" role="group" aria-label={t('View')}>
      {viewMode === 'grid'
        ? <button type="button" className="slide-bottom-btn" aria-pressed="true" aria-label={t('Filmstrip view')} title={t('Filmstrip view')}
          onClick={() => { setRailVisible(true); setViewMode('filmstrip'); }}><LayoutTemplate size={20} aria-hidden="true" /></button>
        : <button type="button" className="slide-bottom-btn" aria-label={t('Grid view')} title={t('Grid view')}
          onClick={() => { setRailVisible(true); setViewMode('grid'); }}><LayoutGrid size={20} aria-hidden="true" /></button>}
      <button type="button" className="slide-bottom-btn" aria-label={railVisible ? t('Hide filmstrip') : t('Show filmstrip')} title={railVisible ? t('Hide filmstrip') : t('Show filmstrip')}
        onClick={toggleRail}>{railVisible ? <ChevronLeft size={20} aria-hidden="true" /> : <ChevronRight size={20} aria-hidden="true" />}</button>
    </div>
    {contextMenu && <div ref={contextMenuRef} className="slide-context-menu" role="menu" aria-label={contextMenu.elementId ? t('Object actions') : t('Slide actions')} style={{ left: menuLeft, top: menuTop }}
      onContextMenu={event => event.preventDefault()} onKeyDown={handleContextMenuKeyDown}>
      {contextItems.map((id, index) => {
        if (id === null) return <div key={'sep-' + index} className="slide-context-sep" role="separator" />;
        const command = commandsById.get(id); if (!command) return null;
        const state = commandState(command); if (!state.available) return null;
        return <button key={id} type="button" role="menuitem" disabled={state.disabled} title={state.disabled ? state.reason : undefined} className="slide-context-item"
          onClick={() => { setContextMenu(null); command.execute(); }}>
          <DocumentCommandIcon name={command.icon} size={15} /><span>{t(command.label)}</span>{command.shortcut && <kbd>{shortcutLabel(command.shortcut)}</kbd>}
        </button>;
      })}
    </div>}
    <div className="slide-print-deck" aria-hidden="true">
      {(deck.slides.some(slide => !slide.hidden) ? deck.slides.filter(slide => !slide.hidden) : deck.slides).map(slide => <div className="slide-print-page" key={slide.id}>
        <SlideView slide={slide} theme={theme} filesClient={filesClient} client={client} deckItemId={itemId} t={t} staticMedia slideNumber={slideShowsNumber(deck, slide) ? deck.slides.findIndex(row => row.id === slide.id) + 1 : null} />
      </div>)}
    </div>
    {presenting !== null && presentSlide && <EditorPresentation className={`slide-present ${presenterMode ? 'is-presenter' : ''} ${blankScreen ? 'is-blackout' : ''}`} onExit={exitPresenting} label={t('Presenting {title}', { title: deckDisplayTitle(deck, query.data.item.name) })}>
      {presenterMode ? <div className="slide-presenter">
        <div className="slide-presenter-main">
          <div key={presentSlide.id} className="slide-present-frame slide-presenter-frame slide-stage" data-transition={presentTransition.type} data-direction={presentTransition.direction}
            style={{ '--slide-transition-duration': `${presentTransition.duration}ms` }} onPointerMove={event => { if (laserPointer) setLaserPos({ x: event.clientX, y: event.clientY }); }} onClick={event => { if (event.target instanceof Element && event.target.closest('a, button, video, audio, iframe, input, textarea')) return; advancePresent(1); }}>
            <SlideView slide={presentSlide} theme={theme} filesClient={filesClient} client={client} deckItemId={itemId} t={t} presentStep={presentStep} liveLinks slideNumber={slideShowsNumber(deck, presentSlide) ? presenting + 1 : null} />
          </div>
          {presentControls}
        </div>
        <aside className="slide-presenter-side" aria-label={t('Presenter view')}>
          <section className="slide-presenter-meta">
            <div><Timer size={16} aria-hidden="true" /><strong>{formatElapsed(elapsed)}</strong></div>
            <div className="slide-presenter-timer-actions">
              <button type="button" onClick={() => setTimerPaused(value => !value)} aria-label={t(timerPaused ? 'Resume timer' : 'Pause timer')} title={t(timerPaused ? 'Resume timer' : 'Pause timer')}>{timerPaused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}</button>
              <button type="button" onClick={() => setElapsed(0)} aria-label={t('Reset timer')} title={t('Reset timer')}><RotateCcw size={14} aria-hidden="true" /></button>
            </div>
            <span>{position.index} / {position.total}</span>
          </section>
          <section><h3>{t('Next slide')}</h3>{nextSlide ? <div className="slide-presenter-next"><SlideView slide={nextSlide} theme={theme} filesClient={filesClient} client={client} deckItemId={itemId} t={t} mini decorative slideNumber={slideShowsNumber(deck, nextSlide) ? nextIndex + 1 : null} /></div> : <p className="apps-muted">{t('End of presentation')}</p>}</section>
          <section className="slide-presenter-notes"><h3>{t('Speaker notes')}</h3><p>{presentSlide.notes || t('No speaker notes for this slide.')}</p></section>
        </aside>
      </div> : <>
        <div key={presentSlide.id} className="slide-present-frame slide-stage" data-transition={presentTransition.type} data-direction={presentTransition.direction}
          style={{ '--slide-transition-duration': `${presentTransition.duration}ms` }} onPointerMove={event => { if (laserPointer) setLaserPos({ x: event.clientX, y: event.clientY }); }} onClick={event => { if (event.target instanceof Element && event.target.closest('a, button, video, audio, iframe, input, textarea')) return; advancePresent(1); }}>
          <SlideView slide={presentSlide} theme={theme} filesClient={filesClient} client={client} deckItemId={itemId} t={t} presentStep={presentStep} liveLinks slideNumber={slideShowsNumber(deck, presentSlide) ? presenting + 1 : null} />
        </div>
        {showNotes && <aside className="slide-present-notes" aria-label={t('Speaker notes')}><strong>{t('Speaker notes')}</strong><p>{presentSlide.notes || t('No speaker notes for this slide.')}</p></aside>}
        {presentControls}
        <div className="slide-present-progress" aria-hidden="true"><span style={{ width: `${position.total ? (position.index / position.total) * 100 : 0}%` }} /></div>
      </>}
      {blankScreen && <div className="slide-present-blackout" data-tone={blankScreen} aria-live="polite"><span>{blankScreen === 'white' ? t('Screen white. Press W to resume.') : t('Screen blacked out. Press B to resume.')}</span></div>}
      {laserPointer && laserPos && !blankScreen && <span className="slide-present-laser" aria-hidden="true" style={{ left: laserPos.x, top: laserPos.y }} />}
      {presentHelpOpen && <aside className="slide-present-help" role="dialog" aria-label={t('Keyboard shortcuts')}>
        <header><strong>{t('Keyboard shortcuts')}</strong><button type="button" onClick={() => setPresentHelpOpen(false)} aria-label={t('Close')} title={t('Close')}><X size={16} aria-hidden="true" /></button></header>
        <dl>
          <div><dt>{t('Next slide')}</dt><dd><kbd>→</kbd> <kbd>Space</kbd></dd></div>
          <div><dt>{t('Previous slide')}</dt><dd><kbd>←</kbd></dd></div>
          <div><dt>{t('Go to slide')}</dt><dd><kbd>1–9</kbd> <kbd>Enter</kbd></dd></div>
          <div><dt>{t('Speaker notes')}</dt><dd><kbd>S</kbd></dd></div>
          <div><dt>{t('Black screen')}</dt><dd><kbd>B</kbd></dd></div>
          <div><dt>{t('White screen')}</dt><dd><kbd>W</kbd></dd></div>
          <div><dt>{t('Laser pointer')}</dt><dd><kbd>L</kbd></dd></div>
          <div><dt>{t('Full screen')}</dt><dd><kbd>F</kbd></dd></div>
          <div><dt>{t('Exit')}</dt><dd><kbd>Esc</kbd></dd></div>
        </dl>
      </aside>}
    </EditorPresentation>}
    {message && presenting === null && <div className="slide-toast" role="status" aria-live="polite">{message}</div>}
    <ResourceShareDialog open={shareOpen} onOpenChange={setShareOpen} item={query.data.item} workspaceId={ctx?.workspaceId} accountId={account?.id} t={t} locale={locale} />
    <FilesPickerDialog locale={locale} open={pickerOpen} onOpenChange={setPickerOpen} onPick={pickImage} t={t} workspaceId={ctx?.workspaceId} accountId={account?.id}
      filter={file => String(file.mimeType || '').startsWith('image/')} title={t('Choose an image from Files')} />
    <FilesPickerDialog locale={locale} open={mediaPickerOpen} onOpenChange={setMediaPickerOpen} onPick={pickMedia} t={t} workspaceId={ctx?.workspaceId} accountId={account?.id}
      filter={file => mediaKindForFile(file) === mediaPickerKind}
      title={mediaPickerKind === 'audio' ? t('Choose an audio file from Files') : t('Choose a video file from Files')} />
    <FilesPickerDialog locale={locale} open={importOpen} onOpenChange={open => { if (!importBusy) setImportOpen(open); }} onPick={importFromFiles} t={t}
      workspaceId={ctx?.workspaceId} accountId={account?.id} title={deviceImportCopy(locale).slides} busy={importBusy}
      deviceImport={importOpen && <div className="slide-import-devices">
        <SlideDeckImport locale={locale} t={t} client={client} onBusyChange={setImportBusy}
          onImported={created => { setImportOpen(false); void openImportedDeck(created); }} />
      </div>}
      filter={isImportableSlideFile} />
    <TemplateGalleryDialog open={templateGalleryOpen} onOpenChange={setTemplateGalleryOpen} onPick={id => void createFromTemplate(id)} t={t} />
    <Dialog open={Boolean(mediaDialog)} onOpenChange={open => { if (!open && !mediaUploading) setMediaDialog(null); }}>
      <DialogContent className="files-dialog slide-media-dialog">
        <DialogHeader>
          <DialogTitle>{mediaDialog?.kind === 'audio' ? t('Insert audio') : t('Insert video')}</DialogTitle>
          <DialogDescription>{t('Choose a video or audio file from Files, upload from your computer, or paste a supported link.')}</DialogDescription>
        </DialogHeader>
        <form className="files-dialog-form" onSubmit={submitMediaDialog}>
          <div className="slide-media-actions">
            <ProductAction variant="secondary" type="button" disabled={mediaUploading} onClick={() => openMediaPicker(mediaDialog?.kind || 'video', 'new')}>
              <ImageIcon size={15} aria-hidden="true" />{t('Choose from Files')}
            </ProductAction>
            <ProductAction variant="quiet" type="button" disabled={mediaUploading} onClick={() => { if (mediaDialog) uploadMedia(mediaDialog.kind, 'new'); }}>
              <Upload size={15} aria-hidden="true" />{t('Upload from computer')}
            </ProductAction>
          </div>
          {mediaUploading && <p className="apps-muted" role="status">{t('Uploading media…')}</p>}
          <Field label={t('Media link')}>
            <input className="v-field" type="url" autoFocus maxLength={2000} placeholder="https://…" value={mediaDialog?.url || ''}
              onChange={event => setMediaDialog(previous => previous ? { ...previous, url: event.target.value, error: '' } : previous)} />
          </Field>
          {mediaDialog?.error && <p className="files-dialog-error" role="alert">{mediaDialog.error}</p>}
          <p className="apps-muted">{t('YouTube, Vimeo, or direct video and audio file links are supported.')}</p>
          <DialogFooter className="files-dialog-actions">
            <ProductAction variant="quiet" type="button" disabled={mediaUploading} onClick={() => setMediaDialog(null)}>{t('Cancel')}</ProductAction>
            <ProductAction variant="primary" type="submit" disabled={!mediaDialog?.url?.trim() || mediaUploading}>{mediaDialog?.kind === 'audio' ? t('Insert audio') : t('Insert video')}</ProductAction>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    <SheetChartDialog open={sheetChartOpen} onOpenChange={setSheetChartOpen} client={client} queryRoot={queryRoot} t={t} supportsSlideV2={supportsSlideV2}
      onInsert={fields => insertElement('chart', fields)} />
    <SlideDestinationDialog open={Boolean(destination)} onOpenChange={open => { if (!open) setDestination(null); }} mode={destination?.mode || 'move'} item={destination?.item || null}
      filesClient={filesClient} queryRoot={queryRoot} t={t} onDone={folderId => finishDestination(destination?.mode, folderId)} />
    <ShareChatDialog open={shareChatOpen} onOpenChange={setShareChatOpen} client={client} item={query.data.item} accountId={account?.id} workspaceId={ctx?.workspaceId}
      t={t} onShared={() => setMessage(t('Shared in Chat'))} />
    <Dialog open={Boolean(layoutDialog)} onOpenChange={open => { if (!open) setLayoutDialog(null); }}>
      <DialogContent className="files-dialog slide-layout-dialog">
        <DialogHeader><DialogTitle>{layoutDialog === 'change' ? t('Change layout') : t('New slide with layout')}</DialogTitle><DialogDescription>{t('Choose a layout for this slide.')}</DialogDescription></DialogHeader>
        <div className="slide-layout-grid" role="group" aria-label={t('Slide layouts')}>
          {SLIDE_LAYOUTS.map(layout => <button key={layout.id} type="button" className="slide-layout-option" onClick={() => { if (layoutDialog === 'change') setSlideLayout(layout.id); else addSlide(layout.id); setLayoutDialog(null); }}>
            <LayoutPreview layout={layout} theme={theme} />
            <span>{t(layout.label)}</span>
          </button>)}
        </div>
        <DialogFooter className="files-dialog-actions"><ProductAction variant="primary" type="button" onClick={() => setLayoutDialog(null)}>{t('Close')}</ProductAction></DialogFooter>
      </DialogContent>
    </Dialog>
    <Dialog open={tableDialogOpen} onOpenChange={open => { setTableDialogOpen(open); if (!open) setTableHover(null); }}>
      <DialogContent className="files-dialog slide-table-dialog">
        <DialogHeader><DialogTitle>{t('Insert table')}</DialogTitle><DialogDescription>{t('Choose the number of rows and columns.')}</DialogDescription></DialogHeader>
        <div className="slide-table-picker-wrap">
          <div className="slide-table-picker" role="grid" aria-label={t('Insert table')} onMouseLeave={() => setTableHover(null)}>
            {Array.from({ length: 10 }, (_, rowIndex) => Array.from({ length: 10 }, (_, colIndex) => {
              const rows = rowIndex + 1, cols = colIndex + 1;
              const preview = tableHover || tableDraft;
              const active = rows <= preview.rows && cols <= preview.cols;
              return <button key={`${rows}-${cols}`} type="button" role="gridcell" className="slide-table-picker-cell" data-active={active || undefined}
                aria-label={t('{rows} × {cols} table', { rows, cols })} title={`${rows} × ${cols}`}
                onMouseEnter={() => setTableHover({ rows, cols })} onFocus={() => setTableHover({ rows, cols })}
                onClick={() => { setTableDraft({ rows, cols }); insertTable(rows, cols); setTableDialogOpen(false); }} />;
            }))}
          </div>
          <p className="slide-table-picker-label" aria-live="polite">{t('{rows} × {cols}', { rows: (tableHover || tableDraft).rows, cols: (tableHover || tableDraft).cols })}</p>
        </div>
        <form className="files-dialog-form" onSubmit={event => { event.preventDefault(); insertTable(tableDraft.rows, tableDraft.cols); setTableDialogOpen(false); }}>
          <div className="apps-field-row">
            <Field label={t('Rows')}><input type="number" className="v-field" min="1" max={TABLE_LIMITS.maxRows} value={tableDraft.rows} onChange={event => setTableDraft(draft => ({ ...draft, rows: clampValue(Math.round(Number(event.target.value) || 1), 1, TABLE_LIMITS.maxRows) }))} /></Field>
            <Field label={t('Columns')}><input type="number" className="v-field" min="1" max={TABLE_LIMITS.maxCols} value={tableDraft.cols} onChange={event => setTableDraft(draft => ({ ...draft, cols: clampValue(Math.round(Number(event.target.value) || 1), 1, TABLE_LIMITS.maxCols) }))} /></Field>
          </div>
          <DialogFooter className="files-dialog-actions">
            <ProductAction variant="quiet" type="button" onClick={() => setTableDialogOpen(false)}>{t('Cancel')}</ProductAction>
            <ProductAction variant="primary" type="submit"><Table2 size={15} aria-hidden="true" />{t('Insert table')}</ProductAction>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    <Dialog open={slideNumbersOpen} onOpenChange={setSlideNumbersOpen}>
      <DialogContent className="files-dialog slide-slide-numbers-dialog">
        <DialogHeader><DialogTitle>{t('Slide numbers')}</DialogTitle><DialogDescription>{t('Apply slide numbers to this presentation.')}</DialogDescription></DialogHeader>
        <label className="slide-check"><input type="checkbox" checked={slideNumbersDraft} disabled={!editable} onChange={event => setSlideNumbersDraft(event.target.checked)} />{t('Show slide numbers on all slides')}</label>
        <div className="slide-radio-group" role="radiogroup" aria-label={t('Apply to')}>
          <label className="slide-check"><input type="radio" name="slide-numbers-scope" checked={slideNumbersScope === 'all'} disabled={!editable} onChange={() => setSlideNumbersScope('all')} />{t('All slides')}</label>
          <label className="slide-check"><input type="radio" name="slide-numbers-scope" checked={slideNumbersScope === 'this'} disabled={!editable} onChange={() => setSlideNumbersScope('this')} />{t('This slide')}</label>
        </div>
        {slideNumbersDraft && <p className="apps-muted slide-panel-empty">{t(slideNumbersScope === 'all' ? 'Slide numbers currently apply to every slide.' : 'Slide numbers will apply only to this slide.')}</p>}
        <DialogFooter className="files-dialog-actions">
          <ProductAction variant="quiet" type="button" onClick={() => setSlideNumbersOpen(false)}>{t('Cancel')}</ProductAction>
          <ProductAction variant="primary" type="button" onClick={() => {
            if (slideNumbersScope === 'all') { if (slideNumbersDraft !== Boolean(deckRef.current?.slideNumbers)) toggleSlideNumbers(); }
            else updateSlide({ slideNumber: slideNumbersDraft });
            setSlideNumbersOpen(false);
          }}>{t('Apply')}</ProductAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <Dialog open={preferencesOpen} onOpenChange={setPreferencesOpen}>
      <DialogContent className="files-dialog slide-preferences-dialog">
        <DialogHeader><DialogTitle>{t('Preferences')}</DialogTitle><DialogDescription>{t('Presentation editing preferences.')}</DialogDescription></DialogHeader>
        <label className="slide-check"><input type="checkbox" checked={snapToCenter} onChange={event => setSnapToCenter(event.target.checked)} />{t('Snap objects to slide center')}</label>
        <DialogFooter className="files-dialog-actions"><ProductAction variant="primary" type="button" onClick={() => setPreferencesOpen(false)}>{t('Done')}</ProductAction></DialogFooter>
      </DialogContent>
    </Dialog>
    <Dialog open={(saveConflict || saveState === 'error') && !saveDialogDismissed} onOpenChange={open => { if (!open) setSaveDialogDismissed(true); }}>
      <DialogContent className="files-dialog slide-save-dialog">
        <DialogHeader>
          <DialogTitle>{saveConflict ? t('Deck changed elsewhere') : t('Saving failed')}</DialogTitle>
          <DialogDescription>{message || (saveConflict ? t('This deck changed elsewhere. Reload before saving again.') : t('Could not save. Your changes remain in this tab.'))}</DialogDescription>
        </DialogHeader>
        <DialogFooter className="files-dialog-actions">
          <ProductAction variant="quiet" type="button" onClick={() => setSaveDialogDismissed(true)}>{t('Close')}</ProductAction>
          {saveConflict && <ProductAction variant="primary" type="button" onClick={() => void reloadLatest()}>{t('Reload latest version')}</ProductAction>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <Dialog open={shortcutsOpen} onOpenChange={setShortcutsOpen}>
      <DialogContent className="files-dialog doc-shortcuts-dialog slide-shortcuts-dialog">
        <DialogHeader><DialogTitle>{t('Keyboard shortcuts')}</DialogTitle><DialogDescription>{t('Use these shortcuts while editing a presentation.')}</DialogDescription></DialogHeader>
        <div className="files-shortcuts-scroll slide-shortcuts-scroll">
          {shortcutHelpGroups(menus).map(group => <section key={group.section} className="files-shortcuts-group">
            <h3>{t(group.section)}</h3>
            <dl>{group.entries.map((entry, index) => <div key={entry.command.id + '-' + index}><dt>{t(entry.command.label)}</dt><dd><kbd>{shortcutLabel(entry.command.shortcut)}</kbd></dd></div>)}</dl>
          </section>)}
          <section className="files-shortcuts-group"><h3>{t('Editing')}</h3><dl>
            <div><dt>{t('Save now')}</dt><dd><kbd>{shortcutLabel('Mod+S')}</kbd></dd></div>
            <div><dt>{t('Search the menus')}</dt><dd><kbd>{shortcutLabel('Alt+/')}</kbd></dd></div>
            <div><dt>{t('Keyboard shortcuts')}</dt><dd><kbd>{shortcutLabel('Mod+/')}</kbd></dd></div>
            <div><dt>{t('Full screen')}</dt><dd><kbd>{shortcutLabel('Ctrl+Shift+F')}</kbd></dd></div>
          </dl></section>
          <section className="files-shortcuts-group"><h3>{t('Present')}</h3><dl>
            <div><dt>{t('Next slide')}</dt><dd><kbd>→</kbd></dd></div>
            <div><dt>{t('Previous slide')}</dt><dd><kbd>←</kbd></dd></div>
            <div><dt>{t('Speaker notes')}</dt><dd><kbd>S</kbd></dd></div>
            <div><dt>{t('Black screen')}</dt><dd><kbd>B</kbd></dd></div>
            <div><dt>{t('White screen')}</dt><dd><kbd>W</kbd></dd></div>
            <div><dt>{t('Go to slide')}</dt><dd><kbd>1–9, Enter</kbd></dd></div>
            <div><dt>{t('Full screen')}</dt><dd><kbd>F</kbd></dd></div>
            <div><dt>{t('Exit')}</dt><dd><kbd>Esc</kbd></dd></div>
          </dl></section>
        </div>
        <DialogFooter className="files-dialog-actions"><ProductAction variant="primary" type="button" onClick={() => setShortcutsOpen(false)}>{t('Close')}</ProductAction></DialogFooter>
      </DialogContent>
    </Dialog>
    <DocumentMenuSearch open={menuSearchOpen} onClose={() => setMenuSearchOpen(false)} menus={menus} t={t} />
  </div>;
}
