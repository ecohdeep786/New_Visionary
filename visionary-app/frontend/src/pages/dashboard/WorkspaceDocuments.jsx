import { workspacePeople } from '@/lib/workspacePresence';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BarChart3, Bookmark, CalendarDays, Check, ChevronDown, ChevronRight, CircleAlert, Clock, Cloud, CloudOff,
  Code, Copy, CornerUpRight, Download, FilePlus, FileText, FileUp, Folder, FolderInput, FolderOpen, FolderPlus, History,
  Image as ImageIcon, LayoutGrid, Link as LinkIcon, ListFilter, ListTree, Loader2, Mail, MapPin, MessageSquare, Mic, Minus, MoreHorizontal,
  Move, PanelLeft, Pencil, Play, Plus, Printer, RotateCcw, RotateCw, Search, Send, Settings, Share2, Sigma, Smile, Star, Table2, Tag, Trash2, Type, User, X,
} from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { workspaceAppsCopy } from '@/lib/workspaceAppsCopy';
import { createWorkspaceAppsClient } from '@/services/workspaceAppsClient';
import { createWorkspaceFilesClient } from '@/services/workspaceFilesClient';
import {
  cacheDocumentLayout, cacheDocumentView, cacheOfflineDocument, readDocumentLayout, readDocumentView,
  readOfflineDocument, readOfflineDocumentIndex, setOfflineDocumentEnabled,
} from '@/services/continuityCache';
import ProductAction from '@/components/ui/ProductAction';
import { createComputerCopy } from '@/lib/filePickerImport';
import { conversationName } from '@/lib/messageFormat';
import DeviceImport from '@/components/dashboard/DeviceImport';
import { deviceImportCopy } from '@/lib/deviceImportCopy';
import { moveConsent } from '@/lib/fileMoveReview';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  CommentsPanel, downloadBlob, EditorHeader, FilesPickerDialog, ResourceShareDialog, useNativeItem, VersionHistoryPanel, formatWhen,
  LibraryLayout, RowTime,
} from '@/components/dashboard/WorkspaceAppsShared';
import { EditorPresentation } from '@/components/dashboard/EditorToolPanel';
import { DocumentCommandIcon, DocumentMenuBar, DocumentMenuSearch, shortcutHelpGroups } from '@/components/dashboard/DocumentMenuBar';
import DocumentToolbar from '@/components/dashboard/DocumentToolbar';
import { FileImage, PresentBlock, RichBlock, blockParagraphStyle, sanitizePastedHtml } from '@/components/dashboard/DocumentBlocks';
import {
  activeDocumentTab, applyBlockDirection, applyLineNumbersToDocument, applyTableCellStyle, blockLabel, blockPlainText, buildMarginCards, clearTableCellStyles, cloneBlock,
  clusterLineRects, collectDocumentOutline, contentWithActiveBlocks, diffDocumentContent, documentStats, documentToHtml,
  documentToMarkdown, documentToPlainText, editTableStructure, estimateMarginCardHeight, extractFootnotes, findDocumentText, imageAdjustmentsOf, imageBlockStyle,
  imageDragOffset, imageRotationFromPointer, imageStageStyle, imageWrapOf, imageWrapStyle, inlineDiffHtml, isDocumentBlank, isTocBlock,
  LINE_NUMBER_INTERVALS, lineNumberLabelLeft, MARGIN_PX, markdownToBlocks, mergeTableSelection, newBlock, normalizeDocumentContent,
  normalizeImageBorderStyle, normalizeImageCrop, normalizeImageRecolor, normalizeImageRotation, normalizeLineNumbers,
  normalizeTableCellStyles, normalizeTableColWidths, normalizeTableMerges,
  normalizeTableRowHeights, pageGeometry, PAGE_SIZES, paginateDocumentBlocks, paragraphStyleOf, parseCommentAnchor, parseImportedDocument,
  resetTableColumnWidths, resetTableRowHeight, resizeTableColumn, rulerIndentPositions, sliceRuns, runsText, runsToHtml, serializeEditable,
  sequenceLineNumbers, setTableRowHeight, sortTableBlock, stackMarginCards, styleBlockType, TABLE_BORDER_SIDES, TABLE_BORDER_STYLES,
  TABLE_STYLE_DEFAULTS, tableCellBorderStyle, tableCellInputStyle,
  tableCellInlineStyle, tableCellStyleAt, tableColWidths, tableMergeAt, tableRenderRows, tableRowHeights, tableStyleOf, textRuns,
  toggleTableCellFlag, unmergeTableCell, distributeTableColumns, distributeTableRows, hasPerSideTableBorders, IMAGE_RECOLOR_PRESETS,
} from '@/lib/documentFormat';
import { documentExportMime, documentToDocx, documentToEpub, documentToHtmlZip, documentToOdt, documentToRtf } from '@/lib/documentExport';
import { ChartBlock, DrawingBlock } from '@/components/dashboard/DocumentVisualBlocks';
import {
  calendarEventPath, calendarEventWhen, calendarEventWindow, chipExternalHref, chipFromEvent, chipFromFile, chipFromPerson, chipFromTask,
  filterCalendarChoices, filterPeopleChoices, filterTaskChoices, headingHref, linkRouteForItem, localDateKey, parseMeetingEventDraft,
  parseTaskDraftFromBlocks, taskPath,
} from '@/lib/documentInterconnections';
import { expandNamedRangesInSheets } from '@/lib/sheetFormat';
import { linkedChartPatch, resolveSheetChartSnapshot, sheetCharts } from '@/lib/documentVisuals';
import {
  buildDocumentCommands, buildDocumentMenus, commandState, DOCUMENT_EXPORTS,
  matchesShortcut, runCommand, shortcutLabel,
} from '@/lib/documentCommands';
import '@/styles/workspace-apps.css';
import '@/styles/document-suite.css';
import '@/styles/document-workspace.css';
import { checkedDocumentTrash, documentWriter } from '@/lib/documentCompatibility';
import { nativeLoadIssue } from '@/lib/nativeItemRead';
import { useWorkspaceDraftScope } from '@/hooks/useWorkspaceDraftScope';
import DocumentToolsPanel from '@/components/dashboard/DocumentToolsPanel';
import { updateDocumentFields, withReferences } from '@/lib/documentFields';
import { SearchField, StateMessage, WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';

const TEXT_TYPES = ['paragraph', 'heading1', 'heading2', 'heading3'];
const EQUATION_GROUPS = [
  { label: 'Greek', symbols: ['α', 'β', 'γ', 'δ', 'ε', 'θ', 'λ', 'μ', 'π', 'σ', 'φ', 'ω'] },
  { label: 'Operators', symbols: ['+', '−', '×', '÷', '±', '≤', '≥', '≠', '≈', '∞', '∑', '∏', '∫', '√', '∂', '∆'] },
  { label: 'Arrows', symbols: ['→', '←', '↔', '⇒', '⇔'] },
];
const CODE_LANGUAGES = [['javascript', 'JavaScript'], ['python', 'Python'], ['html', 'HTML'], ['css', 'CSS'], ['json', 'JSON'], ['sql', 'SQL'], ['text', 'Plain text']];
const STYLE_FONT_SIZE = { normal: 15, title: 35, subtitle: 20, heading1: 27, heading2: 21, heading3: 19, heading4: 18, heading5: 16, heading6: 15 };
const SAFE_LINK = /^(https?:|mailto:)/i;
const esc = value => String(value || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function safeHref(href) { return SAFE_LINK.test(String(href || '')) ? String(href) : ''; }
function copyName(name) { const prefix = 'Copy of '; return prefix + String(name || 'Document').slice(0, 180 - prefix.length); }
function isFilesServiceUnavailable(error) {
  if (!error) return false;
  if (['file_unavailable', 'workspace_unavailable'].includes(error.code)) return false;
  return [405, 501, 503].includes(error.status) || ['online_files_required', 'files_unavailable', 'computer_files_503'].includes(error.code);
}
function supportsFileFallback(cause) {
  return [404, 405, 501].includes(cause?.status) && !['file_unavailable', 'workspace_unavailable'].includes(cause.code);
}

async function moveDocumentToTrash(client, filesClient, itemId) {
  if (typeof client.trashItem === 'function') {
    try { return await client.trashItem(itemId); }
    catch (cause) { if (!supportsFileFallback(cause)) throw cause; }
  }
  return filesClient.trash(itemId);
}

function fileActionMessage(cause, t) {
  if (cause?.code === 'online_files_required') return t('This document is online. This action requires online File storage.');
  if (cause?.status === 404) return t('This item is unavailable or your access has changed.');
  if (isFilesServiceUnavailable(cause)) return t('Workspace Files storage is not connected yet. This action is unavailable until file storage is enabled.');
  return cause?.message || t('Could not complete the action.');
}
function sanitizeFilename(name) { return (String(name || 'document').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim() || 'document').slice(0, 120); }
function breakLabel(block, t) {
  const kind = block?.breakType || 'page';
  if (kind === 'column') return t('Column break');
  if (kind === 'section') return t('Section break (next page)');
  if (kind === 'section-continuous') return t('Section break (continuous)');
  return t('Page break');
}
function presenceInitials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
function presenceModeLabel(mode, t) {
  if (mode === 'suggesting') return t('Suggesting');
  if (mode === 'commenting') return t('Commenting');
  if (mode === 'viewing') return t('Viewing');
  return t('Editing');
}
function voiceLanguageOptions() {
  return [
    ['en-US', 'English (United States)'], ['en-GB', 'English (United Kingdom)'], ['en-IN', 'English (India)'], ['hi-IN', 'हिन्दी'],
    ['bn-IN', 'বাংলা'], ['es-ES', 'Español'], ['fr-FR', 'Français'], ['de-DE', 'Deutsch'], ['pt-BR', 'Português (Brasil)'],
    ['it-IT', 'Italiano'], ['nl-NL', 'Nederlands'], ['ru-RU', 'Русский'], ['ar-SA', 'العربية'], ['zh-CN', '中文（中国）'],
    ['ja-JP', '日本語'], ['ko-KR', '한국어'], ['id-ID', 'Bahasa Indonesia'], ['tr-TR', 'Türkçe'],
  ];
}
function voiceLangForDocument(language) {
  const map = { en: 'en-US', 'en-GB': 'en-GB', hi: 'hi-IN', bn: 'bn-IN', es: 'es-ES', fr: 'fr-FR', de: 'de-DE', pt: 'pt-BR', it: 'it-IT', nl: 'nl-NL', ru: 'ru-RU', ar: 'ar-SA', 'zh-CN': 'zh-CN', ja: 'ja-JP', ko: 'ko-KR', id: 'id-ID', tr: 'tr-TR' };
  return map[language] || 'en-US';
}
function chipDefaults(kind, t, locale, extra = {}) {
  const now = new Date();
  const today = new Intl.DateTimeFormat(locale || 'en', { dateStyle: 'medium' }).format(now);
  const defaults = {
    date: { label: today, detail: t('Date'), date: localDateKey(now) },
    person: { label: t('Unassigned'), detail: t('Person') },
    file: { label: t('Choose file'), detail: t('File') },
    event: { label: t('New event'), detail: t('Calendar event') },
    place: { label: t('Add location'), detail: t('Place') },
    dropdown: { label: 'Option 1', detail: t('Drop-down') },
    task: { label: t('Follow up'), detail: t('Task') },
    status: { label: t('In progress'), detail: t('Status') },
  };
  return { id: crypto.randomUUID(), kind, ...(defaults[kind] || defaults.date), ...extra };
}
function presetBlocks(key, t, locale) {
  const make = (type, text) => newBlock(type, text);
  if (key === 'meetingNotes') return [
    make('heading2', t('Meeting notes')),
    { id: crypto.randomUUID(), type: 'chips', preset: 'meetingNotes', chips: [chipDefaults('date', t, locale), chipDefaults('event', t, locale)] },
    make('heading3', t('Attendees')), make('paragraph', t('Add attendees')),
    make('heading3', t('Agenda')), { id: crypto.randomUUID(), type: 'bullets', items: [{ text: '', done: false }, { text: '', done: false }] },
    make('heading3', t('Notes')), make('paragraph', ''),
    make('heading3', t('Action items')), { id: crypto.randomUUID(), type: 'checklist', items: [{ text: t('Add a follow-up'), done: false }] },
  ];
  if (key === 'emailDraft') return [make('heading2', t('Email draft')), make('paragraph', `${t('To')}: `), make('paragraph', `${t('Subject')}: `), make('paragraph', t('Write your message here.'))];
  if (key === 'calendarEvent') return [
    make('heading2', t('Calendar event draft')),
    { id: crypto.randomUUID(), type: 'chips', preset: 'calendarEvent', chips: [chipDefaults('date', t, locale), chipDefaults('event', t, locale)] },
    make('heading3', t('Details')), make('paragraph', `${t('Title')}: `), make('paragraph', `${t('Location')}: `),
    make('heading3', t('Agenda')), { id: crypto.randomUUID(), type: 'bullets', items: [{ text: '', done: false }, { text: '', done: false }] },
  ];
  if (key === 'code') return [make('code')];
  if (key === 'bookmark') return [make('bookmark')];
  if (key === 'signature') return [make('signature')];
  if (key === 'taskTracker') return [make('heading2', t('Task tracker')), { id: crypto.randomUUID(), type: 'table', headerRow: true, rows: [[t('Task'), t('Owner'), t('Status'), t('Due')], ['', '', t('Not started'), ''], ['', '', t('In progress'), '']] }];
  if (key === 'decisionLog') return [make('heading2', t('Decision log')), { id: crypto.randomUUID(), type: 'table', headerRow: true, rows: [[t('Decision'), t('Owner'), t('Date'), t('Status')], ['', '', '', '']] }];
  if (key === 'reviewTracker') return [make('heading2', t('Review tracker')), { id: crypto.randomUUID(), type: 'table', headerRow: true, rows: [[t('Item'), t('Reviewer'), t('Status'), t('Due')], ['', '', t('Not started'), '']] }];
  if (key.startsWith('chip:')) return [{ id: crypto.randomUUID(), type: 'chips', chips: [chipDefaults(key.slice(5), t, locale)] }];
  return [];
}
function buildTemplates(t, locale) {
  const basic = (title, blocks, options = {}) => ({ title, blocks, header: '', footer: '', margins: 'normal', ...options });
  const blank = { id: 'blank', label: t('Blank document'), description: t('Start with an empty page'), category: 'General', content: null };
  const report = {
    id: 'report', label: t('Report'), description: t('Title, introduction, sections and conclusion'), category: 'Work',
    content: name => basic(name, [
      newBlock('heading1', name), newBlock('paragraph', t('Write an introduction here.')), newBlock('heading2', t('Key findings')),
      { id: crypto.randomUUID(), type: 'bullets', items: [{ text: '', done: false }, { text: '', done: false }] },
      newBlock('heading2', t('Conclusion')), newBlock('paragraph', ''),
    ]),
  };
  const lesson = {
    id: 'lesson', label: t('Lesson plan'), description: t('Objectives, materials, activities and reflection'), category: 'Education',
    content: name => basic(name, [
      newBlock('heading1', name), newBlock('heading2', t('Learning objectives')),
      { id: crypto.randomUUID(), type: 'checklist', items: [{ text: '', done: false }, { text: '', done: false }] },
      newBlock('heading2', t('Materials')), { id: crypto.randomUUID(), type: 'bullets', items: [{ text: '', done: false }, { text: '', done: false }] },
      newBlock('heading2', t('Class activity')), newBlock('paragraph', ''), newBlock('heading2', t('Reflection')), newBlock('paragraph', ''),
    ]),
  };
  const letter = {
    id: 'letter', label: t('Letter'), description: t('Simple formal letter layout'), category: 'Personal',
    content: name => basic(name, [newBlock('paragraph', t('Dear reader,')), newBlock('paragraph', name), newBlock('paragraph', t('Sincerely,'))]),
  };
  const proposal = {
    id: 'proposal', label: t('Project proposal'), description: t('Overview, scope, timeline and budget'), category: 'Work',
    content: name => basic(name, [
      newBlock('heading1', name), newBlock('heading2', t('Overview')), newBlock('paragraph', ''),
      newBlock('heading2', t('Scope')), { id: crypto.randomUUID(), type: 'bullets', items: [{ text: '', done: false }, { text: '', done: false }] },
      newBlock('heading2', t('Timeline')), { id: crypto.randomUUID(), type: 'table', headerRow: true, rows: [[t('Milestone'), t('Owner'), t('Due')], ['', '', '']] },
      newBlock('heading2', t('Budget')), newBlock('paragraph', ''),
    ]),
  };
  const meetingNotes = {
    id: 'meetingNotes', label: t('Meeting notes'), description: t('Attendees, agenda, notes and action items'), category: 'Work',
    content: name => basic(name, [newBlock('heading1', name), ...presetBlocks('meetingNotes', t, locale)]),
  };
  const reviewTracker = {
    id: 'reviewTracker', label: t('Review tracker'), description: t('Items, reviewers, status and due dates'), category: 'Work',
    content: name => basic(name, [newBlock('heading1', name), ...presetBlocks('reviewTracker', t, locale)]),
  };
  const newsletter = {
    id: 'newsletter', label: t('Newsletter'), description: t('Lead story, updates and closing'), category: 'Work',
    content: name => basic(name, [
      newBlock('heading1', name), newBlock('heading2', t('Lead story')), newBlock('paragraph', ''),
      newBlock('heading2', t('Updates')), { id: crypto.randomUUID(), type: 'bullets', items: [{ text: '', done: false }, { text: '', done: false }] },
      newBlock('heading2', t('Closing')), newBlock('paragraph', ''),
    ]),
  };
  return [blank, report, lesson, letter, proposal, meetingNotes, reviewTracker, newsletter];
}
function cloneForCopy(content, title) {
  const copy = JSON.parse(JSON.stringify(content || {}));
  copy.title = title;
  if (Array.isArray(copy.tabs) && copy.tabs.length) {
    const active = copy.tabs.find(tab => tab.id === copy.activeTabId) || copy.tabs[0];
    copy.activeTabId = active.id;
    copy.blocks = active.blocks || [];
  }
  return normalizeDocumentContent(copy);
}
function exportPayload(content, name, format, title) {
  const filename = sanitizeFilename(name);
  if (format === 'pdf') return { printHtml: documentToHtml(content, title || name), filename: filename + '.pdf' };
  if (format === 'txt') return { blob: new Blob([documentToPlainText(content)], { type: 'text/plain;charset=utf-8' }), filename: filename + '.txt' };
  if (format === 'html') return { blob: new Blob([documentToHtmlZip(content, title || name, filename)], { type: documentExportMime.html }), filename: filename + '.zip' };
  if (format === 'md') return { blob: new Blob([documentToMarkdown(content)], { type: documentExportMime.md }), filename: filename + '.md' };
  if (format === 'docx') return { blob: new Blob([documentToDocx(content, title || name)], { type: documentExportMime.docx }), filename: filename + '.docx' };
  if (format === 'odt') return { blob: new Blob([documentToOdt(content, title || name)], { type: documentExportMime.odt }), filename: filename + '.odt' };
  if (format === 'rtf') return { blob: new Blob([documentToRtf(content, title || name)], { type: documentExportMime.rtf }), filename: filename + '.rtf' };
  if (format === 'epub') return { blob: new Blob([documentToEpub(content, title || name)], { type: documentExportMime.epub }), filename: filename + '.epub' };
  return null;
}
function flattenTabTree(tabs) {
  const source = Array.isArray(tabs) ? tabs : [];
  const ids = new Set(source.map(tab => tab.id));
  const children = new Map();
  for (const tab of source) {
    const parent = tab.parentId && ids.has(tab.parentId) && tab.parentId !== tab.id ? tab.parentId : '';
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(tab);
  }
  const out = [], seen = new Set();
  const walk = (parent, depth) => {
    for (const tab of children.get(parent) || []) {
      if (seen.has(tab.id)) continue;
      seen.add(tab.id);
      out.push({ tab, depth });
      walk(tab.id, depth + 1);
    }
  };
  walk('', 0);
  for (const tab of source) if (!seen.has(tab.id)) out.push({ tab, depth: 0 });
  return out;
}
function formatPageNumber(page, format) {
  if (format === 'i' || format === 'I') {
    const roman = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
    let num = page, out = '';
    for (const [value, glyph] of roman) while (num >= value) { out += glyph; num -= value; }
    return format === 'I' ? out.toUpperCase() : out;
  }
  if (format === 'a' || format === 'A') {
    let num = page, out = '';
    while (num > 0) { num -= 1; out = String.fromCharCode(97 + (num % 26)) + out; num = Math.floor(num / 26); }
    return format === 'A' ? out.toUpperCase() : out;
  }
  return String(page);
}
function rangeFromOffsets(root, start, end) {
  if (!root || start === null || end === null || end <= start) return null;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let pos = 0, startNode = null, startOffset = 0, endNode = null, endOffset = 0, node;
  while ((node = walker.nextNode())) {
    const len = node.nodeValue.length;
    if (!startNode && start >= pos && start <= pos + len) { startNode = node; startOffset = start - pos; }
    if (startNode && end >= pos && end <= pos + len) { endNode = node; endOffset = end - pos; break; }
    pos += len;
  }
  if (!startNode || !endNode) return null;
  const range = document.createRange();
  range.setStart(startNode, startOffset);
  range.setEnd(endNode, endOffset);
  return range;
}
function selectionAnchorFromEditor(blockId, editorEl) {
  const selection = window.getSelection();
  if (!editorEl || !selection || selection.isCollapsed || !selection.rangeCount) return null;
  const range = selection.getRangeAt(0);
  if (!editorEl.contains(range.commonAncestorContainer)) return null;
  const pre = document.createRange();
  pre.selectNodeContents(editorEl);
  pre.setEnd(range.startContainer, range.startOffset);
  const start = pre.toString().length;
  const quote = range.toString();
  if (!quote.trim()) return null;
  return { blockId, start, end: start + quote.length, quote: quote.replace(/\s+/g, ' ').trim().slice(0, 48) };
}
function openPrintWindow(html) {
  const frame = document.createElement('iframe');
  frame.style.position = 'fixed';
  frame.style.width = '1px'; frame.style.height = '1px';
  frame.style.opacity = '0'; frame.style.pointerEvents = 'none';
  frame.setAttribute('aria-hidden', 'true');
  document.body.appendChild(frame);
  const doc = frame.contentDocument || frame.contentWindow?.document;
  if (!doc) { frame.remove(); return; }
  doc.open(); doc.write(html); doc.close();
  const cleanup = () => setTimeout(() => frame.remove(), 1000);
  try { frame.contentWindow.focus(); frame.contentWindow.print(); cleanup(); }
  catch { frame.remove(); }
}

const MARGIN_RAIL_MIN_WIDTH = 220;
const HIDDEN_MARGIN_LAYOUT = { visible: false, left: 0, width: 0, positions: {}, totalHeight: 0, spacer: 0 };
function attrSelectorValue(value) {
  return String(value ?? '').replace(/["\\]/g, '\\$&');
}
function elementTextLineRects(element) {
  if (!element || typeof document === 'undefined') return [];
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const rects = [];
  let node;
  while ((node = walker.nextNode())) {
    if (!node.nodeValue || !node.nodeValue.trim()) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const list = range.getClientRects();
    for (const rect of list) if (rect.width > 0.5 && rect.height > 0.5) rects.push({ top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right });
  }
  return clusterLineRects(rects);
}
function collectEditorPageLines(pageEl) {
  const lines = [];
  const contentEl = pageEl.querySelector('.doc-page-content') || pageEl;
  const blocks = [...contentEl.querySelectorAll('[data-doc-block]')];
  const pushRect = rect => { if (rect && rect.height > 0) lines.push({ top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right }); };
  for (const block of blocks) {
    const type = block.getAttribute('data-type') || '';
    if (['image', 'divider', 'pageBreak'].includes(type)) continue;
    if (block.querySelector('.doc-toc-block')) continue;
    const listItems = block.querySelectorAll('.doc-list-item');
    if (listItems.length) { for (const item of listItems) pushRect(item.getBoundingClientRect()); continue; }
    const rows = block.querySelectorAll('.doc-table tr');
    if (rows.length) { for (const row of rows) pushRect(row.getBoundingClientRect()); continue; }
    const textarea = block.querySelector('.doc-code-block textarea');
    if (textarea) {
      const rect = textarea.getBoundingClientRect();
      const totalLines = Math.max(1, String(textarea.value || '').split('\n').length);
      const visible = Math.max(1, Math.min(totalLines, Number(textarea.rows) || totalLines));
      const lineHeight = rect.height / visible;
      for (let index = 0; index < visible; index += 1) {
        const top = rect.top + index * lineHeight;
        lines.push({ top, bottom: top + lineHeight, left: rect.left, right: rect.right });
      }
      continue;
    }
    const rich = block.querySelector('.doc-rich, .doc-suggestion-preview');
    if (rich) {
      const measured = elementTextLineRects(rich);
      if (measured.length) for (const line of measured) pushRect(line);
      else pushRect(rich.getBoundingClientRect());
      continue;
    }
    if (block.querySelector('.doc-chips-row, .doc-bookmark-block, .doc-signature-block, .doc-math-block')) pushRect(block.getBoundingClientRect());
  }
  return lines;
}
// Measure rendered wrapped visual lines per page and sequence their labels.
// Coordinates are converted back to each page's unzoomed layout pixels so the
// overlay stays aligned while zooming and printing.
function measureEditorLineNumbers(pagesEl, input, geometry) {
  const config = normalizeLineNumbers(input);
  if (!pagesEl || !config.enabled) return [];
  const pageEls = [...pagesEl.querySelectorAll(':scope > .doc-page')];
  if (!pageEls.length) return [];
  const mobile = typeof window !== 'undefined' && window.matchMedia?.('(max-width: 640px)').matches;
  const rawPages = pageEls.map(pageEl => {
    const pageRect = pageEl.getBoundingClientRect();
    const scale = mobile ? 1 : Math.max(0.25, pageRect.width / Math.max(1, Number(geometry?.width) || pageRect.width || 1));
    return collectEditorPageLines(pageEl).map(line => ({
      center: ((line.top + line.bottom) / 2 - pageRect.top) / scale,
      height: (line.bottom - line.top) / scale,
    }));
  });
  const sequenced = sequenceLineNumbers(rawPages.map(lines => lines.length), { ...config, enabled: true });
  const labelLeft = lineNumberLabelLeft(geometry);
  return rawPages.map((lines, pageIndex) => lines.map((line, lineIndex) => {
    const numbered = sequenced[pageIndex]?.[lineIndex];
    return { ...line, left: labelLeft, label: numbered?.label || null, line: numbered?.line || 0 };
  }).filter(line => line.label));
}

function PrintPreviewDialog({ open, onOpenChange, html, title, lineNumbers = null, t }) {
  const frameRef = useRef(null);
  function injectLineNumbers() {
    try {
      const frameDoc = frameRef.current?.contentDocument;
      if (frameDoc && lineNumbers) applyLineNumbersToDocument(frameDoc, lineNumbers);
    } catch { /* cross-origin or sandboxed preview keeps the embedded fallback */ }
  }
  function print() {
    try { frameRef.current?.contentWindow?.focus(); frameRef.current?.contentWindow?.print(); }
    catch { window.print(); }
  }
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="files-dialog doc-print-preview-dialog">
      <DialogHeader><DialogTitle>{t('Print preview')}</DialogTitle><DialogDescription>{title}</DialogDescription></DialogHeader>
      {open && <iframe ref={frameRef} className="doc-print-preview-frame" title={t('Print preview')} srcDoc={html} sandbox="allow-same-origin allow-modals" onLoad={injectLineNumbers} />}
      <p className="apps-muted">{t('Choose “Save as PDF” as the destination to download a PDF copy.')}</p>
      <DialogFooter className="files-dialog-actions">
        <ProductAction variant="primary" type="button" onClick={print}><Printer size={16} aria-hidden="true" />{t('Print')}</ProductAction>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

function DocumentRuler({ geometry, scale, onMarginsChange, indents = null, onIndentsChange = null, t }) {
  const dragRef = useRef(null);
  const [dragSide, setDragSide] = useState(null);
  const [dragIndent, setDragIndent] = useState(null);
  const positions = rulerIndentPositions(geometry, indents || {});
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  function down(side, event) {
    event.preventDefault();
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* pointer capture may be unavailable */ }
    dragRef.current = { side, x: event.clientX, left: geometry.margins.left, right: geometry.margins.right, scale };
    setDragSide(side);
  }
  function downIndent(kind, event) {
    if (!indents || !onIndentsChange) return;
    event.preventDefault(); event.stopPropagation();
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* pointer capture may be unavailable */ }
    dragRef.current = {
      kind, x: event.clientX, scale,
      start: { left: Number(indents.left) || 0, right: Number(indents.right) || 0, first: Number(indents.first) || 0 },
    };
    onIndentsChange(null, 'start');
    setDragIndent(kind);
  }
  function move(event) {
    const drag = dragRef.current;
    if (!drag) return;
    const delta = (event.clientX - drag.x) / Math.max(0.2, drag.scale);
    if (drag.kind) {
      const maxIndent = Math.max(0, positions.contentWidth - 40);
      let patch = null;
      if (drag.kind === 'left') patch = { leftIndent: Math.round(clamp(drag.start.left + delta, 0, maxIndent)) };
      else if (drag.kind === 'first') patch = { firstLineIndent: Math.round(clamp(drag.start.first + delta, -120, Math.max(0, maxIndent - drag.start.left - drag.start.right))) };
      else if (drag.kind === 'right') patch = { rightIndent: Math.round(clamp(drag.start.right - delta, 0, maxIndent)) };
      if (patch) onIndentsChange?.(patch, 'move');
      return;
    }
    const next = drag.side === 'left'
      ? Math.max(24, Math.min(200, drag.left + delta))
      : Math.max(24, Math.min(200, drag.right - delta));
    const rounded = Math.round(next);
    if (rounded !== Math.round(drag.side === 'left' ? geometry.margins.left : geometry.margins.right)) onMarginsChange(drag.side, rounded);
  }
  function up(event) {
    const hadIndent = Boolean(dragRef.current?.kind);
    dragRef.current = null; setDragSide(null); setDragIndent(null);
    try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* ignore */ }
    if (hadIndent) onIndentsChange?.(null, 'end');
  }
  function keyDown(side, event) {
    const current = side === 'left' ? geometry.margins.left : geometry.margins.right;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      const delta = (event.key === 'ArrowRight' ? 1 : -1) * (side === 'left' ? 8 : -8);
      onMarginsChange(side, Math.max(24, Math.min(200, current + delta)));
    }
  }
  function resetIndent(kind) {
    if (!indents || !onIndentsChange) return;
    if (kind === 'first') onIndentsChange({ firstLineIndent: 0 }, 'key');
    else if (kind === 'left') onIndentsChange({ leftIndent: 0, firstLineIndent: 0 }, 'key');
    else onIndentsChange({ rightIndent: 0 }, 'key');
  }
  function keyDownIndent(kind, event) {
    if (!indents || !onIndentsChange) return;
    if (event.key === 'Home' || event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); resetIndent(kind); return; }
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const step = (event.key === 'ArrowRight' ? 1 : -1) * (event.shiftKey ? 20 : 8);
    const maxIndent = Math.max(0, positions.contentWidth - 40);
    if (kind === 'left') onIndentsChange({ leftIndent: Math.round(clamp((Number(indents.left) || 0) + step, 0, maxIndent)) }, 'key');
    else if (kind === 'first') onIndentsChange({ firstLineIndent: Math.round(clamp((Number(indents.first) || 0) + step, -120, Math.max(0, maxIndent - (Number(indents.left) || 0) - (Number(indents.right) || 0)))) }, 'key');
    else onIndentsChange({ rightIndent: Math.round(clamp((Number(indents.right) || 0) - step, 0, maxIndent)) }, 'key');
  }
  return <div className="doc-ruler" style={{ width: geometry.width }} role="group" aria-label={t('Horizontal ruler')}>
    <span className="doc-ruler-margin" style={{ left: 0, width: geometry.margins.left }} aria-hidden="true" />
    <span className="doc-ruler-margin" style={{ right: 0, width: geometry.margins.right }} aria-hidden="true" />
    <span className="doc-ruler-ticks" aria-hidden="true">
      {Array.from({ length: Math.floor(geometry.width / 48) }, (_, index) => <i key={index} className="doc-ruler-tick" style={{ left: `${(index + 1) * 48}px` }}>{index + 1}</i>)}
    </span>
    <button type="button" className="doc-ruler-handle" data-side="left" data-dragging={dragSide === 'left' || undefined}
      style={{ left: geometry.margins.left }} aria-label={t('Left margin')} title={t('Left margin')}
      onPointerDown={event => down('left', event)} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      onKeyDown={event => keyDown('left', event)} />
    <button type="button" className="doc-ruler-handle" data-side="right" data-dragging={dragSide === 'right' || undefined}
      style={{ right: geometry.margins.right }} aria-label={t('Right margin')} title={t('Right margin')}
      onPointerDown={event => down('right', event)} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      onKeyDown={event => keyDown('right', event)} />
    {indents && <>
      <span className="doc-indent-guide" style={{ left: positions.left, width: Math.max(0, positions.right - positions.left) }} aria-hidden="true" />
      {[['first', positions.first, t('First line indent')], ['left', positions.left, t('Left indent')], ['right', positions.right, t('Right indent')]].map(([kind, left, label]) => <button key={kind} type="button" className="doc-indent-handle" data-kind={kind} data-dragging={dragIndent === kind || undefined}
        style={{ left }} aria-label={label} title={`${label} — drag or use arrow keys; double-click to reset`}
        onPointerDown={event => downIndent(kind, event)} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        onDoubleClick={() => resetIndent(kind)} onKeyDown={event => keyDownIndent(kind, event)} />)}
    </>}
  </div>;
}

function DestinationDialog({ open, onOpenChange, mode, items, client, filesClient, queryRoot, t, onDone = null }) {
  const [folderId, setFolderId] = useState('');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reviews, setReviews] = useState(null);
  const [accepted, setAccepted] = useState(false);
  const foldersQuery = useQuery({
    queryKey: [...queryRoot, 'files', 'folders', 'online'], enabled: Boolean(open), retry: false,
    queryFn: ({ signal }) => filesClient.folders(signal),
  });
  useEffect(() => {
    if (!open) return;
    setFolderId(''); setQuery(''); setError(''); setBusy(false); setReviews(null); setAccepted(false);
  }, [open]);
  const folderRows = useMemo(() => {
    const folders = foldersQuery.isSuccess ? foldersQuery.data || [] : [];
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
  }, [foldersQuery.data, foldersQuery.isSuccess, query]);
  const unchanged = mode === 'move' && items.length > 0 && items.every(item => (item.parentId || '') === folderId);
  const invalid = !items.length || unchanged || ((mode !== 'copy' || Boolean(folderId)) && !foldersQuery.isSuccess);
  const consent = reviews ? reviews.map(review => moveConsent(review)).find(Boolean) : null;
  async function submit(event) {
    event.preventDefault();
    if (busy || invalid) return;
    if (reviews && consent && !accepted) return;
    setBusy(true); setError('');
    try {
      let reviewRows = reviews;
      if (mode === 'move' && !reviewRows) {
        reviewRows = [];
        for (const item of items) reviewRows.push(await filesClient.reviewMove(item.id, folderId || null));
        const need = reviewRows.map(review => moveConsent(review)).find(Boolean);
        if (need && !accepted) { setReviews(reviewRows); setBusy(false); return; }
      }
      if (mode === 'move') {
        for (let index = 0; index < items.length; index += 1) {
          const item = items[index], review = reviewRows?.[index];
          if (review) await filesClient.move(item.id, folderId || null, undefined, review.expectedUpdatedAt, review.audience, review.sourceAudience, crypto.randomUUID());
          else await filesClient.move(item.id, folderId || null);
        }
      } else if (mode === 'shortcut') {
        for (const item of items) await filesClient.shortcut(item.id, folderId || null);
      } else if (mode === 'copy') {
        for (const item of items) {
          const detail = await client.detail(item.id);
          const name = copyName(item.name);
          await client.appCreate('documents', name, cloneForCopy(detail.content, name), undefined, folderId || null);
        }
      }
      onDone?.();
      onOpenChange(false);
    } catch (cause) {
      setError(cause?.code === 'audience_changed'
        ? t('Sharing permissions would change. Review this move in Files before continuing.')
        : fileActionMessage(cause, t));
    } finally { setBusy(false); }
  }
  const title = mode === 'move' ? t('Move to') : mode === 'copy' ? t('Copy to') : t('Add shortcut to');
  return <Dialog open={open} onOpenChange={next => { if (!busy) onOpenChange(next); }}>
    <DialogContent className="files-dialog doc-destination-dialog">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{items.length === 1 ? items[0].name : t('{count} documents', { count: items.length })}</DialogDescription>
      </DialogHeader>
      <form className="files-dialog-form" onSubmit={submit}>
        <SearchField label={t('Search folders')} value={query} onValueChange={setQuery} clearLabel={t('Clear search')} />
        <div className="doc-folder-picker" role="listbox" aria-label={t('Choose a folder')}>
          <button type="button" role="option" aria-selected={folderId === ''} className="doc-folder-pick" data-selected={folderId === '' || undefined} onClick={() => { setFolderId(''); setReviews(null); setAccepted(false); }}>
            <FolderOpen size={17} aria-hidden="true" /><span><strong>{t('My documents')}</strong><small>{t('Root folder')}</small></span>{folderId === '' && <Check size={16} aria-hidden="true" />}
          </button>
          {folderRows.map(folder => <button key={folder.id} type="button" role="option" aria-selected={folderId === folder.id}
            className="doc-folder-pick" data-selected={folderId === folder.id || undefined} style={{ '--folder-depth': folder.depth }}
            onClick={() => { setFolderId(folder.id); setReviews(null); setAccepted(false); }}>
            <Folder size={17} aria-hidden="true" /><span><strong dir="auto">{folder.name}</strong>{folder.shared && <small>{t('Shared folder')}</small>}</span>{folderId === folder.id && <Check size={16} aria-hidden="true" />}
          </button>)}
          {foldersQuery.isError && (mode !== 'copy' || folderId) && <p className="apps-muted">{fileActionMessage(foldersQuery.error, t)}</p>}
          {!foldersQuery.isPending && !foldersQuery.isError && !folderRows.length && <p className="apps-muted">{t('No matching folders.')}</p>}
        </div>
        {consent && <div className="doc-move-review" role="status">
          <strong>{t('Sharing permissions will change')}</strong>
          <p>{t('This move changes who can open the selected documents. Review the confirmed access change to continue.')}</p>
          <label><input type="checkbox" checked={accepted} onChange={event => setAccepted(event.target.checked)} />{t('Confirm access changes')}</label>
        </div>}
        {error && <p className="files-dialog-error" role="alert">{error}</p>}
        <DialogFooter className="files-dialog-actions">
          <ProductAction variant="quiet" type="button" disabled={busy} onClick={() => onOpenChange(false)}>{t('Cancel')}</ProductAction>
          <ProductAction variant="primary" type="submit" busy={busy} disabled={invalid || (Boolean(consent) && !accepted)}>
            {mode === 'move' ? t('Move here') : mode === 'copy' ? t('Copy here') : t('Add shortcut here')}
          </ProductAction>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}

function LinkDialog({ open, onOpenChange, initial, onSubmit, onRemove, client, filesClient = null, queryRoot, t, locale, itemId = '', headings = [], onInsertChip = null }) {
  const [url, setUrl] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    if (!open) return;
    setUrl(initial?.url || 'https://'); setText(initial?.text || ''); setError(''); setSearch('');
  }, [open, initial?.url, initial?.text]);
  const appsQuery = useQuery({
    queryKey: [...queryRoot, 'apps', 'link-search'], enabled: open, retry: false,
    queryFn: async ({ signal }) => {
      const read = app => client.appList(app, {}, signal).then(result => result?.items || []).catch(() => []);
      const [documents, sheets, slides] = await Promise.all([read('documents'), read('sheets'), read('slides')]);
      return { documents, sheets, slides };
    },
  });
  const filesQuery = useQuery({
    queryKey: [...queryRoot, 'files', 'link-search', 'online'], enabled: open && Boolean(filesClient), retry: false,
    queryFn: async ({ signal }) => {
      try { return (await filesClient.list({ view: 'my', type: 'all', sort: 'updated' }, signal))?.items || []; }
      catch { return []; }
    },
  });
  const eventsQuery = useQuery({
    queryKey: [...queryRoot, 'apps', 'calendar', 'link-search'], enabled: open, retry: false,
    queryFn: async ({ signal }) => {
      try { return (await client.calendarEvents(calendarEventWindow(), signal))?.events || []; }
      catch { return []; }
    },
  });
  const tasksQuery = useQuery({
    queryKey: [...queryRoot, 'apps', 'tasks', 'link-search'], enabled: open, retry: false,
    queryFn: async ({ signal }) => {
      try {
        const [listsResult, tasksResult] = await Promise.all([client.taskLists(signal), client.tasks({ view: 'all' }, signal)]);
        return { lists: listsResult?.lists || [], tasks: tasksResult?.tasks || [] };
      } catch { return { lists: [], tasks: [] }; }
    },
  });
  const directorySupported = typeof client.workspaceDirectory === 'function';
  const contactsSupported = typeof client.messageContacts === 'function';
  const peopleQuery = useQuery({
    queryKey: [...queryRoot, 'apps', 'link-people', directorySupported ? 'directory' : 'contacts', search.trim()],
    enabled: open && (directorySupported || contactsSupported), retry: false,
    queryFn: async ({ signal }) => {
      if (directorySupported) {
        try { return (await client.workspaceDirectory(search.trim(), signal))?.people || []; }
        catch { return []; }
      }
      try { return (await client.messageContacts(signal))?.contacts || []; }
      catch { return []; }
    },
  });
  const term = search.trim().toLowerCase();
  const matches = items => (items || []).filter(item => !term || String(item?.name || '').toLowerCase().includes(term));
  const headingMatches = (headings || []).filter(heading => !term || String(heading.label || '').toLowerCase().includes(term)).slice(0, 5);
  const documents = matches(appsQuery.data?.documents).slice(0, 5);
  const sheets = matches(appsQuery.data?.sheets).slice(0, 5);
  const slides = matches(appsQuery.data?.slides).slice(0, 5);
  const files = matches(filesQuery.data).filter(item => ['file', 'folder', 'shortcut'].includes(item?.kind)).slice(0, 6);
  const events = filterCalendarChoices(eventsQuery.data || [], search).slice(0, 6);
  const taskData = tasksQuery.data || { lists: [], tasks: [] };
  const taskListNames = new Map(taskData.lists.map(list => [list.id, list.name]));
  const tasks = filterTaskChoices(taskData.tasks, search).slice(0, 6);
  const people = filterPeopleChoices(peopleQuery.data || [], search).slice(0, 6);
  const loading = appsQuery.isPending || filesQuery.isPending || eventsQuery.isPending || tasksQuery.isPending || peopleQuery.isPending;
  function submit(event) {
    event.preventDefault();
    const next = url.trim();
    if (!SAFE_LINK.test(next)) { setError(t('Enter an http, https or mailto link.')); return; }
    try { if (!next.startsWith('mailto:')) new URL(next); } catch { setError(t('Enter a valid link.')); return; }
    onSubmit({ url: next, text: text.trim() });
    onOpenChange(false);
  }
  function pickItem(item) {
    if (!item?.id) return;
    setUrl(`${window.location.origin}${linkRouteForItem(item)}`);
    setText(String(item.name || '').slice(0, 300));
    setError('');
  }
  function pickHeading(heading) {
    if (!heading?.block?.id || !itemId) return;
    setUrl(headingHref(window.location.origin, itemId, heading.block.id));
    setText(String(heading.label || '').slice(0, 300));
    setError('');
  }
  function pickEvent(event) {
    if (!event?.id) return;
    if (onInsertChip) { onInsertChip(chipFromEvent(event, locale)); onOpenChange(false); return; }
    setUrl(`${window.location.origin}${calendarEventPath(event.id, event.occurrenceStart || event.startsAt)}`);
    setText(String(event.title || '').slice(0, 300));
    setError('');
  }
  function pickTask(task) {
    if (!task?.id) return;
    if (onInsertChip) { onInsertChip(chipFromTask(task, taskListNames.get(task.listItemId) || '', locale)); onOpenChange(false); return; }
    setUrl(`${window.location.origin}${taskPath(task.id, task.listItemId)}`);
    setText(String(task.title || '').slice(0, 300));
    setError('');
  }
  function pickPerson(person) {
    if (!person) return;
    const chip = chipFromPerson(person);
    if (onInsertChip) { onInsertChip(chip); onOpenChange(false); return; }
    if (chip.email) { setUrl(`mailto:${chip.email}`); setText(chip.label); setError(''); }
  }
  const itemButton = (key, Icon, label, meta, onClick) => <li key={key}>
    <button type="button" onClick={onClick}><Icon size={15} aria-hidden="true" /><span dir="auto">{label}</span>{meta && <small>{meta}</small>}</button>
  </li>;
  const hasResults = headingMatches.length || documents.length || sheets.length || slides.length || files.length || events.length || tasks.length || people.length;
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="files-dialog doc-link-dialog">
      <DialogHeader><DialogTitle>{t('Link')}</DialogTitle><DialogDescription>{t('Add a link to a web page, email address or another document.')}</DialogDescription></DialogHeader>
      <form className="files-dialog-form" onSubmit={submit}>
        <label htmlFor="doc-link-text">{t('Text')}</label>
        <input id="doc-link-text" className="v-field" maxLength={300} value={text} onChange={event => setText(event.target.value)} placeholder={t('Optional link text')} />
        <label htmlFor="doc-link-url">{t('URL')}</label>
        <input id="doc-link-url" className="v-field" maxLength={2000} value={url} onChange={event => { setUrl(event.target.value); setError(''); }} placeholder="https://" required />
        {error && <p className="files-dialog-error" role="alert">{error}</p>}
        <div className="doc-link-docs">
          <SearchField label={t('Search files, events, tasks and people')} value={search} onValueChange={setSearch} clearLabel={t('Clear search')} />
          {headingMatches.length > 0 && <section className="doc-link-group" aria-label={t('Headings in this document')}>
            <h4>{t('Headings in this document')}</h4>
            <ul>{headingMatches.map(heading => itemButton('heading:' + heading.block.id, Type, heading.label, t('Heading'), () => pickHeading(heading)))}</ul>
          </section>}
          {documents.length > 0 && <section className="doc-link-group" aria-label={t('Documents')}>
            <h4>{t('Documents')}</h4>
            <ul>{documents.map(doc => itemButton(doc.id, FileText, doc.name, formatWhen(doc.updatedAt, locale), () => pickItem({ ...doc, kind: 'document' })))}</ul>
          </section>}
          {sheets.length > 0 && <section className="doc-link-group" aria-label={t('Sheets')}>
            <h4>{t('Sheets')}</h4>
            <ul>{sheets.map(sheet => itemButton(sheet.id, Table2, sheet.name, formatWhen(sheet.updatedAt, locale), () => pickItem({ ...sheet, kind: 'sheet' })))}</ul>
          </section>}
          {slides.length > 0 && <section className="doc-link-group" aria-label={t('Slides')}>
            <h4>{t('Slides')}</h4>
            <ul>{slides.map(slide => itemButton(slide.id, LayoutGrid, slide.name, formatWhen(slide.updatedAt, locale), () => pickItem({ ...slide, kind: 'slide' })))}</ul>
          </section>}
          {files.length > 0 && <section className="doc-link-group" aria-label={t('Files')}>
            <h4>{t('Files')}</h4>
            <ul>{files.map(file => itemButton(file.id, FileText, file.name, formatWhen(file.updatedAt, locale), () => pickItem({ ...file, kind: file.kind })))}</ul>
          </section>}
          {events.length > 0 && <section className="doc-link-group" aria-label={t('Calendar events')}>
            <h4>{t('Calendar events')}</h4>
            <ul>{events.map((event, index) => itemButton('event:' + event.id + ':' + index, CalendarDays, event.title || t('Calendar event'), [calendarEventWhen(event, locale), event.location].filter(Boolean).join(' \u00b7 '), () => pickEvent(event)))}</ul>
          </section>}
          {tasks.length > 0 && <section className="doc-link-group" aria-label={t('Tasks')}>
            <h4>{t('Tasks')}</h4>
            <ul>{tasks.map(task => itemButton('task:' + task.id, Check, task.title, taskListNames.get(task.listItemId) || '', () => pickTask(task)))}</ul>
          </section>}
          {people.length > 0 && <section className="doc-link-group" aria-label={t('People')}>
            <h4>{t('People')}</h4>
            <ul>{people.map((person, index) => { const chip = chipFromPerson(person); return itemButton('person:' + (person.uid || person.email || index), User, chip.label, chip.email, () => pickPerson(person)); })}</ul>
          </section>}
          {loading && !hasResults && <p className="apps-muted" role="status">{t('Loading…')}</p>}
          {!loading && !hasResults && <p className="apps-muted">{t('No matching results.')}</p>}
        </div>
        <DialogFooter className="files-dialog-actions">
          {onRemove && <ProductAction variant="quiet" type="button" onClick={() => { onRemove(); onOpenChange(false); }}>{t('Remove link')}</ProductAction>}
          <span className="doc-dialog-spacer" />
          <ProductAction variant="quiet" type="button" onClick={() => onOpenChange(false)}>{t('Cancel')}</ProductAction>
          <ProductAction variant="primary" type="submit">{t('Apply')}</ProductAction>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}

function sheetSnapshotMessage(code, t) {
  if (code === 'tab_missing') return t('The linked sheet tab was removed.');
  if (code === 'chart_missing') return t('The linked chart was removed from the spreadsheet.');
  if (code === 'range_invalid') return t('Enter a valid range such as A1:B5.');
  if (code === 'no_data') return t('Choose a range with labels and numbers, for example A1:B5.');
  return t('The linked spreadsheet is no longer available.');
}

function ChipSourceDialog({ open, onOpenChange, kind, client, queryRoot, t, locale, onPick }) {
  const [search, setSearch] = useState('');
  useEffect(() => { if (open) setSearch(''); }, [open, kind]);
  const eventsQuery = useQuery({
    queryKey: [...queryRoot, 'apps', 'calendar', 'chip-events'], enabled: open && kind === 'event', retry: false,
    queryFn: async ({ signal }) => {
      const result = await client.calendarEvents(calendarEventWindow(), signal);
      return result?.events || [];
    },
  });
  const listsQuery = useQuery({
    queryKey: [...queryRoot, 'apps', 'tasks', 'lists'], enabled: open && kind === 'task', retry: false,
    queryFn: ({ signal }) => client.taskLists(signal),
  });
  const tasksQuery = useQuery({
    queryKey: [...queryRoot, 'apps', 'tasks', 'all'], enabled: open && kind === 'task', retry: false,
    queryFn: ({ signal }) => client.tasks({ view: 'all' }, signal),
  });
  const directorySupported = typeof client.workspaceDirectory === 'function';
  const contactsSupported = typeof client.messageContacts === 'function';
  const peopleQuery = useQuery({
    queryKey: [...queryRoot, 'apps', directorySupported ? 'directory' : 'contacts', 'chip-people', search.trim()],
    enabled: open && kind === 'person' && (directorySupported || contactsSupported), retry: false,
    queryFn: async ({ signal }) => {
      if (directorySupported) {
        try { return (await client.workspaceDirectory(search.trim(), signal))?.people || []; }
        catch { return []; }
      }
      try { return (await client.messageContacts(signal))?.contacts || []; }
      catch { return []; }
    },
  });
  const listNames = new Map((listsQuery.data?.lists || []).map(list => [list.id, list.name]));
  const events = filterCalendarChoices(eventsQuery.data || [], search).slice(0, 30);
  const tasks = filterTaskChoices(tasksQuery.data?.tasks || [], search).slice(0, 40);
  const people = filterPeopleChoices(peopleQuery.data || [], search).slice(0, 40);
  const title = kind === 'event' ? t('Choose a Calendar event') : kind === 'task' ? t('Choose a task') : t('Choose a person');
  const description = kind === 'event' ? t('Pick a Calendar event to link to this chip.')
    : kind === 'task' ? t('Pick a task to link to this chip.') : t('Pick a person from your workspace.');
  const searchLabel = kind === 'event' ? t('Search events') : kind === 'task' ? t('Search tasks') : t('Search people');
  const pending = kind === 'event' ? eventsQuery.isPending : kind === 'task' ? (listsQuery.isPending || tasksQuery.isPending) : peopleQuery.isPending;
  const failed = kind === 'event' ? eventsQuery.isError : kind === 'task' ? (listsQuery.isError || tasksQuery.isError) : peopleQuery.isError;
  const empty = kind === 'event' ? events.length === 0 : kind === 'task' ? tasks.length === 0 : people.length === 0;
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="files-dialog doc-chip-source-dialog" lang={locale}>
      <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
      <SearchField label={searchLabel} value={search} onValueChange={setSearch} clearLabel={t('Clear search')} />
      {pending && <p className="apps-muted" role="status">{t('Loading…')}</p>}
      {failed && !pending && <p className="files-dialog-error" role="alert">{kind === 'event' ? t('Calendar could not be loaded.') : kind === 'task' ? t('Tasks could not be loaded.') : t('People could not be loaded.')}</p>}
      {!pending && !failed && empty && <p className="apps-muted">{kind === 'event' ? t('No matching events') : kind === 'task' ? t('No tasks here') : t('No people found.')}</p>}
      {!pending && !failed && !empty && <ul className="doc-source-list">
        {kind === 'event' && events.map((event, index) => <li key={event.id + ':' + index}>
          <button type="button" onClick={() => onPick({ event })}>
            <CalendarDays size={16} aria-hidden="true" />
            <span><strong dir="auto">{event.title || t('Calendar event')}</strong><small>{[calendarEventWhen(event, locale), event.location].filter(Boolean).join(' \u00b7 ') || t('Calendar event')}</small></span>
          </button>
        </li>)}
        {kind === 'task' && tasks.map(task => <li key={task.id}>
          <button type="button" onClick={() => onPick({ task, listName: listNames.get(task.listItemId) || '' })}>
            <Check size={16} aria-hidden="true" />
            <span><strong dir="auto">{task.title || t('Task')}</strong><small>{[listNames.get(task.listItemId), task.dueAt ? formatWhen(task.dueAt, locale) : ''].filter(Boolean).join(' \u00b7 ') || t('Task')}</small></span>
          </button>
        </li>)}
        {kind === 'person' && people.map((person, index) => {
          const chip = chipFromPerson(person);
          return <li key={person.uid || person.email || index}>
            <button type="button" onClick={() => onPick({ person })}>
              <User size={16} aria-hidden="true" />
              <span><strong dir="auto">{chip.label}</strong><small>{chip.email || person.role || t('Person')}</small></span>
            </button>
          </li>;
        })}
      </ul>}
      <DialogFooter className="files-dialog-actions"><ProductAction variant="quiet" type="button" onClick={() => onOpenChange(false)}>{t('Close')}</ProductAction></DialogFooter>
    </DialogContent>
  </Dialog>;
}

function FromSheetsDialog({ open, onOpenChange, client, queryRoot, locale, t, onInsert }) {
  const [sheetId, setSheetId] = useState('');
  const [tabId, setTabId] = useState('');
  const [range, setRange] = useState('A1:B5');
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open) return;
    setSheetId(''); setTabId(''); setRange('A1:B5'); setError('');
  }, [open]);
  const sheetsQuery = useQuery({
    queryKey: [...queryRoot, 'apps', 'sheets', 'list'], enabled: open, retry: false,
    queryFn: ({ signal }) => client.appList('sheets', {}, signal),
  });
  const detailQuery = useQuery({
    queryKey: [...queryRoot, 'apps', 'sheets', 'chart-source', sheetId], enabled: open && Boolean(sheetId), retry: false,
    queryFn: async ({ signal }) => {
      const detail = await client.detail(sheetId, signal);
      const workbook = detail?.content && typeof detail.content === 'object' ? detail.content : {};
      let values = {};
      try {
        if (typeof client.evaluateSheets === 'function' && Array.isArray(workbook.sheets)) {
          const evaluated = await client.evaluateSheets(expandNamedRangesInSheets(workbook.sheets, workbook.namedRanges), signal);
          values = evaluated?.values || {};
        }
      } catch { values = {}; }
      return { detail, workbook, values };
    },
  });
  const workbook = detailQuery.data?.workbook || null;
  const sheets = Array.isArray(workbook?.sheets) ? workbook.sheets : [];
  useEffect(() => {
    if (!sheetId || !sheets.length) return;
    setTabId(previous => sheets.some(sheet => sheet.id === previous) ? previous
      : sheets.some(sheet => sheet.id === workbook?.activeSheetId) ? workbook.activeSheetId : sheets[0].id);
  }, [sheetId, detailQuery.data]);
  const charts = sheetCharts(workbook);
  const sheetItems = (sheetsQuery.data?.items || []).filter(item => item && item.id);
  const sheetName = detailQuery.data?.detail?.item?.name || t('Spreadsheet');
  function finish(snapshot) {
    if (!snapshot || snapshot.error) { setError(sheetSnapshotMessage(snapshot?.error, t)); return; }
    onInsert({ ...snapshot, sourceSheetId: sheetId, sourceTitle: sheetName });
    onOpenChange(false);
  }
  function chooseChart(chart) {
    if (!detailQuery.data) return;
    finish(resolveSheetChartSnapshot(detailQuery.data.workbook, {
      sourceTabId: chart.sourceTabId, sourceChartId: chart.sourceChartId, sourceTitle: sheetName,
      title: chart.title, showLegend: chart.showLegend,
    }, detailQuery.data.values));
  }
  function insertRange(event) {
    event.preventDefault();
    if (!detailQuery.data || !tabId) return;
    finish(resolveSheetChartSnapshot(detailQuery.data.workbook, {
      sourceTabId: tabId, sourceRange: range.trim().toUpperCase(), sourceTitle: sheetName,
    }, detailQuery.data.values));
  }
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="files-dialog doc-sheet-chart-dialog">
      <DialogHeader>
        <DialogTitle>{t('Chart from Sheets')}</DialogTitle>
        <DialogDescription>{t('Choose a chart or cell range from a spreadsheet. You can refresh the chart later.')}</DialogDescription>
      </DialogHeader>
      {!sheetId && <>
        {sheetsQuery.isPending && <p className="apps-muted" role="status">{t('Loading…')}</p>}
        {sheetsQuery.isError && <p className="files-dialog-error" role="alert">{t('Spreadsheets could not be loaded.')}</p>}
        {sheetsQuery.isSuccess && sheetItems.length === 0 && <p className="apps-muted">{t('No spreadsheets yet')}</p>}
        {sheetItems.length > 0 && <ul className="doc-source-list">
          {sheetItems.map(item => <li key={item.id}>
            <button type="button" onClick={() => { setSheetId(item.id); setError(''); }}>
              <Table2 size={16} aria-hidden="true" />
              <span><strong dir="auto">{item.name}</strong><small>{formatWhen(item.updatedAt, locale)}</small></span>
            </button>
          </li>)}
        </ul>}
      </>}
      {sheetId && <>
        <button type="button" className="docs-link-button doc-sheet-chart-back" onClick={() => { setSheetId(''); setError(''); }}>{t('Choose another spreadsheet')}</button>
        <h3 className="doc-sheet-chart-name">{sheetName}</h3>
        {detailQuery.isPending && <p className="apps-muted" role="status">{t('Loading…')}</p>}
        {detailQuery.isError && <p className="files-dialog-error" role="alert">{t('The spreadsheet could not be loaded.')}</p>}
        {error && <p className="files-dialog-error" role="alert">{error}</p>}
        {detailQuery.isSuccess && <>
          <section>
            <h4>{t('Charts in this spreadsheet')}</h4>
            {charts.length === 0 && <p className="apps-muted">{t('No charts defined in this spreadsheet. Choose a sheet and range instead.')}</p>}
            {charts.length > 0 && <ul className="doc-source-list">
              {charts.map(chart => <li key={chart.sourceTabId + ':' + chart.sourceChartId}>
                <button type="button" onClick={() => chooseChart(chart)}>
                  <BarChart3 size={16} aria-hidden="true" />
                  <span><strong dir="auto">{chart.title}</strong><small>{[chart.sourceSheetName, chart.range].filter(Boolean).join(' \u00b7 ')}</small></span>
                </button>
              </li>)}
            </ul>}
          </section>
          <form className="files-dialog-form doc-sheet-range-form" onSubmit={insertRange}>
            <label htmlFor="doc-sheet-range-tab">{t('Sheet')}</label>
            <select id="doc-sheet-range-tab" className="v-field" value={tabId} onChange={event => setTabId(event.target.value)}>
              {sheets.map(sheet => <option key={sheet.id} value={sheet.id}>{sheet.name || sheet.id}</option>)}
            </select>
            <label htmlFor="doc-sheet-range-input">{t('Range')}</label>
            <input id="doc-sheet-range-input" className="v-field" value={range} maxLength={40} placeholder="A1:B5" onChange={event => { setRange(event.target.value); setError(''); }} />
            <ProductAction variant="secondary" type="submit" disabled={!tabId || !range.trim()}>{t('Insert chart from range')}</ProductAction>
          </form>
        </>}
      </>}
      <DialogFooter className="files-dialog-actions"><ProductAction variant="quiet" type="button" onClick={() => onOpenChange(false)}>{t('Close')}</ProductAction></DialogFooter>
    </DialogContent>
  </Dialog>;
}

function SendToChatDialog({ open, onOpenChange, client, queryRoot, accountId, itemId, itemName, t, locale, onSent }) {
  const [target, setTarget] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const canSend = typeof client.conversations === 'function' && typeof client.sendMessage === 'function';
  useEffect(() => { if (open) { setTarget(''); setNote(''); setError(''); setBusy(false); } }, [open]);
  const conversationsQuery = useQuery({
    queryKey: [...queryRoot, 'messages', 'conversations'], enabled: open && canSend, retry: false,
    queryFn: ({ signal }) => client.conversations(signal),
  });
  const conversations = (conversationsQuery.data?.conversations || conversationsQuery.data?.items || []).filter(row => row && row.id);
  async function send() {
    if (!canSend || !target || busy) return;
    setBusy(true); setError('');
    try {
      const link = `${window.location.origin}/dashboard/documents?item=${encodeURIComponent(itemId)}`;
      const body = note.trim() ? `${note.trim()}\n${itemName}: ${link}` : `${itemName}: ${link}`;
      await client.sendMessage(target, { body, replyToId: null, attachmentItemId: itemId });
      onOpenChange(false);
      onSent?.();
    } catch (cause) { setError(cause?.message || t('Could not send to Chat.')); }
    finally { setBusy(false); }
  }
  return <Dialog open={open} onOpenChange={next => { if (!busy) onOpenChange(next); }}>
    <DialogContent className="files-dialog doc-send-chat-dialog" lang={locale}>
      <DialogHeader>
        <DialogTitle>{t('Send to Chat')}</DialogTitle>
        <DialogDescription>{t('Share this document in a Chat conversation.')}</DialogDescription>
      </DialogHeader>
      {conversationsQuery.isPending && canSend && <p className="apps-muted" role="status">{t('Loading…')}</p>}
      {conversationsQuery.isError && <p className="files-dialog-error" role="alert">{t('Conversations could not be loaded.')}</p>}
      {conversationsQuery.isSuccess && conversations.length === 0 && <p className="apps-muted">{t('No conversations yet. Start one in Chat.')}</p>}
      {conversations.length > 0 && <>
        <label className="files-dialog-field"><span>{t('Conversation')}</span>
          <select className="v-field" value={target} onChange={event => setTarget(event.target.value)} aria-label={t('Conversation')}>
            <option value="">{t('Choose a conversation')}</option>
            {conversations.map(conversation => <option key={conversation.id} value={conversation.id}>{conversationName(conversation, accountId, t('Conversation'))}</option>)}
          </select>
        </label>
        <label className="files-dialog-field"><span>{t('Message (optional)')}</span>
          <textarea className="v-field" rows={3} value={note} maxLength={2000} onChange={event => setNote(event.target.value)} placeholder={t('Add a note')} />
        </label>
      </>}
      {error && <p className="files-dialog-error" role="alert">{error}</p>}
      <DialogFooter className="files-dialog-actions">
        <ProductAction variant="quiet" type="button" disabled={busy} onClick={() => onOpenChange(false)}>{t('Cancel')}</ProductAction>
        <ProductAction variant="primary" type="button" busy={busy} disabled={!target || conversations.length === 0} onClick={() => void send()}>{t('Send')}</ProductAction>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

function TemplatePreview({ template, t }) {
  const blocks = typeof template.content === 'function' ? (template.content(t(template.label))?.blocks || []) : [];
  if (!blocks.length) return <div className="docs-template-preview docs-template-preview-blank"><Plus size={22} aria-hidden="true" /></div>;
  return <div className="docs-template-preview" aria-hidden="true">
    {blocks.slice(0, 7).map(block => <span key={block.id} data-kind={block.type} data-style={paragraphStyleOf(block)} />)}
  </div>;
}

function DocumentCardThumb({ item }) {
  const preview = Array.isArray(item?.preview) ? item.preview : null;
  if (preview && preview.length) {
    return <div className="docs-card-thumb" aria-hidden="true">
      <span className="docs-card-thumb-page docs-card-thumb-live">
        {preview.map((line, index) => line.type === 'divider' || line.type === 'table'
          ? <b key={index} className="docs-thumb-block" data-kind={line.type} />
          : line.type === 'image'
            ? <b key={index} className="docs-thumb-image" />
            : <span key={index} className="docs-thumb-line" data-type={line.type} data-style={line.style} data-align={line.align}>{line.text || '\u00a0'}</span>)}
      </span>
    </div>;
  }
  return <div className="docs-card-thumb" aria-hidden="true">
    <span className="docs-card-thumb-page">
      <i className="docs-thumb-title" />
      <i /><i /><i className="short" /><i />
      <b className="docs-thumb-block" />
      <i /><i className="medium" />
    </span>
  </div>;
}

// Per-session ordering never supplies rows or access. Only rank items returned
// by the active workspace. Keep IDs in memory and never cache document titles.
function rememberDocument(queryClient, queryRoot, id, action) {
  const key = [...queryRoot, 'documents', 'order', action];
  queryClient.setQueryDefaults(key, { gcTime: Infinity });
  queryClient.setQueryData(key, previous => [id, ...(previous || []).filter(item => item !== id)].slice(0, 120));
}

function DocumentsLibrary({ client, filesClient, queryRoot, offlineScope, locale, t, templates, navigate }) {
  const offlineIds = useMemo(() => new Set(readOfflineDocumentIndex(offlineScope)), [offlineScope]);
  const [offline, setOffline] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false);
  useEffect(() => {
    const update = () => setOffline(navigator.onLine === false);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  const copy = deviceImportCopy(locale);
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const queryClient = useQueryClient();
  const viewParam = params.get('view') || 'home';
  const folder = params.get('folder') || '';
  const order = params.get('sort');
  const sort = order === 'name' || (!folder && ['opened','edited'].includes(order)) ? order : 'updated';
  const owner = params.get('owner') || 'any';
  const [view, setView] = useState(viewParam);
  const [search, setSearch] = useState(params.get('q') || '');
  const [layout, setLayout] = useState(() => readDocumentLayout());
  const [selected, setSelected] = useState(() => new Set());
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [galleryCategory, setGalleryCategory] = useState('All');
  const [importOpen, setImportOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [renameTarget, setRenameTarget] = useState(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [folderName, setFolderName] = useState('');
  const [destination, setDestination] = useState(null);
  const [printPreview, setPrintPreview] = useState(null);
  const [creating, setCreating] = useState('');
  const [filesDown, setFilesDown] = useState(false);
  const [emptyTrashOpen, setEmptyTrashOpen] = useState(false);

  useEffect(() => {
    const nextView = params.get('view') || 'home';
    setView(nextView);
    setSearch(params.get('q') || '');
  }, [params]);
  useEffect(() => { setSelected(new Set()); }, [view, folder, sort, owner]);
  useEffect(() => { cacheDocumentLayout(layout); }, [layout]);
  const updateParams = useCallback(patch => {
    setParams(previous => {
      const next = new URLSearchParams(previous);
      for (const [key, value] of Object.entries(patch)) {
        if (value === null || value === undefined || value === '' || (key === 'view' && value === 'home') || (key === 'sort' && value === 'updated') || (key === 'owner' && value === 'any')) next.delete(key);
        else next.set(key, String(value));
      }
      return next;
    }, { replace: true });
  }, [setParams]);
  const selectView = name => { setView(name); updateParams({ view: name, folder: '' }); };
  const selectFolder = id => { setView('my'); updateParams({ view: 'my', folder: id }); };
  const usesFiles = Boolean(folder);
  const trashView = view === 'trash';
  const nativeQuery = useQuery({
    queryKey: [...queryRoot, 'apps', 'documents', trashView ? 'trash-list' : 'native-list'],
    enabled: !usesFiles, retry: false, refetchOnWindowFocus: 'always',
    queryFn: async ({ signal }) => {
      const list = await client.appList('documents', trashView ? { trash: 1 } : {}, signal);
      const source = list.items || [];
      if (trashView) return checkedDocumentTrash(list);
      const items = await Promise.all(source.slice(0, 16).map(async item => {
        try {
          const detail = await client.detail(item.id, signal);
          const doc = detail.content || {};
          const tab = (Array.isArray(doc.tabs) && (doc.tabs.find(row => row.id === doc.activeTabId) || doc.tabs[0])) || { blocks: doc.blocks || [] };
          const preview = (tab.blocks || []).filter(block => block && block.type !== 'pageBreak').map(block => ({
            type: block.type, style: paragraphStyleOf(block), align: block.align || 'left',
            text: blockPlainText(block).replace(/\s+/g, ' ').slice(0, 80),
          })).filter(line => line.text || ['image', 'table', 'divider', 'drawing', 'chart'].includes(line.type)).slice(0, 6);
          return {
            ...item, name: doc.titleOverride && doc.title ? doc.title : item.name,
            starred: doc.starredLocal ?? item.starred, preview,
            pageCount: doc.pageless ? 1 : paginateDocumentBlocks(tab.blocks || [], doc).length,
          };
        } catch { return item; }
      }));
      return { ...list, items: [...items, ...source.slice(16)] };
    },
  });
  const docsQuery = useQuery({
    queryKey: [...queryRoot, 'files', 'documents', 'online', view, folder, search.trim(), sort, owner],
    enabled: usesFiles && !filesDown, retry: false, refetchOnWindowFocus: 'always',
    queryFn: ({ signal }) => filesClient.list({
      view: folder ? 'my' : view,
      ...(folder ? { parentId: folder } : {}),
      ...(search.trim() ? { q: search.trim() } : {}),
      type: 'document',
      sort: sort === 'name' ? 'name' : 'updated',
      direction: sort === 'name' ? 'asc' : 'desc',
      ...(owner === 'me' ? { owner: 'me' } : {}),
    }, signal),
  });
  const foldersQuery = useQuery({
    queryKey: [...queryRoot, 'files', 'folders', 'online'], enabled: !filesDown, retry: false,
    queryFn: ({ signal }) => filesClient.folders(signal),
  });
  const foldersUnavailable = filesDown || isFilesServiceUnavailable(foldersQuery.error);
  const filesUsable = usesFiles && !filesDown && !isFilesServiceUnavailable(docsQuery.error);
  useEffect(() => {
    if (isFilesServiceUnavailable(docsQuery.error) || isFilesServiceUnavailable(foldersQuery.error)) setFilesDown(true);
  }, [docsQuery.error, foldersQuery.error]);
  let docs = usesFiles ? (filesUsable ? (docsQuery.data?.items || []) : []) : (nativeQuery.isSuccess ? nativeQuery.data?.items || [] : []);
  if (!usesFiles) {
    const term = search.trim().toLowerCase();
    docs = docs.filter(item => {
      if (view === 'shared' && !item.shared) return false;
      if (view === 'starred' && !item.starred) return false;
      if (view === 'my' && item.shared) return false;
      if (view !== 'trash' && item.trashedAt) return false;
      if (owner === 'me' && item.ownerUid !== client.accountId) return false;
      if (term && !item.name.toLowerCase().includes(term)) return false;
      return true;
    });
    const ranked = queryClient.getQueryData([...queryRoot, 'documents', 'order', sort]) || [];
    const rank = new Map(ranked.map((id, i) => [id, i]));
    docs = [...docs].sort((a, b) => sort === 'name'
      ? a.name.localeCompare(b.name, locale, { numeric: true })
      : (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity) || Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  }
  const student = useWorkspace().ctx?.role === 'student';
  const showStarters = !search.trim() && !folder && (view === 'home' || view === 'recent') &&
    (!student || (owner === 'any' && !docs.length && (usesFiles ? docsQuery.isSuccess : nativeQuery.isSuccess)));
  const folderUnavailable = usesFiles && Boolean(folder) && !filesUsable;
  const listLoading = usesFiles ? (docsQuery.isPending && !filesDown) : nativeQuery.isPending;
  const listFailed = usesFiles ? (docsQuery.isError && !isFilesServiceUnavailable(docsQuery.error) && !filesDown) : nativeQuery.isError;
  const breadcrumbs = usesFiles && filesUsable ? (docsQuery.data?.breadcrumbs || []) : [];
  const folderRows = useMemo(() => {
    const folders = foldersQuery.isSuccess ? foldersQuery.data || [] : [];
    const byParent = new Map();
    for (const row of folders) {
      const key = row.parentId || '';
      if (!byParent.has(key)) byParent.set(key, []);
      byParent.get(key).push(row);
    }
    const rows = [], seen = new Set();
    const walk = (parent, depth) => {
      for (const row of (byParent.get(parent) || []).sort((a, b) => a.name.localeCompare(b.name))) {
        if (seen.has(row.id)) continue;
        seen.add(row.id); rows.push({ ...row, depth }); walk(row.id, depth + 1);
      }
    };
    walk('', 0);
    for (const row of folders) if (!seen.has(row.id)) rows.push({ ...row, depth: 0 });
    return rows;
  }, [foldersQuery.data, foldersQuery.isSuccess]);
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: [...queryRoot, 'files', 'documents'] });
    void queryClient.invalidateQueries({ queryKey: [...queryRoot, 'files', 'folders', 'online'] });
    void queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps'] });
  };
  function returnSearch() { return params.toString(); }
  function openDoc(id) {
    navigate('/dashboard/documents?item=' + encodeURIComponent(id), { state: { docReturn: returnSearch() } });
  }
  async function readPickedFile(file, signal) {
    if (file.revision === undefined) return filesClient.content(file.id);
    return filesClient.content(file.id, { version: file.revision, signal });
  }
  async function importFile(file, { computer, signal }) {
    if (importing) return;
    setImporting(true); setImportError('');
    try {
      if (computer) {
        // Explicit import verifies ownership, revision and bytes before copying.
        const localFiles = createWorkspaceFilesClient({ getAccountId: () => client.accountId, workspaceId: client.workspaceId });
        const created = await createComputerCopy('documents', file, localFiles, client, signal);
        if (!signal.aborted) {
          setImportOpen(false);
          void queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps'] });
          openDoc(created.item.id);
        }
        return;
      }
      const { blob } = await readPickedFile(file, signal);
      const text = await blob.text();
      const content = parseImportedDocument(file.name, text);
      signal.throwIfAborted();
      const created = await client.appCreate('documents', (content.title || file.name.replace(/\.[^.]+$/, '') || 'Imported document').slice(0, 180), content, signal);
      setImportOpen(false);
      queryClient.setQueryData([...queryRoot, 'apps', 'item', created.item.id], created);
      invalidate();
      openDoc(created.item.id);
    } catch (cause) { if (computer) throw cause; setImportError(cause?.message || t('Import failed.')); }
    finally { setImporting(false); }
  }
  async function createFromTemplate(templateId) {
    if (creating || (folder && (!filesUsable || !docsQuery.isSuccess))) return;
    setCreating(templateId); setNotice(''); setImportError('');
    try {
      const template = templates.find(row => row.id === templateId) || templates[0];
      const name = template.id === 'blank' ? t('Untitled document') : t(template.label);
      const content = typeof template.content === 'function' ? template.content(name) : template.content;
      const created = await client.appCreate('documents', name, content ?? null, undefined, folder || null);
      queryClient.setQueryData([...queryRoot, 'apps', 'item', created.item.id], created);
      invalidate();
      setGalleryOpen(false);
      openDoc(created.item.id);
    } catch (cause) { setNotice(cause?.message || t('Could not create document.')); setGalleryOpen(false); }
    finally { setCreating(''); }
  }
  async function action(task, message) {
    if (busy) return;
    setBusy(true); setNotice('');
    try { await task(); if (message) setNotice(message); invalidate(); }
    catch (cause) { setNotice(fileActionMessage(cause, t)); }
    finally { setBusy(false); }
  }
  async function renameItem(item, name) {
    try {
      if (typeof client.renameItem !== 'function') throw Object.assign(new Error('not supported'), { status: 404 });
      const detail = await client.renameItem(item.id, name);
      if (detail) queryClient.setQueryData([...queryRoot, 'apps', 'item', item.id], { ...detail, content: normalizeDocumentContent(detail.content) });
      return;
    } catch (cause) {
      if (!supportsFileFallback(cause)) throw cause;
    }
    try { await filesClient.rename(item.id, name); return; }
    catch (cause) {
      if (!isFilesServiceUnavailable(cause)) throw cause;
      const detail = await client.detail(item.id);
      const content = normalizeDocumentContent(detail.content);
      const next = { ...content, title: name, titleOverride: true };
      const saved = await client.save(item.id, next, detail.revision);
      queryClient.setQueryData([...queryRoot, 'apps', 'item', item.id], { ...saved, content: normalizeDocumentContent(saved.content) });
      setNotice(t(cause?.code === 'online_files_required' ? 'Renamed in Documents. File uses separate storage.' : 'Renamed in Documents. Files is disconnected.'));
    }
  }
  async function emptyTrash() {
    if (busy) return;
    setBusy(true); setNotice('');
    try {
      if (typeof client.emptyTrash === 'function') await client.emptyTrash('documents');
      else await Promise.all(docs.map(item => client.deleteItemForever(item.id)));
      setSelected(new Set());
      invalidate();
      setNotice(t('Trash emptied.'));
      setEmptyTrashOpen(false);
    } catch (cause) { setNotice(fileActionMessage(cause, t)); }
    finally { setBusy(false); }
  }
  async function starItem(item, starred) {
    try { await filesClient.star(item.id, starred); return; }
    catch (cause) {
      if (!isFilesServiceUnavailable(cause)) throw cause;
      const detail = await client.detail(item.id);
      const content = normalizeDocumentContent(detail.content);
      if (item.shared || detail.item?.shared || detail.capabilities?.edit === false) throw cause;
      const next = { ...content, starredLocal: starred };
      await client.save(item.id, next, detail.revision);
      setNotice(starred ? t('Document starred') : t('Star removed'));
    }
  }
  async function downloadDoc(item, format) {
    setNotice('');
    try {
      const detail = await client.detail(item.id);
      const payload = exportPayload(detail.content, item.name, format, item.name);
      if (!payload) return;
      if (payload.printHtml) setPrintPreview({ html: payload.printHtml, title: payload.filename, lineNumbers: normalizeLineNumbers(detail.content?.lineNumbers) });
      else downloadBlob(payload.blob, payload.filename);
    } catch (cause) { setNotice(cause?.message || t('Could not export document.')); }
  }
  function toggleSelected(id) {
    setSelected(previous => { const next = new Set(previous); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  }
  function openDestination(mode, items) { setDestination({ mode, items }); }
  async function bulk(actionName) {
    const chosen = docs.filter(item => selected.has(item.id));
    if (!chosen.length || busy) return;
    if (actionName === 'move') { setDestination({ mode: 'move', items: chosen }); return; }
    setBusy(true); setNotice('');
    try {
      if (actionName === 'star') await Promise.all(chosen.map(item => starItem(item, true)));
      if (actionName === 'trash') await Promise.all(chosen.map(item => moveDocumentToTrash(client, filesClient, item.id)));
      if (actionName === 'restore') await Promise.all(chosen.map(item => client.restoreItem(item.id)));
      if (actionName === 'delete') await Promise.all(chosen.map(item => client.deleteItemForever(item.id)));
      setSelected(new Set());
      invalidate();
      setNotice(t('Selected documents updated.'));
    } catch (cause) { setNotice(fileActionMessage(cause, t)); }
    finally { setBusy(false); }
  }
  async function removeItems(ids, mode) {
    if (!ids?.length || busy) return;
    setBusy(true); setNotice('');
    try {
      await Promise.all(ids.map(id => mode === 'delete' ? client.deleteItemForever(id) : moveDocumentToTrash(client, filesClient, id)));
      setSelected(new Set());
      invalidate();
      setNotice(mode === 'delete' ? t('Documents deleted forever.') : t('Documents moved to trash.'));
    } catch (cause) { setNotice(fileActionMessage(cause, t)); }
    finally { setBusy(false); }
  }
  async function createFolder(event) {
    event.preventDefault();
    const name = folderName.trim();
    if (!name || busy) return;
    setBusy(true); setNotice('');
    try {
      await filesClient.createFolder({ name, parentId: folder || null });
      setNewFolderOpen(false); setFolderName('');
      void queryClient.invalidateQueries({ queryKey: [...queryRoot, 'files', 'folders', 'online'] });
      setNotice(t('Folder created'));
    } catch (cause) { setNotice(cause?.message || t('Could not create folder.')); }
    finally { setBusy(false); }
  }
  const categories = ['All', ...new Set(templates.map(template => template.category || 'General'))];
  const shownTemplates = galleryCategory === 'All' ? templates : templates.filter(template => (template.category || 'General') === galleryCategory);
  const activeFolder = folder ? folderRows.find(row => row.id === folder) : null;
  const viewTitle = folder
    ? (activeFolder?.name || breadcrumbs.at(-1)?.name || t('Folder'))
    : ({ home: t('Recent documents'), my: t('My documents'), recent: t('Recent documents'), starred: t('Starred'), shared: t('Shared with me'), trash: t('Trash') }[view] || t('Recent documents'));
  const emptyTitle = search.trim() ? t('No results') : view === 'trash' ? t('Trash is empty') : view === 'shared' ? t('Nothing shared with you yet') : view === 'starred' ? t('No starred documents') : t('No documents yet');
  const emptyDetail = search.trim() ? t('Try a different search.') : view === 'trash' ? t('Documents you move to trash appear here.') : view === 'shared' ? t('Documents shared with you by other people appear here.') : t('Create a blank document or start from a template.');
  const bulkChoice = docs.filter(item => selected.has(item.id));
  // Within an already signed-in workspace only explicitly saved owner copies
  // may be reopened offline. Never display a stale shared library or preview.
  if (offline) {
    const copies = [...offlineIds].map(id => ownerSnapshot(offlineScope, id)).filter(Boolean);
    return <div className="v-page v-apps-page v-docs-hub" lang={locale}>
      <header className="docs-hub-top"><div className="docs-hub-brand"><h1>{t('Documents')}</h1></div></header>
      <section className="docs-hub-main">
        <div className="docs-section-head"><h2>{t('Available offline on this device')}</h2></div>
        {!copies.length ? <StateMessage icon={CloudOff} title={t('No documents yet')} detail={t('Check your connection and try again in a moment.')} />
          : <ul className="docs-card-grid">{copies.map(({ item, name, pending }) =>
            <li key={item.id} className="docs-card">
              <button type="button" className="docs-card-open" onClick={() => openDoc(item.id)}>
                <CloudOff aria-hidden="true" size={20} />
                <span className="docs-card-name" dir="auto">{name || item.name}</span>
                <span className="docs-card-meta">{t(pending ? 'Saved on this device' : 'Available offline')}</span>
              </button>
            </li>)}</ul>}
      </section>
    </div>;
  }
  return <div className="v-page v-apps-page v-docs-hub" lang={locale}>
    <header className="docs-hub-top">
      <div className="docs-hub-brand">
        <h1>{t('Documents')}</h1>
      </div>
      <SearchField className="docs-hub-search" label={t('Search documents')} value={search} onValueChange={value => { setSearch(value); updateParams({ q: value }); }} clearLabel={t('Clear search')} />
      <div className="docs-hub-actions">
        <ProductAction variant="secondary" onClick={() => { setImportError(''); setImportOpen(true); }} disabled={importing}><FileUp size={16} aria-hidden="true" />{importing ? t('Importing…') : copy.action}</ProductAction>
        {!showStarters && (!folder || (filesUsable && docsQuery.isSuccess)) && <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <ProductAction variant="primary" busy={Boolean(creating)}><Plus size={17} aria-hidden="true" />{t('New')}<ChevronDown size={13} aria-hidden="true" /></ProductAction>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" sideOffset={6} className="files-action-menu">
            <DropdownMenuItem onSelect={() => void createFromTemplate('blank')}><FilePlus size={16} aria-hidden="true" />{t('Blank document')}</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => { setGalleryCategory('All'); setGalleryOpen(true); }}><LayoutGrid size={16} aria-hidden="true" />{t('From template gallery')}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>}
      </div>
    </header>
    {showStarters && <section className="docs-template-strip" aria-label={t('Start a new document')}>
      <div className="docs-section-head">
        <h2>{t('Start a new document')}</h2>
        <button type="button" className="docs-link-button" onClick={() => { setGalleryCategory('All'); setGalleryOpen(true); }}>{t('Template gallery')}<ChevronRight size={14} aria-hidden="true" /></button>
      </div>
      <div className="docs-template-row">
        <button type="button" className="docs-template-tile docs-template-blank" disabled={Boolean(creating)} onClick={() => void createFromTemplate('blank')}>
          <span className="docs-template-preview docs-template-preview-blank"><Plus size={24} aria-hidden="true" /></span>
          <span>{t('Blank document')}</span>
        </button>
        {templates.filter(template => template.id !== 'blank').slice(0, 5).map(template => <button key={template.id} type="button" className="docs-template-tile" disabled={Boolean(creating)} onClick={() => void createFromTemplate(template.id)}>
          <TemplatePreview template={template} t={t} />
          <span>{t(template.label)}</span>
        </button>)}
      </div>
    </section>}
    {importError && <div className="files-notice v-doc-import-notice" role="alert"><span>{importError}</span><button type="button" className="files-icon-button" aria-label={t('Close')} onClick={() => setImportError('')}><X size={15} aria-hidden="true" /></button></div>}
    {notice && <div className="apps-notice" role="status"><span>{notice}</span><button type="button" onClick={() => setNotice('')} aria-label={t('Close')}><X size={15} aria-hidden="true" /></button></div>}
    <div className="docs-hub-layout">
      <section className="docs-hub-main" aria-label={viewTitle}>
        <div className="docs-hub-toolbar">
          <div className="docs-hub-heading">
            {folder && <button type="button" className="docs-back-folder" onClick={() => selectView('my')} aria-label={t('Back to My documents')}><ChevronRight size={16} aria-hidden="true" /></button>}
            <div><h2><DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" className="docs-view-picker" title={t('Document views')}>
                  <span dir="auto">{search.trim() && !folder && ['home','recent'].includes(view) ? t('Search results') : viewTitle}</span><ChevronDown size={16} aria-hidden="true" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="files-action-menu" aria-label={t('Document views')}>
                {[['home', 'Recent documents', Clock], ['my', 'My documents', FileText], ['starred', 'Starred', Star],
                  ['shared', 'Shared with me', Share2], ['trash', 'Trash', Trash2]].map(([key, label, Icon]) =>
                  <DropdownMenuItem key={key} onSelect={() => selectView(key)}>
                    <Icon size={16} aria-hidden="true" />{t(label)}
                    {!folder && (view === 'recent' ? 'home' : view) === key && <Check size={16} aria-label={t('Selected')} />}
                  </DropdownMenuItem>)}
              </DropdownMenuContent>
            </DropdownMenu></h2>{folder && breadcrumbs.length > 1 && <nav className="docs-breadcrumbs" aria-label={t('Folder path')}>{breadcrumbs.map((crumb, index) => <button key={crumb.id} type="button" onClick={() => selectFolder(crumb.id)} disabled={index === breadcrumbs.length - 1}>{crumb.name}</button>)}</nav>}</div>
          </div>
          <div className="docs-view-controls">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="docs-folder-picker" type="button" title={t('Folders')} aria-label={t('Folders')}><FolderOpen size={18} aria-hidden="true" /></button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="files-action-menu" aria-label={t('Folders')}>
                {!foldersUnavailable && <DropdownMenuItem onSelect={() => { setFolderName(''); setNewFolderOpen(true); }}>
                  <FolderPlus size={16} aria-hidden="true" />{t('New folder')}
                </DropdownMenuItem>}
                {folderRows.map(row => <DropdownMenuItem key={row.id} onSelect={() => selectFolder(row.id)}
                  style={{ paddingInlineStart: 12 + Math.min(6, row.depth) * 14 }}>
                  <Folder size={16} aria-hidden="true" /><span dir="auto">{row.name}</span>
                </DropdownMenuItem>)}
                {(foldersUnavailable || foldersQuery.isPending || !folderRows.length) && <DropdownMenuItem disabled>
                  {foldersUnavailable ? t('Folders are unavailable in this workspace.') : foldersQuery.isPending ? t('Loading…') : t('No folders yet')}
                </DropdownMenuItem>}
              </DropdownMenuContent>
            </DropdownMenu>
            {trashView && docs.length > 0 && <ProductAction variant="secondary" className="docs-empty-trash" disabled={busy} onClick={() => setEmptyTrashOpen(true)}><Trash2 size={15} aria-hidden="true" />{t('Empty trash')}</ProductAction>}
            {docs.length > 0 && <label className="docs-control"><span className="sr-only">{t('Sort by')}</span><select className="v-field" aria-label={t('Sort by')} value={sort} onChange={event => updateParams({ sort: event.target.value })}><option value="updated">{t('Last modified')}</option>
              {!folder && <><option value="opened">{t('Last opened here')}</option><option value="edited">{t('Last edited here')}</option></>}
              <option value="name">{t('Name')}</option></select></label>}
            {(docs.length > 0 || owner !== 'any') && <label className="docs-control"><span className="sr-only">{t('Owner')}</span><select className="v-field" aria-label={t('Owner')} value={owner} onChange={event => updateParams({ owner: event.target.value })}><option value="any">{t('Owned by anyone')}</option><option value="me">{t('Owned by me')}</option></select></label>}
            {docs.length > 0 && <LibraryLayout className="docs-layout-toggle" layout={layout} setLayout={setLayout}
              label={t('Layout')} gridLabel={t('Grid view')} listLabel={t('List view')} />}
          </div>
        </div>
        {bulkChoice.length > 0 && <div className="docs-bulk-bar" role="region" aria-label={t('Selected documents')}>
          <strong>{t('{count} selected', { count: bulkChoice.length })}</strong>
          {view !== 'trash' && <button type="button" disabled={busy} onClick={() => void bulk('move')}><FolderInput size={15} aria-hidden="true" />{t('Move')}</button>}
          {view !== 'trash' && <button type="button" disabled={busy} onClick={() => void bulk('star')}><Star size={15} aria-hidden="true" />{t('Star')}</button>}
          {view === 'trash' ? <>
            <button type="button" disabled={busy} onClick={() => void bulk('restore')}><RotateCcw size={15} aria-hidden="true" />{t('Restore')}</button>
            <button type="button" disabled={busy} onClick={() => setDeleteTarget({ ids: bulkChoice.map(item => item.id), name: t('{count} documents', { count: bulkChoice.length }) })}><Trash2 size={15} aria-hidden="true" />{t('Delete forever')}</button>
          </> : <button type="button" disabled={busy} onClick={() => setDeleteTarget({ ids: bulkChoice.map(item => item.id), name: t('{count} documents', { count: bulkChoice.length }) })}><Trash2 size={15} aria-hidden="true" />{t('Move to trash')}</button>}
          <button type="button" className="docs-bulk-clear" onClick={() => setSelected(new Set())}>{t('Clear selection')}</button>
        </div>}
        {listLoading && <WorkspaceSkeleton label={t('Loading…')} rows={5} />}
        {listFailed && <StateMessage tone="error" title={t('Could not load documents.')}><ProductAction onClick={() => { void docsQuery.refetch(); void nativeQuery.refetch(); }}>{t('Try again')}</ProductAction></StateMessage>}
        {folderUnavailable && !listLoading && <StateMessage icon={Folder} title={t('Folder unavailable')} detail={fileActionMessage(docsQuery.error || foldersQuery.error, t)} />}
        {!listLoading && !listFailed && !folderUnavailable && docs.length === 0 && <StateMessage icon={FileText} illustration={search.trim() ? undefined : 'documents'} title={emptyTitle} detail={showStarters && owner === 'any' ? undefined : emptyDetail}>
          {!showStarters && !search.trim() && view !== 'trash' && <ProductAction variant="primary" onClick={() => void createFromTemplate('blank')}><Plus size={16} aria-hidden="true" />{t('Blank document')}</ProductAction>}
          {!showStarters && !search.trim() && view !== 'trash' && <ProductAction variant="secondary" onClick={() => { setGalleryCategory('All'); setGalleryOpen(true); }}><LayoutGrid size={16} aria-hidden="true" />{t('Template gallery')}</ProductAction>}
        </StateMessage>}
        {!listLoading && !listFailed && docs.length > 0 && layout === 'grid' && <ul className="docs-card-grid" aria-label={viewTitle}>
          {docs.map(item => {
            const checked = selected.has(item.id);
            return <li key={item.id} className="docs-card" data-selected={checked || undefined}>
              <label className="docs-card-check"><input type="checkbox" checked={checked} onChange={() => toggleSelected(item.id)} aria-label={t('Select {name}', { name: item.name })} /></label>
              <button type="button" className="docs-card-open" onClick={() => openDoc(item.id)}>
                <DocumentCardThumb item={item} />
                <span className="docs-card-name" dir="auto" title={item.name}>{item.starred && <Star size={13} fill="currentColor" aria-label={t('Starred')} />}{item.name}</span>
                <span className="docs-card-meta">{view === 'trash' && item.trashedAt ? t('Trashed {when}', { when: formatWhen(item.trashedAt, locale) }) : <RowTime value={item.updatedAt} locale={locale} describe={when => t('Edited {when}', { when })} />}{item.shared ? ' · ' + t('Shared') : ''}{Number.isFinite(item.pageCount) && item.pageCount > 1 ? ' · ' + t('{count} pages', { count: item.pageCount }) : ''}{offlineIds.has(item.id) ? ' · ' + t('Available offline') : ''}</span>
              </button>
              <div className="docs-card-menu">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild><button type="button" className="docs-card-more" aria-label={t('Actions for {name}', { name: item.name })}><MoreHorizontal size={17} aria-hidden="true" /></button></DropdownMenuTrigger>
                  <DropdownMenuContent align="end" sideOffset={4} className="files-action-menu">
                    {view !== 'trash' && <DropdownMenuItem onSelect={() => openDoc(item.id)}><FileText size={15} aria-hidden="true" />{t('Open')}</DropdownMenuItem>}
                    {view !== 'trash' && <DropdownMenuItem onSelect={() => { setRenameTarget(item); setRenameDraft(item.name); }}><Pencil size={15} aria-hidden="true" />{t('Rename')}</DropdownMenuItem>}
                    {view !== 'trash' && <DropdownMenuItem onSelect={() => void action(() => starItem(item, !item.starred))}><Star size={15} aria-hidden="true" />{t(item.starred ? 'Remove star' : 'Star')}</DropdownMenuItem>}
                    {view !== 'trash' && <DropdownMenuItem onSelect={() => void action(async () => { const detail = await client.detail(item.id); const name = copyName(item.name); await client.appCreate('documents', name, cloneForCopy(detail.content, name), undefined, item.parentId || null); }, t('Copied to documents'))}><Copy size={15} aria-hidden="true" />{t('Make a copy')}</DropdownMenuItem>}
                    {view !== 'trash' && <DropdownMenuItem onSelect={() => openDestination('move', [item])}><FolderInput size={15} aria-hidden="true" />{t('Move')}</DropdownMenuItem>}
                    {view !== 'trash' && <DropdownMenuItem onSelect={() => openDestination('shortcut', [item])}><CornerUpRight size={15} aria-hidden="true" />{t('Add shortcut')}</DropdownMenuItem>}
                    {view !== 'trash' && <DropdownMenuSub>
                      <DropdownMenuSubTrigger><Download size={15} aria-hidden="true" />{t('Download')}</DropdownMenuSubTrigger>
                      <DropdownMenuSubContent className="files-action-menu">
                        {DOCUMENT_EXPORTS.map(([format, label, icon]) => <DropdownMenuItem key={format} onSelect={() => void downloadDoc(item, format)}><DocumentCommandIcon name={icon} />{t(label)}</DropdownMenuItem>)}
                      </DropdownMenuSubContent>
                    </DropdownMenuSub>}
                    {view === 'trash' ? <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onSelect={() => void action(() => client.restoreItem(item.id), t('Document restored'))}><RotateCcw size={15} aria-hidden="true" />{t('Restore')}</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => setDeleteTarget({ ids: [item.id], name: item.name })}><Trash2 size={15} aria-hidden="true" />{t('Delete forever')}</DropdownMenuItem>
                    </> : <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onSelect={() => setDeleteTarget({ ids: [item.id], name: item.name })}><Trash2 size={15} aria-hidden="true" />{t('Move to trash')}</DropdownMenuItem>
                    </>}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </li>;
          })}
        </ul>}
        {!listLoading && !listFailed && docs.length > 0 && layout === 'list' && <ul className="docs-list" aria-label={viewTitle}>
          {docs.map(item => {
            const checked = selected.has(item.id);
            return <li key={item.id} className="docs-list-row" data-selected={checked || undefined}>
              <input type="checkbox" checked={checked} onChange={() => toggleSelected(item.id)} aria-label={t('Select {name}', { name: item.name })} />
              <span className="docs-list-icon" aria-hidden="true"><FileText size={18} /></span>
              <button type="button" className="docs-list-open" onClick={() => openDoc(item.id)}><strong dir="auto" title={item.name}>{item.starred && <Star size={13} fill="currentColor" aria-label={t('Starred')} />}{item.name}</strong><span>{view === 'trash' && item.trashedAt ? t('Trashed {when}', { when: formatWhen(item.trashedAt, locale) }) : <RowTime value={item.updatedAt} locale={locale} describe={when => t('Edited {when}', { when })} />}{item.shared ? ' · ' + t('Shared') : ''}</span></button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild><button type="button" className="docs-card-more" aria-label={t('Actions for {name}', { name: item.name })}><MoreHorizontal size={17} aria-hidden="true" /></button></DropdownMenuTrigger>
                <DropdownMenuContent align="end" sideOffset={4} className="files-action-menu">
                  {view === 'trash' ? <>
                    <DropdownMenuItem onSelect={() => void action(() => client.restoreItem(item.id), t('Document restored'))}><RotateCcw size={15} aria-hidden="true" />{t('Restore')}</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setDeleteTarget({ ids: [item.id], name: item.name })}><Trash2 size={15} aria-hidden="true" />{t('Delete forever')}</DropdownMenuItem>
                  </> : <>
                    <DropdownMenuItem onSelect={() => openDoc(item.id)}><FileText size={15} aria-hidden="true" />{t('Open')}</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => { setRenameTarget(item); setRenameDraft(item.name); }}><Pencil size={15} aria-hidden="true" />{t('Rename')}</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => void action(() => starItem(item, !item.starred))}><Star size={15} aria-hidden="true" />{t(item.starred ? 'Remove star' : 'Star')}</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => openDestination('move', [item])}><FolderInput size={15} aria-hidden="true" />{t('Move')}</DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={() => setDeleteTarget({ ids: [item.id], name: item.name })}><Trash2 size={15} aria-hidden="true" />{t('Move to trash')}</DropdownMenuItem>
                  </>}
                </DropdownMenuContent>
              </DropdownMenu>
            </li>;
          })}
        </ul>}
      </section>
    </div>

    <Dialog open={galleryOpen} onOpenChange={setGalleryOpen}>
      <DialogContent className="files-dialog doc-template-gallery">
        <DialogHeader><DialogTitle>{t('Template gallery')}</DialogTitle><DialogDescription>{t('Choose a starting point for your document.')}</DialogDescription></DialogHeader>
        <div className="doc-gallery-categories" role="tablist" aria-label={t('Template categories')}>
          {categories.map(category => <button key={category} type="button" role="tab" aria-selected={galleryCategory === category} onClick={() => setGalleryCategory(category)}>{t(category)}</button>)}
        </div>
        <div className="doc-gallery-grid">
          {shownTemplates.map(template => <button key={template.id} type="button" className="doc-gallery-card" disabled={Boolean(creating)} onClick={() => void createFromTemplate(template.id)}>
            <TemplatePreview template={template} t={t} />
            <span><strong>{t(template.label)}</strong><small>{t(template.description)}</small></span>
          </button>)}
        </div>
        <DialogFooter className="files-dialog-actions"><ProductAction variant="quiet" type="button" onClick={() => setGalleryOpen(false)}>{t('Close')}</ProductAction></DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog open={Boolean(renameTarget)} onOpenChange={open => { if (!open) setRenameTarget(null); }}>
      <DialogContent className="files-dialog">
        <DialogHeader><DialogTitle>{t('Rename document')}</DialogTitle><DialogDescription>{renameTarget?.name}</DialogDescription></DialogHeader>
        <form className="files-dialog-form" onSubmit={event => { event.preventDefault(); const target = renameTarget; const name = renameDraft.trim(); if (!target || !name) return; setRenameTarget(null); void action(() => renameItem(target, name), t('Document renamed')); }}>
          <label htmlFor="docs-rename">{t('Name')}</label>
          <input id="docs-rename" className="v-field" autoFocus maxLength={180} required value={renameDraft} onChange={event => setRenameDraft(event.target.value)} />
          <DialogFooter className="files-dialog-actions"><ProductAction variant="quiet" type="button" onClick={() => setRenameTarget(null)}>{t('Cancel')}</ProductAction><ProductAction variant="primary" type="submit" disabled={!renameDraft.trim()}>{t('Save')}</ProductAction></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>

    <Dialog open={Boolean(deleteTarget)} onOpenChange={open => { if (!open) setDeleteTarget(null); }}>
      <DialogContent className="files-dialog">
        <DialogHeader><DialogTitle>{view === 'trash' ? t('Delete forever?') : t('Move to trash?')}</DialogTitle><DialogDescription>{deleteTarget?.name}</DialogDescription></DialogHeader>
        <p className="apps-muted">{view === 'trash' ? t('This permanently deletes the selected documents and their version history. This cannot be undone.') : t('You can restore documents from Trash later.')}</p>
        <DialogFooter className="files-dialog-actions">
          <ProductAction variant="quiet" type="button" onClick={() => setDeleteTarget(null)}>{t('Cancel')}</ProductAction>
          <ProductAction variant={view === 'trash' ? 'primary' : 'secondary'} onClick={() => { const target = deleteTarget; setDeleteTarget(null); void removeItems(target?.ids || [], view === 'trash' ? 'delete' : 'trash'); }}>{view === 'trash' ? t('Delete forever') : t('Move to trash')}</ProductAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog open={emptyTrashOpen} onOpenChange={setEmptyTrashOpen}>
      <DialogContent className="files-dialog">
        <DialogHeader><DialogTitle>{t('Empty trash?')}</DialogTitle><DialogDescription>{t('All documents in Trash will be permanently deleted. This cannot be undone.')}</DialogDescription></DialogHeader>
        <DialogFooter className="files-dialog-actions">
          <ProductAction variant="quiet" type="button" onClick={() => setEmptyTrashOpen(false)}>{t('Cancel')}</ProductAction>
          <ProductAction variant="secondary" busy={busy} type="button" onClick={() => void emptyTrash()}>{t('Empty trash')}</ProductAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog open={newFolderOpen} onOpenChange={open => { if (!open) setNewFolderOpen(false); }}>
      <DialogContent className="files-dialog">
        <DialogHeader><DialogTitle>{t('New folder')}</DialogTitle><DialogDescription>{folder ? t('Create inside the current folder.') : t('Create a folder in My documents.')}</DialogDescription></DialogHeader>
        <form className="files-dialog-form" onSubmit={createFolder}>
          <label htmlFor="docs-folder-name">{t('Folder name')}</label>
          <input id="docs-folder-name" className="v-field" autoFocus maxLength={180} required value={folderName} onChange={event => setFolderName(event.target.value)} />
          <DialogFooter className="files-dialog-actions"><ProductAction variant="quiet" type="button" onClick={() => setNewFolderOpen(false)}>{t('Cancel')}</ProductAction><ProductAction variant="primary" type="submit" busy={busy} disabled={!folderName.trim()}>{t('Create folder')}</ProductAction></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>

    {destination && <DestinationDialog open onOpenChange={open => { if (!open) setDestination(null); }} mode={destination.mode} items={destination.items} client={client} filesClient={filesClient} queryRoot={queryRoot} t={t}
      onDone={() => { setSelected(new Set()); void queryClient.invalidateQueries({ queryKey: [...queryRoot, 'files'] }); }} />}
    <PrintPreviewDialog open={Boolean(printPreview)} onOpenChange={open => { if (!open) setPrintPreview(null); }} html={printPreview?.html || ''} title={printPreview?.title || ''} lineNumbers={printPreview?.lineNumbers || null} t={t} />
    <FilesPickerDialog importText open={importOpen} locale={locale} onOpenChange={open => { if (!importing) setImportOpen(open); }} onPick={importFile} t={t}
      workspaceId={client.workspaceId} accountId={client.accountId} title={copy.documents} busy={importing}
      deviceImport={importOpen && <DeviceImport app="documents" locale={locale} client={client} queryRoot={queryRoot} onBusyChange={setImporting} />}
      filter={file => ['text/plain', 'text/markdown', 'text/csv', 'application/json'].includes(file.mimeType)} />
  </div>;
}

export default function WorkspaceDocuments() {
  const { ctx } = useWorkspace();
  const { account } = useAuth();
  const offlineScope = useWorkspaceDraftScope(account, ctx);
  const navigate = useNavigate();
  const locale = ctx?.locale || 'en';
  const t = useMemo(() => workspaceAppsCopy(locale), [locale]);
  const [params] = useSearchParams();
  const itemId = params.get('item');
  const client = useMemo(() => {
    const base = createWorkspaceAppsClient({ getAccountId: () => account?.id, workspaceId: ctx?.workspaceId });
    return Object.assign(documentWriter(base), { accountId: account?.id, workspaceId: ctx?.workspaceId });
  }, [account?.id, ctx?.workspaceId]);
  const filesClient = useMemo(() => createWorkspaceFilesClient({ getAccountId: () => account?.id, workspaceId: ctx?.workspaceId, onlineOnly: true }), [account?.id, ctx?.workspaceId]);
  const queryRoot = useMemo(() => ['account', account?.id, 'workspace-apps', ctx?.workspaceId], [account?.id, ctx?.workspaceId]);
  const templates = useMemo(() => buildTemplates(t, locale), [locale, t]);
  if (!itemId) return <DocumentsLibrary key={JSON.stringify(queryRoot)} offlineScope={offlineScope} client={client} filesClient={filesClient} queryRoot={queryRoot} locale={locale} t={t} templates={templates} navigate={navigate} />;
  return <DocumentSession key={JSON.stringify([offlineScope, itemId])} offlineScope={offlineScope} itemId={itemId} ctx={ctx} account={account} locale={locale} t={t} client={client} queryRoot={queryRoot} filesClient={filesClient} templates={templates} />;
}

// Tear down the editor, its keyboard shortcuts and live connection together.
// A retry must start with a fresh permission check, never a cached paragraph.
function DocumentSession(props) {
  const { itemId, offlineScope, queryRoot, locale, t } = props;
  const [denied, setDenied] = useState(false);
  const cache = useQueryClient();
  const navigate = useNavigate();
  useEffect(() => {
    if (!denied) return;
    for (const kind of ['item', 'comments', 'versions', 'history']) {
      cache.removeQueries({ queryKey: [...queryRoot, 'apps', kind, itemId] });
    }
    cache.removeQueries({ queryKey: ['apps-revisions', itemId], exact: true });
    cache.removeQueries({ queryKey: [...queryRoot, 'apps', 'documents'], type: 'inactive' });
    suspendOfflineCopy(offlineScope, itemId);
  }, [cache, denied, itemId, offlineScope, queryRoot]);
  if (!denied) return <DocumentEditor {...props} onDenied={() => setDenied(true)} />;
  return <div className="v-page v-apps-page v-doc-page" lang={locale}>
    <StateMessage tone="error" headingLevel={1} title={t('Document unavailable')}
      detail={t('This item is no longer available or you do not have access.')}>
      <ProductAction onClick={() => navigate('/dashboard/documents')}>{t('Back to list')}</ProductAction>
      <ProductAction onClick={() => setDenied(false)}>{t('Try again')}</ProductAction>
    </StateMessage>
  </div>;
}

function CompareDocumentsDialog({ open, onOpenChange, currentContent, currentTitle, client, queryRoot, t, locale }) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(null);
  const [other, setOther] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const docsQuery = useQuery({
    queryKey: [...queryRoot, 'apps', 'documents', 'compare'], enabled: open, retry: false,
    queryFn: ({ signal }) => client.appList('documents', {}, signal),
  });
  useEffect(() => { if (open) { setQuery(''); setSelected(null); setOther(null); setBusy(false); setError(''); } }, [open]);
  const docs = (docsQuery.data?.items || []).filter(doc => !query.trim() || doc.name.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 20);
  const diff = useMemo(() => other ? diffDocumentContent(other.content, currentContent) : null, [other, currentContent]);
  async function pick(doc) {
    setSelected(doc); setBusy(true); setError('');
    try { const detail = await client.detail(doc.id); setOther({ title: doc.name, content: detail.content }); }
    catch (cause) { setError(cause?.message || t('Could not load document.')); }
    finally { setBusy(false); }
  }
  return <Dialog open={open} onOpenChange={next => { if (!busy) onOpenChange(next); }}>
    <DialogContent className="files-dialog doc-compare-dialog">
      <DialogHeader><DialogTitle>{t('Compare documents')}</DialogTitle><DialogDescription>{currentTitle}</DialogDescription></DialogHeader>
      {!other ? <>
        <SearchField label={t('Search documents')} value={query} onValueChange={setQuery} clearLabel={t('Clear search')} />
        {docsQuery.isPending && <p className="apps-muted" role="status">{t('Loading…')}</p>}
        {error && <p className="files-dialog-error" role="alert">{error}</p>}
        {!docsQuery.isPending && !docs.length && <p className="apps-muted">{t('No matching documents.')}</p>}
        <ul className="doc-compare-list">{docs.map(doc => <li key={doc.id}><button type="button" disabled={busy} onClick={() => void pick(doc)}>
          <FileText size={16} aria-hidden="true" /><span dir="auto">{doc.name}</span><small>{formatWhen(doc.updatedAt, locale)}</small>
        </button></li>)}</ul>
      </> : <div className="doc-compare-result">
        <div className="doc-compare-summary" role="status">
          <span><strong>{t('Compared with')}</strong> {other.title}</span>
          <span>{diff.added ? `+${diff.added} ` : ''}{diff.removed ? `−${diff.removed} ` : ''}{diff.changed ? `~${diff.changed} ` : ''}{t('changed blocks')}</span>
          <span>{diff.wordsDelta === 0 ? t('Word count unchanged') : t('{count} words', { count: Math.abs(diff.wordsDelta) })}</span>
        </div>
        <div className="doc-compare-columns">
          <section><h3>{other.title}</h3><pre>{documentToPlainText(other.content) || t('Empty document')}</pre></section>
          <section><h3>{currentTitle}</h3><pre>{documentToPlainText(currentContent) || t('Empty document')}</pre></section>
        </div>
        <div className="doc-compare-foot"><ProductAction variant="quiet" type="button" disabled={busy} onClick={() => { setOther(null); setSelected(null); }}>{t('Choose another document')}</ProductAction><ProductAction variant="primary" type="button" onClick={() => onOpenChange(false)}>{t('Close')}</ProductAction></div>
      </div>}
      {!other && <DialogFooter className="files-dialog-actions"><ProductAction variant="quiet" type="button" onClick={() => onOpenChange(false)}>{t('Close')}</ProductAction></DialogFooter>}
    </DialogContent>
  </Dialog>;
}

const SPECIAL_CHARACTERS = ['©', '®', '™', '§', '¶', '†', '‡', '•', '…', '—', '–', '‘', '’', '“', '”', '«', '»', '°', '±', '×', '÷', '≠', '≤', '≥', '≈', '∞', '√', '∑', '∏', '∫', '∂', '∆', 'π', 'Ω', 'µ', 'α', 'β', 'γ', 'δ', 'θ', 'λ', 'μ', 'σ', 'φ', 'ω', '←', '→', '↑', '↓', '↔', '⇒', '⇔', '€', '£', '¥', '¢', '₹', '½', '¼', '¾', '¹', '²', '³', '✓', '✗', '★', '☆', '♥', '♦', '♣', '♠'];
const EMOJI_LIST = ['😀', '😁', '😂', '😊', '😍', '😎', '🤔', '👍', '👏', '🙏', '🎉', '🔥', '✨', '⭐', '✅', '❌', '⚠️', '📌', '📎', '📝', '💡', '📚', '🎓', '🧪', '🔬', '📐', '🗓️', '⏰', '📍', '❤️', '🚀', '🌍', '☀️', '🌙', '☕', '🍎', '🏆', '🎯', '💬', '📣'];

// Offline snapshots distinguish an acknowledged version from a local edit.
// Never rebase a pending edit onto a newer revision, even on a cold reopen.
function pendingDocumentEdit(cached, itemId, remote) {
  if (cached?.pending !== true || cached.item?.id !== itemId || !cached.content ||
      cached.capabilities?.edit !== true || !Number.isSafeInteger(cached.revision) || cached.revision < 1) return null;
  if (remote && (remote.item?.id !== itemId || remote.item.trashedAt || remote.capabilities?.edit !== true)) return null;
  if (sameSavedDocument(remote, itemId, cached.revision, cached.content)) return null;
  return {
    content: cached.content, revision: cached.revision,
    conflict: cached.conflict === true || Boolean(remote && remote.revision !== cached.revision),
  };
}

// The same device draft may already have been saved by a second tab.
// Compare every field; JSONB can return object keys in a different order.
function sameSavedDocument(remote, id, base, value) {
  if (!remote?.content || !value || remote.item?.id !== id || remote.item.trashedAt ||
      !Number.isSafeInteger(remote.revision) || remote.revision <= base) return false;
  const canonical = input => JSON.stringify(normalizeDocumentContent(input), (_, part) =>
    part && typeof part === 'object' && !Array.isArray(part)
      ? Object.fromEntries(Object.keys(part).sort().map(key => [key, part[key]]))
      : part);
  return canonical(value) === canonical(remote.content);
}

function ownsDocument(scope, id, item) {
  return Boolean(scope?.accountId && scope.workspaceId && item?.id === id &&
    item.kind === 'document' && item.app === 'documents' && item.trashedAt === null &&
    item.shared === false && item.capability === 'owner' &&
    item.ownerUid === scope.accountId && item.workspaceId === scope.workspaceId);
}

function ownerSnapshot(scope, id, verified) {
  const cached = readOfflineDocument(scope, id);
  if (!ownsDocument(scope, id, cached?.item) || !cached.content || cached.capabilities?.edit !== true ||
      !Number.isSafeInteger(cached.revision) || cached.revision < 1) return null;
  if (cached.requiresVerification && !(ownsDocument(scope, id, verified?.item) && verified.capabilities?.edit === true)) return null;
  return cached;
}

function suspendOfflineCopy(scope, id) {
  const cached = readOfflineDocument(scope, id);
  if (!cached) return;
  // Never reopen an explicitly denied item offline. Preserve an unsynced
  // owner draft for recovery after current ownership is verified again.
  if (cached.pending && ownsDocument(scope, id, cached.item)) {
    if (!cached.requiresVerification) cacheOfflineDocument(scope, id, { ...cached, requiresVerification: true });
  } else setOfflineDocumentEnabled(scope, id, false);
}

function accessLost(cause) {
  if (cause?.code === 'revision_conflict') return false;
  return nativeLoadIssue(cause) === 'access' || cause?.status === 401 ||
    ['computer_files_409', 'workspace_unavailable'].includes(cause?.code);
}

function DocumentEditor({ onDenied, itemId, ctx, account, offlineScope, locale, t, client, queryRoot, filesClient, templates }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { query, queryClient } = useNativeItem(client, queryRoot, itemId, { verifyOnOpen: true });
  const verified = query.isFetchedAfterMount && query.isSuccess ? query.data : null;
  const [content, setContent] = useState(null);
  const contentRef = useRef(null);
  const revisionRef = useRef(1);
  const lastSavedRef = useRef('');
  const savingRef = useRef(false);
  const writesRef = useRef(Promise.resolve());
  const blockedRef = useRef(false);
  const recoveryRef = useRef(false);
  useEffect(() => () => { recoveryRef.current = false; }, []);
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [recoveryError, setRecoveryError] = useState('');
  const [confirmReload, setConfirmReload] = useState(false);
  const loadedRef = useRef(false);
  const [lastSavedJson, setLastSavedJson] = useState('');
  const [revision, setRevision] = useState(1);
  const [saveState, setSaveState] = useState('saved');
  const [saveMessage, setSaveMessage] = useState('');
  const [lastSavedAt, setLastSavedAt] = useState(null);
  const [activeBlockId, setActiveBlockId] = useState(null);
  const [tableCell, setTableCell] = useState(null);
  const [tableRange, setTableRange] = useState(null);
  const [tableOptionsOpen, setTableOptionsOpen] = useState(false);
  const [tableDraft, setTableDraft] = useState({ ...TABLE_STYLE_DEFAULTS, borders: {} });
  const [tableResize, setTableResize] = useState(null);
  const tableResizeRef = useRef(null);
  const [panel, setPanel] = useState(null);
  const [commentsFilter, setCommentsFilter] = useState('all');
  const [shareOpen, setShareOpen] = useState(false);
  const [imagePickerBlock, setImagePickerBlock] = useState(null);
  const [chipPickerTarget, setChipPickerTarget] = useState(null);
  const imageUploadTarget = useRef(null);
  const [findOpen, setFindOpen] = useState(false);
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [findOptions, setFindOptions] = useState({ matchCase: false, ignoreDiacritics: false, regex: false });
  const [findScope, setFindScope] = useState('all');
  const [activeMatch, setActiveMatch] = useState(0);
  const findInput = useRef(null);
  const [undoStack, setUndoStack] = useState([]);
  const [redoStack, setRedoStack] = useState([]);
  const editSessionRef = useRef(null);
  const [resetToken, setResetToken] = useState(0);
  const [compact, setCompact] = useState(() => typeof window !== 'undefined' && window.innerWidth <= 1180);
  useEffect(() => {
    const query = window.matchMedia('(max-width: 1180px)');
    const changed = () => setCompact(query.matches);
    query.addEventListener('change', changed);
    return () => query.removeEventListener('change', changed);
  }, []);
  const wideRail = useState(true);
  const compactRail = useState(false);
  const panelRail = useState(false);
  const [railOpen, setRailOpen] = panel ? panelRail : compact ? compactRail : wideRail;
  const [mode, setModeState] = useState('editing');
  const [pageSetupOpen, setPageSetupOpen] = useState(false);
  const [pageDraft, setPageDraft] = useState({ pageless: false, orientation: 'portrait', paperSize: 'A4', margins: 'normal', customMargins: { ...MARGIN_PX.normal }, pageColor: '#ffffff', lineNumbers: { enabled: false, every: 1, restart: 'continuous' } });
  const [insertDialog, setInsertDialog] = useState({ open: false, anchorId: null, at: null });
  const [savedDialog, setSavedDialog] = useState({ open: false, blockId: null, name: '' });
  const [tabEmojiTarget, setTabEmojiTarget] = useState(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [menuSearchOpen, setMenuSearchOpen] = useState(false);
  const [presentOpen, setPresentOpen] = useState(false);
  const [presentIndex, setPresentIndex] = useState(0);
  const [titleDraft, setTitleDraft] = useState('');
  const [starred, setStarred] = useState(false);
  const [zoom, setZoom] = useState(100);
  const [rulerOpen, setRulerOpen] = useState(true);
  const [nonPrinting, setNonPrinting] = useState(false);
  const [equationToolbar, setEquationToolbar] = useState(false);
  const [showMarkups, setShowMarkups] = useState(true);
  const [fullScreen, setFullScreen] = useState(false);
  const [menusHidden, setMenusHidden] = useState(false);
  const [offlineAvailable, setOfflineAvailable] = useState(false);
  const [offlineSnapshot, setOfflineSnapshot] = useState(null);
  const offlineAvailableRef = useRef(false);
  const pendingSnapshotRef = useRef(false);
  const [collabState, setCollabState] = useState({ connected: false, participants: [], you: null });
  const livePeople = useMemo(() => workspacePeople(collabState), [collabState]);
  const collabSocketRef = useRef(null);
  const pullRemoteRef = useRef(null);
  const syncRef = useRef({});
  const reconnectRef = useRef(false);
  useEffect(() => {
    const sync = syncRef.current = {};
    return () => {
      sync.closed = true;
      sync.request?.abort();
    };
  }, []);
  const [customSpacingOpen, setCustomSpacingOpen] = useState(false);
  const [customSpacingDraft, setCustomSpacingDraft] = useState({ lineHeight: 1.15, spaceBefore: 0, spaceAfter: 0 });
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [columnsDraft, setColumnsDraft] = useState({ columns: 1, columnGap: 36, columnLine: false });
  const [coverPickerOpen, setCoverPickerOpen] = useState(false);
  const coverInput = useRef(null);
  const [headerFooterFocus, setHeaderFooterFocus] = useState('');
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [voiceListening, setVoiceListening] = useState(false);
  const [voiceInterim, setVoiceInterim] = useState('');
  const [voiceError, setVoiceError] = useState('');
  const [voiceLang, setVoiceLang] = useState('en-US');
  const recognitionRef = useRef(null);
  const voiceAvailable = typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
  const [spellcheck, setSpellcheck] = useState(true);
  const [whileTypingCount, setWhileTypingCount] = useState(false);
  const [wordCountDraft, setWordCountDraft] = useState(false);
  const [paintFormat, setPaintFormat] = useState(null);
  const [commentAnchor, setCommentAnchor] = useState(null);
  const [inlineState, setInlineState] = useState({});
  const [lineNumberPages, setLineNumberPages] = useState([]);
  const [activeMarginCard, setActiveMarginCard] = useState(null);
  const [marginHoverBlockId, setMarginHoverBlockId] = useState(null);
  const [marginBusyId, setMarginBusyId] = useState('');
  const [marginLayout, setMarginLayout] = useState(HIDDEN_MARGIN_LAYOUT);
  const [selectionFlags, setSelectionFlags] = useState({ hasSelection: false, hasEditableTarget: false });
  const [fontFamily, setFontFamilyState] = useState('');
  const [fontSize, setFontSizeState] = useState(15);
  const [textColor, setTextColorState] = useState('#1f1f1f');
  const [highlightColor, setHighlightColorState] = useState('#fff176');
  const [contextMenu, setContextMenu] = useState(null);
  const [openDocPicker, setOpenDocPicker] = useState(false);
  const [trashConfirmOpen, setTrashConfirmOpen] = useState(false);
  const [destination, setDestination] = useState(null);
  const [historyFocusName, setHistoryFocusName] = useState(false);
  const [headerFooterOpen, setHeaderFooterOpen] = useState(false);
  const [headerDraft, setHeaderDraft] = useState({ header: '', footer: '', differentFirstPage: false });
  const [pageNumbersOpen, setPageNumbersOpen] = useState(false);
  const [pageNumberDraft, setPageNumberDraft] = useState({ enabled: false, position: 'footer', align: 'center', showOnFirstPage: true, format: '1' });
  const [watermarkOpen, setWatermarkOpen] = useState(false);
  const [watermarkDraft, setWatermarkDraft] = useState({ enabled: false, text: '', opacity: 0.08, rotation: -30, color: '#6e6e73' });
  const [wordCountOpen, setWordCountOpen] = useState(false);
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [indentationOpen, setIndentationOpen] = useState(false);
  const [indentDraft, setIndentDraft] = useState({ left: 0, right: 0, first: 0 });
  const [bordersOpen, setBordersOpen] = useState(false);
  const [bordersDraft, setBordersDraft] = useState({ border: false, shading: '', borderWidth: 1, borderStyle: 'solid', borderColor: '#d2d2d7' });
  const [imageOptionsOpen, setImageOptionsOpen] = useState(false);
  const [imageDraft, setImageDraft] = useState({ width: 100, align: 'center', alt: '', caption: '', rotation: 0, borderWidth: 0, borderStyle: 'solid', borderColor: '#dadce0', opacity: 1, wrap: 'inline', offsetX: 0, offsetY: 0, brightness: 100, contrast: 100, saturation: 100, recolor: 'none', crop: { top: 0, right: 0, bottom: 0, left: 0 } });
  const [imageCropOpen, setImageCropOpen] = useState(false);
  const [imageCropDraft, setImageCropDraft] = useState({ top: 0, right: 0, bottom: 0, left: 0 });
  const [imageDrag, setImageDrag] = useState(null);
  const imageDragRef = useRef(null);
  const insertAtRef = useRef(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkInitial, setLinkInitial] = useState({ text: '', url: 'https://', existing: false });
  const [chipSource, setChipSource] = useState(null);
  const [fromSheetsOpen, setFromSheetsOpen] = useState(false);
  const [sendChatOpen, setSendChatOpen] = useState(false);
  const [taskBusy, setTaskBusy] = useState(false);
  const [chartUpdating, setChartUpdating] = useState('');
  const [footnoteOpen, setFootnoteOpen] = useState(false);
  const [footnoteDraft, setFootnoteDraft] = useState('');
  const [tablePickerOpen, setTablePickerOpen] = useState(false);
  const [tableGrid, setTableGrid] = useState({ rows: 3, cols: 3 });
  const [specialOpen, setSpecialOpen] = useState(false);
  const [specialQuery, setSpecialQuery] = useState('');
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [emojiQuery, setEmojiQuery] = useState('');
  const [printPreview, setPrintPreview] = useState(null);
  const [imageUrlOpen, setImageUrlOpen] = useState(false);
  const [imageUrlDraft, setImageUrlDraft] = useState({ url: '', alt: '', target: 'image', blockId: null });
  const [canvasWidth, setCanvasWidth] = useState(900);
  const [requestState, setRequestState] = useState('');
  const titleInputRef = useRef(null);
  const cancelTitleRef = useRef(false);
  const imageInput = useRef(null);
  const canvasWrapRef = useRef(null);
  const marginRailRef = useRef(null);
  const marginMeasureRef = useRef(null);
  const fieldAnchor = useRef(null);
  const pendingRangeRef = useRef(null);
  const pendingBlockRef = useRef(null);

  const commentsQuery = useQuery({
    queryKey: [...queryRoot, 'apps', 'comments', itemId], enabled: Boolean(itemId && verified), retry: false, gcTime: 0, refetchOnMount: 'always',
    queryFn: ({ signal }) => client.comments(itemId, signal),
  });
  const EMPTY_COMMENTS = useMemo(() => [], []);
  const EMPTY_INLINE = useMemo(() => [], []);
  const allComments = (verified && commentsQuery.isSuccess && commentsQuery.data?.comments) || EMPTY_COMMENTS;
  const shareSummaryQuery = useQuery({
    queryKey: ['apps-share', account?.id, ctx?.workspaceId, itemId, 'summary'],
    enabled: Boolean(verified?.capabilities?.share), retry: false,
    queryFn: async () => {
      const [shares, links] = await Promise.all([filesClient.shares(itemId), filesClient.links(itemId)]);
      return {
        shares: (shares.shares || []).filter(share => share.active !== false && !share.viaLink),
        links: (links.links || []).filter(link => link.active !== false),
      };
    },
  });
  const openCommentsCount = useMemo(() => allComments.filter(comment => !comment.parentId && !comment.resolvedAt).length, [allComments]);
  const openSuggestions = useMemo(() => allComments.filter(comment => !comment.parentId && !comment.resolvedAt && comment.kind === 'suggestion'), [allComments]);
  const commentCounts = useMemo(() => {
    const counts = {};
    for (const comment of allComments) {
      if (comment.resolvedAt || !comment.blockId) continue;
      const anchor = parseCommentAnchor(comment.blockId);
      if (anchor.blockId) counts[anchor.blockId] = (counts[anchor.blockId] || 0) + 1;
    }
    return counts;
  }, [allComments]);

  useEffect(() => {
    if (loadedRef.current || !itemId) return;
    const browserOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (!query.isError && !browserOffline) return;
    if (query.isError) {
      const status = query.error?.status || query.error?.response?.status;
      if (status && status < 500) return;
    }
    const cached = ownerSnapshot(offlineScope, itemId);
    if (!cached) return;
    offlineAvailableRef.current = true; setOfflineAvailable(true);
    reconnectRef.current = true;
    pendingSnapshotRef.current = cached.pending ? cached.draftId || true : false;
    loadedRef.current = true;
    const normalized = normalizeDocumentContent(cached.content);
    contentRef.current = normalized; setContent(normalized);
    const cachedRevision = Number(cached.revision) || 1;
    revisionRef.current = cachedRevision; setRevision(cachedRevision);
    const json = JSON.stringify(normalized);
    const pending = pendingDocumentEdit(cached, itemId);
    lastSavedRef.current = pending ? '' : json; setLastSavedJson(lastSavedRef.current);
    blockedRef.current = Boolean(pending?.conflict);
    setSaveState(blockedRef.current ? 'conflict' : 'offline_queued'); setLastSavedAt(cached.updatedAt || null);
    setTitleDraft(cached.name || normalized.title || '');
    setStarred(Boolean(cached.starred));
    // An offline copy supports local editing only. Never put it into the
    // server cache or treat its share, comments or history as authorized.
    setOfflineSnapshot({ item: cached.item, capabilities: { edit: true, history: false } });
    setSaveMessage(t('Loaded from this device. Changes will sync when you reconnect.'));
    setModeState('editing');
  }, [query.isError, query.isPaused, itemId, offlineScope, t]);
  useEffect(() => {
    const data = verified;
    if (!data || loadedRef.current) return;
    if (data.item?.id !== itemId || data.item.trashedAt || data.app !== 'documents') { onDenied(); return; }
    loadedRef.current = true;
    rememberDocument(queryClient, queryRoot, itemId, 'opened');
    const canStore = ownsDocument(offlineScope, itemId, data.item) && data.capabilities?.edit === true;
    if (!canStore) suspendOfflineCopy(offlineScope, itemId);
    const cached = canStore ? ownerSnapshot(offlineScope, itemId, data) : null;
    const pending = pendingDocumentEdit(cached, itemId, data);
    pendingSnapshotRef.current = pending ? cached.draftId || true : false;
    const normalized = normalizeDocumentContent(pending?.content ?? data.content);
    const requestedTab = pending ? null : new URLSearchParams(location.search).get('tab');
    if (requestedTab && normalized.tabs.some(tab => tab.id === requestedTab)) {
      normalized.activeTabId = requestedTab;
      normalized.blocks = normalized.tabs.find(tab => tab.id === requestedTab)?.blocks || normalized.blocks;
    }
    contentRef.current = normalized; setContent(normalized);
    revisionRef.current = pending?.revision ?? data.revision; setRevision(revisionRef.current);
    lastSavedRef.current = pending ? '' : JSON.stringify(normalized); setLastSavedJson(lastSavedRef.current);
    blockedRef.current = Boolean(pending?.conflict);
    setSaveState(blockedRef.current ? 'conflict' : pending ? 'dirty' : 'saved'); setLastSavedAt(data.updatedAt || null);
    setTitleDraft(normalized.titleOverride ? (normalized.title || data.item?.name || '') : (data.item?.name || normalized.title || ''));
    setStarred(Boolean(normalized.starredLocal ?? data.item?.starred));
    setModeState('editing');
    const offlineEnabled = canStore && readOfflineDocumentIndex(offlineScope).includes(itemId);
    offlineAvailableRef.current = offlineEnabled; setOfflineAvailable(offlineEnabled);
    setOfflineSnapshot({ item: data.item || null, capabilities: data.capabilities || {} });
    if (offlineEnabled && !pending) persistOfflineSnapshot(normalized, data);
  }, [verified]);
  useEffect(() => {
    const prefs = readDocumentView(itemId);
    if (typeof prefs.zoom === 'number') setZoom(prefs.zoom);
    if (typeof prefs.ruler === 'boolean') setRulerOpen(prefs.ruler);
    if (typeof prefs.whileTyping === 'boolean') setWhileTypingCount(prefs.whileTyping);
  }, [itemId]);
  useEffect(() => {
    cacheDocumentView(itemId, { zoom, ruler: rulerOpen, whileTyping: whileTypingCount });
  }, [itemId, zoom, rulerOpen, whileTypingCount]);

  const dataCapabilities = verified?.capabilities || offlineSnapshot?.capabilities || {};
  const canEdit = dataCapabilities.edit === true;
  const canComment = dataCapabilities.comment === true;
  const canShare = verified?.capabilities?.share === true;
  const canHistory = canEdit && verified?.capabilities?.history === true;
  const queryItem = verified?.item || offlineSnapshot?.item || (content ? {
    id: itemId, name: titleDraft || content.title || t('Document'), starred, parentId: null, shared: false,
    capability: canEdit ? 'owner' : canComment ? 'commenter' : 'viewer', createdAt: null, updatedAt: lastSavedAt,
  } : null);
  const effectiveMode = mode === 'viewing' ? 'viewing'
    : mode === 'suggesting' && canEdit ? 'suggesting'
    : mode === 'editing' && canEdit ? 'editing'
    : mode === 'commenting' && (canComment || canEdit) ? 'commenting'
    : canEdit ? 'editing' : canComment ? 'commenting' : 'viewing';
  const commenting = effectiveMode === 'commenting';
  const editingAllowed = effectiveMode === 'editing';
  const suggesting = effectiveMode === 'suggesting';
  const directEditingAllowed = editingAllowed || suggesting;
  const inlineSuggestions = content?.inlineSuggestions || EMPTY_INLINE;
  const activeTab = content ? activeDocumentTab(content) : { id: 'tab-1', title: 'Tab 1', blocks: [] };
  const tabs = content?.tabs || [];
  const orderedTabs = useMemo(() => flattenTabTree(tabs), [content]);
  const blocks = activeTab.blocks || [];
  const outline = useMemo(() => collectDocumentOutline(blocks), [content, activeTab.id]);
  const activeBlock = blocks.find(block => block.id === activeBlockId) || null;
  const inlineByBlock = useMemo(() => {
    const map = new Map();
    for (const suggestion of inlineSuggestions) if (!map.has(suggestion.blockId)) map.set(suggestion.blockId, suggestion);
    return map;
  }, [inlineSuggestions]);
  const openInlineSuggestions = inlineSuggestions;
  const activeText = activeBlock && TEXT_TYPES.includes(activeBlock.type) && !isTocBlock(activeBlock) ? activeBlock : null;
  const activeStyle = paragraphStyleOf(activeBlock) || 'normal';
  const activeTableBlock = tableCell && activeBlock?.type === 'table' && tableCell.blockId === activeBlock.id ? activeBlock : null;
  const activeTableRect = activeTableBlock && tableRange?.blockId === activeTableBlock.id ? {
    r1: Math.min(tableRange.start.row, tableRange.end.row), r2: Math.max(tableRange.start.row, tableRange.end.row),
    c1: Math.min(tableRange.start.col, tableRange.end.col), c2: Math.max(tableRange.start.col, tableRange.end.col),
  } : null;
  const activeTableMerge = activeTableBlock && tableCell ? tableMergeAt(normalizeTableMerges(activeTableBlock), tableCell.row, tableCell.col) : null;
  const activeCellRect = activeTableBlock
    ? (activeTableRect || (tableCell && tableCell.blockId === activeTableBlock.id ? { r1: tableCell.row, r2: tableCell.row, c1: tableCell.col, c2: tableCell.col } : null))
    : null;
  const activeTableCellStyle = activeTableBlock ? tableStyleOf(activeTableBlock) : TABLE_STYLE_DEFAULTS;
  const activeCellStyle = activeTableBlock && activeCellRect ? tableCellStyleAt(activeTableBlock, activeCellRect.r1, activeCellRect.c1) : {};
  const activeTableCanMerge = Boolean(activeTableBlock && activeTableRect && (activeTableRect.r1 !== activeTableRect.r2 || activeTableRect.c1 !== activeTableRect.c2));
  const activeTableCanUnmerge = Boolean(activeTableBlock && (activeTableMerge || (activeTableRect && normalizeTableMerges(activeTableBlock).some(merge => merge.r <= activeTableRect.r2 && merge.r + merge.rs - 1 >= activeTableRect.r1 && merge.c <= activeTableRect.c2 && merge.c + merge.cs - 1 >= activeTableRect.c1))));
  const activeCellBold = Boolean(activeCellStyle.bold ?? (activeTableBlock?.headerRow === true && activeCellRect?.r1 === 0));
  const activeCellItalic = Boolean(activeCellStyle.italic);
  const activeImage = activeBlock?.type === 'image' ? activeBlock : null;
  const geometry = useMemo(() => content ? pageGeometry(content) : { width: 794, height: 1123, margins: { ...MARGIN_PX.normal }, contentWidth: 650, contentHeight: 900 }, [content]);
  const pages = useMemo(() => content ? (content.pageless ? [blocks] : paginateDocumentBlocks(blocks, content)) : [[]], [blocks, content]);
  const stats = useMemo(() => content ? documentStats(content) : { words: 0, chars: 0, charsNoSpaces: 0, pages: 1, blocks: 0 }, [content]);
  const findResult = useMemo(() => findDocumentText(content, findOpen ? findText : '', undefined, { ...findOptions, scope: findScope }), [content, findOpen, findText, findOptions, findScope]);
  const matchBlocks = useMemo(() => [...findResult.matches], [findResult]);
  const footnotes = useMemo(() => extractFootnotes(blocks), [blocks]);
  const fitScale = Math.max(0.35, Math.min(1, ((canvasWidth || 900) - 48) / Math.max(320, geometry.width)));
  const pagesScale = Math.max(0.25, Math.min(3, fitScale * (zoom / 100)));
  const lineNumbersConfig = normalizeLineNumbers(content?.lineNumbers);
  const showLineNumbers = lineNumbersConfig.enabled && !content?.pageless;
  const blockSnippetMap = useMemo(() => {
    const map = {};
    if (!content) return map;
    for (const tab of content.tabs || []) for (const block of tab.blocks || []) map[block.id] = blockLabel(block, 72);
    for (const block of content.blocks || []) if (block?.id && !map[block.id]) map[block.id] = blockLabel(block, 72);
    return map;
  }, [content]);
  const marginCards = useMemo(() => buildMarginCards({
    comments: allComments, inlineSuggestions: content?.inlineSuggestions || EMPTY_INLINE,
    currentUid: account?.id || '', currentEmail: account?.email || '',
    describeBlock: id => blockSnippetMap[id] || '', activeBlockId, filter: 'all',
  }), [allComments, content?.inlineSuggestions, account?.id, account?.email, blockSnippetMap, activeBlockId]);
  const inlineSuggestionMap = useMemo(() => new Map((content?.inlineSuggestions || []).map(suggestion => [suggestion.id, suggestion])), [content?.inlineSuggestions]);
  const commentById = useMemo(() => new Map(allComments.map(comment => [comment.id, comment])), [allComments]);

  // Serialize saves and renames so an older response cannot roll back newer edits.
  function queueWrite(operation) {
    const session = syncRef.current;
    session.pendingWrites = (session.pendingWrites || 0) + 1;
    const result = writesRef.current.then(operation, operation).finally(() => { session.pendingWrites -= 1; });
    writesRef.current = result;
    return result;
  }
  function closeUnavailable() {
    syncRef.current.closed = true;
    syncRef.current.request?.abort();
    blockedRef.current = true;
    onDenied();
  }
  function saveNow() {
    if (reconnectRef.current && navigator.onLine !== false) return pullRemote(true);
    return queueWrite(persistCurrent);
  }
  async function persistCurrent() {
    const session = syncRef.current;
    const next = contentRef.current;
    if (session.closed || !next || blockedRef.current || !canEdit) return null;
    const json = JSON.stringify(next);
    if (json === lastSavedRef.current) return null;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { queueOfflineEdit(); return null; }
    savingRef.current = true; setSaveState('saving'); setSaveMessage('');
    try {
      const base = revisionRef.current;
      let result;
      try {
        result = await client.save(itemId, next, base);
      } catch (cause) {
        if (cause?.code !== 'revision_conflict') throw cause;
        let current;
        try { current = await client.detail(itemId); }
        catch (readError) { throw accessLost(readError) ? readError : cause; }
        if (!sameSavedDocument(current, itemId, base, next)) throw cause;
        result = current;
      }
      if (session.closed || blockedRef.current) return null;
      rememberDocument(queryClient, queryRoot, itemId, 'edited');
      if (result.item?.name && result.item.name !== queryItem?.name) {
        setTitleDraft(previous => previous === queryItem?.name ? result.item.name : previous);
      }
      revisionRef.current = result.revision; setRevision(result.revision);
      const savedContent = normalizeDocumentContent(result.content);
      const currentAtResponse = JSON.stringify(contentRef.current) === json;
      if (currentAtResponse) { contentRef.current = savedContent; setContent(savedContent); }
      lastSavedRef.current = JSON.stringify(savedContent); setLastSavedJson(lastSavedRef.current);
      setLastSavedAt(new Date().toISOString());
      setSaveState(currentAtResponse ? 'saved' : 'saving');
      queryClient.setQueryData([...queryRoot, 'apps', 'item', itemId], { ...result, content: savedContent });
      // An edit made during this request still belongs to the next save.
      if (offlineAvailableRef.current) persistOfflineSnapshot(contentRef.current, result);
      return result;
    } catch (cause) {
      if (session.closed) return null;
      if (accessLost(cause)) {
        closeUnavailable();
      } else if (cause?.code === 'revision_conflict') {
        blockedRef.current = true; setSaveState('conflict');
        if (offlineAvailableRef.current) persistOfflineSnapshot();
        setSaveMessage(t('This document changed elsewhere. Reload the latest version or save a copy before continuing.'));
      } else if (navigator.onLine === false) {
        queueOfflineEdit();
      } else {
        if (offlineAvailableRef.current) persistOfflineSnapshot();
        setSaveState('error');
        const detail = cause?.status === 400 && cause.message ? cause.message.slice(0, 160) + ' ' : '';
        setSaveMessage(detail + t('Could not save. Your changes remain in this tab.'));
      }
      return null;
    } finally { savingRef.current = false; }
  }
  useEffect(() => {
    if (!loadedRef.current || !content) return undefined;
    const json = JSON.stringify(content);
    if (json === lastSavedRef.current) {
      // Undo can bring a queued draft back to the original saved content.
      if (offlineAvailableRef.current && pendingSnapshotRef.current && !savingRef.current && !blockedRef.current) persistOfflineSnapshot();
      if (!savingRef.current && !blockedRef.current && !reconnectRef.current) setSaveState(previous => previous === 'error' || previous === 'conflict' ? previous : 'saved');
      return undefined;
    }
    if (blockedRef.current) {
      if (offlineAvailableRef.current) persistOfflineSnapshot();
      return undefined;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      queueOfflineEdit();
      return undefined;
    }
    setSaveState(previous => previous === 'saving' ? previous : previous === 'error' ? previous : 'dirty');
    const timer = setTimeout(() => { void saveNow(); }, 900);
    return () => clearTimeout(timer);
  }, [content, lastSavedJson]);
  useEffect(() => {
    const goOnline = () => { void pullRemoteRef.current?.(true); };
    const resume = () => { if (!document.hidden) goOnline(); };
    const disconnect = () => {
      if (loadedRef.current && !blockedRef.current && JSON.stringify(contentRef.current) !== lastSavedRef.current) queueOfflineEdit();
    };
    const warn = event => {
      if (!contentRef.current || JSON.stringify(contentRef.current) === lastSavedRef.current || queuedHere()) return;
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', disconnect);
    window.addEventListener('pageshow', resume);
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', disconnect);
      window.removeEventListener('pageshow', resume);
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('beforeunload', warn);
    };
  }, [itemId, canEdit, verified, offlineSnapshot]);
  useEffect(() => {
    if (!query.isError || !accessLost(query.error)) return;
    if (loadedRef.current) closeUnavailable();
    else suspendOfflineCopy(offlineScope, itemId);
  }, [query.error, query.isError, onDenied, offlineScope, itemId]);
  async function pullRemote(force = false, hint) {
    const sync = syncRef.current;
    if (sync.closed || !loadedRef.current || navigator.onLine === false) return;
    if (!force && typeof document !== 'undefined' && document.hidden) return;
    // Only one read at a time. A later notification may describe a revision
    // committed after the current read began, so retain one follow-up read.
    if (sync.request) { if (force) sync.again = true; return; }
    sync.request = new AbortController();
    try {
      if (savingRef.current) await writesRef.current;
      if (sync.closed || navigator.onLine === false) return;
      if (!reconnectRef.current && hint?.revision === revisionRef.current &&
          ((hint.type === 'document-changed' && !hint.renamed && !hint.trashed && !hint.restored) ||
          (hint.type === 'ready' && hint.name === queryItem?.name &&
            hint.canEdit === verified?.capabilities?.edit && hint.canComment === verified?.capabilities?.comment))) return;
      const remote = await client.detail(itemId, sync.request.signal);
      if (sync.closed || navigator.onLine === false) return;
      if (remote?.item?.id !== itemId || remote.item.trashedAt || remote.app !== 'documents') {
        closeUnavailable(); return;
      }
      if (savingRef.current) { sync.again = true; return; }
      if (!Number.isSafeInteger(remote.revision) || remote.revision < revisionRef.current || !remote.content) return;
      const resumed = reconnectRef.current;
      reconnectRef.current = false;
      // File renames, stars and grants do not increment the document revision.
      const renamed = remote.item.name !== queryItem?.name;
      const metadata = renamed || remote.item.starred !== queryItem?.starred || remote.item.parentId !== queryItem?.parentId ||
        remote.item.capability !== queryItem?.capability || remote.item.shared !== queryItem?.shared ||
        ['edit', 'comment', 'share', 'collab', 'history'].some(key => remote.capabilities?.[key] !== verified?.capabilities?.[key]);
      if (metadata || resumed) {
        queryClient.setQueryData([...queryRoot, 'apps', 'item', itemId], remote);
        setOfflineSnapshot({ item: remote.item, capabilities: remote.capabilities });
        if (remote.capabilities?.edit !== true) setModeState('viewing');
        if (renamed) setTitleDraft(previous => previous === queryItem?.name ? remote.item.name : previous);
        setStarred(Boolean(remote.content.starredLocal ?? remote.item.starred));
        if (offlineAvailableRef.current && (!ownsDocument(offlineScope, itemId, remote.item) || remote.capabilities?.edit !== true)) {
          suspendOfflineCopy(offlineScope, itemId);
          offlineAvailableRef.current = false; setOfflineAvailable(false);
        }
      }
      if (blockedRef.current) return;
      const clean = JSON.stringify(contentRef.current) === lastSavedRef.current;
      if (!clean && remote.capabilities?.edit !== true) {
        blockedRef.current = true; setSaveState('conflict');
        return;
      }
      if (remote.revision === revisionRef.current && !(renamed && clean)) {
        if (renamed && !clean && !remote.content.titleOverride) {
          // A separate File rename leaves the revision unchanged. Carry the
          // new name forward without replacing any local paragraph edits.
          const updated = { ...contentRef.current, title: remote.item.name };
          delete updated.titleOverride;
          contentRef.current = updated;
          setContent(updated);
        }
        if (resumed && !clean && remote.capabilities?.edit === true) return await saveNow();
        if (resumed && clean) { setSaveState('saved'); setSaveMessage(''); }
        if (metadata && offlineAvailableRef.current && clean) persistOfflineSnapshot(contentRef.current, remote);
        return;
      }
      if (clean || sameSavedDocument(remote, itemId, revisionRef.current, contentRef.current)) {
        const normalized = normalizeDocumentContent(remote.content);
        revisionRef.current = remote.revision; setRevision(remote.revision);
        contentRef.current = normalized; setContent(normalized);
        lastSavedRef.current = JSON.stringify(normalized); setLastSavedJson(lastSavedRef.current);
        setSaveState('saved'); setLastSavedAt(remote.updatedAt || new Date().toISOString());
        queryClient.setQueryData([...queryRoot, 'apps', 'item', itemId], { ...remote, content: normalized });
        setUndoStack([]); setRedoStack([]); editSessionRef.current = null;
        if (offlineAvailableRef.current) persistOfflineSnapshot(normalized, remote);
        setSaveMessage(t('Updated from another session'));
      } else {
        blockedRef.current = true; setSaveState('conflict');
        if (offlineAvailableRef.current) persistOfflineSnapshot();
        setSaveMessage(t('This document changed elsewhere. Reload the latest version or save a copy before continuing.'));
      }
    } catch (cause) {
      if (!sync.closed && accessLost(cause)) closeUnavailable();
    } finally {
      sync.request = null;
      if (sync.again && !sync.closed) {
        sync.again = false;
        void pullRemoteRef.current?.(true);
      }
    }
  }
  pullRemoteRef.current = pullRemote;
  useEffect(() => {
    const timer = setInterval(() => { void pullRemoteRef.current?.(); }, 7000);
    return () => clearInterval(timer);
  }, [itemId]);
  useEffect(() => {
    if (!itemId || verified?.capabilities?.collab !== true || typeof WebSocket === 'undefined') return undefined;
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
          if (disposed) return;
          let message;
          try { message = JSON.parse(event.data); } catch { return; }
          if (!message || typeof message !== 'object') return;
          if (message.type === 'ready') {
            if (!disposed) setCollabState({ connected: true, participants: Array.isArray(message.participants) ? message.participants : [], you: message.you || null });
            void pullRemoteRef.current?.(true, message);
            return;
          }
          if (message.type === 'presence') {
            if (!disposed) setCollabState(previous => ({ ...previous, connected: true, participants: Array.isArray(message.participants) ? message.participants : [] }));
            return;
          }
          if (message.type === 'document-changed') { void pullRemoteRef.current?.(true, message); return; }
          if (['comment-added', 'comment-updated', 'comment-deleted', 'comment-reaction'].includes(message.type)) {
            void queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps', 'comments', itemId] });
          }
        };
        socket.onclose = event => {
          if (collabSocketRef.current === socket) collabSocketRef.current = null;
          socket = null;
          if (!disposed) {
            setCollabState(previous => ({ ...previous, connected: false, participants: [] }));
            if (event.code === 4403) void pullRemoteRef.current?.(true);
            schedule();
          }
        };
        socket.onerror = () => { try { socket?.close(); } catch { /* close handles scheduling */ } };
      } catch { schedule(); }
    }
    void connect();
    return () => {
      disposed = true; clearTimeout(retryTimer);
      if (collabSocketRef.current) {
        try { collabSocketRef.current.close(); } catch { /* ignore */ }
        collabSocketRef.current = null;
      }
      setCollabState({ connected: false, participants: [], you: null });
    };
  }, [itemId, verified?.capabilities?.collab, client, queryRoot, queryClient]);
  useEffect(() => {
    const socket = collabSocketRef.current;
    if (!socket || socket.readyState !== 1) return;
    try { socket.send(JSON.stringify({ type: 'presence', presence: { blockId: activeBlockId || null, mode: effectiveMode } })); }
    catch { /* presence updates are best effort */ }
  }, [activeBlockId, effectiveMode, collabState.connected]);

  async function resolveConflict(makeCopy) {
    if (recoveryRef.current || !blockedRef.current || !contentRef.current) return;
    const draft = contentRef.current;
    const json = JSON.stringify(draft);
    recoveryRef.current = true; setRecoveryBusy(true); setRecoveryError('');
    try {
      const remote = await client.detail(itemId);
      if (!recoveryRef.current) return;
      if (remote?.item?.id !== itemId || !remote.content || remote.item.trashedAt) throw Error();
      if (json !== JSON.stringify(contentRef.current)) throw Error();
      const normalized = normalizeDocumentContent(remote.content);
      let created;
      if (makeCopy) {
        if (remote.capabilities?.edit !== true) throw Error();
        const name = sanitizeFilename((queryItem?.name || 'Document') + ' (recovered copy)');
        // The source may be in someone else's shared folder. Recovery belongs
        // to the editor's own workspace, with no inherited recipients.
        created = await client.appCreate('documents', name, cloneForCopy(draft, name));
        if (!recoveryRef.current) return;
        if (!created?.item?.id || created.item.id === itemId) throw Error();
        queryClient.setQueryData([...queryRoot, 'apps', 'item', created.item.id], created);
        if (json !== JSON.stringify(contentRef.current)) {
          setRecoveryError(t('Unsaved changes'));
          return;
        }
      }
      queryClient.setQueryData([...queryRoot, 'apps', 'item', itemId], { ...remote, content: normalized });
      revisionRef.current = remote.revision; setRevision(remote.revision);
      contentRef.current = normalized; setContent(normalized);
      setTitleDraft(normalized.titleOverride ? normalized.title : remote.item.name);
      lastSavedRef.current = JSON.stringify(normalized); setLastSavedJson(lastSavedRef.current);
      blockedRef.current = false; setSaveState('saved'); setSaveMessage(t('Loaded the latest version'));
      reconnectRef.current = false;
      if (offlineAvailableRef.current) persistOfflineSnapshot(normalized, remote);
      setLastSavedAt(remote.updatedAt || new Date().toISOString());
      setUndoStack([]); setRedoStack([]); editSessionRef.current = null; setResetToken(value => value + 1);
      // Resolve the original first so the router sees an acknowledged save.
      if (created) {
        navigate('/dashboard/documents?item=' + encodeURIComponent(created.item.id), { state: { docReturn: location.state?.docReturn || '' } });
        return;
      }
    } catch {
      setRecoveryError(makeCopy ? t('Could not save a copy.') : t('Could not reload the latest version.'));
    } finally {
      recoveryRef.current = false; setRecoveryBusy(false); setConfirmReload(false);
    }
  }
  function hubUrl() { return '/dashboard/documents' + (location.state?.docReturn ? '?' + location.state.docReturn : ''); }
  function backToHub() {
    const run = async () => {
      await saveNow();
      if (canEdit && (blockedRef.current ||
          (JSON.stringify(contentRef.current) !== lastSavedRef.current && !queuedHere()))) return;
      navigate(hubUrl());
    };
    void run();
  }

  function setDocument(next, history = true) {
    if (!next) return;
    if (history && contentRef.current) {
      const previous = contentRef.current;
      setUndoStack(stack => {
        const top = stack[stack.length - 1];
        if (top && JSON.stringify(top) === JSON.stringify(previous)) return stack;
        return [...stack.slice(-29), previous];
      });
      setRedoStack([]);
    }
    contentRef.current = next; setContent(next);
  }
  function activeBlocks() { return activeDocumentTab(contentRef.current).blocks || []; }
  function updateActiveBlocks(nextBlocks, history = true) { setDocument(contentWithActiveBlocks(contentRef.current, nextBlocks), history); }
  function updateFields(patch, history = true) { setDocument({ ...contentRef.current, ...patch }, history); }
  function updateBlock(id, patch, history = true) {
    updateActiveBlocks(activeBlocks().map(block => block.id === id ? { ...block, ...patch } : block), history);
  }
  function replaceBlock(id, nextBlock) {
    updateActiveBlocks(activeBlocks().map(block => block.id === id ? { ...nextBlock, id } : block));
    setResetToken(value => value + 1);
  }
  function pushUndoSnapshot() {
    const current = contentRef.current;
    if (!current) return;
    const json = JSON.stringify(current);
    setUndoStack(stack => {
      const top = stack[stack.length - 1];
      if (top && JSON.stringify(top) === json) return stack;
      return [...stack.slice(-29), current];
    });
    setRedoStack([]);
  }
  function beginEdit(blockId) {
    if (paintFormat && editingAllowed && blockId !== activeBlockId) {
      const source = paintFormat; setPaintFormat(null);
      const current = activeBlocks(); const target = current.find(block => block.id === blockId);
      if (target && TEXT_TYPES.includes(target.type) && !isTocBlock(target)) {
        const next = current.map(block => block.id === blockId ? { ...block, ...source, id: block.id } : block);
        updateActiveBlocks(next, true);
      }
    }
    setActiveBlockId(blockId);
    if (editSessionRef.current === blockId) return;
    editSessionRef.current = blockId;
    pushUndoSnapshot();
  }
  function endEdit() { editSessionRef.current = null; }
  function undo() {
    if (!undoStack.length || !canEdit) return;
    endEdit();
    const current = contentRef.current, previous = undoStack[undoStack.length - 1];
    setRedoStack(stack => [...stack, current]); setUndoStack(stack => stack.slice(0, -1));
    contentRef.current = previous; setContent(previous); setResetToken(value => value + 1);
  }
  function redo() {
    if (!redoStack.length || !canEdit) return;
    endEdit();
    const current = contentRef.current, next = redoStack[redoStack.length - 1];
    setUndoStack(stack => [...stack, current]); setRedoStack(stack => stack.slice(0, -1));
    contentRef.current = next; setContent(next); setResetToken(value => value + 1);
  }
  function insertBlocks(newBlocks, anchorId = null) {
    if (!newBlocks.length || !editingAllowed) return;
    const current = activeBlocks(); const next = [...current];
    let index = -1;
    if (anchorId) index = next.findIndex(block => block.id === anchorId);
    else if (activeBlockId) index = next.findIndex(block => block.id === activeBlockId);
    if (anchorId && index >= 0) {
      const anchor = next[index];
      if (anchor.type === 'paragraph' && !blockPlainText(anchor).trim() && !isTocBlock(anchor)) next.splice(index, 1, ...newBlocks);
      else next.splice(index + 1, 0, ...newBlocks);
    } else if (index >= 0) next.splice(index + 1, 0, ...newBlocks);
    else next.push(...newBlocks);
    updateActiveBlocks(next); setActiveBlockId(newBlocks[0].id); setResetToken(value => value + 1);
  }
  function addBlock(type, atIndex = null) {
    if (!editingAllowed) return;
    const block = newBlock(type, type === 'math' ? 'E = mc^2' : '');
    if (atIndex === null || atIndex < 0) insertBlocks([block]);
    else {
      const next = [...activeBlocks()]; next.splice(atIndex + 1, 0, block);
      updateActiveBlocks(next); setActiveBlockId(block.id); setResetToken(value => value + 1);
    }
  }
  function removeBlock(id) {
    if (!editingAllowed) return;
    const current = activeBlocks();
    const dropSuggestions = () => {
      const source = contentRef.current;
      if (!source?.inlineSuggestions?.some(suggestion => suggestion.blockId === id)) return;
      contentRef.current = { ...source, inlineSuggestions: source.inlineSuggestions.filter(suggestion => suggestion.blockId !== id) };
      setContent(contentRef.current);
    };
    if (current.length <= 1) { replaceBlock(id, newBlock('paragraph', '')); dropSuggestions(); return; }
    updateActiveBlocks(current.filter(block => block.id !== id));
    dropSuggestions();
    setResetToken(value => value + 1);
  }
  function duplicateBlock(id) {
    if (!editingAllowed) return;
    const current = activeBlocks(); const index = current.findIndex(block => block.id === id);
    if (index < 0) return;
    const copy = cloneBlock(current[index]); const next = [...current]; next.splice(index + 1, 0, copy);
    updateActiveBlocks(next); setActiveBlockId(copy.id); setResetToken(value => value + 1);
  }
  function moveBlock(id, direction) {
    if (!editingAllowed) return;
    const current = [...activeBlocks()]; const index = current.findIndex(block => block.id === id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= current.length) return;
    [current[index], current[target]] = [current[target], current[index]];
    updateActiveBlocks(current); setResetToken(value => value + 1);
  }
  function applyParagraphStyle(styleId) {
    if (!editingAllowed || !activeBlock) return;
    const block = activeBlock;
    if (!TEXT_TYPES.includes(block.type) && !['bullets', 'numbers', 'checklist'].includes(block.type)) return;
    const text = blockPlainText(block);
    let next = styleBlockType(styleId, { ...block });
    if (['bullets', 'numbers', 'checklist'].includes(block.type)) { next.runs = text ? textRuns(text) : [{ text: '' }]; delete next.items; }
    if (!Array.isArray(next.runs) || !next.runs.length) next.runs = [{ text: '' }];
    replaceBlock(block.id, next);
  }
  function setListType(kind) {
    if (!editingAllowed || !activeBlock) return;
    const block = activeBlock;
    if (block.type === kind) {
      const text = blockPlainText(block);
      replaceBlock(block.id, styleBlockType('normal', { ...block, runs: text ? textRuns(text) : [{ text: '' }], items: undefined }));
      return;
    }
    if (!TEXT_TYPES.includes(block.type) && !['bullets', 'numbers', 'checklist'].includes(block.type)) return;
    const text = blockPlainText(block);
    const items = text ? text.split('\n').map(line => ({ text: line, done: false })) : [{ text: '', done: false }];
    replaceBlock(block.id, { ...block, type: kind, items, runs: undefined });
  }
  function restartNumbering() {
    if (!editingAllowed || activeBlock?.type !== 'numbers') return;
    updateBlock(activeBlock.id, { startNumber: 1 });
    setSaveMessage(t('Numbering restarted'));
  }
  function setAlign(align) { if (editingAllowed && activeBlock) updateBlock(activeBlock.id, { align }); }
  function changeIndent(delta) { if (editingAllowed && activeBlock) updateBlock(activeBlock.id, { indent: Math.max(0, Math.min(12, (activeBlock.indent || 0) + delta)) }); }
  function setLineSpacing(value) { if (editingAllowed && activeBlock) updateBlock(activeBlock.id, { lineHeight: value }); }
  function adjustSpacing(field, delta) { if (editingAllowed && activeBlock) updateBlock(activeBlock.id, { [field]: Math.max(0, Math.min(96, (activeBlock[field] || 0) + delta)) }); }
  function setColumns(count) { if (editingAllowed) updateFields({ columns: count }); }
  function setOrientation(orientation) { if (editingAllowed && ['portrait', 'landscape'].includes(orientation)) updateFields({ orientation }); }
  function togglePages() { if (editingAllowed) updateFields({ pageless: !content.pageless }); }
  function setDirection(direction) {
    if (!editingAllowed || !activeBlock || !['paragraph', 'heading1', 'heading2', 'heading3', 'bullets', 'numbers', 'checklist', 'table'].includes(activeBlock.type)) return;
    const next = applyBlockDirection(activeBlock, direction);
    updateBlock(activeBlock.id, { direction: next.direction, ...(activeBlock.type !== 'table' ? { align: next.align } : {}) });
    setSaveMessage(t(direction === 'rtl' ? 'Right-to-left text applied' : 'Left-to-right text applied'));
  }
  function insertDrawing() {
    if (!editingAllowed) return;
    const block = newBlock('drawing');
    insertBlocks([block]);
    setSaveMessage(t('Drawing inserted'));
  }
  function insertChart(chartType = 'column') {
    if (!editingAllowed) return;
    const block = newBlock('chart');
    block.chartType = ['bar', 'column', 'line', 'pie'].includes(chartType) ? chartType : 'column';
    block.title = t('Untitled chart');
    insertBlocks([block]);
    setSaveMessage(t('Chart inserted'));
  }
  async function copyMarkdown() {
    if (!contentRef.current) return;
    try {
      if (!navigator.clipboard?.writeText) throw Error('clipboard unavailable');
      await navigator.clipboard.writeText(documentToMarkdown(contentRef.current));
      setSaveMessage(t('Copied as Markdown'));
    } catch { setSaveMessage(t('Clipboard is not available in this browser.')); }
  }
  async function pasteMarkdown() {
    if (!editingAllowed || !contentRef.current) return;
    try {
      if (!navigator.clipboard?.readText) throw Error('clipboard unavailable');
      const text = await navigator.clipboard.readText();
      if (!text?.trim()) return;
      const parsed = markdownToBlocks(text);
      if (!parsed.length) return;
      const anchorId = pendingBlockRef.current || activeBlockId;
      insertBlocks(parsed, anchorId);
      setSaveMessage(t('Markdown pasted'));
    } catch { setSaveMessage(t('Clipboard is not available. Use Ctrl/⌘+V to paste.')); }
  }
  function clearFormatting() {
    if (!editingAllowed || !activeBlock) return;
    const block = activeBlock;
    if (TEXT_TYPES.includes(block.type) || ['bullets', 'numbers', 'checklist'].includes(block.type)) {
      const text = blockPlainText(block);
      replaceBlock(block.id, { id: block.id, type: 'paragraph', runs: text ? textRuns(text) : [{ text: '' }], align: 'left' });
    } else updateBlock(block.id, { align: 'left' });
  }
  function togglePaintFormat() {
    if (!editingAllowed) return;
    if (paintFormat) { setPaintFormat(null); return; }
    if (!activeText) { setSaveMessage(t('Select a text block to copy its formatting.')); return; }
    const formatting = {};
    for (const key of ['type', 'paragraphStyle', 'align', 'fontSize', 'fontFamily', 'fontWeight', 'color', 'lineHeight', 'spaceBefore', 'spaceAfter', 'indent', 'leftIndent', 'rightIndent', 'firstLineIndent', 'border', 'shading']) {
      if (activeText[key] !== undefined) formatting[key] = activeText[key];
    }
    setPaintFormat(formatting);
    setSaveMessage(t('Paint format ready: select another text block to apply.'));
  }

  function selectionString() { return window.getSelection()?.toString() || ''; }
  function focusEditorForSelection(blockId = activeBlockId || pendingBlockRef.current) {
    const id = blockId || pendingBlockRef.current;
    const el = id ? document.querySelector(`[data-block-editor="${id}"]`) : null;
    if (!el || el.contentEditable === 'false') return null;
    el.focus({ preventScroll: true });
    const range = pendingRangeRef.current;
    if (range && el.contains(range.commonAncestorContainer)) {
      const selection = window.getSelection();
      if (selection) { try { selection.removeAllRanges(); selection.addRange(range); } catch { /* selection may be stale */ } }
    }
    return el;
  }
  function applyEditorRuns(el, blockId, history = true) {
    if (!el || !blockId) return;
    const runs = serializeEditable(el);
    updateBlock(blockId, { runs }, history);
    endEdit();
  }
  function execInlineCommand(command, value = null) {
    if (!editingAllowed || !activeText) return;
    const id = pendingBlockRef.current || activeBlockId;
    const el = focusEditorForSelection(id);
    if (!el) return;
    const useCss = !['bold', 'italic', 'underline', 'strikeThrough', 'superscript', 'subscript'].includes(command);
    try { document.execCommand('styleWithCSS', false, useCss); } catch { /* styleWithCSS is optional */ }
    try { document.execCommand(command, false, value); } catch { return; }
    applyEditorRuns(el, id, true);
    updateSelectionState();
  }
  function formatInline(kind) {
    const map = { bold: 'bold', italic: 'italic', underline: 'underline', strike: 'strikeThrough', superscript: 'superscript', subscript: 'subscript' };
    if (!map[kind]) return;
    execInlineCommand(map[kind]);
  }
  function changeCase(kind) {
    if (!editingAllowed) return;
    const selected = selectionString();
    if (!selected) return;
    const transformed = kind === 'upper' ? selected.toUpperCase() : kind === 'lower' ? selected.toLowerCase()
      : selected.replace(/\w\S*/g, word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase());
    const id = pendingBlockRef.current || activeBlockId;
    const el = focusEditorForSelection(id);
    if (!el) return;
    try { document.execCommand('insertText', false, transformed); } catch { return; }
    applyEditorRuns(el, id, true);
  }
  function setFontFamily(family) {
    if (!editingAllowed || !activeText) return;
    setFontFamilyState(family);
    if (selectionFlags.hasSelection) { execInlineCommand('fontName', family || 'Arial'); return; }
    updateBlock(activeText.id, { fontFamily: family || undefined });
  }
  function setFontSize(size) {
    if (!editingAllowed || !activeText) return;
    const clamped = Math.max(8, Math.min(144, Math.round(Number(size) || 15)));
    setFontSizeState(clamped);
    if (selectionFlags.hasSelection) {
      const id = pendingBlockRef.current || activeBlockId;
      const el = focusEditorForSelection(id);
      if (!el) return;
      try { document.execCommand('styleWithCSS', false, false); document.execCommand('fontSize', false, '7'); } catch { return; }
      for (const font of [...el.querySelectorAll('font[size="7"]')]) {
        const span = document.createElement('span'); span.style.fontSize = `${clamped}px`;
        span.innerHTML = font.innerHTML; font.replaceWith(span);
      }
      applyEditorRuns(el, id, true);
      return;
    }
    updateBlock(activeText.id, { fontSize: clamped });
  }
  function setTextColor(color) {
    if (!editingAllowed || !activeText) return;
    setTextColorState(color);
    if (selectionFlags.hasSelection) { execInlineCommand('foreColor', color); return; }
    updateBlock(activeText.id, { color });
  }
  function setHighlightColor(color) {
    if (!editingAllowed || !activeText) return;
    setHighlightColorState(color);
    const id = pendingBlockRef.current || activeBlockId;
    const el = focusEditorForSelection(id);
    if (!el) return;
    try { document.execCommand('styleWithCSS', false, true); } catch { /* optional */ }
    try { document.execCommand('hiliteColor', false, color); } catch { try { document.execCommand('backColor', false, color); } catch { /* optional */ } }
    applyEditorRuns(el, id, true);
  }
  function removeLink() {
    if (!editingAllowed) return;
    const id = pendingBlockRef.current || activeBlockId;
    const el = focusEditorForSelection(id);
    if (!el) return;
    const selection = window.getSelection();
    if (selection?.anchorNode) {
      const anchor = (selection.anchorNode.nodeType === 1 ? selection.anchorNode : selection.anchorNode.parentElement)?.closest?.('a');
      if (anchor && el.contains(anchor)) {
        const range = document.createRange(); range.selectNodeContents(anchor);
        selection.removeAllRanges(); selection.addRange(range);
      }
    }
    try { document.execCommand('unlink'); } catch { return; }
    applyEditorRuns(el, id, true);
  }
  function mapRunsRange(runs, start, end, transform) {
    const out = [];
    let offset = 0;
    for (const run of runs || []) {
      const runText = run.text || '';
      const runStart = offset, runEnd = offset + runText.length;
      offset = runEnd;
      if (runEnd <= start || runStart >= end) { out.push(run); continue; }
      const localStart = Math.max(0, start - runStart);
      const localEnd = Math.min(runText.length, end - runStart);
      if (localStart > 0) out.push({ ...run, text: runText.slice(0, localStart) });
      const middle = runText.slice(localStart, localEnd);
      const changed = transform({ ...run, text: middle }, middle);
      if (changed.text) out.push(changed);
      if (localEnd < runText.length) out.push({ ...run, text: runText.slice(localEnd) });
    }
    return out;
  }
  function applyLink({ url, text }) {
    if (!editingAllowed) return;
    const id = pendingBlockRef.current || activeBlockId;
    const el = id ? document.querySelector(`[data-block-editor="${id}"]`) : null;
    let targetId = id;
    let block = activeBlocks().find(row => row.id === targetId);
    const range = pendingRangeRef.current;
    const selectedCandidate = (range && !range.collapsed ? range.toString() : selectionString()).trim()
      || String(linkInitial?.text || '').trim();
    let start = null, end = null, selected = selectedCandidate;
    if (el && block?.runs && range && el.contains(range.commonAncestorContainer) && !range.collapsed) {
      const pre = document.createRange();
      pre.selectNodeContents(el);
      pre.setEnd(range.startContainer, range.startOffset);
      start = pre.toString().length;
      selected = range.toString();
      end = start + selected.length;
    }
    if (start === null && selectedCandidate) {
      if (!block?.runs || !runsText(block.runs).includes(selectedCandidate)) {
        block = activeBlocks().find(row => row.runs && runsText(row.runs).includes(selectedCandidate));
        targetId = block?.id;
      }
      if (block?.runs) {
        const fullText = runsText(block.runs);
        const index = fullText.indexOf(selectedCandidate);
        if (index >= 0) { start = index; end = index + selectedCandidate.length; selected = selectedCandidate; }
      }
    }
    if (block?.runs && start !== null && end !== null && end > start) {
      const replacement = text && text.trim() && text.trim() !== selected.trim() ? text.trim() : null;
      const nextRuns = mapRunsRange(block.runs, start, end, run => {
        if (replacement) return { ...run, text: replacement, href: url };
        return { ...run, href: url };
      });
      updateBlock(targetId, { runs: nextRuns }, true);
      setResetToken(value => value + 1);
      updateSelectionState();
      return;
    }
    const editable = focusEditorForSelection(id);
    if (!editable) return;
    try { document.execCommand('insertHTML', false, `<a href="${esc(url)}">${esc(text || url)}</a>`); }
    catch { return; }
    applyEditorRuns(editable, id, true);
    updateSelectionState();
  }
  function insertTextAtCaret(text) {
    if (!editingAllowed) return;
    const id = pendingBlockRef.current || activeBlockId;
    const el = id ? focusEditorForSelection(id) : null;
    if (el) {
      const before = el.textContent || '';
      try { document.execCommand('insertText', false, text); } catch { /* fall back to structured append */ }
      if ((el.textContent || '') !== before) { applyEditorRuns(el, id, true); updateSelectionState(); return; }
    }
    const targetId = id && activeBlocks().some(block => block.id === id) ? id : activeBlock?.id;
    const target = targetId ? activeBlocks().find(block => block.id === targetId) : null;
    if (target?.runs) {
      updateActiveBlocks(activeBlocks().map(block => block.id === targetId ? { ...block, runs: [...(block.runs || []), { text }] } : block), true);
      setResetToken(value => value + 1);
      return;
    }
    insertBlocks([newBlock('paragraph', text)]);
  }
  function updateSelectionState() {
    const selection = window.getSelection();
    const anchorNode = selection?.anchorNode;
    const anchorElement = anchorNode?.nodeType === 1 ? anchorNode : anchorNode?.parentElement;
    const editor = anchorElement?.closest?.('[data-block-editor]');
    const insideCanvas = Boolean(editor && editor.closest('.doc-canvas-wrap'));
    const hasEditorSelection = Boolean(insideCanvas && selection && !selection.isCollapsed && selection.toString().trim());
    if (insideCanvas && editor && selection?.rangeCount) {
      try {
        const range = selection.getRangeAt(0).cloneRange();
        pendingRangeRef.current = range;
        pendingBlockRef.current = editor.dataset.blockEditor;
        if (editor.contains(range.endContainer)) {
          const prefix = range.cloneRange();
          prefix.setStart(editor, 0);
          fieldAnchor.current = { id: editor.dataset.blockEditor, offset: prefix.toString().length };
        }
      } catch { /* ignore stale range */ }
    }
    const activeEl = document.activeElement;
    const editableFocus = Boolean(activeEl?.closest?.('.doc-canvas-wrap') && (activeEl.isContentEditable || activeEl.matches?.('input, textarea, select')));
    setSelectionFlags(previous => {
      const hasEditableTarget = Boolean(hasEditorSelection || pendingBlockRef.current || editableFocus);
      return previous.hasSelection === hasEditorSelection && previous.hasEditableTarget === hasEditableTarget ? previous : { hasSelection: hasEditorSelection, hasEditableTarget };
    });
    if (insideCanvas && editor) {
      const inline = {};
      try {
        for (const [key, cmd] of [['bold', 'bold'], ['italic', 'italic'], ['underline', 'underline'], ['strike', 'strikeThrough'], ['superscript', 'superscript'], ['subscript', 'subscript']]) inline[key] = document.queryCommandState(cmd);
      } catch { /* queryCommandState may be unavailable */ }
      inline.smallCaps = Boolean(anchorElement?.closest?.('span[style*="small-caps"], span[style*="font-variant"]'));
      setInlineState(previous => JSON.stringify(previous) === JSON.stringify(inline) ? previous : inline);
    } else {
      setInlineState(previous => Object.keys(previous).length ? {} : previous);
    }
  }
  async function copySelection(plain = false) {
    if (!selectionFlags.hasSelection) return;
    const selected = selectionString();
    if (!selected) return;
    try {
      if (plain) await navigator.clipboard.writeText(selected);
      else {
        const id = pendingBlockRef.current || activeBlockId;
        const el = id ? document.querySelector(`[data-block-editor="${id}"]`) : null;
        let html = '';
        const selection = window.getSelection();
        if (el && selection?.rangeCount && el.contains(selection.anchorNode)) {
          const range = selection.getRangeAt(0); const holder = document.createElement('div');
          holder.appendChild(range.cloneContents()); html = holder.innerHTML;
        }
        if (html && navigator.clipboard?.write && window.ClipboardItem) {
          await navigator.clipboard.write([new ClipboardItem({
            'text/plain': new Blob([selected], { type: 'text/plain' }),
            'text/html': new Blob([html], { type: 'text/html' }),
          })]);
        } else await navigator.clipboard.writeText(selected);
      }
      setSaveMessage(t('Copied'));
    } catch { setSaveMessage(t('Clipboard is not available in this browser.')); }
  }
  function deleteSelection() {
    if (!editingAllowed) return false;
    const id = pendingBlockRef.current || activeBlockId;
    const el = id ? document.querySelector(`[data-block-editor="${id}"]`) : null;
    const range = pendingRangeRef.current;
    if (!el || !range || !el.contains(range.commonAncestorContainer)) return false;
    el.focus({ preventScroll: true });
    const selection = window.getSelection();
    selection.removeAllRanges(); selection.addRange(range);
    try { document.execCommand('delete'); } catch { return false; }
    applyEditorRuns(el, id, true);
    updateSelectionState();
    return true;
  }
  function cutSelection() {
    if (!editingAllowed || !selectionFlags.hasSelection) return;
    void copySelection(false);
    deleteSelection();
  }
  async function pasteClipboard(plain = false) {
    if (!editingAllowed) return;
    const id = pendingBlockRef.current || activeBlockId;
    if (!id) return;
    try {
      let text = '';
      let html = '';
      if (navigator.clipboard?.read && !plain) {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          if (!html && item.types.includes('text/html')) { const blob = await item.getType('text/html'); html = await blob.text(); }
          if (!text && item.types.includes('text/plain')) { const blob = await item.getType('text/plain'); text = await blob.text(); }
          if (html && text) break;
        }
      } else if (navigator.clipboard?.readText) text = await navigator.clipboard.readText();
      if (!html && !text) return;
      const el = focusEditorForSelection(id);
      if (!el) return;
      if (html && !plain) {
        const safe = sanitizePastedHtml(html);
        if (safe) document.execCommand('insertHTML', false, safe);
        else if (text) document.execCommand('insertText', false, text.slice(0, 20000));
      } else {
        const clipboardText = text || html.replace(/<[^>]+>/g, ' ');
        document.execCommand('insertText', false, clipboardText.slice(0, 20000));
      }
      applyEditorRuns(el, id, true);
      updateSelectionState();
    } catch { setSaveMessage(t('Clipboard is not available. Use Ctrl/⌘+V to paste.')); }
  }
  function selectAll() {
    const activeEl = document.activeElement;
    if (activeEl?.closest?.('.doc-canvas-wrap') && activeEl.matches?.('input, textarea')) { activeEl.select(); updateSelectionState(); return; }
    const id = pendingBlockRef.current || activeBlockId;
    const el = id ? document.querySelector(`[data-block-editor="${id}"]`) : null;
    if (!el) return;
    el.focus({ preventScroll: true });
    const range = document.createRange(); range.selectNodeContents(el);
    const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range);
    updateSelectionState();
  }
  function openFind(show = true) {
    setFindOpen(Boolean(show)); setActiveMatch(0);
    requestAnimationFrame(() => { findInput.current?.focus(); findInput.current?.select(); });
  }
  function closeFind() { setFindOpen(false); findInput.current?.blur(); }
  function currentFindOptions() { return { ...findOptions, scope: findScope }; }
  function replaceAll() {
    if (!editingAllowed || !findText) return;
    const result = findDocumentText(contentRef.current, findText, replaceText, currentFindOptions());
    if (!result.count) return;
    setDocument(result.content); setResetToken(value => value + 1); setActiveMatch(0);
    setSaveMessage(t('Replaced {count} occurrences.', { count: result.count }));
  }
  function replaceOne() {
    if (!editingAllowed || !findText) return;
    const current = contentRef.current;
    const activeId = current.activeTabId || current.tabs?.[0]?.id;
    const targetTabs = findScope === 'current' ? current.tabs.filter(tab => tab.id === activeId) : current.tabs;
    for (const tab of targetTabs) {
      for (const block of tab.blocks || []) {
        const temp = { tabs: [{ id: 'find', title: 'Find', blocks: [block] }], activeTabId: 'find' };
        const result = findDocumentText(temp, findText, replaceText, { ...findOptions, scope: 'all' });
        if (!result.count) continue;
        const updated = result.content.blocks[0];
        const nextTabs = current.tabs.map(row => row.id === tab.id ? { ...row, blocks: row.blocks.map(cell => cell.id === block.id ? updated : cell) } : row);
        const next = { ...current, tabs: nextTabs };
        const active = nextTabs.find(row => row.id === next.activeTabId) || nextTabs[0];
        next.blocks = active.blocks;
        setDocument(next); setResetToken(value => value + 1);
        setSaveMessage(t('Replaced 1 occurrence.'));
        return;
      }
    }
  }
  function addAnotherMatch(direction) {
    if (!matchBlocks.length) return;
    setActiveMatch(index => (index + direction + matchBlocks.length) % matchBlocks.length);
  }
  function findAnchorFromSelection() {
    const id = pendingBlockRef.current || activeBlockId;
    if (!id) return null;
    const el = document.querySelector(`[data-block-editor="${id}"]`);
    return selectionAnchorFromEditor(id, el);
  }
  function openLinkDialog() {
    const selected = selectionString();
    let href = '';
    const selection = window.getSelection();
    if (selection?.anchorNode) {
      const anchor = (selection.anchorNode.nodeType === 1 ? selection.anchorNode : selection.anchorNode.parentElement)?.closest?.('a');
      if (anchor && anchor.closest?.('.doc-canvas-wrap')) href = anchor.getAttribute('href') || '';
    }
    setLinkInitial({ text: selected, url: href || 'https://', existing: Boolean(href) });
    setLinkOpen(true);
  }
  function commentAction() {
    if (!canComment) return;
    const anchor = findAnchorFromSelection();
    setCommentAnchor(anchor);
    setCommentsFilter('all');
    setPanel('comments');
  }
  function openHeaderFooter(section = '') {
    setHeaderDraft({ header: contentRef.current.header || '', footer: contentRef.current.footer || '', differentFirstPage: contentRef.current.differentFirstPage === true });
    setHeaderFooterFocus(['header', 'footer'].includes(section) ? section : '');
    setHeaderFooterOpen(true);
  }
  function applyHeaderFooter(event) {
    event.preventDefault();
    updateFields({ header: headerDraft.header.slice(0, 2000), footer: headerDraft.footer.slice(0, 2000), differentFirstPage: Boolean(headerDraft.differentFirstPage) });
    setHeaderFooterOpen(false);
  }
  function removeHeader() { if (editingAllowed) { updateFields({ header: '' }); setSaveMessage(t('Header removed')); } }
  function removeFooter() { if (editingAllowed) { updateFields({ footer: '' }); setSaveMessage(t('Footer removed')); } }
  function removePageNumbers() {
    if (!editingAllowed) return;
    updateFields({ pageNumberConfig: { ...(contentRef.current.pageNumberConfig || { position: 'footer', align: 'center', showOnFirstPage: true, format: '1' }), enabled: false } });
    setSaveMessage(t('Page numbers removed'));
  }
  function openPageNumbers() {
    setPageNumberDraft({ ...(contentRef.current.pageNumberConfig || { enabled: false, position: 'footer', align: 'center', showOnFirstPage: true, format: '1' }) });
    setPageNumbersOpen(true);
  }
  function applyPageNumbers(event) {
    event.preventDefault();
    updateFields({ pageNumberConfig: { ...pageNumberDraft, enabled: pageNumberDraft.enabled !== false } });
    setPageNumbersOpen(false);
  }
  function openWatermark() {
    const current = contentRef.current.watermark || { enabled: false, text: '', opacity: 0.08, rotation: -30, color: '#6e6e73' };
    setWatermarkDraft({ ...current });
    setWatermarkOpen(true);
  }
  function applyWatermark(event) {
    event.preventDefault();
    const text = watermarkDraft.text.trim().slice(0, 80);
    updateFields({ watermark: { ...watermarkDraft, text, enabled: Boolean(text) } });
    setWatermarkOpen(false);
  }
  function removeWatermark() {
    updateFields({ watermark: { ...watermarkDraft, enabled: false, text: '' } });
    setWatermarkOpen(false);
  }
  function openWordCount() {
    setWordCountDraft(whileTypingCount);
    setWordCountOpen(true);
  }
  function applyWordCount() {
    setWhileTypingCount(wordCountDraft);
    setWordCountOpen(false);
  }
  function openPageSetup(options = {}) {
    if (!editingAllowed) return;
    const current = contentRef.current;
    setPageDraft({
      pageless: current.pageless, orientation: current.orientation, paperSize: current.paperSize,
      margins: current.customMargins ? 'custom' : current.margins,
      customMargins: current.customMargins || MARGIN_PX[current.margins] || { ...MARGIN_PX.normal },
      pageColor: current.pageColor || '#ffffff',
      lineNumbers: normalizeLineNumbers(current.lineNumbers),
    });
    setPageSetupOpen(true);
    if (options?.focusLineNumbers) {
      requestAnimationFrame(() => {
        const section = document.getElementById('doc-line-number-options');
        section?.scrollIntoView({ block: 'nearest' });
        section?.querySelector('input')?.focus({ preventScroll: true });
      });
    }
  }
  function toggleLineNumbers() {
    if (!editingAllowed) return;
    const current = normalizeLineNumbers(contentRef.current?.lineNumbers);
    updateFields({ lineNumbers: { ...current, enabled: !current.enabled } });
  }
  function openLineNumberOptions() { openPageSetup({ focusLineNumbers: true }); }
  function applyPageSetup(event) {
    event.preventDefault();
    const custom = pageDraft.margins === 'custom' ? pageDraft.customMargins : undefined;
    updateFields({
      pageless: Boolean(pageDraft.pageless), orientation: pageDraft.orientation, paperSize: pageDraft.paperSize,
      margins: pageDraft.margins === 'custom' ? (contentRef.current.margins || 'normal') : pageDraft.margins,
      customMargins: custom, pageColor: pageDraft.pageColor || '#ffffff',
      lineNumbers: normalizeLineNumbers(pageDraft.lineNumbers),
    });
    setPageSetupOpen(false);
  }
  function updateRulerIndent(patch, phase = 'key') {
    if (!editingAllowed || !activeBlock) return;
    if (!(TEXT_TYPES.includes(activeBlock.type) || ['bullets', 'numbers', 'checklist'].includes(activeBlock.type))) return;
    if (phase === 'start') { pushUndoSnapshot(); return; }
    if (!patch || phase === 'end') return;
    updateBlock(activeBlock.id, patch, phase !== 'move');
  }
  function setCustomMargin(side, value) {
    const current = contentRef.current;
    const base = current.customMargins || MARGIN_PX[current.margins] || MARGIN_PX.normal;
    const next = { ...base, [side]: value };
    const updated = { ...current, customMargins: next };
    contentRef.current = updated; setContent(updated);
  }
  function openIndentationOptions() {
    if (!activeBlock) return;
    setIndentDraft({ left: activeBlock.leftIndent ?? (activeBlock.indent || 0) * 24, right: activeBlock.rightIndent || 0, first: activeBlock.firstLineIndent || 0 });
    setIndentationOpen(true);
  }
  function applyIndentation(event) {
    event.preventDefault();
    if (!activeBlock) { setIndentationOpen(false); return; }
    updateBlock(activeBlock.id, {
      leftIndent: Math.max(0, Math.min(288, Number(indentDraft.left) || 0)),
      rightIndent: Math.max(0, Math.min(288, Number(indentDraft.right) || 0)),
      firstLineIndent: Math.max(-96, Math.min(288, Number(indentDraft.first) || 0)),
    });
    setIndentationOpen(false);
  }
  function openBordersShading() {
    if (!activeBlock) return;
    setBordersDraft({
      border: Boolean(activeBlock.border), shading: activeBlock.shading || '',
      borderWidth: activeBlock.borderWidth || 1,
      borderStyle: activeBlock.borderStyle || 'solid',
      borderColor: activeBlock.borderColor || '#d2d2d7',
    });
    setBordersOpen(true);
  }
  function applyBorders(event) {
    event.preventDefault();
    if (!activeBlock) { setBordersOpen(false); return; }
    updateBlock(activeBlock.id, {
      border: Boolean(bordersDraft.border), shading: bordersDraft.shading || undefined,
      borderWidth: Boolean(bordersDraft.border) ? Math.max(1, Math.min(12, Number(bordersDraft.borderWidth) || 1)) : undefined,
      borderStyle: Boolean(bordersDraft.border) ? (['solid', 'dashed', 'dotted', 'double'].includes(bordersDraft.borderStyle) ? bordersDraft.borderStyle : 'solid') : undefined,
      borderColor: Boolean(bordersDraft.border) ? bordersDraft.borderColor : undefined,
    });
    setBordersOpen(false);
  }
  function openImageOptions() {
    if (!activeImage) return;
    setImageDraft({
      width: activeImage.width || 100, align: activeImage.align || 'center', alt: activeImage.alt || '', caption: activeImage.caption || '',
      rotation: normalizeImageRotation(activeImage.rotation), borderWidth: Number(activeImage.borderWidth) || 0,
      borderStyle: normalizeImageBorderStyle(activeImage.borderStyle), borderColor: activeImage.borderColor || '#dadce0',
      opacity: activeImage.opacity ?? 1, recolor: normalizeImageRecolor(activeImage.recolor),
      wrap: imageWrapOf(activeImage), ...imageAdjustmentsOf(activeImage), crop: normalizeImageCrop(activeImage.crop),
    });
    setImageOptionsOpen(true);
  }
  function applyImageOptions(event) {
    event.preventDefault();
    if (!activeImage) { setImageOptionsOpen(false); return; }
    const bounded = (value, fallback, min, max) => {
      const number = Number(value);
      return Number.isFinite(number) ? Math.max(min, Math.min(max, Math.round(number))) : fallback;
    };
    updateBlock(activeImage.id, {
      width: Math.max(10, Math.min(100, Number(imageDraft.width) || 100)),
      align: ['left', 'center', 'right'].includes(imageDraft.align) ? imageDraft.align : 'center',
      alt: imageDraft.alt.slice(0, 300), caption: imageDraft.caption.slice(0, 500),
      rotation: normalizeImageRotation(imageDraft.rotation),
      borderWidth: Math.max(0, Math.min(12, Math.round(Number(imageDraft.borderWidth) || 0))),
      borderStyle: normalizeImageBorderStyle(imageDraft.borderStyle),
      borderColor: /^#[0-9a-f]{6}$/i.test(String(imageDraft.borderColor || '')) ? imageDraft.borderColor : '#dadce0',
      opacity: Math.max(0.1, Math.min(1, Number(imageDraft.opacity) || 1)),
      recolor: normalizeImageRecolor(imageDraft.recolor),
      wrap: ['inline', 'left', 'right', 'break'].includes(imageDraft.wrap) ? imageDraft.wrap : 'inline',
      offsetX: bounded(imageDraft.offsetX, 0, -200, 200), offsetY: bounded(imageDraft.offsetY, 0, -200, 200),
      brightness: bounded(imageDraft.brightness, 100, 0, 200), contrast: bounded(imageDraft.contrast, 100, 0, 200),
      saturation: bounded(imageDraft.saturation, 100, 0, 200),
      crop: normalizeImageCrop(imageDraft.crop),
    });
    setImageOptionsOpen(false);
  }
  function openImageCrop() {
    if (!activeImage || !editingAllowed) return;
    setImageCropDraft(normalizeImageCrop(activeImage.crop));
    setImageCropOpen(true);
  }
  function applyImageCrop(event) {
    event.preventDefault();
    if (!activeImage) { setImageCropOpen(false); return; }
    updateBlock(activeImage.id, { crop: normalizeImageCrop(imageCropDraft) });
    setImageCropOpen(false);
  }
  function resetActiveImage() {
    if (!activeImage || !editingAllowed) return;
    updateBlock(activeImage.id, {
      crop: normalizeImageCrop({}), rotation: 0, offsetX: 0, offsetY: 0,
      brightness: 100, contrast: 100, saturation: 100,
      borderWidth: 0, borderStyle: 'solid', borderColor: '#dadce0', opacity: 1, recolor: 'none',
    });
  }
  function replaceImageUpload() {
    if (!activeImage || !editingAllowed) return;
    imageUploadTarget.current = activeImage.id; imageInput.current?.click();
  }
  function replaceImageFiles() {
    if (!activeImage || !editingAllowed) return;
    setImagePickerBlock(activeImage.id);
  }
  function replaceImageUrl() {
    if (!activeImage || !editingAllowed) return;
    setImageUrlDraft({ url: 'https://', alt: activeImage.alt || '', target: 'replace', blockId: activeImage.id });
    setImageUrlOpen(true);
  }
  function beginImageMove(event, block, captureEl = null) {
    if (!editingAllowed || !block || block.type !== 'image') return;
    event.preventDefault(); event.stopPropagation();
    const handle = captureEl || event.currentTarget;
    try { handle?.setPointerCapture?.(event.pointerId); } catch { /* pointer capture may be unavailable */ }
    const start = imageAdjustmentsOf(block);
    imageDragRef.current = {
      kind: 'move', blockId: block.id, block, startX: event.clientX, startY: event.clientY, scale: Math.max(0.25, pagesScale),
      startOffsetX: start.offsetX, startOffsetY: start.offsetY, preview: { offsetX: start.offsetX, offsetY: start.offsetY }, handle,
    };
    setActiveBlockId(block.id);
    setImageDrag({ blockId: block.id, kind: 'move', offsetX: start.offsetX, offsetY: start.offsetY, rotation: normalizeImageRotation(block.rotation) });
  }
  function beginImageRotate(event, block) {
    if (!editingAllowed || !block || block.type !== 'image') return;
    event.preventDefault(); event.stopPropagation();
    const handle = event.currentTarget;
    try { handle?.setPointerCapture?.(event.pointerId); } catch { /* pointer capture may be unavailable */ }
    const stage = handle.closest('.doc-image-stage');
    const rect = stage?.getBoundingClientRect();
    const center = { x: (rect?.left || 0) + (rect?.width || 0) / 2, y: (rect?.top || 0) + (rect?.height || 0) / 2 };
    const startAngle = Math.atan2(event.clientY - center.y, event.clientX - center.x) * 180 / Math.PI;
    const startRotation = normalizeImageRotation(block.rotation);
    imageDragRef.current = {
      kind: 'rotate', blockId: block.id, block, center, startAngle, startRotation, preview: startRotation, handle,
    };
    setActiveBlockId(block.id);
    const offsets = imageAdjustmentsOf(block);
    setImageDrag({ blockId: block.id, kind: 'rotate', offsetX: offsets.offsetX, offsetY: offsets.offsetY, rotation: startRotation });
  }
  function moveImageDrag(event) {
    const drag = imageDragRef.current;
    if (!drag) return;
    if (drag.kind === 'move') {
      const scale = drag.scale || 1;
      const offsets = imageDragOffset({ offsetX: drag.startOffsetX, offsetY: drag.startOffsetY }, (event.clientX - drag.startX) / scale, (event.clientY - drag.startY) / scale);
      drag.preview = offsets;
      setImageDrag(previous => previous && previous.blockId === drag.blockId ? { ...previous, ...offsets } : previous);
    } else {
      const currentAngle = Math.atan2(event.clientY - drag.center.y, event.clientX - drag.center.x) * 180 / Math.PI;
      const rotation = imageRotationFromPointer(drag.startRotation, drag.startAngle, currentAngle);
      drag.preview = rotation;
      setImageDrag(previous => previous && previous.blockId === drag.blockId ? { ...previous, rotation } : previous);
    }
  }
  function finishImageDrag(event, commit = true) {
    const drag = imageDragRef.current;
    if (!drag) return;
    imageDragRef.current = null;
    try { drag.handle?.releasePointerCapture?.(event.pointerId); } catch { /* ignore */ }
    setImageDrag(null);
    if (!commit) return;
    if (drag.kind === 'move') {
      const start = imageAdjustmentsOf(drag.block);
      if (drag.preview.offsetX === start.offsetX && drag.preview.offsetY === start.offsetY) return;
      pushUndoSnapshot();
      updateBlock(drag.blockId, { offsetX: drag.preview.offsetX, offsetY: drag.preview.offsetY }, false);
    } else {
      const start = normalizeImageRotation(drag.block.rotation);
      if (drag.preview === start) return;
      pushUndoSnapshot();
      updateBlock(drag.blockId, { rotation: drag.preview }, false);
    }
  }
  function imageHandleKeyDown(event, block, kind) {
    if (!editingAllowed) return;
    const step = event.shiftKey ? 16 : 4;
    if (kind === 'move' && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
      event.preventDefault(); event.stopPropagation();
      const current = imageAdjustmentsOf(block);
      const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
      const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
      const next = imageDragOffset(current, dx, dy);
      updateBlock(block.id, { offsetX: next.offsetX, offsetY: next.offsetY });
      return;
    }
    if (kind === 'rotate' && ['ArrowLeft', 'ArrowRight', 'Home', 'Delete', 'Backspace'].includes(event.key)) {
      event.preventDefault(); event.stopPropagation();
      if (event.key === 'Home' || event.key === 'Delete' || event.key === 'Backspace') {
        if (normalizeImageRotation(block.rotation) !== 0) updateBlock(block.id, { rotation: 0 });
        return;
      }
      const delta = (event.key === 'ArrowRight' ? 1 : -1) * (event.shiftKey ? 15 : 5);
      const next = normalizeImageRotation(normalizeImageRotation(block.rotation) + delta);
      if (next !== normalizeImageRotation(block.rotation)) updateBlock(block.id, { rotation: next });
    }
  }
  function resetImageRotation(event, block) {
    if (!editingAllowed) return;
    event.preventDefault(); event.stopPropagation();
    if (normalizeImageRotation(block.rotation) === 0) return;
    updateBlock(block.id, { rotation: 0 });
  }
  function deleteActiveImage() {
    if (activeImage && editingAllowed) removeBlock(activeImage.id);
  }
  function toggleTableHeader() {
    if (!activeTableBlock) return;
    updateBlock(activeTableBlock.id, { headerRow: !activeTableBlock.headerRow });
  }
  function cellSelectionForBlock(target) {
    if (!target) return null;
    if (activeTableBlock && target.id === activeTableBlock.id && activeCellRect) return activeCellRect;
    if (tableCell && tableCell.blockId === target.id) return { r1: tableCell.row, r2: tableCell.row, c1: tableCell.col, c2: tableCell.col };
    return null;
  }
  function tableStructurePatch(nextBlock) {
    return {
      rows: nextBlock.rows, merges: nextBlock.merges, colWidths: nextBlock.colWidths,
      rowHeights: nextBlock.rowHeights, cellStyles: nextBlock.cellStyles, tableStyle: nextBlock.tableStyle,
    };
  }
  function distributeActiveTableRows() {
    if (!editingAllowed || !activeTableBlock) return;
    const range = activeTableRect && activeTableRect.r2 > activeTableRect.r1 ? activeTableRect : null;
    const next = distributeTableRows(activeTableBlock, range);
    if (next === activeTableBlock) return;
    updateBlock(activeTableBlock.id, tableStructurePatch(next));
    setResetToken(value => value + 1);
    setSaveMessage(t('Rows distributed'));
  }
  function distributeActiveTableCols() {
    if (!editingAllowed || !activeTableBlock) return;
    const range = activeTableRect && activeTableRect.c2 > activeTableRect.c1 ? activeTableRect : null;
    const next = distributeTableColumns(activeTableBlock, range);
    if (next === activeTableBlock) return;
    updateBlock(activeTableBlock.id, tableStructurePatch(next));
    setResetToken(value => value + 1);
    setSaveMessage(t('Columns distributed'));
  }
  function tableEdit(action) {
    if (!editingAllowed || !activeTableBlock || !tableCell) return;
    if (action === 'deleteTable') { removeBlock(activeTableBlock.id); setTableCell(null); setTableRange(null); setResetToken(value => value + 1); return; }
    const result = editTableStructure(activeTableBlock, action, tableCell.row, tableCell.col);
    if (!result) return;
    updateBlock(activeTableBlock.id, tableStructurePatch(result.block));
    setTableCell({ blockId: activeTableBlock.id, row: result.cell.row, col: result.cell.col });
    setTableRange({ blockId: activeTableBlock.id, start: { row: result.cell.row, col: result.cell.col }, end: { row: result.cell.row, col: result.cell.col } });
    setResetToken(value => value + 1);
  }
  function mergeSelectedCells() {
    if (!editingAllowed || !activeTableBlock || !activeTableRect) return;
    if (activeTableRect.r1 === activeTableRect.r2 && activeTableRect.c1 === activeTableRect.c2) return;
    const next = mergeTableSelection(activeTableBlock, { r: activeTableRect.r1, c: activeTableRect.c1 }, { r: activeTableRect.r2, c: activeTableRect.c2 });
    if (next === activeTableBlock) { setSaveMessage(t('Table merges cannot overlap partially.')); return; }
    updateBlock(activeTableBlock.id, { rows: next.rows, merges: next.merges, cellStyles: next.cellStyles });
    setTableCell({ blockId: activeTableBlock.id, row: activeTableRect.r1, col: activeTableRect.c1 });
    setTableRange({ blockId: activeTableBlock.id, start: { row: activeTableRect.r1, col: activeTableRect.c1 }, end: { row: activeTableRect.r1, col: activeTableRect.c1 } });
    setResetToken(value => value + 1);
  }
  function unmergeSelectedCells() {
    if (!editingAllowed || !activeTableBlock || !tableCell) return;
    const merges = normalizeTableMerges(activeTableBlock);
    const merge = activeTableMerge || (activeTableRect ? merges.find(item => item.r <= activeTableRect.r2 && item.r + item.rs - 1 >= activeTableRect.r1 && item.c <= activeTableRect.c2 && item.c + item.cs - 1 >= activeTableRect.c1) : null);
    if (!merge) return;
    const next = unmergeTableCell(activeTableBlock, merge.r, merge.c);
    updateBlock(activeTableBlock.id, { merges: next.merges, cellStyles: next.cellStyles });
    setTableCell({ blockId: activeTableBlock.id, row: merge.r, col: merge.c });
    setTableRange({ blockId: activeTableBlock.id, start: { row: merge.r, col: merge.c }, end: { row: merge.r, col: merge.c } });
    setResetToken(value => value + 1);
  }
  function applySelectedCellStyle(patch) {
    if (!editingAllowed || !activeTableBlock || !activeCellRect) return;
    const next = applyTableCellStyle(activeTableBlock, activeCellRect, patch);
    updateBlock(activeTableBlock.id, { cellStyles: next.cellStyles });
  }
  function toggleSelectedCellFlag(flag) {
    if (!editingAllowed || !activeTableBlock || !activeCellRect) return;
    const next = toggleTableCellFlag(activeTableBlock, activeCellRect, flag);
    updateBlock(activeTableBlock.id, { cellStyles: next.cellStyles });
  }
  function clearSelectedCellStyles() {
    if (!editingAllowed || !activeTableBlock || !activeCellRect) return;
    const next = clearTableCellStyles(activeTableBlock, activeCellRect);
    updateBlock(activeTableBlock.id, { cellStyles: next.cellStyles });
  }
  function beginTableColResize(event, block, boundary) {
    if (!editingAllowed) return;
    event.preventDefault(); event.stopPropagation();
    const tableEl = event.currentTarget.closest('table');
    const rect = tableEl?.getBoundingClientRect();
    const startWidths = tableColWidths(block);
    const handle = event.currentTarget;
    try { handle.setPointerCapture?.(event.pointerId); } catch { /* pointer capture may be unavailable */ }
    tableResizeRef.current = {
      kind: 'col', blockId: block.id, index: boundary, block, startX: event.clientX,
      tableWidth: Math.max(120, rect?.width || 600), startWidths, preview: startWidths, handle,
    };
    setActiveBlockId(block.id);
    setTableResize({ blockId: block.id, kind: 'col', index: boundary, widths: startWidths, heights: tableRowHeights(block) });
  }
  function beginTableRowResize(event, block, rowIndex) {
    if (!editingAllowed) return;
    event.preventDefault(); event.stopPropagation();
    const rowEl = event.currentTarget.closest('tr');
    const startHeights = tableRowHeights(block);
    const measured = Math.round((rowEl?.getBoundingClientRect().height || 44) / Math.max(0.25, pagesScale));
    const startHeight = startHeights[rowIndex] || Math.max(40, Math.min(1200, measured));
    const baseline = startHeights.slice();
    baseline[rowIndex] = startHeight;
    const handle = event.currentTarget;
    try { handle.setPointerCapture?.(event.pointerId); } catch { /* pointer capture may be unavailable */ }
    tableResizeRef.current = {
      kind: 'row', blockId: block.id, index: rowIndex, block, startY: event.clientY, scale: pagesScale,
      startHeights, baselineHeights: baseline, startHeight, preview: baseline, handle,
    };
    setActiveBlockId(block.id);
    setTableResize({ blockId: block.id, kind: 'row', index: rowIndex, widths: tableColWidths(block), heights: baseline });
  }
  function moveTableResize(event) {
    const drag = tableResizeRef.current;
    if (!drag) return;
    if (drag.kind === 'col') {
      const deltaPct = ((event.clientX - drag.startX) / Math.max(120, drag.tableWidth)) * 100;
      const preview = resizeTableColumn({ ...drag.block, colWidths: drag.startWidths }, drag.index, deltaPct).colWidths;
      drag.preview = preview;
      setTableResize(previous => previous && previous.blockId === drag.blockId ? { ...previous, widths: preview } : previous);
      return;
    }
    const deltaPx = (event.clientY - drag.startY) / Math.max(0.25, drag.scale || 1);
    const next = Math.max(40, Math.min(1200, Math.round(drag.startHeight + deltaPx)));
    const preview = drag.baselineHeights.slice();
    preview[drag.index] = next;
    drag.preview = preview;
    setTableResize(previous => previous && previous.blockId === drag.blockId ? { ...previous, heights: preview } : previous);
  }
  function finishTableResize(event, commit = true) {
    const drag = tableResizeRef.current;
    if (!drag) return;
    tableResizeRef.current = null;
    try { drag.handle?.releasePointerCapture?.(event.pointerId); } catch { /* ignore */ }
    setTableResize(null);
    if (!commit) return;
    if (drag.kind === 'col') {
      const changed = drag.preview.some((width, index) => Math.abs(width - drag.startWidths[index]) > 0.05);
      if (!changed) return;
      pushUndoSnapshot();
      updateBlock(drag.blockId, { colWidths: drag.preview }, false);
      return;
    }
    const changed = drag.preview.some((height, index) => height !== drag.baselineHeights[index]);
    if (!changed) return;
    const next = setTableRowHeight({ ...drag.block, rowHeights: drag.startHeights }, drag.index, drag.preview[drag.index]);
    pushUndoSnapshot();
    updateBlock(drag.blockId, { rowHeights: next.rowHeights }, false);
  }
  function tableColKeyDown(event, block, boundary) {
    if (!editingAllowed) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault(); event.stopPropagation();
      const delta = (event.key === 'ArrowRight' ? 1 : -1) * (event.shiftKey ? 5 : 1);
      const next = resizeTableColumn(block, boundary, delta);
      updateBlock(block.id, { colWidths: next.colWidths });
    } else if (event.key === 'Home' || event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault(); event.stopPropagation();
      const next = resetTableColumnWidths(block);
      updateBlock(block.id, { colWidths: next.colWidths });
    }
  }
  function resetTableColumnWidthAt(event, block) {
    if (!editingAllowed) return;
    event.preventDefault(); event.stopPropagation();
    const next = resetTableColumnWidths(block);
    updateBlock(block.id, { colWidths: next.colWidths });
  }
  function tableRowKeyDown(event, block, rowIndex) {
    if (!editingAllowed) return;
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault(); event.stopPropagation();
      const step = (event.key === 'ArrowDown' ? 1 : -1) * (event.shiftKey ? 24 : 8);
      const current = tableRowHeights(block)[rowIndex] || 44;
      const next = setTableRowHeight(block, rowIndex, current + step);
      updateBlock(block.id, { rowHeights: next.rowHeights });
    } else if (event.key === 'Home' || event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault(); event.stopPropagation();
      const next = resetTableRowHeight(block, rowIndex);
      updateBlock(block.id, { rowHeights: next.rowHeights });
    }
  }
  function resetTableRowHeightAt(event, block, rowIndex) {
    if (!editingAllowed) return;
    event.preventDefault(); event.stopPropagation();
    const next = resetTableRowHeight(block, rowIndex);
    updateBlock(block.id, { rowHeights: next.rowHeights });
  }
  function openTableOptions(target = activeTableBlock) {
    if (!editingAllowed || !target) return;
    setActiveBlockId(target.id);
    const style = tableStyleOf(target);
    const selection = cellSelectionForBlock(target);
    const firstStyle = selection ? tableCellStyleAt(target, selection.r1, selection.c1) : {};
    const sideDraft = {};
    for (const side of TABLE_BORDER_SIDES) {
      const override = style.borders?.[side];
      sideDraft[side] = override ? {
        style: override.style || style.borderStyle, width: override.width ?? style.borderWidth,
        color: override.color || style.borderColor,
      } : { style: '', width: style.borderWidth, color: style.borderColor };
    }
    setTableDraft({
      ...style,
      borders: sideDraft,
      colWidths: tableColWidths(target),
      rowHeights: tableRowHeights(target),
      resetColWidths: false,
      hasCellSelection: Boolean(selection),
      cellBorderColor: firstStyle.borderColor || style.borderColor,
      cellBorderWidth: firstStyle.borderWidth ?? style.borderWidth,
      cellBorderStyle: normalizeImageBorderStyle(firstStyle.borderStyle || style.borderStyle),
      cellFormatDirty: false,
    });
    setTableOptionsOpen(true);
  }
  function applyTableOptions(event) {
    event.preventDefault();
    const target = activeTableBlock || (activeBlock?.type === 'table' ? activeBlock : null);
    if (!target) { setTableOptionsOpen(false); return; }
    const borders = {};
    for (const side of TABLE_BORDER_SIDES) {
      const sideDraft = tableDraft.borders?.[side];
      if (!sideDraft || !sideDraft.style) continue;
      borders[side] = sideDraft.style === 'none'
        ? { width: 0, style: 'solid', color: sideDraft.color || tableDraft.borderColor }
        : { width: Math.max(0, Math.min(12, Number(sideDraft.width) || Number(tableDraft.borderWidth) || 1)), style: sideDraft.style, color: sideDraft.color || tableDraft.borderColor };
    }
    const style = tableStyleOf({
      tableStyle: {
        borderColor: tableDraft.borderColor, borderWidth: tableDraft.borderWidth, borderStyle: tableDraft.borderStyle,
        borders,
        cellBackground: tableDraft.cellBackground,
        headerBackground: tableDraft.headerBackground, headerColor: tableDraft.headerColor,
        cellPadding: tableDraft.cellPadding, verticalAlign: tableDraft.verticalAlign,
      },
    });
    let next = { ...target, tableStyle: style };
    const colCount = target.rows?.[0]?.length || 0;
    if (tableDraft.resetColWidths) delete next.colWidths;
    else next.colWidths = normalizeTableColWidths(tableDraft.colWidths || [], colCount);
    const heights = normalizeTableRowHeights(tableDraft.rowHeights || [], target.rows?.length || 0);
    if (heights.some(Boolean)) next.rowHeights = heights; else delete next.rowHeights;
    const selection = tableDraft.hasCellSelection ? cellSelectionForBlock(target) : null;
    if (tableDraft.cellFormatDirty && selection) {
      next = applyTableCellStyle(next, selection, {
        borderColor: tableDraft.cellBorderColor, borderWidth: tableDraft.cellBorderWidth, borderStyle: tableDraft.cellBorderStyle,
      });
    }
    updateBlock(target.id, tableStructurePatch(next));
    setTableOptionsOpen(false);
  }
  function clearDialogCellFormatting() {
    const target = activeTableBlock || (activeBlock?.type === 'table' ? activeBlock : null);
    const selection = target && tableDraft.hasCellSelection ? cellSelectionForBlock(target) : null;
    if (!editingAllowed || !target || !selection) return;
    const next = clearTableCellStyles(target, selection);
    updateBlock(target.id, { cellStyles: next.cellStyles });
    setTableOptionsOpen(false);
  }
  function tableSort(direction) {
    if (!editingAllowed || !activeTableBlock || !tableCell) return;
    const col = Math.min(tableCell.col, Math.max(0, (activeTableBlock.rows?.[0]?.length || 1) - 1));
    const sorted = sortTableBlock(activeTableBlock, col, direction);
    updateBlock(activeTableBlock.id, {
      rows: sorted.rows, merges: sorted.merges, cellStyles: sorted.cellStyles, rowHeights: sorted.rowHeights,
    });
    setTableRange(null);
    setResetToken(value => value + 1);
    setSaveMessage(t('Table sorted'));
  }
  function cellInput(block, row, col, value, label, inputStyle = null) {
    return <input key={`${block.id}:${row}:${col}`} value={value} disabled={!editingAllowed} aria-label={label}
      data-table-cell={`${block.id}:${row}:${col}`} style={inputStyle || undefined}
      onMouseDown={event => {
        if (!editingAllowed) return;
        if (event.shiftKey && tableRange?.blockId === block.id) setTableRange({ blockId: block.id, start: tableRange.start, end: { row, col } });
        else setTableRange({ blockId: block.id, start: { row, col }, end: { row, col } });
        setTableCell({ blockId: block.id, row, col });
        beginEdit(block.id);
      }}
      onFocus={() => {
        setTableCell({ blockId: block.id, row, col });
        if (tableRange?.blockId !== block.id) setTableRange({ blockId: block.id, start: { row, col }, end: { row, col } });
        beginEdit(block.id);
      }}
      onBlur={endEdit}
      onChange={event => updateBlock(block.id, { rows: block.rows.map((r, ri) => ri === row ? r.map((c, ci) => ci === col ? event.target.value : c) : r) }, false)}
      onKeyDown={event => {
        if (event.key !== 'Tab') return;
        event.preventDefault();
        const flat = tableRenderRows(block).flat();
        const position = flat.findIndex(item => item.r === row && item.c === col);
        const next = flat[position + (event.shiftKey ? -1 : 1)];
        if (!next) {
          if (event.shiftKey || !editingAllowed) return;
          const rows = [...block.rows, block.rows[0].map(() => '')];
          updateBlock(block.id, { rows });
          requestAnimationFrame(() => {
            const target = document.querySelector(`[data-table-cell="${block.id}:${rows.length - 1}:0"]`);
            target?.focus(); target?.select?.();
          });
          return;
        }
        requestAnimationFrame(() => {
          const target = document.querySelector(`[data-table-cell="${block.id}:${next.r}:${next.c}"]`);
          target?.focus(); target?.select?.();
        });
      }} />;
  }
  function toggleSpellcheck() { setSpellcheck(value => !value); }
  function showSuggestions() { setCommentsFilter('suggestions'); setPanel('comments'); }
  function acceptSuggestionContent(sourceContent, comment) {
    if (!comment.blockId) throw Error(t('The block for this suggestion is no longer available.'));
    const anchor = parseCommentAnchor(comment.blockId);
    const raw = String(comment.body || '').trim();
    if (!raw) throw Error(t('Suggestion could not be applied.'));
    let targetTab = null, targetIndex = -1;
    for (const tab of sourceContent.tabs) {
      const idx = (tab.blocks || []).findIndex(block => block.id === anchor.blockId);
      if (idx >= 0) { targetTab = tab; targetIndex = idx; break; }
    }
    if (!targetTab || targetIndex < 0) throw Error(t('The block for this suggestion is no longer available.'));
    const block = targetTab.blocks[targetIndex], nextBlock = { ...block };
    if (['paragraph', 'heading1', 'heading2', 'heading3'].includes(block.type)) nextBlock.runs = textRuns(raw);
    else if (block.type === 'code') nextBlock.code = raw;
    else if (block.type === 'math') nextBlock.text = raw;
    else if (block.type === 'bookmark') nextBlock.title = raw;
    else if (block.type === 'image') nextBlock.caption = raw;
    else if (['bullets', 'numbers', 'checklist'].includes(block.type)) nextBlock.items = raw.split('\n').map(line => ({ text: line, done: false }));
    else throw Error(t('This block type cannot accept a text suggestion yet.'));
    const tabs = sourceContent.tabs.map(tab => tab.id === targetTab.id ? { ...tab, blocks: tab.blocks.map(row => row.id === block.id ? nextBlock : row) } : tab);
    const active = tabs.find(tab => tab.id === sourceContent.activeTabId) || tabs[0];
    return { ...sourceContent, tabs, blocks: active.blocks };
  }
  function applyServerDocument(result, previous = null) {
    if (!result?.content) return;
    const normalized = normalizeDocumentContent(result.content);
    if (previous && JSON.stringify(previous) !== JSON.stringify(normalized)) {
      setUndoStack(stack => [...stack.slice(-29), previous]);
      setRedoStack([]);
    }
    contentRef.current = normalized; setContent(normalized);
    const nextRevision = Number(result.revision) || revisionRef.current;
    revisionRef.current = nextRevision; setRevision(nextRevision);
    const json = JSON.stringify(normalized);
    lastSavedRef.current = json; setLastSavedJson(json);
    blockedRef.current = false; setSaveState('saved'); setLastSavedAt(result.updatedAt || new Date().toISOString());
    const { comment: _comment, ...detail } = result;
    queryClient.setQueryData([...queryRoot, 'apps', 'item', itemId], { ...detail, content: normalized, item: detail.item || queryItem });
    setResetToken(value => value + 1);
  }
  function rethrowSuggestionError(cause) {
    if (cause?.code === 'revision_conflict') {
      blockedRef.current = true; setSaveState('conflict');
      setSaveMessage(t('This document changed elsewhere. Reload the latest version or save a copy before continuing.'));
    }
    throw cause;
  }
  async function acceptSuggestion(comment) {
    if (!canEdit) return;
    if (dataCapabilities.suggestionAccept === true) {
      const previous = contentRef.current;
      try {
        const result = await client.acceptSuggestion(comment.id, revisionRef.current);
        applyServerDocument(result, previous);
        await queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps', 'comments', itemId] });
        setSaveMessage(t('Suggestion applied.'));
        return;
      } catch (cause) { rethrowSuggestionError(cause); }
    }
    const next = acceptSuggestionContent(contentRef.current, comment);
    setDocument(next); await client.resolveComment(comment.id, true);
    setSaveMessage(t('Suggestion applied.')); setResetToken(value => value + 1);
  }
  async function rejectSuggestion(comment) {
    await client.resolveComment(comment.id, true);
    setSaveMessage(t('Suggestion dismissed.'));
  }
  function createInlineSuggestion(blockId, proposedRuns) {
    if (!suggesting || !canEdit || !contentRef.current) return;
    const block = activeBlocks().find(row => row.id === blockId);
    if (!block || !TEXT_TYPES.includes(block.type)) return;
    if ((contentRef.current.inlineSuggestions || []).some(suggestion => suggestion.blockId === blockId)) {
      setSaveMessage(t('Resolve the existing suggestion on this block first.'));
      return;
    }
    const originalRuns = (block.runs || [{ text: '' }]).map(run => ({ ...run }));
    const proposed = (proposedRuns || []).filter(run => run && typeof run.text === 'string').map(run => ({ ...run }));
    if (JSON.stringify(originalRuns.map(({ text }) => text)) === JSON.stringify(proposed.map(({ text }) => text)) && JSON.stringify(originalRuns) === JSON.stringify(proposed)) return;
    const suggestion = {
      id: crypto.randomUUID(), blockId, originalRuns, proposedRuns: proposed.length ? proposed : [{ text: '' }],
      authorUid: account?.id || '', authorEmail: account?.email || '', createdAt: new Date().toISOString(),
    };
    setDocument({ ...contentRef.current, inlineSuggestions: [...(contentRef.current.inlineSuggestions || []), suggestion] });
    setCommentsFilter('all'); setPanel('comments');
    setSaveMessage(t('Suggestion added. Review, accept or reject it in Comments.'));
    setResetToken(value => value + 1);
  }
  function applyInlineSuggestionContent(sourceContent, suggestion) {
    const tabs = (sourceContent.tabs || []).map(tab => ({
      ...tab,
      blocks: (tab.blocks || []).map(block => block.id === suggestion.blockId ? { ...block, runs: (suggestion.proposedRuns || [{ text: '' }]).map(run => ({ ...run })) } : block),
    }));
    const active = tabs.find(tab => tab.id === sourceContent.activeTabId) || tabs[0];
    return {
      ...sourceContent, tabs, blocks: active?.blocks || sourceContent.blocks || [],
      inlineSuggestions: (sourceContent.inlineSuggestions || []).filter(row => row.id !== suggestion.id),
    };
  }
  async function decideInlineSuggestionOnServer(suggestion, decision) {
    if (!canEdit || !contentRef.current || !suggestion) return false;
    if (dataCapabilities.inlineSuggestions !== true) return false;
    const previous = contentRef.current;
    try {
      const result = await client.decideInlineSuggestion(itemId, suggestion.id, decision, revisionRef.current);
      applyServerDocument(result, previous);
      await queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps', 'comments', itemId] });
      setSaveMessage(t(decision === 'accept' ? 'Suggestion accepted.' : 'Suggestion rejected.'));
      return true;
    } catch (cause) { rethrowSuggestionError(cause); return false; }
  }
  async function acceptInlineSuggestion(suggestion) {
    if (!canEdit || !contentRef.current || !suggestion) return;
    if (dataCapabilities.inlineSuggestions === true) { await decideInlineSuggestionOnServer(suggestion, 'accept'); return; }
    const next = applyInlineSuggestionContent(contentRef.current, suggestion);
    setDocument(next);
    setSaveMessage(t('Suggestion accepted.'));
    setResetToken(value => value + 1);
  }
  async function rejectInlineSuggestion(suggestion) {
    if (!canEdit || !contentRef.current || !suggestion) return;
    if (dataCapabilities.inlineSuggestions === true) { await decideInlineSuggestionOnServer(suggestion, 'reject'); return; }
    setDocument({ ...contentRef.current, inlineSuggestions: (contentRef.current.inlineSuggestions || []).filter(row => row.id !== suggestion.id) });
    setSaveMessage(t('Suggestion rejected.'));
    setResetToken(value => value + 1);
  }
  function focusInlineSuggestion(suggestion) {
    if (suggestion?.blockId) jumpToBlock(suggestion.blockId);
  }
  async function acceptAllSuggestions() {
    if (!canEdit) return;
    const inline = contentRef.current?.inlineSuggestions || [];
    if (!openSuggestions.length && !inline.length) return;
    if (dataCapabilities.suggestionAccept === true) {
      const previous = contentRef.current;
      try {
        for (const comment of openSuggestions) {
          const result = await client.acceptSuggestion(comment.id, revisionRef.current);
          applyServerDocument(result, null);
        }
        for (const suggestion of inline) {
          const result = await client.decideInlineSuggestion(itemId, suggestion.id, 'accept', revisionRef.current);
          applyServerDocument(result, null);
        }
      } catch (cause) { rethrowSuggestionError(cause); }
      if (JSON.stringify(previous) !== JSON.stringify(contentRef.current)) {
        setUndoStack(stack => [...stack.slice(-29), previous]); setRedoStack([]);
      }
      await queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps', 'comments', itemId] });
      setSaveMessage(t('All suggestions applied.'));
      return;
    }
    let next = contentRef.current;
    for (const comment of openSuggestions) { next = acceptSuggestionContent(next, comment); await client.resolveComment(comment.id, true); }
    for (const suggestion of inline) next = applyInlineSuggestionContent(next, suggestion);
    setDocument(next); setResetToken(value => value + 1); setSaveMessage(t('All suggestions applied.'));
  }
  async function rejectAllSuggestions() {
    if (!canEdit) return;
    const inline = contentRef.current?.inlineSuggestions || [];
    if (!openSuggestions.length && !inline.length) return;
    if (dataCapabilities.suggestionAccept === true || dataCapabilities.inlineSuggestions === true) {
      const previous = contentRef.current;
      try {
        await Promise.all(openSuggestions.map(comment => client.resolveComment(comment.id, true)));
        for (const suggestion of inline) {
          const result = await client.decideInlineSuggestion(itemId, suggestion.id, 'reject', revisionRef.current);
          applyServerDocument(result, null);
        }
      } catch (cause) { rethrowSuggestionError(cause); }
      if (JSON.stringify(previous) !== JSON.stringify(contentRef.current)) {
        setUndoStack(stack => [...stack.slice(-29), previous]); setRedoStack([]);
      }
      await queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps', 'comments', itemId] });
      setSaveMessage(t('All suggestions dismissed.'));
      return;
    }
    await Promise.all(openSuggestions.map(comment => client.resolveComment(comment.id, true)));
    if (inline.length) setDocument({ ...contentRef.current, inlineSuggestions: [] });
    setSaveMessage(t('All suggestions dismissed.'));
  }
  function describeBlock(id) {
    for (const tab of contentRef.current?.tabs || []) {
      const block = (tab.blocks || []).find(row => row.id === id);
      if (block) return blockLabel(block, 72);
    }
    return '';
  }
  function jumpToBlock(id) {
    setActiveBlockId(id);
    const el = document.querySelector(`[data-doc-block="${id}"]`);
    const reduced = el?.closest('[data-motion="reduced"]') || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el?.scrollIntoView({ behavior: reduced ? 'instant' : 'smooth', block: 'center' });
  }
  function focusAnchor(anchor) {
    if (!anchor?.blockId) return;
    jumpToBlock(anchor.blockId);
    if (!anchor.ranged) return;
    const el = document.querySelector(`[data-block-editor="${anchor.blockId}"]`);
    const range = rangeFromOffsets(el, anchor.start, anchor.end);
    if (range && el) {
      el.focus({ preventScroll: true });
      const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range);
      pendingRangeRef.current = range.cloneRange(); pendingBlockRef.current = anchor.blockId;
    }
  }
  function openMarginThread(card) {
    if (!card) return;
    setActiveMarginCard(card.id);
    if (card.blockId) {
      if (card.ranged && card.anchorStart !== null && card.anchorEnd !== null) focusAnchor({ blockId: card.blockId, start: card.anchorStart, end: card.anchorEnd, quote: card.quote, ranged: true });
      else jumpToBlock(card.blockId);
    }
    setCommentsFilter(card.resolved ? 'resolved' : card.kind === 'suggestion' ? 'suggestions' : 'all');
    setPanel('comments');
  }
  async function resolveMarginCard(card) {
    if (!card?.commentId || marginBusyId) return;
    setMarginBusyId(card.id);
    try {
      await client.resolveComment(card.commentId, !card.resolved);
      await queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps', 'comments', itemId] });
      setSaveMessage(t(card.resolved ? 'Comment reopened.' : 'Comment resolved.'));
    } catch (cause) {
      setSaveMessage(cause?.message || t('Comment could not be updated.'));
    } finally { setMarginBusyId(''); }
  }
  async function acceptMarginCard(card) {
    if (!card || marginBusyId) return;
    setMarginBusyId(card.id);
    try {
      if (card.source === 'inline') {
        const suggestion = inlineSuggestionMap.get(card.suggestionId);
        if (!suggestion) throw Error(t('Suggestion could not be applied.'));
        await acceptInlineSuggestion(suggestion);
      } else {
        const comment = commentById.get(card.commentId);
        if (!comment) throw Error(t('Suggestion could not be applied.'));
        await acceptSuggestion(comment);
      }
      await queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps', 'comments', itemId] });
    } catch (cause) {
      setSaveMessage(cause?.message || t('Suggestion could not be applied.'));
    } finally { setMarginBusyId(''); }
  }
  async function rejectMarginCard(card) {
    if (!card || marginBusyId) return;
    setMarginBusyId(card.id);
    try {
      if (card.source === 'inline') {
        const suggestion = inlineSuggestionMap.get(card.suggestionId);
        if (!suggestion) throw Error(t('Suggestion could not be applied.'));
        await rejectInlineSuggestion(suggestion);
      } else {
        const comment = commentById.get(card.commentId);
        if (!comment) throw Error(t('Suggestion could not be applied.'));
        await rejectSuggestion(comment);
      }
      await queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps', 'comments', itemId] });
    } catch (cause) {
      setSaveMessage(cause?.message || t('Suggestion could not be dismissed.'));
    } finally { setMarginBusyId(''); }
  }
  function measureMarginRail() {
    const wrap = canvasWrapRef.current;
    const hasAny = allComments.length > 0 || (content?.inlineSuggestions || []).length > 0;
    if (!wrap || !content || panel === 'comments' || !hasAny) {
      setMarginLayout(previous => previous.visible ? HIDDEN_MARGIN_LAYOUT : previous);
      return;
    }
    const canvasRect = wrap.getBoundingClientRect();
    const pagesEl = wrap.querySelector('.doc-pages');
    const scrollEl = wrap.querySelector('.doc-canvas-scroll');
    const anyPage = pagesEl?.querySelector('.doc-page');
    if (!pagesEl || !anyPage || canvasRect.width <= 0) {
      setMarginLayout(previous => previous.visible ? HIDDEN_MARGIN_LAYOUT : previous);
      return;
    }
    const mobile = typeof window !== 'undefined' && window.matchMedia?.('(max-width: 640px)').matches;
    const pageRect = anyPage.getBoundingClientRect();
    // Google Docs anchors comment cards in the right gutter outside the paper,
    // with a short connector back to the highlighted text.
    const pageRightLocal = pageRect.right - canvasRect.left;
    const left = Math.max(8, Math.round(pageRightLocal + 12));
    const available = (canvasRect.width - 8) - left;
    if (mobile || available < MARGIN_RAIL_MIN_WIDTH) {
      setMarginLayout(previous => previous.visible ? HIDDEN_MARGIN_LAYOUT : previous);
      return;
    }
    const width = Math.min(280, Math.floor(available));
    if (marginCards.length === 0) {
      const next = { visible: true, left, width, positions: {}, totalHeight: 8, spacer: 0 };
      setMarginLayout(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
      return;
    }
    const entries = [];
    for (const card of marginCards) {
      let anchorTop = 8;
      if (card.blockId) {
        const block = pagesEl.querySelector(`[data-doc-block="${attrSelectorValue(card.blockId)}"]`);
        if (block) {
          let rect = block.getBoundingClientRect();
          if (card.ranged && card.anchorStart !== null && card.anchorEnd !== null) {
            const editor = block.querySelector('[data-block-editor]') || block.querySelector('.doc-rich');
            const range = rangeFromOffsets(editor, card.anchorStart, card.anchorEnd);
            const rects = range?.getClientRects?.();
            if (rects && rects.length) rect = rects[0];
          }
          anchorTop = rect.top - canvasRect.top;
        }
      }
      const cardEl = marginRailRef.current?.querySelector(`[data-card-id="${attrSelectorValue(card.id)}"]`);
      const measuredHeight = cardEl ? cardEl.getBoundingClientRect().height : 0;
      entries.push({ id: card.id, top: anchorTop, height: measuredHeight > 0 ? measuredHeight : estimateMarginCardHeight(card, width) });
    }
    const stack = stackMarginCards(entries, { gap: 10, minTop: 8 });
    const scrollRect = scrollEl?.getBoundingClientRect();
    const scrollBottom = scrollRect ? scrollRect.bottom - canvasRect.top : canvasRect.height;
    const spacer = Math.max(0, Math.ceil(stack.bottom + 16 - scrollBottom));
    const positions = {};
    for (const placed of stack.placed) positions[placed.id] = { top: Math.round(placed.top), height: placed.height };
    const next = { visible: true, left, width, positions, totalHeight: Math.ceil(stack.bottom), spacer };
    setMarginLayout(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
  }
  marginMeasureRef.current = measureMarginRail;
  function updateFootnote(id, text) {
    const nextBlocks = activeBlocks().map(block => block.runs ? { ...block, runs: block.runs.map(run => run.footnoteId === id ? { ...run, footnoteText: text.slice(0, 2000) } : run) } : block);
    updateActiveBlocks(nextBlocks, false);
  }
  async function submitFootnote(event) {
    event.preventDefault();
    if (!editingAllowed) return;
    const text = footnoteDraft.trim().slice(0, 2000);
    if (!text) { setFootnoteOpen(false); return; }
    const id = crypto.randomUUID();
    const number = extractFootnotes(activeBlocks()).length + 1;
    const editorId = pendingBlockRef.current || activeBlockId;
    const el = focusEditorForSelection(editorId);
    if (!el) { setFootnoteOpen(false); return; }
    try { document.execCommand('insertHTML', false, `<sup data-footnote-id="${esc(id)}" data-footnote-text="${esc(text)}">${number}</sup>`); }
    catch { document.execCommand('insertText', false, `[${number}]`); }
    applyEditorRuns(el, editorId, true);
    setFootnoteOpen(false); setFootnoteDraft('');
  }
  function insertToc() {
    if (!editingAllowed) return;
    insertBlocks([{ id: crypto.randomUUID(), type: 'paragraph', role: 'toc', runs: [{ text: '' }], align: 'left' }]);
  }
  function openTablePicker() { setTableGrid({ rows: 3, cols: 3 }); setTablePickerOpen(true); }
  function insertTable(rows, cols) {
    if (!editingAllowed) return;
    const table = { id: crypto.randomUUID(), type: 'table', headerRow: true, rows: Array.from({ length: rows }, () => Array.from({ length: cols }, () => '')) };
    insertBlocks([table]); setTablePickerOpen(false);
    requestAnimationFrame(() => { const first = document.querySelector(`[data-table-cell="${table.id}:0:0"]`); first?.focus(); });
  }
  function insertPreset(key, anchorId = null) {
    if (!editingAllowed) return;
    const generated = key.startsWith('saved:')
      ? (contentRef.current.reusableBlocks.find(row => row.id === key.slice(6))?.blocks || []).map(cloneBlock)
      : presetBlocks(key, t, locale);
    if (!generated.length) return;
    insertBlocks(generated, anchorId);
    setInsertDialog({ open: false, anchorId: null });
  }
  function insertChip(kind) {
    if (!editingAllowed) return;
    if (['event', 'task', 'person'].includes(kind)) { setChipSource({ kind, blockId: null }); return; }
    insertPreset('chip:' + kind);
  }
  function insertChipBlock(chip, anchorId = null) {
    if (!editingAllowed || !chip) return;
    insertBlocks([{ ...newBlock('chips'), chips: [{ id: crypto.randomUUID(), ...chip, ...(chip.kind === 'date' ? {} : {}) }] }], anchorId);
    setInsertDialog({ open: false, anchorId: null, at: null });
  }
  function applyChipSource(pick) {
    if (!chipSource || !pick) return;
    const chip = pick.event ? chipFromEvent(pick.event, locale)
      : pick.task ? chipFromTask(pick.task, pick.listName || '', locale)
        : pick.person ? chipFromPerson(pick.person) : null;
    if (!chip) return;
    const target = chipSource;
    setChipSource(null);
    if (target.blockId) {
      const block = activeBlocks().find(row => row.id === target.blockId);
      if (block) updateBlock(target.blockId, { chips: [...(block.chips || []), { id: crypto.randomUUID(), ...chip }] });
      return;
    }
    insertChipBlock(chip);
  }
  async function addToTasks() {
    if (!editingAllowed || taskBusy) return;
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const draft = parseTaskDraftFromBlocks({
      blocks: activeBlocks(), activeBlockId, selectionText: selectionString(),
      documentTitle: queryItem?.name || '', timezone,
    });
    setTaskBusy(true);
    try {
      const lists = await client.taskLists();
      const listId = (lists?.lists || [])[0]?.id;
      if (!listId) { setSaveMessage(t('No task list is available.')); return; }
      const created = await client.createTask({ listItemId: listId, title: draft.title, notes: draft.notes, dueAt: draft.dueAt, allDay: true });
      if (created?.task?.id || created?.id) setSaveMessage(t('Task added to Tasks'));
    } catch (cause) { setSaveMessage(cause?.message || t('The task could not be added.')); }
    finally { setTaskBusy(false); }
  }
  async function addDraftToCalendar(blockId) {
    if (!editingAllowed) return;
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const draft = parseMeetingEventDraft({
      blocks: activeBlocks(), activeBlockId: blockId, documentTitle: queryItem?.name || '', timezone,
    });
    try {
      const created = await client.createEvent({
        title: draft.title, description: draft.description, location: draft.location,
        startsAt: draft.startsAt, endsAt: draft.endsAt, allDay: false, timezone: draft.timezone, attendeeEmails: draft.attendeeEmails,
      });
      const eventId = created?.event?.id || created?.id;
      if (eventId) updateBlock(blockId, { eventId });
      setSaveMessage(t('Calendar event created'));
    } catch (cause) { setSaveMessage(cause?.message || t('The calendar event could not be created.')); }
  }
  function insertLinkedChart(snapshot) {
    if (!editingAllowed || !snapshot) return;
    const block = {
      ...newBlock('chart'), ...linkedChartPatch(snapshot),
      sourceSheetId: String(snapshot.sourceSheetId || '').slice(0, 80),
      sourceTitle: String(snapshot.sourceTitle || snapshot.sourceSheetName || '').slice(0, 120),
    };
    insertBlocks([block]);
    setFromSheetsOpen(false);
    setSaveMessage(t('Chart inserted'));
  }
  async function refreshLinkedChart(blockId) {
    if (!editingAllowed) return;
    const block = activeBlocks().find(row => row.id === blockId);
    if (!block?.sourceSheetId) return;
    setChartUpdating(blockId);
    try {
      const detail = await client.detail(block.sourceSheetId);
      const workbook = detail?.content && typeof detail.content === 'object' ? detail.content : {};
      let values = {};
      try {
        if (typeof client.evaluateSheets === 'function' && Array.isArray(workbook.sheets)) {
          const evaluated = await client.evaluateSheets(expandNamedRangesInSheets(workbook.sheets, workbook.namedRanges));
          values = evaluated?.values || {};
        }
      } catch { values = {}; }
      const snapshot = resolveSheetChartSnapshot(workbook, {
        sourceTabId: block.sourceTabId, sourceChartId: block.sourceChartId, sourceRange: block.sourceRange,
        title: block.title, showLegend: block.showLegend,
      }, values);
      if (snapshot.error) { updateBlock(blockId, { sourceError: sheetSnapshotMessage(snapshot.error, t) }); return; }
      updateBlock(blockId, linkedChartPatch(snapshot));
      setSaveMessage(t('Chart updated from Sheets'));
    } catch { updateBlock(blockId, { sourceError: sheetSnapshotMessage('', t) }); }
    finally { setChartUpdating(''); }
  }
  function saveReusableBlock() {
    if (!editingAllowed) return;
    const block = activeBlocks().find(row => row.id === savedDialog.blockId);
    const name = savedDialog.name.trim();
    if (!block || !name) return;
    const saved = { id: crypto.randomUUID(), name: name.slice(0, 120), blocks: [cloneBlock(block)] };
    updateFields({ reusableBlocks: [...(contentRef.current.reusableBlocks || []), saved] });
    setSavedDialog({ open: false, blockId: null, name: '' });
    setSaveMessage(t('Block saved for reuse'));
  }
  function removeSavedBlock(id) { updateFields({ reusableBlocks: (contentRef.current.reusableBlocks || []).filter(row => row.id !== id) }); }
  function pickImage(file) {
    if (!imagePickerBlock) return;
    const block = activeBlocks().find(row => row.id === imagePickerBlock);
    updateBlock(imagePickerBlock, { itemId: file.id, src: '', caption: block?.caption || file.name, alt: block?.alt || file.name });
    setImagePickerBlock(null);
  }
  function pickChipFile(file) {
    if (!chipPickerTarget) return;
    const { blockId, chipIndex } = chipPickerTarget; const block = activeBlocks().find(row => row.id === blockId);
    if (!block) { setChipPickerTarget(null); return; }
    updateBlock(blockId, { chips: (block.chips || []).map((chip, index) => index === chipIndex ? { ...chip, ...chipFromFile(file, t('File')) } : chip) });
    setChipPickerTarget(null);
  }
  function blockCaption(blockId) { return activeBlocks().find(block => block.id === blockId)?.caption || ''; }
  function createImageBlock(extra = {}) {
    const block = { ...newBlock('image'), ...extra };
    if (!editingAllowed) return block;
    insertBlocks([block]); return block;
  }
  function insertImageFiles() {
    if (!editingAllowed) return;
    const block = createImageBlock(); setImagePickerBlock(block.id);
  }
  function insertImageUpload() {
    if (!editingAllowed) return;
    const block = createImageBlock(); imageUploadTarget.current = block.id; imageInput.current?.click();
  }
  function insertImageUrl() { if (!editingAllowed) return; setImageUrlDraft({ url: 'https://', alt: '', target: 'image', blockId: null }); setImageUrlOpen(true); }
  async function onImageFile(event) {
    const file = event.target.files?.[0]; event.target.value = '';
    const blockId = imageUploadTarget.current; imageUploadTarget.current = null;
    if (!file || !blockId) return;
    if (!String(file.type || '').startsWith('image/')) { setSaveMessage(t('Choose an image file.')); return; }
    setSaveMessage(t('Uploading image…'));
    try {
      const result = await filesClient.upload(file, { parentId: null });
      updateBlock(blockId, { itemId: result.item.id, src: '', caption: blockCaption(blockId) || file.name, alt: activeBlocks().find(row => row.id === blockId)?.alt || file.name });
      setSaveMessage(t('Image uploaded'));
    } catch (cause) { setSaveMessage(cause?.code === 'online_files_required' ? fileActionMessage(cause, t) : t('Image could not be uploaded.')); }
  }
  function submitImageUrl(event) {
    event.preventDefault();
    const url = imageUrlDraft.url.trim();
    if (!SAFE_LINK.test(url) || url.startsWith('mailto:')) { setSaveMessage(t('Enter an http or https image URL.')); return; }
    const alt = imageUrlDraft.alt.trim().slice(0, 300);
    if (imageUrlDraft.target === 'cover') {
      if (!editingAllowed) { setImageUrlOpen(false); return; }
      updateFields({ coverImage: { enabled: true, itemId: null, src: url, alt, height: 220 } });
      setImageUrlOpen(false);
      setSaveMessage(t('Cover image added'));
      return;
    }
    if (imageUrlDraft.target === 'replace') {
      if (!editingAllowed || !imageUrlDraft.blockId) { setImageUrlOpen(false); return; }
      updateBlock(imageUrlDraft.blockId, { itemId: null, src: url, alt });
      setImageUrlOpen(false);
      return;
    }
    createImageBlock({ src: url, alt, caption: alt });
    setImageUrlOpen(false);
  }
  function commitTitle() {
    const currentName = contentRef.current?.titleOverride ? contentRef.current.title : queryItem?.name || '';
    const next = titleDraft.trim();
    if (cancelTitleRef.current) { cancelTitleRef.current = false; setTitleDraft(currentName); return; }
    if (!next) { setTitleDraft(currentName); setSaveMessage(t('A document name is required.')); return; }
    if (next === currentName || !canEdit) { setTitleDraft(currentName); return; }
    setTitleDraft(next);
    setSaveState('saving');
    return queueWrite(async () => {
      if (blockedRef.current) { setSaveState('conflict'); return; }
      savingRef.current = true;
      let detail = null;
      let localTitle = '';
      try {
        if (typeof client.renameItem === 'function') {
          try { detail = await client.renameItem(itemId, next); }
          catch (cause) { if (!supportsFileFallback(cause)) throw cause; }
        }
        if (!detail) {
          try { await filesClient.rename(itemId, next); }
          catch (cause) {
            if (!isFilesServiceUnavailable(cause)) throw cause;
            localTitle = cause?.code === 'online_files_required' ? 'Renamed in Documents. File uses separate storage.' : 'Renamed in Documents. Files is disconnected.';
          }
        }
        // The server response may predate typing that happened during rename.
        // Only merge the title. Leave revision checks to the normal save path.
        const renamed = snapshot => {
          const value = { ...snapshot, title: next };
          if (localTitle) value.titleOverride = true;
          else delete value.titleOverride;
          return value;
        };
        const updated = renamed(contentRef.current);
        contentRef.current = updated;
        setContent(updated);
        setUndoStack(stack => stack.map(renamed));
        setRedoStack(stack => stack.map(renamed));
        if (!localTitle) {
          queryClient.setQueryData([...queryRoot, 'apps', 'item', itemId], previous => previous ?
            { ...previous, item: { ...previous.item, name: next } } : previous);
        }
      } catch (cause) {
        setTitleDraft(value => value === next ? currentName : value);
        setSaveState('error');
        setSaveMessage(cause?.message || t('Rename failed'));
        return;
      } finally { savingRef.current = false; }
      const saved = await persistCurrent();
      if (saved) {
        setSaveMessage(localTitle ? t(localTitle) : t('Document renamed'));
        void queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps', 'documents'] });
        void queryClient.invalidateQueries({ queryKey: [...queryRoot, 'files'] });
      } else if (JSON.stringify(contentRef.current) === lastSavedRef.current) setSaveState('saved');
    });
  }
  function renameDocument() {
    if (!canEdit) return;
    requestAnimationFrame(() => { titleInputRef.current?.focus(); titleInputRef.current?.select(); });
  }
  async function toggleStar() {
    if (queryItem?.shared) return;
    const nextStarred = !starred;
    try {
      await filesClient.star(itemId, nextStarred); setStarred(nextStarred);
      if (contentRef.current && Object.prototype.hasOwnProperty.call(contentRef.current, 'starredLocal')) {
        const updated = { ...contentRef.current }; delete updated.starredLocal;
        contentRef.current = updated; setContent(updated);
      }
      await queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps'] });
    }
    catch (cause) {
      if (isFilesServiceUnavailable(cause) && contentRef.current) {
        const fallback = { ...contentRef.current, starredLocal: nextStarred };
        contentRef.current = fallback; setContent(fallback); setStarred(nextStarred);
        void saveNow();
        setSaveMessage(t(cause?.code === 'online_files_required' ? 'Star updated in Documents. File uses separate storage.' : 'Star updated in Documents. Files is disconnected.'));
      } else setSaveMessage(t('Star update failed'));
    }
  }
  function canRestoreNow(expectedHead) {
    return canEdit && sourceSaved() && revisionRef.current === expectedHead &&
      !syncRef.current.pendingWrites && !savingRef.current && !recoveryRef.current &&
      !reconnectRef.current && !pendingSnapshotRef.current && navigator.onLine !== false;
  }
  function restored(result, expectedHead) {
    if (syncRef.current.closed || result?.item?.id !== itemId || result.app !== 'documents' || !result.content ||
        result.revision !== expectedHead + 1) return false;
    // The server can announce the restore before its HTTP response arrives.
    // A matching refresh is already applied. Never replay it over newer typing.
    if (revisionRef.current === result.revision) {
      if (!canRestoreNow(result.revision) || !sameSavedDocument(result, itemId, expectedHead, contentRef.current)) return false;
      setSaveMessage(t('Version restored'));
      setPanel(null);
      return true;
    }
    if (revisionRef.current !== expectedHead) return false;
    // Keyboard commands, a delayed input or another save can change the
    // document after Restore was clicked. Keep that draft and its Undo stack.
    if (!canRestoreNow(expectedHead)) {
      if (!sourceSaved() && !blockedRef.current) {
        blockedRef.current = true; setSaveState('conflict');
        if (offlineAvailableRef.current) persistOfflineSnapshot();
      }
      return false;
    }
    const normalized = normalizeDocumentContent(result.content);
    contentRef.current = normalized; setContent(normalized);
    revisionRef.current = result.revision; setRevision(result.revision);
    lastSavedRef.current = JSON.stringify(normalized); setLastSavedJson(lastSavedRef.current);
    setSaveState('saved'); setSaveMessage(t('Version restored'));
    setLastSavedAt(result.updatedAt || new Date().toISOString());
    queryClient.setQueryData([...queryRoot, 'apps', 'item', itemId], { ...result, content: normalized });
    if (offlineAvailableRef.current) persistOfflineSnapshot(normalized, result);
    setUndoStack([]); setRedoStack([]); editSessionRef.current = null; setResetToken(value => value + 1);
    setPanel(null);
    return true;
  }
  async function nameVersion(revisionNumber, name) {
    const current = contentRef.current;
    const names = { ...(current.namedVersions || {}) };
    if (name) names[String(revisionNumber)] = name.slice(0, 120); else delete names[String(revisionNumber)];
    if (Object.keys(names).length > 100) throw Error(t('You can name up to 100 versions. Clear an older name first.'));
    const updated = { ...current, namedVersions: names };
    contentRef.current = updated; setContent(updated);
    const result = await saveNow();
    if (!result) throw Error(t('Version name could not be saved.'));
  }
  function sourceSaved() {
    return !syncRef.current.closed && !blockedRef.current && JSON.stringify(contentRef.current) === lastSavedRef.current;
  }
  async function createAndOpenDocument(name, body) {
    await saveNow();
    if (!sourceSaved()) return;
    const created = await client.appCreate('documents', name, body(), undefined, queryItem?.parentId || null);
    if (syncRef.current.closed) return;
    queryClient.setQueryData([...queryRoot, 'apps', 'item', created.item.id], created);
    // An author may type in the original while the new item is being created.
    if (!sourceSaved()) {
      void queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps'] });
      setSaveMessage(t('Unsaved changes'));
      return;
    }
    navigate('/dashboard/documents?item=' + encodeURIComponent(created.item.id), { state: { docReturn: location.state?.docReturn || '' } });
  }
  async function makeVersionCopy(version) {
    const baseName = itemName || contentRef.current?.title || 'Document';
    const name = `${baseName} (version ${version.revision})`.slice(0, 180);
    return createAndOpenDocument(name, () => cloneForCopy(version.content, name));
  }
  function printVersion(version) {
    const baseName = itemName || 'Document';
    const title = `${baseName} — ${t('Version {number}', { number: version.revision })}`;
    setPrintPreview({ html: documentToHtml(version.content, title), title, lineNumbers: normalizeLineNumbers(version.content?.lineNumbers) });
  }
  function openHistory(startNaming = false) {
    setHistoryFocusName(Boolean(startNaming)); setPanel('history');
  }
  async function createDocument(templateId, { copy = false } = {}) {
    if (copy) {
      const title = copyName(itemName || contentRef.current?.title || 'Document');
      return createAndOpenDocument(title, () => cloneForCopy(contentRef.current, title));
    }
    const template = templates.find(row => row.id === templateId) || templates[0];
    const name = template.id === 'blank' ? t('Untitled document') : t(template.label);
    return createAndOpenDocument(name, () => (typeof template.content === 'function' ? template.content(name) : template.content) ?? null);
  }
  function newDocument() { void createDocument('blank').catch(cause => setSaveMessage(cause?.message || t('Could not create document.'))); }
  function newFromTemplate(templateId) { void createDocument(templateId).catch(cause => setSaveMessage(cause?.message || t('Could not create document.'))); }
  function makeCopy() { void createDocument('blank', { copy: true }).catch(cause => setSaveMessage(cause?.message || t('Could not make a copy.'))); }
  function openShare() { setShareOpen(true); }
  function closeShare(open) {
    setShareOpen(open);
    if (!open) void queryClient.invalidateQueries({ queryKey: ['apps-share', account?.id, ctx?.workspaceId, itemId, 'summary'] });
  }
  function moveDocument() { if (queryItem) setDestination({ mode: 'move', items: [queryItem] }); }
  function addShortcut() { if (queryItem) setDestination({ mode: 'shortcut', items: [queryItem] }); }
  async function confirmTrash() {
    setTrashConfirmOpen(false);
    await saveNow();
    if (blockedRef.current || JSON.stringify(contentRef.current) !== lastSavedRef.current) return;
    try {
      await moveDocumentToTrash(client, filesClient, itemId);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: [...queryRoot, 'files'] }),
        queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps'] }),
      ]);
      navigate(hubUrl());
    } catch (cause) {
      setSaveMessage(fileActionMessage(cause, t));
    }
  }
  function setLanguage(language) { updateFields({ language }); setSaveMessage(t('Document language updated')); }
  function exportFormat(format) {
    const name = itemName || contentRef.current?.title || t('Document');
    const payload = exportPayload(contentRef.current, name, format, name);
    if (!payload) return;
    if (payload.printHtml) setPrintPreview({ html: payload.printHtml, title: payload.filename, lineNumbers: normalizeLineNumbers(contentRef.current?.lineNumbers) });
    else { downloadBlob(payload.blob, payload.filename); setSaveMessage(t('Download ready')); }
  }
  function openPrintPreview() {
    const name = itemName || contentRef.current?.title || t('Document');
    setPrintPreview({ html: documentToHtml(contentRef.current, name), title: name, lineNumbers: normalizeLineNumbers(contentRef.current?.lineNumbers) });
  }
  function printDocument() { openPrintPreview(); }
  function openDetails() { setDetailsOpen(true); }
  function changeFields(data) {
    if (!editingAllowed || !contentRef.current) return;
    setDocument(updateDocumentFields(contentRef.current, data));
    setResetToken(value => value + 1);
  }
  function insertField(run) {
    if (!editingAllowed) return;
    const anchor = fieldAnchor.current;
    const current = activeBlocks();
    const target = current.find(block => block.id === anchor?.id) || activeText;
    if (!target?.runs || isTocBlock(target) || inlineByBlock.has(target.id)) {
      insertBlocks([{ ...newBlock(), runs: [run] }]);
      return;
    }
    const size = runsText(target.runs).length;
    const at = anchor?.id === target.id ? Math.min(size, anchor.offset) : size;
    const before = sliceRuns(target.runs, 0, at);
    const after = sliceRuns(target.runs, at, size);
    const space = before.length && !/\s$/.test(runsText(before)) ? [{ text: ' ' }] : [];
    updateBlock(target.id, { runs: [...before, ...space, run, ...after] });
    fieldAnchor.current = { id: target.id, offset: at + space.length + run.text.length };
    setActiveBlockId(target.id);
    setResetToken(value => value + 1);
    requestAnimationFrame(() => jumpToBlock(target.id));
  }
  function insertReferences(heading) {
    if (!editingAllowed) return;
    const next = withReferences(contentRef.current, heading, locale);
    const headingBlock = next.blocks.find(block => block.generatedReference === heading);
    setDocument(next);
    setResetToken(value => value + 1);
    if (headingBlock) requestAnimationFrame(() => jumpToBlock(headingBlock.id));
  }
  function openToolPanel(tool) {
    setPanel(previous => previous === tool ? null : tool);
  }
  function openCompare() { setCompareOpen(true); }
  function openPreferences() { setPreferencesOpen(true); }
  function setDocumentMode(next) {
    if (next === 'editing' || next === 'suggesting') { if (!canEdit) return; }
    else if (next === 'commenting') { if (!canComment && !canEdit) return; setCommentsFilter('all'); setPanel('comments'); }
    else if (next !== 'viewing') return;
    setModeState(next);
    if (next === 'suggesting') { setCommentsFilter('all'); setPanel('comments'); }
    if (next === 'commenting') setCommentsFilter('all');
  }
  function toggleComments() { if (panel === 'comments') setPanel(null); else { setCommentsFilter('all'); setPanel('comments'); } }
  function toggleRail() { setRailOpen(value => !value); }
  function toggleRuler() { setRulerOpen(value => !value); }
  function togglePrintLayout() { if (editingAllowed) updateFields({ pageless: !contentRef.current.pageless }); }
  function toggleNonPrinting() { setNonPrinting(value => !value); }
  function toggleFullScreen() { setFullScreen(value => !value); setMenusHidden(false); }
  function toggleMenusHidden() { setMenusHidden(value => !value); }
  function setZoomValue(value) { setZoom(Math.max(50, Math.min(200, Number(value) || 100))); }
  function openMenuSearch() { setMenuSearchOpen(true); }
  function openShortcuts() { setShortcutsOpen(true); }
  function setTextWidth(width) {
    if (!editingAllowed || !['narrow', 'medium', 'wide', 'full'].includes(width)) return;
    updateFields({ textWidth: width });
  }
  function toggleEquationToolbar() { setEquationToolbar(value => !value); }
  function toggleMarkups() { setShowMarkups(value => !value); }
  function insertBreak(kind = 'page') {
    if (!editingAllowed) return;
    const block = newBlock('pageBreak');
    if (['column', 'section', 'section-continuous'].includes(kind)) block.breakType = kind;
    insertBlocks([block]);
  }
  function insertEquation() {
    if (!editingAllowed) return;
    setEquationToolbar(true);
    insertBlocks([newBlock('math', 'E = mc^2')]);
  }
  function insertEquationSymbol(symbol) {
    if (!editingAllowed) return;
    if (activeBlock?.type === 'math') { updateBlock(activeBlock.id, { text: `${activeBlock.text || ''}${symbol}` }); return; }
    setEquationToolbar(true);
    insertBlocks([newBlock('math', symbol)]);
  }
  function formatSmallCaps() {
    if (!editingAllowed || !activeText) return;
    const id = pendingBlockRef.current || activeBlockId;
    if (selectionFlags.hasSelection) {
      const el = focusEditorForSelection(id);
      const selection = window.getSelection();
      if (!el || !selection?.rangeCount) return;
      const range = selection.getRangeAt(0);
      const startNode = range.startContainer;
      const startEl = startNode?.nodeType === 1 ? startNode : startNode?.parentElement;
      const existing = startEl?.closest?.('span[style*="small-caps"], span[style*="font-variant"]');
      if (existing && el.contains(existing)) {
        const parent = existing.parentNode;
        while (existing.firstChild) parent.insertBefore(existing.firstChild, existing);
        existing.remove();
      } else {
        const span = document.createElement('span');
        span.style.fontVariant = 'small-caps';
        try { range.surroundContents(span); }
        catch { const fragment = range.extractContents(); span.appendChild(fragment); range.insertNode(span); }
        const next = document.createRange(); next.selectNodeContents(span); selection.removeAllRanges(); selection.addRange(next);
      }
      applyEditorRuns(el, id, true);
      updateSelectionState();
      return;
    }
    updateBlock(activeText.id, { smallCaps: !activeText.smallCaps });
  }
  function stepFontSize(delta) {
    if (!editingAllowed || !activeText) return;
    const base = Number(fontSize) || STYLE_FONT_SIZE[activeStyle] || 15;
    setFontSize(base + delta);
  }
  function openCustomSpacing() {
    if (!activeBlock) return;
    setCustomSpacingDraft({
      lineHeight: Number(activeBlock.lineHeight) || 1.15,
      spaceBefore: Number(activeBlock.spaceBefore) || 0,
      spaceAfter: Number(activeBlock.spaceAfter) || 0,
    });
    setCustomSpacingOpen(true);
  }
  function applyCustomSpacing(event) {
    event.preventDefault();
    if (!activeBlock) { setCustomSpacingOpen(false); return; }
    updateBlock(activeBlock.id, {
      lineHeight: Math.max(0.8, Math.min(3, Number(customSpacingDraft.lineHeight) || 1.15)),
      spaceBefore: Math.max(0, Math.min(96, Math.round(Number(customSpacingDraft.spaceBefore) || 0))),
      spaceAfter: Math.max(0, Math.min(96, Math.round(Number(customSpacingDraft.spaceAfter) || 0))),
    });
    setCustomSpacingOpen(false);
  }
  function toggleBlockFlag(flag) {
    if (!editingAllowed || !activeBlock) return;
    updateBlock(activeBlock.id, { [flag]: !activeBlock[flag] });
  }
  function openColumnsOptions() {
    const current = contentRef.current;
    setColumnsDraft({ columns: current.columns || 1, columnGap: current.columnGap ?? 36, columnLine: current.columnLine === true });
    setColumnsOpen(true);
  }
  function applyColumnsOptions(event) {
    event.preventDefault();
    updateFields({
      columns: [1, 2, 3].includes(Number(columnsDraft.columns)) ? Number(columnsDraft.columns) : 1,
      columnGap: Math.max(12, Math.min(96, Math.round(Number(columnsDraft.columnGap) || 36))),
      columnLine: Boolean(columnsDraft.columnLine),
    });
    setColumnsOpen(false);
  }
  function updateCoverImage(patch) {
    if (!editingAllowed) return;
    updateFields({ coverImage: { enabled: true, itemId: null, src: '', alt: '', height: 220, ...(contentRef.current.coverImage || {}), ...patch } });
  }
  function insertCoverUpload() { if (!editingAllowed) return; coverInput.current?.click(); }
  function insertCoverFiles() { if (!editingAllowed) return; setCoverPickerOpen(true); }
  function insertCoverUrl() { if (!editingAllowed) return; setImageUrlDraft({ url: 'https://', alt: '', target: 'cover', blockId: null }); setImageUrlOpen(true); }
  function removeCoverImage() {
    if (!editingAllowed) return;
    updateFields({ coverImage: { enabled: false, itemId: null, src: '', alt: '', height: 220 } });
    setSaveMessage(t('Cover image removed'));
  }
  async function onCoverFile(event) {
    const file = event.target.files?.[0]; event.target.value = '';
    if (!file || !editingAllowed) return;
    if (!String(file.type || '').startsWith('image/')) { setSaveMessage(t('Choose an image file.')); return; }
    setSaveMessage(t('Uploading image…'));
    try {
      const result = await filesClient.upload(file, { parentId: null });
      updateCoverImage({ itemId: result.item.id, src: '', alt: file.name, height: 220 });
      setSaveMessage(t('Cover image added'));
    } catch (cause) { setSaveMessage(cause?.code === 'online_files_required' ? fileActionMessage(cause, t) : t('Image could not be uploaded.')); }
  }
  function pickCoverFile(file) {
    setCoverPickerOpen(false);
    updateCoverImage({ itemId: file.id, src: '', alt: file.name, height: 220 });
    setSaveMessage(t('Cover image added'));
  }
  function queueOfflineEdit() {
    reconnectRef.current = true;
    if (offlineAvailableRef.current && persistOfflineSnapshot()) {
      setSaveMessage('');
      setSaveState('offline_queued');
    } else {
      setSaveState('error');
      setSaveMessage(t('Could not save. Your changes remain in this tab.'));
    }
  }
  function queuedHere() {
    if (!pendingSnapshotRef.current || !offlineAvailableRef.current) return false;
    const draft = ownerSnapshot(offlineScope, itemId);
    return Boolean(draft?.pending && draft.draftId === pendingSnapshotRef.current &&
      JSON.stringify(draft.content) === JSON.stringify(contentRef.current));
  }
  function persistOfflineSnapshot(value = contentRef.current, detail = verified || offlineSnapshot) {
    if (!value || !ownsDocument(offlineScope, itemId, detail?.item) || detail.capabilities?.edit !== true) return false;
    // Another tab may have saved an offline edit since this editor loaded.
    // A background pull must never replace that draft with unrelated text.
    const existing = readOfflineDocument(offlineScope, itemId);
    if (existing?.pending && (existing.draftId || true) !== pendingSnapshotRef.current &&
        !sameSavedDocument(detail, itemId, existing.revision, existing.content)) return false;
    const pending = JSON.stringify(value) !== lastSavedRef.current;
    const draftId = pending ? crypto.randomUUID() : undefined;
    const stored = cacheOfflineDocument(offlineScope, itemId, {
      pending, draftId, conflict: blockedRef.current,
      content: value, revision: revisionRef.current,
      name: value.titleOverride ? value.title : detail.item.name,
      starred: Boolean(value.starredLocal ?? detail.item.starred),
      item: detail.item, capabilities: { edit: true },
      updatedAt: new Date().toISOString(),
    });
    if (stored) pendingSnapshotRef.current = draftId || false;
    return stored;
  }
  function toggleOffline() {
    const next = !offlineAvailableRef.current;
    if (next && (!canEdit || !ownsDocument(offlineScope, itemId, verified?.item))) return;
    if (!next && (JSON.stringify(contentRef.current) !== lastSavedRef.current || ownerSnapshot(offlineScope, itemId)?.pending)) {
      setSaveMessage(t('Unsaved changes'));
      return;
    }
    if (!setOfflineDocumentEnabled(offlineScope, itemId, next)) {
      setSaveMessage(t('This browser could not store the document for offline use.'));
      return;
    }
    if (next) {
      const ok = persistOfflineSnapshot();
      if (!ok) {
        setOfflineDocumentEnabled(offlineScope, itemId, false);
        setSaveMessage(t('This browser could not store the document for offline use.'));
        return;
      }
    }
    offlineAvailableRef.current = next; setOfflineAvailable(next);
    setSaveMessage(next ? t('This document is available offline on this device.') : t('Offline availability removed from this device.'));
  }
  function stopVoiceRecognition() {
    try { recognitionRef.current?.stop(); } catch { /* recognition may already be stopped */ }
    recognitionRef.current = null; setVoiceListening(false); setVoiceInterim('');
  }
  function startVoiceRecognition() {
    if (!editingAllowed) return;
    const Recognition = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
    if (!Recognition) { setVoiceError(t('Voice typing is not supported in this browser.')); return; }
    stopVoiceRecognition();
    try {
      const recognition = new Recognition();
      recognition.lang = voiceLang; recognition.continuous = true; recognition.interimResults = true;
      recognition.onstart = () => { setVoiceListening(true); setVoiceError(''); };
      recognition.onresult = event => {
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const transcript = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) {
            const clean = transcript.trim();
            if (clean) insertTextAtCaret(clean + ' ');
          } else interim += transcript;
        }
        setVoiceInterim(interim);
      };
      recognition.onerror = event => {
        const code = event?.error || '';
        if (code === 'not-allowed' || code === 'service-not-allowed') setVoiceError(t('Microphone permission is required for voice typing.'));
        else if (code === 'no-speech') setVoiceError(t('No speech was detected. Try again.'));
        else if (code !== 'aborted') setVoiceError(t('Voice typing stopped: {code}', { code: code || t('unknown error') }));
        setVoiceListening(false);
      };
      recognition.onend = () => { setVoiceListening(false); setVoiceInterim(''); recognitionRef.current = null; };
      recognitionRef.current = recognition;
      recognition.start();
    } catch { setVoiceError(t('Voice typing could not start.')); }
  }
  function openVoiceTyping() {
    if (!voiceAvailable) { setSaveMessage(t('Voice typing is not supported in this browser.')); return; }
    if (!editingAllowed) return;
    setVoiceError(''); setVoiceLang(voiceLangForDocument(contentRef.current?.language));
    setVoiceOpen(true);
  }
  function closeVoiceTyping() { stopVoiceRecognition(); setVoiceOpen(false); }

  function switchTab(id) {
    const current = contentRef.current; const tab = current.tabs.find(row => row.id === id); if (!tab) return;
    endEdit(); setDocument({ ...current, activeTabId: id, blocks: tab.blocks || [] }, false);
    setActiveBlockId(null); setTableCell(null); setResetToken(value => value + 1);
  }
  function addTab(parentId = null) {
    if (!editingAllowed) return;
    const current = contentRef.current;
    const parent = parentId && current.tabs.some(row => row.id === parentId) ? parentId : null;
    const tab = { id: crypto.randomUUID(), title: t('Tab {number}', { number: current.tabs.length + 1 }), icon: '', ...(parent ? { parentId: parent } : {}), blocks: [newBlock('paragraph', '')] };
    setDocument({ ...current, tabs: [...current.tabs, tab], activeTabId: tab.id, blocks: tab.blocks });
    setActiveBlockId(tab.blocks[0].id); setResetToken(value => value + 1);
  }
  function renameTab(id, title) {
    if (!editingAllowed) return;
    const current = contentRef.current;
    const nextTabs = current.tabs.map(tab => tab.id === id ? { ...tab, title: title.slice(0, 80) || 'Tab' } : tab);
    const active = nextTabs.find(tab => tab.id === current.activeTabId) || nextTabs[0];
    setDocument({ ...current, tabs: nextTabs, blocks: active.blocks }, false);
  }
  function focusTabRename(id) {
    requestAnimationFrame(() => {
      const input = document.querySelector(`input[data-tab-title-input="${CSS.escape ? CSS.escape(id) : id}"]`);
      input?.focus(); input?.select();
    });
  }
  function duplicateTab(id) {
    if (!editingAllowed) return;
    const current = contentRef.current; const tab = current.tabs.find(row => row.id === id); if (!tab) return;
    const idMap = new Map();
    const sourceTabs = [tab, ...current.tabs.filter(row => row.parentId === id)];
    for (const row of sourceTabs) idMap.set(row.id, crypto.randomUUID());
    const clones = sourceTabs.map(row => ({
      id: idMap.get(row.id), title: row.id === id ? `${row.title} ${t('copy')}` : row.title, icon: row.icon || '',
      ...(row.parentId && idMap.has(row.parentId) ? { parentId: idMap.get(row.parentId) } : row.id === id && tab.parentId ? { parentId: tab.parentId } : {}),
      ...(row.showOutline === false ? { showOutline: false } : {}),
      blocks: (row.blocks || []).map(cloneBlock),
    }));
    const nextTabs = [...current.tabs, ...clones];
    const activeClone = clones[0];
    setDocument({ ...current, tabs: nextTabs, activeTabId: activeClone.id, blocks: activeClone.blocks });
    setActiveBlockId(null); setResetToken(value => value + 1);
  }
  function moveTab(id, direction) {
    if (!editingAllowed) return;
    const current = contentRef.current; const tab = current.tabs.find(row => row.id === id); if (!tab) return;
    const siblings = current.tabs.filter(row => (row.parentId || '') === (tab.parentId || ''));
    const position = siblings.findIndex(row => row.id === id);
    const other = siblings[position + direction]; if (!other) return;
    const first = current.tabs.findIndex(row => row.id === id), second = current.tabs.findIndex(row => row.id === other.id);
    const nextTabs = [...current.tabs]; [nextTabs[first], nextTabs[second]] = [nextTabs[second], nextTabs[first]];
    setDocument({ ...current, tabs: nextTabs });
  }
  function deleteTab(id) {
    if (!editingAllowed) return;
    const current = contentRef.current; if (current.tabs.length <= 1) return;
    if (!current.tabs.some(tab => tab.id === id)) return;
    const order = flattenTabTree(current.tabs).map(row => row.tab);
    const removeIds = new Set([id]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const tab of current.tabs) if (tab.parentId && removeIds.has(tab.parentId) && !removeIds.has(tab.id)) { removeIds.add(tab.id); changed = true; }
    }
    const nextTabs = current.tabs.filter(tab => !removeIds.has(tab.id));
    if (!nextTabs.length) return;
    const fallback = order.filter(tab => !removeIds.has(tab.id));
    const removedIndex = order.findIndex(tab => tab.id === id);
    const active = removeIds.has(current.activeTabId)
      ? fallback[Math.min(Math.max(0, removedIndex - 1), fallback.length - 1)]
      : (nextTabs.find(tab => tab.id === current.activeTabId) || nextTabs[0]);
    setDocument({ ...current, tabs: nextTabs, activeTabId: active.id, blocks: active.blocks || [] });
    setActiveBlockId(null); setResetToken(value => value + 1);
  }
  function setTabIcon(id, icon) {
    if (!editingAllowed) return;
    const current = contentRef.current;
    updateFields({ tabs: current.tabs.map(tab => tab.id === id ? { ...tab, icon: String(icon || '').slice(0, 40) } : tab) });
    setTabEmojiTarget(null);
    setSaveMessage(icon ? t('Tab emoji updated') : t('Tab emoji cleared'));
  }
  function toggleTabOutline(id) {
    if (!editingAllowed) return;
    const current = contentRef.current;
    updateFields({ tabs: current.tabs.map(tab => tab.id === id ? { ...tab, ...(tab.showOutline === false ? { showOutline: true } : { showOutline: false }) } : tab) });
  }
  async function copyTabLink(id) {
    const url = `${window.location.origin}/dashboard/documents?item=${encodeURIComponent(itemId)}&tab=${encodeURIComponent(id)}`;
    try {
      if (!navigator.clipboard?.writeText) throw Error('clipboard unavailable');
      await navigator.clipboard.writeText(url);
      setSaveMessage(t('Tab link copied'));
    } catch { setSaveMessage(t('Clipboard is not available in this browser.')); }
  }
  function handleTabKey(event, tab) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    const order = flattenTabTree(tabs).map(row => row.tab);
    const index = order.findIndex(row => row.id === tab.id);
    const dir = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
    const next = order[(index + dir + order.length) % order.length];
    if (!next) return;
    event.preventDefault(); switchTab(next.id);
    requestAnimationFrame(() => document.querySelector(`[data-doc-tab="${next.id}"]`)?.focus());
  }
  async function requestAccess() {
    setRequestState('sending');
    try { await filesClient.requestAccess(itemId, 'editor'); setRequestState('sent'); }
    catch { setRequestState('error'); }
  }

  // Keyboard shortcuts and command registry
  function run(id, ...args) { return runCommand(registry, id, ...args); }
  const shareInfo = shareSummaryQuery.data;
  const shareSummaryText = !shareInfo ? '' : shareInfo.links.length ? t('Shared with a link') : shareInfo.shares.length ? t('Shared with {count} people', { count: shareInfo.shares.length }) : '';
  const shareLabel = shareInfo && (shareInfo.links.length || shareInfo.shares.length) ? t('Shared') : t('Share');
  const shareTitle = shareInfo ? `${t('Share')} — ${shareSummaryText || t('Private to you')}` : t('Share');
  const commandCtx = {
    t, canEdit, canComment, canShare, canHistory, mode: effectiveMode, activeBlock, activeText, activeImage, activeTable: Boolean(activeTableBlock),
    activeTableBlock, activeStyle, inlineState: activeText ? { ...inlineState, smallCaps: Boolean(inlineState.smallCaps || activeText.smallCaps) } : {},
    hasSelection: selectionFlags.hasSelection, hasEditableTarget: Boolean(activeText || selectionFlags.hasEditableTarget),
    undoAvailable: undoStack.length > 0, redoAvailable: redoStack.length > 0, panel, railOpen, rulerOpen, pageless: content?.pageless === true,
    nonPrinting, equationToolbar, showMarkups, fullScreen, menusHidden, zoom, saving: saveState === 'saving', templates, reusableBlocks: content?.reusableBlocks || [],
    language: content?.language || 'en', columns: content?.columns || 1, orientation: content?.orientation || 'portrait', paintFormat: Boolean(paintFormat),
    textWidth: content?.textWidth || 'wide', coverImage: content?.coverImage, offlineAvailable,
    canOffline: offlineAvailable || (canEdit && ownsDocument(offlineScope, itemId, verified?.item)),
    hasHeader: Boolean(content?.header), hasFooter: Boolean(content?.footer), pageNumbersEnabled: content?.pageNumberConfig?.enabled === true,
    lineNumbersEnabled: lineNumbersConfig.enabled, tableCanMerge: activeTableCanMerge, tableCanUnmerge: activeTableCanUnmerge,
    commentsFilter, hasOpenSuggestions: openSuggestions.length > 0 || openInlineSuggestions.length > 0, spellcheck, voiceAvailable,
    newDocument, newFromTemplate, openDocument: () => setOpenDocPicker(true), makeCopy, openShare, renameDocument, moveDocument, addShortcut, trashDocument: () => setTrashConfirmOpen(true),
    openHistory, openDetails, openPageSetup, openPrintPreview, printDocument, setLanguage, exportFormat, toggleOffline, undo, redo, cutSelection, copySelection, pasteClipboard,
    copyMarkdown, pasteMarkdown, setDirection, insertDrawing, insertChart, openChartFromSheets: () => setFromSheetsOpen(true), addToTasks, distributeTableRows: distributeActiveTableRows, distributeTableCols: distributeActiveTableCols,
    selectAll, deleteSelection, openFind, setMode: setDocumentMode, toggleComments, setPanel, toggleRail, toggleRuler, togglePrintLayout, toggleNonPrinting,
    toggleEquationToolbar, toggleMarkups, setTextWidth, toggleFullScreen, toggleMenusHidden, setZoom: setZoomValue,
    insertImageUpload, insertImageFiles, insertImageUrl, insertCoverUpload, insertCoverFiles, insertCoverUrl, removeCoverImage, openTablePicker,
    insertPageBreak: () => insertBlocks([newBlock('pageBreak')]), insertBreak, insertToc, openLinkDialog, removeLink, commentAction, insertDivider: () => insertBlocks([newBlock('divider')]),
    openSpecialChars: () => { setSpecialQuery(''); setSpecialOpen(true); },
    openEmoji: () => { setEmojiQuery(''); setEmojiOpen(true); }, insertEquation, addTab, insertBookmark: () => insertPreset('bookmark'), openFootnote: () => { setFootnoteDraft(''); setFootnoteOpen(true); },
    openWatermark, openHeaderFooter, openPageNumbers, removeHeader, removeFooter, removePageNumbers, insertPreset, insertChip, formatInline, formatSmallCaps, changeCase,
    clearFormatting, applyParagraphStyle, setAlign, changeIndent, openIndentationOptions, setLineSpacing, adjustSpacing, setColumns, openColumnsOptions, setListType, restartNumbering,
    setOrientation, togglePages, openCustomSpacing, toggleBlockFlag, stepFontSize,
    toggleLineNumbers, openLineNumberOptions,
    toggleTableHeader, tableEdit, tableSort, mergeSelectedCells, unmergeSelectedCells, openTableOptions,
    openImageOptions, openImageCrop, resetActiveImage, replaceImageUpload, replaceImageFiles, replaceImageUrl, deleteActiveImage,
    openBordersShading, togglePaintFormat, setFontFamily, setFontSize, setTextColor, setHighlightColor,
    toggleSpellcheck, openWordCount, openToolPanel, openSuggestions: showSuggestions, acceptAllSuggestions, rejectAllSuggestions, openCompare, openPreferences,
    openVoiceTyping, openMenuSearch, openShortcuts, openInsertDialog: () => setInsertDialog({ open: true, anchorId: null }),
  };
  const commands = buildDocumentCommands(commandCtx);
  const registry = new Map(commands.map(command => [command.id, command]));
  const menus = buildDocumentMenus(commandCtx, commands);
  const modeLabel = t(effectiveMode === 'editing' ? 'Editing' : effectiveMode === 'suggesting' ? 'Suggesting' : effectiveMode === 'commenting' ? 'Commenting' : 'Viewing');
  const rulerIndentBlock = editingAllowed && activeBlock && (TEXT_TYPES.includes(activeBlock.type) || ['bullets', 'numbers', 'checklist'].includes(activeBlock.type)) ? activeBlock : null;
  const toolbarCtx = { ...commandCtx, activeStyle, fontFamily, fontSize, textColor, highlightColor, modeLabel };

  useEffect(() => {
    const onSelection = () => updateSelectionState();
    document.addEventListener('selectionchange', onSelection);
    return () => document.removeEventListener('selectionchange', onSelection);
  }, []);
  useEffect(() => () => { try { recognitionRef.current?.stop(); } catch { /* recognition cleanup */ } }, []);
  useEffect(() => {
    setSelectionFlags(previous => {
      const hasEditableTarget = Boolean(activeText || previous.hasEditableTarget);
      return previous.hasEditableTarget === hasEditableTarget ? previous : { ...previous, hasEditableTarget };
    });
    if (!activeBlock) return;
    setFontFamilyState(activeBlock.fontFamily || '');
    setFontSizeState(activeBlock.fontSize || STYLE_FONT_SIZE[activeStyle] || 15);
    setTextColorState(activeBlock.color || '#1f1f1f');
  }, [activeBlockId, activeBlock?.fontFamily, activeBlock?.fontSize, activeBlock?.color, activeStyle, activeText]);
  useEffect(() => {
    const el = canvasWrapRef.current;
    if (!el) return undefined;
    const update = () => setCanvasWidth(el.clientWidth || 900);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [Boolean(content), panel, railOpen, fullScreen]);
  useEffect(() => {
    marginMeasureRef.current?.();
  }, [marginLayout, marginCards, content, pagesScale, panel, railOpen, fullScreen, canvasWidth, geometry.width, geometry.margins.right, resetToken, activeBlockId, showMarkups, collabState.connected]);
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    let frame = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => marginMeasureRef.current?.());
    };
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, true);
    document.addEventListener('scroll', schedule, true);
    const wrap = canvasWrapRef.current;
    let observer = null;
    if (typeof ResizeObserver !== 'undefined' && wrap) {
      observer = new ResizeObserver(schedule);
      observer.observe(wrap);
      const pagesEl = wrap.querySelector('.doc-pages');
      if (pagesEl) observer.observe(pagesEl);
    }
    if (document.fonts?.ready) document.fonts.ready.then(schedule).catch(() => {});
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, true);
      document.removeEventListener('scroll', schedule, true);
      observer?.disconnect();
    };
  }, [Boolean(content), panel, railOpen, fullScreen, itemId]);
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    let frame = 0;
    const recompute = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const pagesEl = canvasWrapRef.current?.querySelector('.doc-pages');
        if (!pagesEl || !showLineNumbers) {
          setLineNumberPages(previous => previous.length ? [] : previous);
          return;
        }
        const next = measureEditorLineNumbers(pagesEl, lineNumbersConfig, geometry);
        setLineNumberPages(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
      });
    };
    recompute();
    window.addEventListener('resize', recompute);
    let observer = null;
    const pagesEl = canvasWrapRef.current?.querySelector('.doc-pages');
    if (typeof ResizeObserver !== 'undefined' && pagesEl) {
      observer = new ResizeObserver(recompute);
      observer.observe(pagesEl);
    }
    if (document.fonts?.ready) document.fonts.ready.then(recompute).catch(() => {});
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', recompute);
      observer?.disconnect();
    };
  }, [content, pagesScale, geometry.width, geometry.margins.left, showLineNumbers, lineNumbersConfig.every, lineNumbersConfig.restart, resetToken, panel, railOpen, fullScreen, showMarkups, zoom, canvasWidth]);
  useEffect(() => {
    if (!contextMenu) return undefined;
    const close = () => setContextMenu(null);
    const onKey = event => { if (event.key === 'Escape') close(); };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', close, true);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', onKey); window.removeEventListener('scroll', close, true); };
  }, [contextMenu]);
  useEffect(() => {
    if (!insertDialog.open || !insertDialog.at) return undefined;
    const closeOutside = event => {
      if (insertAtRef.current && event.target instanceof Node && insertAtRef.current.contains(event.target)) return;
      setInsertDialog({ open: false, anchorId: null, at: null });
    };
    const onKey = event => { if (event.key === 'Escape') { event.preventDefault(); setInsertDialog({ open: false, anchorId: null, at: null }); } };
    document.addEventListener('pointerdown', closeOutside, true);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', closeOutside, true); document.removeEventListener('keydown', onKey); };
  }, [insertDialog.open, insertDialog.at]);
  useEffect(() => {
    if (!findOpen || !matchBlocks.length) return;
    const id = matchBlocks[Math.min(activeMatch, matchBlocks.length - 1)];
    document.querySelector(`[data-doc-block="${id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [findOpen, activeMatch, matchBlocks]);
  useEffect(() => { setActiveMatch(0); }, [findText, findOptions, findScope]);
  useEffect(() => {
    const supported = typeof CSS !== 'undefined' && CSS.highlights && typeof Highlight !== 'undefined';
    if (!supported) return undefined;
    const ranges = [];
    if (showMarkups) {
      for (const comment of allComments) {
        if (comment.parentId || comment.resolvedAt || !comment.blockId) continue;
        const anchor = parseCommentAnchor(comment.blockId);
        if (!anchor.ranged) continue;
        const el = document.querySelector(`[data-block-editor="${anchor.blockId}"]`);
        const range = rangeFromOffsets(el, anchor.start, anchor.end);
        if (range) ranges.push(range);
      }
    }
    if (ranges.length) CSS.highlights.set('doc-comment-anchors', new Highlight(...ranges));
    else CSS.highlights.delete('doc-comment-anchors');
    return () => CSS.highlights.delete('doc-comment-anchors');
  }, [allComments, content, resetToken, panel, showMarkups]);
  useEffect(() => {
    if (!presentOpen) return undefined;
    const onKey = event => {
      if (event.key === ' ' && event.target instanceof HTMLButtonElement) return;
      if (event.key === 'ArrowRight' || event.key === 'PageDown' || event.key === ' ') { event.preventDefault(); setPresentIndex(index => Math.min(Math.max(0, blocks.length - 1), index + 1)); }
      if (event.key === 'ArrowLeft' || event.key === 'PageUp') { event.preventDefault(); setPresentIndex(index => Math.max(0, index - 1)); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [presentOpen, blocks.length]);
  useEffect(() => {
    function onKey(event) {
      if (event.defaultPrevented || event.isComposing) return;
      if (event.key === 'Escape' && fullScreen) { event.preventDefault(); setFullScreen(false); return; }
      if (presentOpen) return;
      const target = event.target;
      const typing = target instanceof Element && Boolean(target.closest('input, textarea, select, [contenteditable="true"]'));
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's' && !event.shiftKey) { event.preventDefault(); void saveNow(); return; }
      if (event.altKey && event.key === '/') { event.preventDefault(); setMenuSearchOpen(true); return; }
      if ((event.ctrlKey || event.metaKey) && event.key === '/' && !event.shiftKey) { event.preventDefault(); setShortcutsOpen(true); return; }
      if (event.key === '?' && !typing) { event.preventDefault(); setShortcutsOpen(true); return; }
      const inCanvas = target instanceof Element && Boolean(target.closest('.doc-canvas-wrap'));
      if (!inCanvas && typing) return;
      const globalIds = new Set(['edit.undo', 'edit.redo', 'edit.find', 'file.print', 'file.history', 'view.fullScreen', 'view.collapseMenus', 'tools.wordCount']);
      if (event.key === 'Tab' && inCanvas && editingAllowed && target?.closest?.('[data-block-editor]')) {
        const id = event.shiftKey ? 'format.outdent' : 'format.indent';
        const state = commandState(registry.get(id) || { isAvailable: () => false, isActive: () => false, isDisabled: () => true, disabledReason: () => '' });
        if (state.available && !state.disabled) { event.preventDefault(); run(id); return; }
      }
      for (const command of commands) {
        const shortcuts = [command.shortcut, command.alternateShortcut].filter(Boolean);
        if (!shortcuts.length) continue;
        if (!shortcuts.some(shortcut => /Mod|Ctrl|Alt/.test(shortcut))) continue;
        if (!shortcuts.some(shortcut => matchesShortcut(event, shortcut))) continue;
        if (!inCanvas && !globalIds.has(command.id)) continue;
        if (inCanvas && target instanceof Element && target.closest('[contenteditable="true"], input, textarea')
          && ['edit.cut', 'edit.copy', 'edit.paste', 'edit.pastePlain', 'edit.selectAll', 'edit.delete'].includes(command.id)) continue;
        const state = commandState(command);
        if (!state.available) continue;
        event.preventDefault();
        if (!state.disabled) command.execute();
        return;
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [commands, registry, presentOpen, fullScreen, editingAllowed]);

  if (!content && !query.isError && !query.isPaused) return <div className="v-page v-apps-page v-doc-page" lang={locale}>
    <WorkspaceSkeleton variant="editor" label={t('Loading…')} />
  </div>;
  if (!content) {
    const issue = nativeLoadIssue(query.error);
    const access = issue === 'access';
    const detail = access ? t('This item is no longer available or you do not have access.')
      : issue === 'workspace' ? t('Check that you’re signed in to the right workspace and try again.')
      : issue === 'limited' ? t('Wait a minute and try again.')
      : t('Check your connection and try again in a moment.');
    return <div className="v-page v-apps-page v-doc-page" lang={locale}>
      <StateMessage tone="error" headingLevel={1} title={access ? t('Document unavailable') : t('Could not open document')} detail={detail}>
        <ProductAction onClick={() => navigate(hubUrl())}>{t('Back to list')}</ProductAction>
        <ProductAction busy={query.isFetching} onClick={() => query.refetch()}>{t('Try again')}</ProductAction>
        {access && requestState !== 'sent' && <ProductAction variant="secondary" busy={requestState === 'sending'} onClick={() => void requestAccess()}>{t('Request access')}</ProductAction>}
        {access && requestState === 'sent' && <span role="status">{t('Access request sent')}</span>}
      </StateMessage>
    </div>;
  }

  const blank = isDocumentBlank(content, activeTab);
  const itemName = content.titleOverride && content.title ? content.title : (queryItem?.name || content.title || t('Document'));
  const statusLabel = saveState === 'saving' ? t('Saving…') : saveState === 'error' ? t('Saving failed') : saveState === 'conflict' ? t('Changed elsewhere') : saveState === 'offline_queued' ? t('Saved on this device') : saveState === 'dirty' ? t('Unsaved changes') : !canEdit ? t('Viewing') : t('Saved');
  const StatusIcon = saveState === 'error' || saveState === 'conflict' ? CircleAlert : saveState === 'offline_queued' ? CloudOff : saveState === 'saving' ? Loader2 : Cloud;
  const pageNumberConfig = content.pageNumberConfig || {};
  const watermark = content.watermark || {};
  const showPageChrome = (pageIndex) => pageIndex > 0 || !content.differentFirstPage;
  const pageNumberVisible = (pageIndex) => pageNumberConfig.enabled && (pageIndex > 0 || pageNumberConfig.showOnFirstPage !== false) && showPageChrome(pageIndex);

  function renderBlock(block) {
    const index = blocks.findIndex(row => row.id === block.id);
    const blockCommentCount = commentCounts[block.id] || 0;
    const paragraphStyle = paragraphStyleOf(block);
    const imageWrap = block.type === 'image' ? imageWrapOf(block) : undefined;
    const breakStyle = block.type === 'pageBreak' && block.breakType === 'column' ? { breakAfter: 'column' }
      : block.type === 'pageBreak' && block.breakType === 'section-continuous' ? { breakAfter: 'auto' } : undefined;
    const blockStyle = { ...(imageWrap ? { ...breakStyle, ...imageWrapStyle(block) } : breakStyle), ...(block.direction ? { direction: block.direction } : {}) };
    return <div key={block.id} className="doc-block" data-type={block.type} data-paragraph-style={paragraphStyle !== 'normal' ? paragraphStyle : undefined}
      dir={block.direction === 'rtl' ? 'rtl' : block.direction === 'ltr' ? 'ltr' : undefined}
      data-break-type={block.type === 'pageBreak' ? (block.breakType || 'page') : undefined} data-wrap={imageWrap} style={blockStyle}
      data-active={activeBlockId === block.id || undefined} data-doc-block={block.id} data-match={findResult.matches.has(block.id) || undefined}
      data-has-comments={blockCommentCount > 0 || undefined} data-selected-image={activeImage?.id === block.id || undefined}
      data-margin-hover={marginHoverBlockId === block.id || undefined}
      onClick={() => { if (suggesting || ['image', 'table', 'drawing', 'chart'].includes(block.type)) setActiveBlockId(block.id); }}
      onContextMenu={event => {
        event.preventDefault();
        const cell = event.target instanceof Element ? event.target.closest('[data-table-cell]') : null;
        if (cell) {
          const [blockId, row, col] = cell.getAttribute('data-table-cell').split(':');
          setTableCell({ blockId, row: Number(row), col: Number(col) });
        }
        setActiveBlockId(block.id);
        const x = Math.min(window.innerWidth - 252, Math.max(8, event.clientX));
        const y = Math.min(window.innerHeight - 360, Math.max(8, event.clientY));
        setContextMenu({ x, y, blockId: block.id });
      }}>
      {collabState.connected && livePeople.filter(person => person.connectionId !== collabState.you?.connectionId && person.blockId === block.id).map(person => <span key={person.connectionId} className="doc-live-cursor" style={{ '--doc-presence-color': person.color || '#0071e3' }} title={`${person.displayName} · ${presenceModeLabel(person.mode, t)}`}><i aria-hidden="true" />{person.displayName}</span>)}
      <div className="doc-block-main">
        {isTocBlock(block) ? <nav className="doc-toc-block" aria-label={t('Table of contents')}>
          <strong>{t('Table of contents')}</strong>
          {outline.length ? <ol>{outline.map(({ block: heading, level, label }) => <li key={heading.id} data-level={level}><button type="button" onClick={() => jumpToBlock(heading.id)}>{label}</button></li>)}</ol>
            : <p>{t('Headings that you add to the document will appear here.')}</p>}
        </nav>
        : ['bullets', 'numbers', 'checklist'].includes(block.type) ? <div className="doc-list-block" data-kind={block.type} dir={block.direction === 'rtl' ? 'rtl' : block.direction === 'ltr' ? 'ltr' : undefined}>
          {(block.items || []).map((item, itemIndex) => <div key={itemIndex} className="doc-list-item">
            {block.type === 'checklist' ? <input type="checkbox" checked={Boolean(item.done)} disabled={!editingAllowed} aria-label={t('Mark item done')}
              onChange={event => updateBlock(block.id, { items: block.items.map((row, i) => i === itemIndex ? { ...row, done: event.target.checked } : row) })} />
              : <span className="doc-list-marker" aria-hidden="true">{block.type === 'numbers' ? `${(Number(block.startNumber) || 1) + itemIndex}.` : (block.indent ? '◦' : '•')}</span>}
            <span className="doc-list-field" dir={block.direction === 'rtl' ? 'rtl' : block.direction === 'ltr' ? 'ltr' : 'auto'}>
              <span aria-hidden="true">{item.text || ''}{'\u200b'}</span>
              <textarea rows={1} value={item.text || ''} dir={block.direction === 'rtl' || block.direction === 'ltr' ? block.direction : 'auto'} readOnly={!editingAllowed} aria-label={t(block.type === 'checklist' ? 'Checklist item' : 'List item')}
              onChange={event => updateBlock(block.id, { items: block.items.map((row, i) => i === itemIndex ? { ...row, text: event.target.value.replace(/\r?\n/g, ' ') } : row) }, false)}
              onFocus={() => { if (editingAllowed) beginEdit(block.id); }} onBlur={() => { if (editingAllowed) endEdit(); }}
              onKeyDown={event => {
                if (!editingAllowed || event.nativeEvent.isComposing) return;
                if (event.key === 'Enter') {
                  event.preventDefault();
                  const next = [...block.items]; next.splice(itemIndex + 1, 0, { text: '', done: false });
                  updateBlock(block.id, { items: next }); setResetToken(value => value + 1);
                  requestAnimationFrame(() => document.querySelector(`[data-doc-list="${block.id}:${itemIndex + 1}"]`)?.focus());
                } else if (event.key === 'Backspace' && !item.text && block.items.length > 1) {
                  event.preventDefault();
                  updateBlock(block.id, { items: block.items.filter((_, i) => i !== itemIndex) }); setResetToken(value => value + 1);
                } else if (event.key === 'Tab' && editingAllowed) {
                  event.preventDefault(); changeIndent(event.shiftKey ? -1 : 1);
                }
              }} data-doc-list={`${block.id}:${itemIndex}`} />
            </span>
            {editingAllowed && (block.items || []).length > 1 && <button type="button" className="doc-list-remove" aria-label={t('Remove item')} onClick={() => { updateBlock(block.id, { items: block.items.filter((_, i) => i !== itemIndex) }); setResetToken(value => value + 1); }}><X size={13} aria-hidden="true" /></button>}
          </div>)}
          {editingAllowed && <button type="button" className="doc-add-item" onClick={() => { updateBlock(block.id, { items: [...(block.items || []), { text: '', done: false }] }); setResetToken(value => value + 1); }}><Plus size={14} aria-hidden="true" />{t('Add item')}</button>}
        </div>
        : TEXT_TYPES.includes(block.type) ? (() => {
          const suggestion = inlineByBlock.get(block.id);
          if (suggestion && showMarkups) {
            return <div className="doc-suggestion-block" data-suggestion-id={suggestion.id}>
              <div className="doc-rich doc-suggestion-preview" role="group" style={blockParagraphStyle(block)}
                data-type={block.type} data-paragraph-style={paragraphStyle !== 'normal' ? paragraphStyle : undefined}
                aria-label={t('Suggested edit: {original} to {proposed}', { original: runsText(suggestion.originalRuns) || t('Empty'), proposed: runsText(suggestion.proposedRuns) || t('Empty') })}
                dangerouslySetInnerHTML={{ __html: inlineDiffHtml(suggestion.originalRuns, suggestion.proposedRuns) }} />
              <div className="doc-suggestion-actions">
                <span className="doc-suggestion-label">{suggestion.authorUid && suggestion.authorUid === account?.id ? t('Suggested by you') : t('Suggested edit')}</span>
                {canEdit && <button type="button" className="doc-suggestion-accept" onClick={event => { event.stopPropagation(); void acceptInlineSuggestion(suggestion).catch(() => {}); }}><Check size={13} aria-hidden="true" />{t('Accept')}</button>}
                {canEdit && <button type="button" className="doc-suggestion-reject" onClick={event => { event.stopPropagation(); void rejectInlineSuggestion(suggestion).catch(() => {}); }}><X size={13} aria-hidden="true" />{t('Reject')}</button>}
              </div>
            </div>;
          }
          const displayBlock = suggestion && !showMarkups ? { ...block, runs: suggestion.proposedRuns } : block;
          return <RichBlock key={`${block.id}:${resetToken}:${suggestion ? suggestion.id : 'plain'}:${showMarkups ? 'm' : 'c'}`} block={displayBlock}
            initialHtml={runsToHtml(displayBlock.runs || [{ text: '' }])} disabled={!directEditingAllowed || Boolean(suggestion)}
            suggesting={suggesting && !suggestion} onSuggestRuns={runs => createInlineSuggestion(block.id, runs)}
            spellCheck={spellcheck} preferences={content.docPreferences}
            label={t(block.type === 'heading1' ? 'Heading 1' : block.type === 'heading2' ? 'Heading 2' : block.type === 'heading3' ? 'Heading 3' : paragraphStyle === 'title' ? 'Title' : paragraphStyle === 'subtitle' ? 'Subtitle' : paragraphStyle === 'heading4' ? 'Heading 4' : paragraphStyle === 'heading5' ? 'Heading 5' : paragraphStyle === 'heading6' ? 'Heading 6' : 'Text')}
            placeholder={directEditingAllowed && blank && !index ? t('Start writing…') : undefined}
            onFocus={beginEdit} onChange={runs => updateBlock(block.id, { runs }, false)} onSelectionChange={updateSelectionState}
            onAtTrigger={(id, at) => setInsertDialog({ open: true, anchorId: id, at: at || null })} onBlurBlock={() => endEdit()} />;
        })()
        : block.type === 'code' ? <div className="doc-code-block">
          <div className="doc-code-head"><Code size={15} aria-hidden="true" /><span>{t('Code block')}</span>
            <select className="v-field" aria-label={t('Code language')} value={block.language || 'text'} disabled={!editingAllowed} onChange={event => updateBlock(block.id, { language: event.target.value })}>
              {CODE_LANGUAGES.map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
            </select>
          </div>
          <textarea value={block.code || ''} disabled={!editingAllowed} spellCheck="false" aria-label={t('Code block')} rows={Math.min(12, Math.max(3, String(block.code || '').split('\n').length))}
            onChange={event => updateBlock(block.id, { code: event.target.value }, false)} onFocus={() => beginEdit(block.id)} onBlur={endEdit} />
        </div>
        : block.type === 'chips' ? <div className="doc-chips-row">
          {(block.chips || []).map((chip, chipIndex) => {
            const Icon = chip.kind === 'date' ? CalendarDays : chip.kind === 'person' ? User : chip.kind === 'file' ? FileText : chip.kind === 'event' ? CalendarDays : chip.kind === 'place' ? MapPin : chip.kind === 'dropdown' ? ListFilter : chip.kind === 'task' ? Check : Tag;
            const href = chipExternalHref(chip);
            return <div key={chip.id || chipIndex} className="doc-chip" data-kind={chip.kind}>
              <Icon size={15} aria-hidden="true" />
              <div className="doc-chip-copy">
                <input value={chip.label || ''} disabled={!editingAllowed} aria-label={t('Chip label')} maxLength={200} onFocus={() => beginEdit(block.id)} onBlur={endEdit}
                  onChange={event => updateBlock(block.id, { chips: block.chips.map((row, i) => i === chipIndex ? { ...row, label: event.target.value } : row) }, false)} />
                <input value={chip.detail || ''} disabled={!editingAllowed} aria-label={t('Chip detail')} maxLength={300} placeholder={t('Detail')} onFocus={() => beginEdit(block.id)} onBlur={endEdit}
                  onChange={event => updateBlock(block.id, { chips: block.chips.map((row, i) => i === chipIndex ? { ...row, detail: event.target.value } : row) }, false)} />
              </div>
              {href && <a className="doc-chip-open" href={href} aria-label={t('Open chip')} title={href}
                onClick={event => { if (href.startsWith('/dashboard/')) { event.preventDefault(); event.stopPropagation(); navigate(href); } }}><LinkIcon size={13} aria-hidden="true" /></a>}
              {chip.kind === 'file' && editingAllowed && <button type="button" className="doc-chip-action" onClick={() => setChipPickerTarget({ blockId: block.id, chipIndex })} aria-label={t('Choose file')}><FileText size={14} aria-hidden="true" /></button>}
              {editingAllowed && (block.chips || []).length > 1 && <button type="button" className="doc-chip-remove" onClick={() => updateBlock(block.id, { chips: block.chips.filter((_, i) => i !== chipIndex) })} aria-label={t('Remove chip')}><X size={14} aria-hidden="true" /></button>}
            </div>;
          })}
          {(block.preset === 'calendarEvent' || block.preset === 'meetingNotes') && editingAllowed && <button type="button" className="doc-chip-add" onClick={() => void addDraftToCalendar(block.id)}><CalendarDays size={14} aria-hidden="true" />{t('Add to Calendar')}</button>}
          {editingAllowed && <DropdownMenu>
            <DropdownMenuTrigger asChild><button type="button" className="doc-chip-add" aria-label={t('Add chip')}><Plus size={14} aria-hidden="true" />{t('Chip')}</button></DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="files-action-menu">
              {['date', 'person', 'file', 'event', 'place', 'dropdown', 'task', 'status'].map(kind => <DropdownMenuItem key={kind} onSelect={() => ['event', 'person', 'task'].includes(kind) ? setChipSource({ kind, blockId: block.id }) : updateBlock(block.id, { chips: [...(block.chips || []), chipDefaults(kind, t, locale)] })}>{t(kind === 'date' ? 'Date' : kind === 'person' ? 'People' : kind === 'file' ? 'File' : kind === 'event' ? 'Calendar event' : kind === 'place' ? 'Place' : kind === 'dropdown' ? 'Dropdown' : kind === 'task' ? 'Task' : 'Status')}</DropdownMenuItem>)}
            </DropdownMenuContent>
          </DropdownMenu>}
        </div>
        : block.type === 'bookmark' ? <div className="doc-bookmark-block">
          <Bookmark size={19} aria-hidden="true" />
          <div className="doc-bookmark-fields">
            <input value={block.title || ''} disabled={!editingAllowed} placeholder={t('Bookmark title')} aria-label={t('Bookmark title')} maxLength={300} onFocus={() => beginEdit(block.id)} onBlur={endEdit} onChange={event => updateBlock(block.id, { title: event.target.value }, false)} />
            <input value={block.url || ''} disabled={!editingAllowed} placeholder="https://" aria-label={t('Bookmark URL')} maxLength={2000} onFocus={() => beginEdit(block.id)} onBlur={endEdit} onChange={event => updateBlock(block.id, { url: event.target.value }, false)} />
            <input value={block.description || ''} disabled={!editingAllowed} placeholder={t('Add a short description.')} aria-label={t('Bookmark description')} maxLength={1000} onFocus={() => beginEdit(block.id)} onBlur={endEdit} onChange={event => updateBlock(block.id, { description: event.target.value }, false)} />
          </div>
          {safeHref(block.url) && <a className="doc-bookmark-open" href={safeHref(block.url)} target="_blank" rel="noreferrer" aria-label={t('Open link')}><LinkIcon size={15} aria-hidden="true" /></a>}
        </div>
        : block.type === 'signature' ? <div className="doc-signature-block">
          <div className="doc-signature-preview"><span className="doc-signature-script">{block.signer || t('Unsigned')}</span><span>{block.role}</span><small>{block.date}</small></div>
          <div className="doc-signature-fields">
            <label>{t('Signer')}<input className="v-field" value={block.signer || ''} disabled={!editingAllowed} maxLength={180} onFocus={() => beginEdit(block.id)} onBlur={endEdit} onChange={event => updateBlock(block.id, { signer: event.target.value }, false)} /></label>
            <label>{t('Role')}<input className="v-field" value={block.role || ''} disabled={!editingAllowed} maxLength={180} onFocus={() => beginEdit(block.id)} onBlur={endEdit} onChange={event => updateBlock(block.id, { role: event.target.value }, false)} /></label>
            <label>{t('Date')}<input className="v-field" type="date" value={block.date || ''} disabled={!editingAllowed} onFocus={() => beginEdit(block.id)} onBlur={endEdit} onChange={event => updateBlock(block.id, { date: event.target.value }, false)} /></label>
            <label>{t('Note')}<input className="v-field" value={block.note || ''} disabled={!editingAllowed} maxLength={500} onFocus={() => beginEdit(block.id)} onBlur={endEdit} onChange={event => updateBlock(block.id, { note: event.target.value }, false)} /></label>
          </div>
          <p className="doc-signature-note">{t('Typed sign-off only; this is not a legally binding eSignature service.')}</p>
        </div>
        : block.type === 'math' ? <div className="doc-math-block">
          <span className="doc-math-preview" aria-label={t('Formula preview')}>{block.text || 'E = mc^2'}</span>
          <input className="v-field" value={block.text || ''} disabled={!editingAllowed} aria-label={t('Formula')} placeholder="E = mc^2" onFocus={() => beginEdit(block.id)} onBlur={endEdit} onChange={event => updateBlock(block.id, { text: event.target.value }, false)} />
        </div>
        : block.type === 'table' ? (() => {
          const renderRows = tableRenderRows(block); const style = tableStyleOf(block);
          const colCount = block.rows?.[0]?.length || 0;
          const resizing = tableResize?.blockId === block.id ? tableResize : null;
          const baseWidths = tableColWidths(block);
          const baseHeights = tableRowHeights(block);
          const widths = resizing?.kind === 'col' ? resizing.widths : baseWidths;
          const heights = resizing?.kind === 'row' ? resizing.heights : baseHeights;
          const hasColWidths = Array.isArray(block.colWidths) || resizing?.kind === 'col';
          const cellStyles = normalizeTableCellStyles(block);
          const perSide = hasPerSideTableBorders(block, style, cellStyles);
          const colHandles = new Map();
          const seenBoundaries = new Set();
          for (const line of renderRows) for (const cell of line) {
            const rightEdge = cell.c + cell.colSpan - 1;
            if (rightEdge < colCount - 1 && !seenBoundaries.has(rightEdge)) {
              seenBoundaries.add(rightEdge);
              colHandles.set(cell.r + ':' + cell.c, rightEdge);
            }
          }
          const localSelection = tableRange?.blockId === block.id ? {
            r1: Math.min(tableRange.start.row, tableRange.end.row), r2: Math.max(tableRange.start.row, tableRange.end.row),
            c1: Math.min(tableRange.start.col, tableRange.end.col), c2: Math.max(tableRange.start.col, tableRange.end.col),
          } : null;
          return <div className="doc-table-wrap">
            <table className="doc-table" data-resizing={resizing?.kind || undefined} data-border-style={style.borderStyle} style={{
              '--doc-table-border': style.borderColor, '--doc-table-border-width': `${style.borderWidth}px`, '--doc-table-border-style': style.borderStyle,
              '--doc-table-cell-bg': style.cellBackground,
              '--doc-table-header-bg': style.headerBackground, '--doc-table-header-color': style.headerColor,
              '--doc-table-cell-pad': `${style.cellPadding}px`, '--doc-table-valign': style.verticalAlign,
              tableLayout: hasColWidths ? 'fixed' : undefined,
            }}>
              {hasColWidths && <colgroup>{widths.map((width, widthIndex) => <col key={widthIndex} style={{ width: `${width}%` }} />)}</colgroup>}
              <tbody>{renderRows.map((line, lineIndex) => {
                const rowIndex = line[0]?.r ?? lineIndex;
                const rowHeight = heights[rowIndex] || 0;
                return <tr key={lineIndex} data-header={block.headerRow && lineIndex === 0 ? 'true' : undefined} style={rowHeight ? { height: `${rowHeight}px` } : undefined}>
                  {line.map(cell => {
                    const CellTag = cell.header ? 'th' : 'td';
                    const selected = Boolean(localSelection && cell.r >= localSelection.r1 && cell.r <= localSelection.r2 && cell.c >= localSelection.c1 && cell.c <= localSelection.c2);
                    const cellStyle = cellStyles[cell.r + ':' + cell.c] || {};
                    const cellCss = tableCellInlineStyle(cellStyle, style);
                    if (perSide) {
                      delete cellCss.border;
                      Object.assign(cellCss, tableCellBorderStyle(block, cell, style, cellStyle));
                    }
                    const inputCss = tableCellInputStyle(cellStyle);
                    const colBorder = colHandles.get(cell.r + ':' + cell.c);
                    const rowBorder = lineIndex < renderRows.length - 1 && cell === line[0] ? cell.r + cell.rowSpan - 1 : undefined;
                    return <CellTag key={`${cell.r}:${cell.c}`} rowSpan={cell.rowSpan > 1 ? cell.rowSpan : undefined} colSpan={cell.colSpan > 1 ? cell.colSpan : undefined}
                      data-merged={cell.rowSpan > 1 || cell.colSpan > 1 || undefined} data-selected={selected || undefined} data-styled={Object.keys(cellStyle).length > 0 || undefined}
                      style={Object.keys(cellCss).length ? cellCss : undefined}>
                      {cellInput(block, cell.r, cell.c, cell.value, t('Cell {row}, {col}', { row: cell.r + 1, col: cell.c + 1 }), inputCss)}
                      {colBorder !== undefined && editingAllowed && <button type="button" className="doc-col-resize" data-col-border={colBorder}
                        data-dragging={(resizing?.kind === 'col' && resizing.index === colBorder) || undefined}
                        aria-label={t('Resize column {column}', { column: colBorder + 1 })} title={`${t('Drag to resize column')} · ${t('Double-click to reset')}`}
                        onClick={event => event.stopPropagation()} onDoubleClick={event => resetTableColumnWidthAt(event, block)}
                        onPointerDown={event => beginTableColResize(event, block, colBorder)} onPointerMove={moveTableResize}
                        onPointerUp={event => finishTableResize(event, true)} onPointerCancel={event => finishTableResize(event, false)}
                        onKeyDown={event => tableColKeyDown(event, block, colBorder)} />}
                      {rowBorder !== undefined && editingAllowed && <button type="button" className="doc-row-resize" data-row-border={rowBorder}
                        data-dragging={(resizing?.kind === 'row' && resizing.index === rowBorder) || undefined}
                        aria-label={t('Resize row {row}', { row: rowBorder + 1 })} title={`${t('Drag to resize row')} · ${t('Double-click to reset')}`}
                        onClick={event => event.stopPropagation()} onDoubleClick={event => resetTableRowHeightAt(event, block, rowBorder)}
                        onPointerDown={event => beginTableRowResize(event, block, rowBorder)} onPointerMove={moveTableResize}
                        onPointerUp={event => finishTableResize(event, true)} onPointerCancel={event => finishTableResize(event, false)}
                        onKeyDown={event => tableRowKeyDown(event, block, rowBorder)} />}
                    </CellTag>;
                  })}
                </tr>;
              })}</tbody>
            </table>
          </div>;
        })()
        : block.type === 'image' ? (() => {
          const imageFill = imageWrap === 'left' || imageWrap === 'right';
          const imageActive = activeBlockId === block.id;
          const dragging = imageDrag?.blockId === block.id ? imageDrag : null;
          const displayBlock = dragging
            ? { ...block, ...(dragging.kind === 'move' ? { offsetX: dragging.offsetX, offsetY: dragging.offsetY } : { rotation: dragging.rotation }) }
            : block;
          const baseImageStyle = imageBlockStyle(block, { fill: imageFill });
          const imageStyle = dragging ? imageBlockStyle(displayBlock, { fill: imageFill }) : baseImageStyle;
          const stageStyle = imageStageStyle(block, { fill: imageFill });
          return <figure className="doc-image-block" data-align={block.align || 'center'} data-width={block.width || 100} data-wrap={imageWrap}>
            <div className="doc-image-stage" style={stageStyle} data-active={imageActive || undefined} data-dragging={dragging?.kind || undefined}
              onDragStart={event => event.preventDefault()}
              onPointerDown={event => {
                if (!editingAllowed || !(event.target instanceof Element)) return;
                const onMoveHandle = Boolean(event.target.closest('.doc-image-move-handle'));
                const onImage = event.target.classList?.contains('doc-image');
                if (!onMoveHandle && !(onImage && imageActive)) return;
                beginImageMove(event, block, event.currentTarget);
              }}
              onPointerMove={moveImageDrag} onPointerUp={event => finishImageDrag(event, true)} onPointerCancel={event => finishImageDrag(event, false)}>
              <FileImage itemId={block.itemId} src={block.src} filesClient={filesClient} alt={block.alt || block.caption || t('Attached image')} t={t} style={{ ...imageStyle, width: '100%' }} />
              {editingAllowed && <div className="doc-image-handles">
                <button type="button" className="doc-image-move-handle" data-dragging={dragging?.kind === 'move' || undefined}
                  aria-label={t('Move image')} title={`${t('Drag to move image')} · ${t('Arrow keys nudge position')}`}
                  onKeyDown={event => imageHandleKeyDown(event, block, 'move')}><Move size={14} aria-hidden="true" /></button>
                <button type="button" className="doc-image-rotate-handle" data-dragging={dragging?.kind === 'rotate' || undefined}
                  aria-label={t('Rotate image')} title={`${t('Drag to rotate image')} · ${t('Arrow keys rotate')} · ${t('Double-click to reset')}`}
                  onPointerDown={event => beginImageRotate(event, block)} onPointerMove={moveImageDrag}
                  onPointerUp={event => finishImageDrag(event, true)} onPointerCancel={event => finishImageDrag(event, false)}
                  onDoubleClick={event => resetImageRotation(event, block)} onKeyDown={event => imageHandleKeyDown(event, block, 'rotate')}><RotateCw size={14} aria-hidden="true" /></button>
              </div>}
            </div>
            <figcaption>
              <input className="v-field" value={block.caption || ''} disabled={!editingAllowed} placeholder={t('Image caption (optional)')} aria-label={t('Image caption')} onFocus={() => beginEdit(block.id)} onBlur={endEdit} onChange={event => updateBlock(block.id, { caption: event.target.value }, false)} />
            </figcaption>
          </figure>;
        })()
        : block.type === 'drawing' ? <DrawingBlock block={block} editingAllowed={editingAllowed} active={activeBlockId === block.id} t={t}
          onChange={(patch, history) => updateBlock(block.id, patch, history)} onSelect={setActiveBlockId}
          onBeginEdit={beginEdit} onEndEdit={endEdit} onDone={() => setActiveBlockId(null)} />
        : block.type === 'chart' ? <ChartBlock block={block} editingAllowed={editingAllowed} active={activeBlockId === block.id} t={t}
          onChange={(patch, history) => updateBlock(block.id, patch, history)} onSelect={setActiveBlockId}
          onBeginEdit={beginEdit} onEndEdit={endEdit} onUpdateSource={blockId => void refreshLinkedChart(blockId)} updating={chartUpdating === block.id} />
        : block.type === 'divider' ? <hr className="doc-divider" />
        : <div className="doc-page-break" data-break-type={block.breakType || 'page'}><span>{breakLabel(block, t)}</span></div>}
      </div>
      {(editingAllowed || (blockCommentCount > 0 && showMarkups)) && <div className="doc-block-tools">
        {blockCommentCount > 0 && showMarkups && <button type="button" className="doc-comment-badge" aria-label={t('Comments on this block ({count})', { count: blockCommentCount })}
          onClick={event => { event.stopPropagation(); setActiveBlockId(block.id); setPanel('comments'); }}><MessageSquare size={14} aria-hidden="true" /><span>{blockCommentCount}</span></button>}
        {editingAllowed && <DropdownMenu>
          <DropdownMenuTrigger asChild><button type="button" className="doc-block-more" aria-label={t('Block actions')}><MoreHorizontal size={16} aria-hidden="true" /></button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" sideOffset={4} className="files-action-menu">
            <DropdownMenuLabel className="files-action-menu-label">{t(block.type === 'paragraph' ? 'Paragraph' : block.type === 'code' ? 'Code block' : block.type === 'chips' ? 'Smart chips' : block.type === 'bookmark' ? 'Web bookmark' : block.type === 'signature' ? 'Sign-off' : block.type === 'image' ? 'Image' : block.type === 'table' ? 'Table' : block.type === 'drawing' ? 'Drawing' : block.type === 'chart' ? 'Chart' : isTocBlock(block) ? 'Table of contents' : block.type)}</DropdownMenuLabel>
            <DropdownMenuItem onSelect={() => addBlock('paragraph', index)}><Plus size={15} aria-hidden="true" />{t('Insert block below')}</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => duplicateBlock(block.id)}><Copy size={15} aria-hidden="true" />{t('Duplicate block')}</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setSavedDialog({ open: true, blockId: block.id, name: blockLabel(block, 40) || t('Saved block') })}><Bookmark size={15} aria-hidden="true" />{t('Save as reusable block')}</DropdownMenuItem>
            {block.type === 'image' && <DropdownMenuItem onSelect={() => { setActiveBlockId(block.id); openImageOptions(); }}><Settings size={15} aria-hidden="true" />{t('Image options')}</DropdownMenuItem>}
            <DropdownMenuSeparator />
            <DropdownMenuItem disabled={index <= 0} onSelect={() => moveBlock(block.id, -1)}>↑ {t('Move block up')}</DropdownMenuItem>
            <DropdownMenuItem disabled={index >= blocks.length - 1} onSelect={() => moveBlock(block.id, 1)}>↓ {t('Move block down')}</DropdownMenuItem>
            <DropdownMenuItem disabled={blocks.length <= 1} onSelect={() => removeBlock(block.id)}><Trash2 size={15} aria-hidden="true" />{t('Delete block')}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>}
      </div>}
    </div>;
  }

  function contextCommand(id) {
    const command = registry.get(id);
    if (!command) return null;
    const state = commandState(command);
    if (!state.available) return null;
    return <button key={id} type="button" role="menuitem" disabled={state.disabled} title={state.disabled ? state.reason : undefined}
      onClick={() => { if (state.disabled) return; setContextMenu(null); command.execute(); }}>
      <DocumentCommandIcon name={command.icon} /><span>{t(command.label)}</span>{command.shortcut && <kbd>{shortcutLabel(command.shortcut)}</kbd>}
    </button>;
  }

  return <div className="v-page v-apps-page v-apps-editor-page v-doc-page" lang={locale} data-mode={effectiveMode}
    data-rail-open={railOpen || undefined} data-fullscreen={fullScreen || undefined} data-menus-hidden={menusHidden || undefined}>
    <input ref={imageInput} type="file" className="sr-only" accept="image/png,image/jpeg,image/webp" onChange={onImageFile} aria-hidden="true" tabIndex={-1} />
    <input ref={coverInput} type="file" className="sr-only" accept="image/png,image/jpeg,image/webp" onChange={onCoverFile} aria-hidden="true" tabIndex={-1} />
    <EditorHeader capabilities={dataCapabilities} item={{ ...(queryItem || {}), name: titleDraft || queryItem?.name || t('Document') }} t={t}
      onBack={backToHub}
      onShare={canShare ? openShare : undefined}
      shareLabel={shareLabel} shareTitle={shareTitle}
      saveState={saveState}
      statusAction={<div className="doc-title-actions">
        <ProductAction variant="quiet" className="doc-title-action" title={t(starred ? 'Starred' : 'Star')} onClick={() => void toggleStar()} aria-pressed={starred}><Star size={17} fill={starred ? 'currentColor' : 'none'} aria-hidden="true" /><span className="editor-action-label">{t(starred ? 'Starred' : 'Star')}</span></ProductAction>
        <ProductAction variant="quiet" className="doc-title-action" title={t('Move')} onClick={moveDocument}><FolderInput size={17} aria-hidden="true" /><span className="editor-action-label">{t('Move')}</span></ProductAction>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="doc-save-status" data-state={saveState} aria-label={statusLabel} title={statusLabel}>
              <StatusIcon size={14} aria-hidden="true" /><span>{statusLabel}</span><ChevronDown size={11} aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" sideOffset={6} className="files-action-menu">
            <DropdownMenuLabel className="files-action-menu-label">{t('Document status')}</DropdownMenuLabel>
            <DropdownMenuItem disabled={saveState === 'saved' || saveState === 'saving' || saveState === 'conflict'} onSelect={() => void saveNow()}><Cloud size={15} aria-hidden="true" />{t('Save now')}</DropdownMenuItem>
            {saveState === 'conflict' && <DropdownMenuItem disabled={recoveryBusy} onSelect={() => setConfirmReload(true)}><RotateCcw size={15} aria-hidden="true" />{t('Reload latest version')}</DropdownMenuItem>}
            {saveState === 'conflict' && <DropdownMenuItem disabled={recoveryBusy} onSelect={() => void resolveConflict(true)}><Copy size={15} aria-hidden="true" />{t('Save a recovery copy')}</DropdownMenuItem>}
            <DropdownMenuSeparator />
            {offlineAvailable && <DropdownMenuItem disabled><CloudOff size={15} aria-hidden="true" />{t('Available offline on this device')}</DropdownMenuItem>}
            <DropdownMenuItem disabled><Clock size={15} aria-hidden="true" />{t('Last saved {when}', { when: lastSavedAt ? formatWhen(lastSavedAt, locale) : t('Not yet') })}</DropdownMenuItem>
            <DropdownMenuItem disabled><History size={15} aria-hidden="true" />{t('Revision {number}', { number: revision })}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>}
      titleEditor={canEdit ? <><h1 className="sr-only">{titleDraft || itemName}</h1><input ref={titleInputRef} className="doc-title-input" value={titleDraft}
        onChange={event => setTitleDraft(event.target.value)} onBlur={() => void commitTitle()}
        onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); } if (event.key === 'Escape') { cancelTitleRef.current = true; event.preventDefault(); event.currentTarget.blur(); } }}
        aria-label={t('Document name')} maxLength={180} /></> : undefined}>
      {canHistory && <ProductAction variant="quiet" className="doc-head-history" title={t('Version history')} onClick={() => openHistory(false)}><History size={17} aria-hidden="true" /><span className="editor-action-label">{t('Version history')}</span></ProductAction>}
      {(canComment || allComments.length > 0) && <ProductAction variant="quiet" className="doc-head-comments" title={t('Comments')} onClick={toggleComments} aria-pressed={panel === 'comments'}>
        <MessageSquare size={17} aria-hidden="true" /><span className="editor-action-label">{t('Comments')}</span>
        {openCommentsCount > 0 && <span className="apps-head-count" aria-label={t('{count} open comments', { count: openCommentsCount })}>{openCommentsCount > 99 ? '99+' : openCommentsCount}</span>}
      </ProductAction>}
      {typeof client.conversations === 'function' && typeof client.sendMessage === 'function' && <ProductAction variant="quiet" className="doc-head-send-chat" title={t('Send to Chat')} onClick={() => setSendChatOpen(true)}><Send size={17} aria-hidden="true" /><span className="editor-action-label">{t('Send to Chat')}</span></ProductAction>}
      <ProductAction variant="quiet" className="doc-head-present" title={t('Present')} onClick={() => { setPresentIndex(0); setPresentOpen(true); }}><Play size={17} aria-hidden="true" /><span className="editor-action-label">{t('Present')}</span></ProductAction>
      {collabState.connected && livePeople.length > 0 && <div className="doc-presence-stack" role="group" aria-label={livePeople.length === 1 ? t('One person in this document') : t('{count} people in this document', { count: livePeople.length })}>
        {livePeople.slice(0, 6).map(person => {
          const self = person.connectionId === collabState.you?.connectionId;
          const title = `${person.displayName}${self ? ' · ' + t('You') : ''} · ${presenceModeLabel(person.mode, t)}`;
          return <span key={person.connectionId} className="doc-presence-avatar" style={{ background: person.color || '#0071e3' }} title={title} aria-label={title}>{presenceInitials(person.displayName)}</span>;
        })}
        {livePeople.length > 6 && <span className="doc-presence-more">+{livePeople.length - 6}</span>}
      </div>}
    </EditorHeader>
    <Dialog open={confirmReload} onOpenChange={open => { if (!recoveryBusy) setConfirmReload(open); }}>
      <DialogContent className="files-dialog">
        <DialogHeader>
          <DialogTitle>{t('Discard your unsaved changes?')}</DialogTitle>
          <DialogDescription>{t('Reloading replaces your edits with the latest saved version. Save a copy first to keep both.')}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <ProductAction disabled={recoveryBusy} onClick={() => setConfirmReload(false)}>{t('Keep editing')}</ProductAction>
          <ProductAction busy={recoveryBusy} onClick={() => void resolveConflict(false)}>{t('Reload latest')}</ProductAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    {saveState === 'conflict' ? <div className="doc-conflict-banner" role="alert">
      <CircleAlert size={18} aria-hidden="true" />
      <div><strong>{t('This document changed elsewhere')}</strong><span>{recoveryError || t('Reload the latest version or save your current changes as a separate copy.')}</span></div>
      <div className="doc-conflict-actions">
        <ProductAction variant="secondary" disabled={recoveryBusy} onClick={() => setConfirmReload(true)}>{t('Reload latest')}</ProductAction>
        <ProductAction variant="primary" busy={recoveryBusy} onClick={() => void resolveConflict(true)}>{t('Save a copy')}</ProductAction>
      </div>
    </div> : saveMessage ? <div className="apps-notice doc-save-notice" data-tone={saveState === 'error' ? 'error' : 'info'} role="status">
      <span>{saveMessage}</span><button type="button" onClick={() => setSaveMessage('')} aria-label={t('Close')}><X size={15} aria-hidden="true" /></button>
    </div> : null}
    {saveState === 'offline_queued' && !saveMessage && <div className="apps-notice doc-save-notice" role="status"><CloudOff size={15} aria-hidden="true" /><span>{t('Loaded from this device. Changes will sync when you reconnect.')}</span></div>}
    <DocumentMenuBar leading={<button type="button" className="doc-tabs-toggle" onClick={toggleRail}
      aria-expanded={railOpen} aria-label={t(railOpen ? 'Collapse tabs and outlines sidebar' : 'Expand tabs and outlines sidebar')}
      title={t(railOpen ? 'Collapse tabs and outlines sidebar' : 'Expand tabs and outlines sidebar')}><PanelLeft size={17} aria-hidden="true" /></button>}
      menus={menus} t={t} hidden={fullScreen || menusHidden} searchOpen={menuSearchOpen} />
    {!fullScreen && !menusHidden && <DocumentToolbar registry={registry} ctx={toolbarCtx} t={t} onOpenMenuSearch={openMenuSearch} />}
    {menusHidden && !fullScreen && <button type="button" className="doc-show-menus" onClick={toggleMenusHidden}><ChevronDown size={14} aria-hidden="true" />{t('Show menus')}</button>}
    {fullScreen && <button type="button" className="doc-fullscreen-exit" onClick={toggleFullScreen}><X size={15} aria-hidden="true" />{t('Exit full screen')}</button>}
    {!fullScreen && equationToolbar && <div className="doc-equation-bar" role="toolbar" aria-label={t('Equation toolbar')}>
      <span className="doc-equation-label"><Sigma size={15} aria-hidden="true" />{t('Equation')}</span>
      {EQUATION_GROUPS.map(group => <div key={group.label} className="doc-equation-group" role="group" aria-label={t(group.label)}>
        <span className="sr-only">{t(group.label)}</span>
        {group.symbols.map(symbol => <button key={symbol} type="button" disabled={!editingAllowed} onClick={() => insertEquationSymbol(symbol)} aria-label={t('Insert {symbol}', { symbol })}>{symbol}</button>)}
      </div>)}
      <button type="button" className="doc-equation-close" onClick={() => setEquationToolbar(false)} aria-label={t('Hide equation toolbar')}><X size={14} aria-hidden="true" /></button>
    </div>}
    {suggesting && <div className="doc-mode-banner" role="status"><MessageSquare size={16} aria-hidden="true" /><span>{t('Suggesting: select a block, then add a suggested replacement in Comments.')} {t('Or edit a text block directly to propose a tracked change.')}</span></div>}
    {commenting && <div className="doc-mode-banner" role="status"><MessageSquare size={16} aria-hidden="true" /><span>{t('Commenting: select text and add comments. Direct editing is turned off.')}</span></div>}
    {findOpen && <div className="doc-find doc-find-v2" role="search" aria-label={t('Find in document')}>
      <Search size={16} aria-hidden="true" />
      <input ref={findInput} className="v-field" type="text" value={findText} onChange={event => setFindText(event.target.value)} placeholder={t('Find in document')} aria-label={t('Find in document')}
        onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); addAnotherMatch(event.shiftKey ? -1 : 1); } if (event.key === 'Escape') { event.preventDefault(); closeFind(); } }} />
      <span className="doc-find-count" role="status">{findText ? (findResult.count === 1 ? t('1 match') : t('{count} matches', { count: findResult.count })) : ''}</span>
      <div className="doc-find-nav"><button type="button" aria-label={t('Previous match')} disabled={!findResult.count} onClick={() => addAnotherMatch(-1)}>↑</button><button type="button" aria-label={t('Next match')} disabled={!findResult.count} onClick={() => addAnotherMatch(1)}>↓</button></div>
      <div className="doc-find-options" role="group" aria-label={t('Search options')}>
        <button type="button" aria-pressed={findOptions.matchCase} aria-label={t('Match case')} onClick={() => setFindOptions(options => ({ ...options, matchCase: !options.matchCase }))} title={t('Match case')}>Aa</button>
        <button type="button" aria-pressed={findOptions.regex} aria-label={t('Use regular expressions (e.g. \\n for newline, \\t for tab)')} onClick={() => setFindOptions(options => ({ ...options, regex: !options.regex }))} title={t('Use regular expressions (e.g. \\n for newline, \\t for tab)')}>.*</button>
        <button type="button" aria-pressed={findOptions.ignoreDiacritics} aria-label={t('Ignore diacritics (e.g. ä = a, E = É, אַ = א)')} onClick={() => setFindOptions(options => ({ ...options, ignoreDiacritics: !options.ignoreDiacritics }))} title={t('Ignore diacritics (e.g. ä = a, E = É, אַ = א)')}>ä</button>
        <label className="doc-find-scope"><span className="sr-only">{t('Search')}</span>
          <select className="v-field" aria-label={t('Search')} value={findScope} onChange={event => setFindScope(event.target.value)}>
            <option value="all">{t('All tabs')}</option><option value="current">{t('Current tab')}</option>
          </select>
        </label>
      </div>
      {editingAllowed && <>
        <input className="v-field doc-find-replace" type="text" placeholder={t('Replace with')} aria-label={t('Replace with')} value={replaceText} onChange={event => setReplaceText(event.target.value)} />
        <ProductAction variant="secondary" disabled={!findResult.count} onClick={replaceOne}>{t('Replace')}</ProductAction>
        <ProductAction variant="secondary" disabled={!findResult.count} onClick={replaceAll}>{t('Replace all')}</ProductAction>
      </>}
      <button type="button" className="apps-icon-btn" onClick={closeFind} aria-label={t('Close')}><X size={17} aria-hidden="true" /></button>
    </div>}
    {editingAllowed && blank && <div className="doc-quick-start" aria-label={t('Start with a building block')}>
      <span>{t('Start with a building block')}</span>
      <div>
        <button type="button" onClick={() => insertPreset('meetingNotes', blocks[0]?.id)}><CalendarDays size={15} aria-hidden="true" />{t('Meeting notes')}</button>
        <button type="button" onClick={() => insertPreset('emailDraft', blocks[0]?.id)}><Mail size={15} aria-hidden="true" />{t('Email draft')}</button>
        <button type="button" onClick={() => insertPreset('calendarEvent', blocks[0]?.id)}><CalendarDays size={15} aria-hidden="true" />{t('Calendar event draft')}</button>
        <button type="button" onClick={() => setInsertDialog({ open: true, anchorId: blocks[0]?.id || null })}><Plus size={15} aria-hidden="true" />{t('More building blocks')}</button>
      </div>
    </div>}
    {editingAllowed && activeTableBlock && <div className="doc-contextual-bar doc-table-bar" role="toolbar" aria-label={t('Table tools')}>
      <span className="doc-contextual-label"><Table2 size={15} aria-hidden="true" />{t('Table')} · {tableCell.row + 1}/{tableCell.col + 1}</span>
      <label className="doc-contextual-field doc-contextual-color" title={t('Border colour')}>
        <span>{t('Border colour')}</span>
        <input type="color" aria-label={t('Border colour')} value={activeCellStyle.borderColor || activeTableCellStyle.borderColor} onChange={event => applySelectedCellStyle({ borderColor: event.target.value })} />
      </label>
      <label className="doc-contextual-field doc-contextual-number" title={t('Border width')}>
        <span>{t('Border width')}</span>
        <input type="number" min="0" max="12" aria-label={t('Border width')} value={activeCellStyle.borderWidth ?? activeTableCellStyle.borderWidth} onChange={event => applySelectedCellStyle({ borderWidth: Math.max(0, Math.min(12, Number(event.target.value) || 0)) })} />
      </label>
      <label className="doc-contextual-field" title={t('Border style')}>
        <span>{t('Border style')}</span>
        <select aria-label={t('Border style')} value={activeCellStyle.borderStyle || activeTableCellStyle.borderStyle || 'solid'} onChange={event => applySelectedCellStyle({ borderStyle: event.target.value })}>
          {TABLE_BORDER_STYLES.map(style => <option key={style} value={style}>{t(style === 'solid' ? 'Solid' : style === 'dashed' ? 'Dashed' : style === 'dotted' ? 'Dotted' : 'Double')}</option>)}
        </select>
      </label>
      <label className="doc-contextual-field doc-contextual-color" title={t('Background colour')}>
        <span>{t('Background colour')}</span>
        <input type="color" aria-label={t('Background colour')} value={activeCellStyle.backgroundColor || activeTableCellStyle.cellBackground} onChange={event => applySelectedCellStyle({ backgroundColor: event.target.value })} />
      </label>
      <button type="button" onClick={distributeActiveTableRows}>{t('Distribute rows')}</button>
      <button type="button" onClick={distributeActiveTableCols}>{t('Distribute columns')}</button>
      <button type="button" onClick={() => openTableOptions(activeTableBlock)}>{t('Table options')}</button>
      {activeCellRect && <div className="doc-table-cell-tools" role="group" aria-label={t('Selected cell formatting')}>
        <button type="button" aria-pressed={activeCellBold} title={t('Bold')} aria-label={t('Bold')} onClick={() => toggleSelectedCellFlag('bold')}><strong>B</strong></button>
        <button type="button" aria-pressed={activeCellItalic} title={t('Italic')} aria-label={t('Italic')} onClick={() => toggleSelectedCellFlag('italic')}><em>I</em></button>
        {[['left', 'Align left', 'Left'], ['center', 'Align center', 'Center'], ['right', 'Align right', 'Right']].map(([value, label, text]) => <button key={value} type="button" aria-label={t(label)} title={t(label)} aria-pressed={(activeCellStyle.align || 'left') === value} onClick={() => applySelectedCellStyle({ align: value })}>{t(text)}</button>)}
        {[['top', 'Align top', 'Top'], ['middle', 'Align middle', 'Middle'], ['bottom', 'Align bottom', 'Bottom']].map(([value, label, text]) => <button key={value} type="button" aria-label={t(label)} title={t(label)} aria-pressed={(activeCellStyle.verticalAlign || activeTableCellStyle.verticalAlign) === value} onClick={() => applySelectedCellStyle({ verticalAlign: value })}>{t(text)}</button>)}
        <label className="doc-cell-color" title={t('Text colour')}><span className="sr-only">{t('Text colour')}</span><input type="color" aria-label={t('Text colour')} value={activeCellStyle.textColor || (activeTableBlock?.headerRow && activeCellRect?.r1 === 0 ? activeTableCellStyle.headerColor : '#1f1f1f')} onChange={event => applySelectedCellStyle({ textColor: event.target.value })} /></label>
        <button type="button" onClick={clearSelectedCellStyles}>{t('Clear formatting')}</button>
      </div>}
    </div>}
    {editingAllowed && activeImage && <div className="doc-contextual-bar doc-image-bar" role="toolbar" aria-label={t('Image tools')}>
      <span className="doc-contextual-label"><ImageIcon size={15} aria-hidden="true" />{t('Image')}</span>
      <button type="button" onClick={openImageCrop}>{t('Crop image')}</button>
      <button type="button" onClick={resetActiveImage}>{t('Reset image')}</button>
      <button type="button" onClick={openImageOptions}>{t('Image options')}</button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className="doc-contextual-menu-trigger">{t('Replace image')}<ChevronDown size={12} aria-hidden="true" /></button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" sideOffset={6} className="files-action-menu">
          <DropdownMenuItem onSelect={replaceImageUpload}><DocumentCommandIcon name="Upload" />{t('Upload from computer')}</DropdownMenuItem>
          <DropdownMenuItem onSelect={replaceImageFiles}><DocumentCommandIcon name="Image" />{t('Choose from Files')}</DropdownMenuItem>
          <DropdownMenuItem onSelect={replaceImageUrl}><DocumentCommandIcon name="Link2" />{t('By URL')}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className="doc-contextual-menu-trigger" aria-label={t('More')} title={t('More')}>{t('More')}<MoreHorizontal size={15} aria-hidden="true" /></button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" sideOffset={6} className="files-action-menu">
          <DropdownMenuItem onSelect={deleteActiveImage}><Trash2 size={15} aria-hidden="true" />{t('Delete image')}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>}
    {panel === 'history' && canHistory ? <VersionHistoryPanel canRestore={dataCapabilities.edit === true} itemId={itemId} client={client} onRestored={restored} t={t} locale={locale}
      restoreBlocked={saveState !== 'saved' || recoveryBusy || JSON.stringify(content) !== lastSavedJson}
      canRestoreNow={canRestoreNow} onHistoryChanged={() => pullRemote(true)}
      onClose={() => setPanel(null)} content={content} currentRevision={revision} onNameVersion={nameVersion} onMakeCopy={makeVersionCopy} onPrintVersion={printVersion}
      documentTitle={itemName} currentUid={account?.id} />
      : <div className={`apps-editor-layout ${panel ? 'has-panel' : ''}`}>
        <div className="doc-workspace">
          {railOpen ? <aside className="doc-tabs-rail" aria-label={t('Document tabs')}>
            <div className="doc-rail-head"><strong>{t('Document tabs')}</strong><button type="button" className="apps-icon-btn" onClick={addTab} disabled={!editingAllowed} aria-label={t('Add tab')} title={t('Add tab')}><Plus size={16} aria-hidden="true" /></button></div>
            <div className="doc-tabs-list" role="tree" aria-label={t('Document tabs')}>
              {orderedTabs.map(({ tab, depth }) => {
                const active = tab.id === activeTab.id;
                const siblings = tabs.filter(row => (row.parentId || '') === (tab.parentId || ''));
                const siblingIndex = siblings.findIndex(row => row.id === tab.id);
                const showOutline = tab.showOutline !== false;
                return <div key={tab.id} className="doc-tab-group" role="none" style={{ '--tab-depth': depth }}>
                  <div className="doc-tab-row" role="treeitem" aria-selected={active} aria-level={depth + 1} aria-expanded={active ? showOutline && outline.length > 0 : undefined} data-match={findResult.matches.size && (tab.blocks || []).some(block => findResult.matches.has(block.id)) || undefined} data-active={active || undefined}>
                    <button type="button" data-doc-tab={tab.id} aria-current={active} className="doc-tab-select" onClick={() => switchTab(tab.id)} onKeyDown={event => handleTabKey(event, tab)}>{tab.icon ? <span className="doc-tab-emoji" aria-hidden="true">{tab.icon}</span> : <FileText size={15} aria-hidden="true" />}<span className="sr-only">{tab.title}</span></button>
                    <input className="doc-tab-title" data-tab-title-input={tab.id} value={tab.title} disabled={!editingAllowed} aria-label={t('Tab name')} maxLength={80}
                      onChange={event => renameTab(tab.id, event.target.value)} onFocus={() => { if (!active) switchTab(tab.id); }} />
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild><button type="button" className="doc-tab-more" aria-label={t('Tab options')}><MoreHorizontal size={15} aria-hidden="true" /></button></DropdownMenuTrigger>
                      <DropdownMenuContent align="start" className="files-action-menu">
                        <DropdownMenuItem disabled={!editingAllowed || depth >= 2} onSelect={() => addTab(tab.id)}><Plus size={15} aria-hidden="true" />{t('Add subtab')}</DropdownMenuItem>
                        <DropdownMenuItem disabled={!editingAllowed} onSelect={() => focusTabRename(tab.id)}><Pencil size={15} aria-hidden="true" />{t('Rename')}</DropdownMenuItem>
                        <DropdownMenuItem disabled={!editingAllowed} onSelect={() => setTabEmojiTarget(tab.id)}><Smile size={15} aria-hidden="true" />{t('Choose emoji')}</DropdownMenuItem>
                        {tab.icon && <DropdownMenuItem disabled={!editingAllowed} onSelect={() => setTabIcon(tab.id, '')}><X size={15} aria-hidden="true" />{t('Clear emoji')}</DropdownMenuItem>}
                        <DropdownMenuItem onSelect={() => void copyTabLink(tab.id)}><LinkIcon size={15} aria-hidden="true" />{t('Copy link')}</DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem disabled={!editingAllowed} onSelect={() => toggleTabOutline(tab.id)}><ListTree size={15} aria-hidden="true" />{t(showOutline ? 'Hide outline' : 'Show outline')}</DropdownMenuItem>
                        <DropdownMenuItem disabled={!editingAllowed || siblingIndex <= 0} onSelect={() => moveTab(tab.id, -1)}>↑ {t('Move up')}</DropdownMenuItem>
                        <DropdownMenuItem disabled={!editingAllowed || siblingIndex < 0 || siblingIndex >= siblings.length - 1} onSelect={() => moveTab(tab.id, 1)}>↓ {t('Move down')}</DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem disabled={!editingAllowed} onSelect={() => duplicateTab(tab.id)}><Copy size={15} aria-hidden="true" />{t('Duplicate')}</DropdownMenuItem>
                        <DropdownMenuItem disabled={!editingAllowed || tabs.length <= 1} onSelect={() => deleteTab(tab.id)}><Trash2 size={15} aria-hidden="true" />{t('Delete')}</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                  {active && showOutline && outline.length > 0 && <div className="doc-outline" role="group" aria-label={t('Outline')}>
                    {outline.map(({ block, label, level }) => <button key={block.id} type="button" role="treeitem" data-level={level} onClick={() => jumpToBlock(block.id)}>{label}</button>)}
                  </div>}
                  {active && showOutline && outline.length === 0 && <p className="doc-outline-empty">{t('Headings that you add to the document will appear here.')}</p>}
                </div>;
              })}
            </div>
          </aside> : null}
          <div className={`doc-canvas-wrap ${content.pageless ? 'is-pageless' : ''}`} ref={canvasWrapRef}>
            {rulerOpen && !content.pageless && <div className="doc-ruler-row">
              <div className="doc-ruler-shell" style={{ width: geometry.width, zoom: pagesScale }}>
                <DocumentRuler geometry={geometry} scale={pagesScale} t={t} onMarginsChange={setCustomMargin}
                  indents={rulerIndentBlock ? { left: Number(rulerIndentBlock.leftIndent) || 0, right: Number(rulerIndentBlock.rightIndent) || 0, first: Number(rulerIndentBlock.firstLineIndent) || 0 } : null}
                  onIndentsChange={rulerIndentBlock ? updateRulerIndent : null} />
              </div>
            </div>}
            <div className="doc-canvas-scroll">
              <div className="doc-pages" data-pageless={content.pageless || undefined} data-nonprinting={nonPrinting || undefined} data-orientation={content.orientation} data-paper-size={content.paperSize}
                data-text-width={content.textWidth || 'wide'} data-markups={showMarkups ? 'visible' : 'hidden'} data-line-numbers={showLineNumbers ? 'true' : undefined}
                style={{ width: geometry.width, zoom: pagesScale, '--doc-page-width': `${geometry.width}px`, '--doc-page-height': `${geometry.height}px`, '--pad-top': `${geometry.margins.top}px`, '--pad-right': `${geometry.margins.right}px`, '--pad-bottom': `${geometry.margins.bottom}px`, '--pad-left': `${geometry.margins.left}px`, '--doc-page-color': content.pageColor || '#ffffff', '--doc-column-gap': `${content.columnGap ?? 36}px` }}>
                {content.coverImage?.enabled && <div className="doc-cover" style={{ height: `${Math.max(120, Math.min(420, Number(content.coverImage.height) || 220))}px` }}>
                  <FileImage itemId={content.coverImage.itemId} src={content.coverImage.src} filesClient={filesClient} alt={content.coverImage.alt || t('Cover image')} t={t} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  {editingAllowed && <div className="doc-cover-actions">
                    <button type="button" onClick={insertCoverFiles}><ImageIcon size={14} aria-hidden="true" />{t('Change cover')}</button>
                    <button type="button" onClick={removeCoverImage} aria-label={t('Remove cover image')} title={t('Remove cover image')}><X size={14} aria-hidden="true" /></button>
                  </div>}
                </div>}
                {pages.map((pageBlocks, pageIndex) => {
                  const isLast = pageIndex === pages.length - 1;
                  const showChrome = showPageChrome(pageIndex);
                  const pageNumber = pageNumberVisible(pageIndex) ? formatPageNumber(pageIndex + 1, pageNumberConfig.format) : '';
                  return <section key={pageIndex} className="doc-page" data-page-number={pageIndex + 1} aria-label={t('Page {number}', { number: pageIndex + 1 })}
                    style={{ minHeight: geometry.height, background: content.pageColor || '#ffffff' }}>
                    {watermark.enabled && <div className="doc-watermark" aria-hidden="true" style={{ color: watermark.color || '#6e6e73', opacity: watermark.opacity ?? 0.08, transform: `rotate(${watermark.rotation ?? -30}deg)` }}>{watermark.text}</div>}
                    {showChrome && content.header && <div className="doc-running-head" style={{ top: Math.max(12, geometry.margins.top / 2 - 9), left: geometry.margins.left, right: geometry.margins.right }}>{content.header}</div>}
                    {pageNumber && pageNumberConfig.position === 'header' && <div className="doc-running-head doc-page-number" data-align={pageNumberConfig.align} style={{ top: Math.max(12, geometry.margins.top / 2 - 9), left: geometry.margins.left, right: geometry.margins.right }}>{pageNumber}</div>}
                    <div className="doc-page-content" data-columns={(content.columns || 1) > 1 ? content.columns : undefined}
                      data-column-line={content.columnLine || undefined}
                      style={{ columnCount: (content.columns || 1) > 1 ? content.columns : undefined, columnGap: (content.columns || 1) > 1 ? `${content.columnGap ?? 36}px` : undefined, columnRule: (content.columns || 1) > 1 && content.columnLine ? '1px solid var(--v-border)' : undefined }}>
                      {pageBlocks.map(block => renderBlock(block))}
                      {pageBlocks.length === 0 && isLast && <div className="doc-empty-page" aria-hidden="true" />}
                      {isLast && editingAllowed && <button type="button" className="doc-add-block" onClick={() => addBlock('paragraph')}><Plus size={16} aria-hidden="true" />{t('Add block')}</button>}
                      {isLast && footnotes.length > 0 && <section className="doc-footnotes" aria-label={t('Footnotes')}>
                        <strong>{t('Footnotes')}</strong>
                        <ol>{footnotes.map((note, index) => <li key={note.id}><span>{index + 1}.</span><input value={note.text} disabled={!editingAllowed} aria-label={t('Footnote {number}', { number: index + 1 })}
                          onChange={event => updateFootnote(note.id, event.target.value)} onFocus={() => beginEdit(note.blockId)} onBlur={endEdit} /></li>)}</ol>
                      </section>}
                    </div>
                    {showLineNumbers && lineNumberPages[pageIndex]?.length > 0 && <div className="doc-line-numbers" aria-hidden="true">
                      {lineNumberPages[pageIndex].map((line, lineIndex) => <span key={`${line.line}-${lineIndex}`} className="doc-line-number" style={{ top: line.center, left: line.left }}>{line.label}</span>)}
                    </div>}
                    {showChrome && content.footer && <div className="doc-running-foot" style={{ bottom: Math.max(12, geometry.margins.bottom / 2 - 9), left: geometry.margins.left, right: geometry.margins.right }}>{content.footer}</div>}
                    {pageNumber && pageNumberConfig.position === 'footer' && <div className="doc-running-foot doc-page-number" data-align={pageNumberConfig.align} style={{ bottom: Math.max(12, geometry.margins.bottom / 2 - 9), left: geometry.margins.left, right: geometry.margins.right }}>{pageNumber}</div>}
                  </section>;
                })}
              </div>
            </div>
            {content && marginLayout.visible && panel !== 'comments' && (allComments.length > 0 || inlineSuggestions.length > 0) && <aside className="doc-margin-rail" ref={marginRailRef} aria-label={t('Comments in margin')}>
              {marginCards.map(card => {
                const position = marginLayout.positions[card.id];
                if (!position) return null;
                const busy = marginBusyId === card.id;
                const canResolve = canComment || canEdit;
                return <article key={card.id} className="doc-margin-card" data-kind={card.kind} data-source={card.source} data-resolved={card.resolved || undefined}
                  data-active={(activeMarginCard === card.id || activeBlockId === card.blockId) || undefined} data-card-id={card.id}
                  style={{ left: marginLayout.left, top: position.top, width: marginLayout.width }}
                  onMouseEnter={() => setMarginHoverBlockId(card.blockId || null)} onMouseLeave={() => setMarginHoverBlockId(current => current === card.blockId ? null : current)}>
                  <button type="button" className="doc-margin-card-main" onClick={() => openMarginThread(card)} aria-label={t('Open comment thread')}>
                    <span className="doc-margin-card-head">
                      <span className="doc-margin-card-avatar" data-own={card.authorKey === 'you' || undefined} aria-hidden="true">{card.authorInitial}</span>
                      <span className="doc-margin-card-author">{t(card.authorLabelKey)}</span>
                      <span className="doc-margin-card-kind">{t(card.kind === 'suggestion' ? 'Suggestion' : 'Comment')}</span>
                      {card.resolved && <span className="doc-margin-card-resolved">{t('Resolved')}</span>}
                    </span>
                    {card.quote && <span className="doc-margin-card-quote">“{card.quote}”</span>}
                    {!card.collapsed && card.body && <span className="doc-margin-card-body" title={card.fullBody || card.body}>{card.body}</span>}
                  </button>
                  {(card.replyCount > 0 || (card.kind === 'suggestion' && !card.resolved && canEdit) || (card.source === 'comment' && card.commentId && canResolve)) && <div className="doc-margin-card-foot">
                    {card.replyCount > 0 && <span className="doc-margin-card-replies">{card.replyCount === 1 ? t('1 reply') : t('{count} replies', { count: card.replyCount })}</span>}
                    <div className="doc-margin-card-actions">
                      {card.kind === 'suggestion' && !card.resolved && canEdit && <>
                        <button type="button" disabled={busy} onClick={() => void acceptMarginCard(card)} title={t('Accept')} aria-label={t('Accept')}><Check size={13} aria-hidden="true" /></button>
                        <button type="button" disabled={busy} onClick={() => void rejectMarginCard(card)} title={t('Reject')} aria-label={t('Reject')}><X size={13} aria-hidden="true" /></button>
                      </>}
                      {card.source === 'comment' && card.commentId && canResolve && <button type="button" disabled={busy} onClick={() => void resolveMarginCard(card)} title={t(card.resolved ? 'Reopen' : 'Resolve')} aria-label={t(card.resolved ? 'Reopen' : 'Resolve')}>{card.resolved ? <RotateCcw size={13} aria-hidden="true" /> : <Check size={13} aria-hidden="true" />}</button>}
                    </div>
                  </div>}
                </article>;
              })}
            </aside>}
            {marginLayout.visible && marginLayout.spacer > 0 && <div className="doc-margin-rail-spacer" style={{ height: marginLayout.spacer }} aria-hidden="true" />}
            {whileTypingCount && <div className="doc-word-chip" role="status">{stats.words === 1 ? t('1 word') : t('{count} words', { count: stats.words })} · {t('{count} pages', { count: pages.length })}</div>}
          </div>
        </div>
        {['citations', 'variables', 'linked'].includes(panel) && <DocumentToolsPanel key={panel}
          kind={panel} content={content} blocks={blocks} editable={editingAllowed} onChange={changeFields}
          onInsert={insertField} onReferences={insertReferences} refresh={refreshLinkedChart} updating={chartUpdating}
          jump={jumpToBlock} onLink={() => setFromSheetsOpen(true)} onClose={() => { setPanel(null); requestAnimationFrame(() => focusEditorForSelection()); }} t={t} />}
        {panel === 'comments' && <CommentsPanel key={itemId} itemId={itemId} client={client} queryRoot={queryRoot} t={t} locale={locale}
          currentUid={account?.id} activeBlockId={activeBlockId} onClose={() => setPanel(null)} defaultKind={suggesting ? 'suggestion' : 'comment'}
          describeBlock={describeBlock} onAcceptSuggestion={canEdit ? acceptSuggestion : null} onRejectSuggestion={canEdit ? rejectSuggestion : null}
          canComment={canComment} canEdit={canEdit} commentLifecycle={dataCapabilities.commentLifecycle === true}
          commentReactions={dataCapabilities.commentReactions === true} commentAssignment={dataCapabilities.commentAssignment === true}
          activeAnchor={commentAnchor} onClearAnchor={() => setCommentAnchor(null)} onFocusAnchor={focusAnchor}
          initialFilter={commentsFilter} onAcceptAllSuggestions={canEdit ? acceptAllSuggestions : null} onRejectAllSuggestions={canEdit ? rejectAllSuggestions : null}
          inlineSuggestions={inlineSuggestions} onAcceptInlineSuggestion={canEdit ? acceptInlineSuggestion : null}
          onRejectInlineSuggestion={canEdit ? rejectInlineSuggestion : null} onFocusInlineSuggestion={focusInlineSuggestion} />}
      </div>}

    {contextMenu && <div className="doc-context-menu" role="menu" aria-label={t('Context menu')} style={{ left: contextMenu.x, top: contextMenu.y }}
      onKeyDown={event => { if (event.key === 'Escape') { setContextMenu(null); } }}>
      {contextCommand('edit.cut')}{contextCommand('edit.copy')}{contextCommand('edit.paste')}
      <div className="doc-context-separator" role="separator" />
      {contextCommand('insert.link')}{contextCommand('insert.comment')}
      <div className="doc-context-separator" role="separator" />
      {contextCommand('format.bold')}{contextCommand('format.italic')}{contextCommand('format.underline')}{contextCommand('format.strike')}{contextCommand('format.clear')}
      <div className="doc-context-separator" role="separator" />
      {contextCommand('format.align.left')}{contextCommand('format.align.center')}{contextCommand('format.align.right')}{contextCommand('format.indent')}{contextCommand('format.outdent')}
      <div className="doc-context-separator" role="separator" />
      <button type="button" role="menuitem" onClick={() => { const block = blocks.find(row => row.id === contextMenu.blockId); setContextMenu(null); if (block) { setActiveBlockId(block.id); const index = blocks.findIndex(row => row.id === block.id); addBlock('paragraph', index); } }}><Plus size={15} aria-hidden="true" /><span>{t('Insert block below')}</span></button>
      <button type="button" role="menuitem" onClick={() => { const id = contextMenu.blockId; setContextMenu(null); duplicateBlock(id); }}><Copy size={15} aria-hidden="true" /><span>{t('Duplicate block')}</span></button>
      <button type="button" role="menuitem" onClick={() => { const id = contextMenu.blockId; const block = blocks.find(row => row.id === id); setContextMenu(null); if (block) setSavedDialog({ open: true, blockId: id, name: blockLabel(block, 40) || t('Saved block') }); }}><Bookmark size={15} aria-hidden="true" /><span>{t('Save as reusable block')}</span></button>
      {blocks.find(row => row.id === contextMenu.blockId)?.type === 'table' && tableCell?.blockId === contextMenu.blockId && <>
        <div className="doc-context-separator" role="separator" />
        {contextCommand('format.tableRowAbove')}{contextCommand('format.tableRowBelow')}{contextCommand('format.tableDeleteRow')}
        <div className="doc-context-separator" role="separator" />
        {contextCommand('format.tableColLeft')}{contextCommand('format.tableColRight')}{contextCommand('format.tableDeleteCol')}
        <div className="doc-context-separator" role="separator" />
        {contextCommand('format.tableMerge')}{contextCommand('format.tableUnmerge')}
        <div className="doc-context-separator" role="separator" />
        {contextCommand('format.tableDistributeRows')}{contextCommand('format.tableDistributeCols')}
        <div className="doc-context-separator" role="separator" />
        {contextCommand('format.tableOptions')}
        {contextCommand('format.tableSortAsc')}{contextCommand('format.tableSortDesc')}
        {contextCommand('format.tableHeader')}
      </>}
      <button type="button" role="menuitem" onClick={() => { const id = contextMenu.blockId; setContextMenu(null); removeBlock(id); }}><Trash2 size={15} aria-hidden="true" /><span>{t('Delete block')}</span></button>
    </div>}

    <DocumentMenuSearch open={menuSearchOpen} onClose={() => setMenuSearchOpen(false)} menus={menus} t={t} variant="docs" />
    <ResourceShareDialog open={shareOpen} onOpenChange={closeShare} item={{ ...(queryItem || {}), name: itemName }} workspaceId={ctx?.workspaceId} accountId={account?.id} t={t} locale={locale} />
    {destination && <DestinationDialog open onOpenChange={open => { if (!open) setDestination(null); }} mode={destination.mode} items={destination.items} client={client} filesClient={filesClient} queryRoot={queryRoot} t={t}
      onDone={() => { void queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps', 'item', itemId] }); }} />}
    <PrintPreviewDialog open={Boolean(printPreview)} onOpenChange={open => { if (!open) setPrintPreview(null); }} html={printPreview?.html || ''} title={printPreview?.title || ''} lineNumbers={printPreview?.lineNumbers || null} t={t} />
    <FilesPickerDialog locale={locale} open={Boolean(imagePickerBlock)} onOpenChange={open => { if (!open) setImagePickerBlock(null); }} onPick={pickImage} t={t}
      workspaceId={ctx?.workspaceId} accountId={account?.id} filter={file => String(file.mimeType || '').startsWith('image/')} title={t('Choose an image from Files')} />
    <FilesPickerDialog locale={locale} open={Boolean(chipPickerTarget)} onOpenChange={open => { if (!open) setChipPickerTarget(null); }} onPick={pickChipFile} t={t}
      workspaceId={ctx?.workspaceId} accountId={account?.id} title={t('Choose file from Files')} />
    <FilesPickerDialog locale={locale} open={coverPickerOpen} onOpenChange={setCoverPickerOpen} onPick={pickCoverFile} t={t}
      workspaceId={ctx?.workspaceId} accountId={account?.id} filter={file => String(file.mimeType || '').startsWith('image/')} title={t('Choose a cover image from Files')} />
    <FilesPickerDialog locale={locale} open={openDocPicker} onOpenChange={setOpenDocPicker} onPick={file => { setOpenDocPicker(false); navigate('/dashboard/documents?item=' + encodeURIComponent(file.id)); }}
      workspaceId={ctx?.workspaceId} accountId={account?.id} kinds={['document']} title={t('Open document')} t={t} />
    <LinkDialog open={linkOpen} onOpenChange={setLinkOpen} initial={linkInitial} onSubmit={applyLink} onRemove={linkInitial.existing ? removeLink : null} client={client} queryRoot={queryRoot} t={t} locale={locale} />
    <ChipSourceDialog open={Boolean(chipSource)} onOpenChange={open => { if (!open) setChipSource(null); }} kind={chipSource?.kind || 'event'} client={client} queryRoot={queryRoot} t={t} locale={locale} onPick={applyChipSource} />
    <FromSheetsDialog locale={locale} open={fromSheetsOpen} onOpenChange={setFromSheetsOpen} client={client} queryRoot={queryRoot} t={t} onInsert={insertLinkedChart} />
    <SendToChatDialog open={sendChatOpen} onOpenChange={setSendChatOpen} client={client} queryRoot={queryRoot} accountId={account?.id} itemId={itemId} itemName={itemName} t={t} locale={locale} onSent={() => setSaveMessage(t('Sent to Chat'))} />

    <Dialog open={pageSetupOpen} onOpenChange={setPageSetupOpen}>
      <DialogContent className="files-dialog doc-page-setup-dialog">
        <DialogHeader><DialogTitle>{t('Page setup')}</DialogTitle><DialogDescription>{t('Choose how this document is laid out on screen and in print.')}</DialogDescription></DialogHeader>
        <form className="files-dialog-form" onSubmit={applyPageSetup}>
          <div className="doc-segmented" role="tablist" aria-label={t('Page setup')}>
            <button type="button" role="tab" aria-selected={!pageDraft.pageless} onClick={() => setPageDraft(draft => ({ ...draft, pageless: false }))}>{t('Pages')}</button>
            <button type="button" role="tab" aria-selected={pageDraft.pageless} onClick={() => setPageDraft(draft => ({ ...draft, pageless: true }))}>{t('Pageless')}</button>
          </div>
          {!pageDraft.pageless && <>
            <fieldset className="doc-fieldset"><legend>{t('Orientation')}</legend>
              <div className="doc-choice-row" role="radiogroup" aria-label={t('Orientation')}>
                {['portrait', 'landscape'].map(value => <label key={value} className="doc-choice" data-selected={pageDraft.orientation === value || undefined}>
                  <input type="radio" name="doc-orientation" value={value} checked={pageDraft.orientation === value} onChange={() => setPageDraft(draft => ({ ...draft, orientation: value }))} /><span>{t(value === 'portrait' ? 'Portrait' : 'Landscape')}</span>
                </label>)}
              </div>
            </fieldset>
            <label htmlFor="doc-paper-size">{t('Paper size')}</label>
            <select id="doc-paper-size" className="v-field" value={pageDraft.paperSize} onChange={event => setPageDraft(draft => ({ ...draft, paperSize: event.target.value }))}>
              {Object.entries(PAGE_SIZES).map(([id, size]) => <option key={id} value={id}>{t(id)} — {size.label}</option>)}
            </select>
          </>}
          <label htmlFor="doc-margins">{t('Margins')}</label>
          <select id="doc-margins" className="v-field" value={pageDraft.margins} onChange={event => setPageDraft(draft => ({ ...draft, margins: event.target.value }))}>
            <option value="narrow">{t('Narrow')}</option><option value="normal">{t('Normal')}</option><option value="wide">{t('Wide')}</option><option value="custom">{t('Custom')}</option>
          </select>
          {pageDraft.margins === 'custom' && <div className="doc-margin-grid">
            {[['top', 'Top'], ['right', 'Right'], ['bottom', 'Bottom'], ['left', 'Left']].map(([key, label]) => <label key={key}>{t(label)}<input className="v-field" type="number" min={24} max={200} value={pageDraft.customMargins?.[key] ?? MARGIN_PX.normal[key]} onChange={event => setPageDraft(draft => ({ ...draft, customMargins: { ...(draft.customMargins || MARGIN_PX.normal), [key]: Number(event.target.value) || 0 } }))} /></label>)}
          </div>}
          <label htmlFor="doc-page-color">{t('Page color')}</label>
          <input id="doc-page-color" type="color" className="doc-color-field" value={pageDraft.pageColor || '#ffffff'} onChange={event => setPageDraft(draft => ({ ...draft, pageColor: event.target.value }))} />
          <fieldset id="doc-line-number-options" className="doc-fieldset doc-line-number-options" disabled={Boolean(pageDraft.pageless)}>
            <legend>{t('Line numbers')}</legend>
            {pageDraft.pageless
              ? <p className="apps-muted">{t('Line numbers are available in Pages mode.')}</p>
              : <>
                <label className="doc-check"><input type="checkbox" checked={Boolean(pageDraft.lineNumbers?.enabled)} onChange={event => setPageDraft(draft => ({ ...draft, lineNumbers: { ...(draft.lineNumbers || {}), enabled: event.target.checked } }))} />{t('Show line numbers')}</label>
                {pageDraft.lineNumbers?.enabled && <>
                  <div className="doc-margin-grid">
                    <label htmlFor="doc-line-number-every">{t('Number every')}
                      <select id="doc-line-number-every" className="v-field" value={pageDraft.lineNumbers?.every || 1} onChange={event => setPageDraft(draft => ({ ...draft, lineNumbers: { ...(draft.lineNumbers || {}), every: Number(event.target.value) } }))}>
                        {LINE_NUMBER_INTERVALS.map(value => <option key={value} value={value}>{value === 1 ? t('Every line') : t('Every {count} lines', { count: value })}</option>)}
                      </select>
                    </label>
                    <label htmlFor="doc-line-number-restart">{t('Numbering')}
                      <select id="doc-line-number-restart" className="v-field" value={pageDraft.lineNumbers?.restart || 'continuous'} onChange={event => setPageDraft(draft => ({ ...draft, lineNumbers: { ...(draft.lineNumbers || {}), restart: event.target.value } }))}>
                        <option value="continuous">{t('Continuous')}</option>
                        <option value="page">{t('Restart on each page')}</option>
                      </select>
                    </label>
                  </div>
                </>}
              </>}
          </fieldset>
          <DialogFooter className="files-dialog-actions"><ProductAction variant="quiet" type="button" onClick={() => setPageSetupOpen(false)}>{t('Cancel')}</ProductAction><ProductAction variant="primary" type="submit">{t('OK')}</ProductAction></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>

    <Dialog open={headerFooterOpen} onOpenChange={setHeaderFooterOpen}>
      <DialogContent className="files-dialog">
        <DialogHeader><DialogTitle>{t('Header & footer')}</DialogTitle><DialogDescription>{t('Text appears at the top and bottom of each page.')}</DialogDescription></DialogHeader>
        <form className="files-dialog-form" onSubmit={applyHeaderFooter}>
          <label htmlFor="doc-header-text">{t('Header')}</label>
          <input id="doc-header-text" className="v-field" maxLength={2000} autoFocus={headerFooterFocus === 'header'} value={headerDraft.header} onChange={event => setHeaderDraft(draft => ({ ...draft, header: event.target.value }))} />
          <label htmlFor="doc-footer-text">{t('Footer')}</label>
          <input id="doc-footer-text" className="v-field" maxLength={2000} autoFocus={headerFooterFocus === 'footer'} value={headerDraft.footer} onChange={event => setHeaderDraft(draft => ({ ...draft, footer: event.target.value }))} />
          <label className="doc-check"><input type="checkbox" checked={headerDraft.differentFirstPage} onChange={event => setHeaderDraft(draft => ({ ...draft, differentFirstPage: event.target.checked }))} />{t('Different first page')}</label>
          <p className="apps-muted">{t('Choose Header, Footer or Page elements in the Insert menu to open this dialog at a specific section.')}</p>
          <DialogFooter className="files-dialog-actions"><ProductAction variant="quiet" type="button" onClick={() => setHeaderFooterOpen(false)}>{t('Cancel')}</ProductAction><ProductAction variant="primary" type="submit">{t('Apply')}</ProductAction></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>

    <Dialog open={pageNumbersOpen} onOpenChange={setPageNumbersOpen}>
      <DialogContent className="files-dialog">
        <DialogHeader><DialogTitle>{t('Page numbers')}</DialogTitle><DialogDescription>{t('Add page numbers to the header or footer.')}</DialogDescription></DialogHeader>
        <form className="files-dialog-form" onSubmit={applyPageNumbers}>
          <label className="doc-check"><input type="checkbox" checked={pageNumberDraft.enabled} onChange={event => setPageNumberDraft(draft => ({ ...draft, enabled: event.target.checked }))} />{t('Show page numbers')}</label>
          <label htmlFor="doc-page-position">{t('Position')}</label>
          <select id="doc-page-position" className="v-field" value={pageNumberDraft.position} onChange={event => setPageNumberDraft(draft => ({ ...draft, position: event.target.value }))}><option value="footer">{t('Footer')}</option><option value="header">{t('Header')}</option></select>
          <label htmlFor="doc-page-align">{t('Alignment')}</label>
          <select id="doc-page-align" className="v-field" value={pageNumberDraft.align} onChange={event => setPageNumberDraft(draft => ({ ...draft, align: event.target.value }))}><option value="left">{t('Left')}</option><option value="center">{t('Center')}</option><option value="right">{t('Right')}</option></select>
          <label htmlFor="doc-page-format">{t('Number format')}</label>
          <select id="doc-page-format" className="v-field" value={pageNumberDraft.format} onChange={event => setPageNumberDraft(draft => ({ ...draft, format: event.target.value }))}><option value="1">1, 2, 3</option><option value="i">i, ii, iii</option><option value="I">I, II, III</option><option value="a">a, b, c</option><option value="A">A, B, C</option></select>
          <label className="doc-check"><input type="checkbox" checked={pageNumberDraft.showOnFirstPage} onChange={event => setPageNumberDraft(draft => ({ ...draft, showOnFirstPage: event.target.checked }))} />{t('Show on first page')}</label>
          <DialogFooter className="files-dialog-actions"><ProductAction variant="quiet" type="button" onClick={() => setPageNumbersOpen(false)}>{t('Cancel')}</ProductAction><ProductAction variant="primary" type="submit">{t('Apply')}</ProductAction></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>

    <Dialog open={watermarkOpen} onOpenChange={setWatermarkOpen}>
      <DialogContent className="files-dialog">
        <DialogHeader><DialogTitle>{t('Watermark')}</DialogTitle><DialogDescription>{t('Add a subtle text watermark behind the page content.')}</DialogDescription></DialogHeader>
        <form className="files-dialog-form" onSubmit={applyWatermark}>
          <label htmlFor="doc-watermark-text">{t('Text')}</label>
          <input id="doc-watermark-text" className="v-field" maxLength={80} value={watermarkDraft.text} onChange={event => setWatermarkDraft(draft => ({ ...draft, text: event.target.value }))} />
          <label htmlFor="doc-watermark-opacity">{t('Opacity')} · {Math.round((watermarkDraft.opacity || 0.08) * 100)}%</label>
          <input id="doc-watermark-opacity" type="range" min="3" max="50" value={Math.round((watermarkDraft.opacity || 0.08) * 100)} onChange={event => setWatermarkDraft(draft => ({ ...draft, opacity: Number(event.target.value) / 100 }))} />
          <label htmlFor="doc-watermark-rotation">{t('Rotation')} · {watermarkDraft.rotation}°</label>
          <input id="doc-watermark-rotation" type="range" min="-90" max="90" value={watermarkDraft.rotation ?? -30} onChange={event => setWatermarkDraft(draft => ({ ...draft, rotation: Number(event.target.value) }))} />
          <label htmlFor="doc-watermark-color">{t('Color')}</label>
          <input id="doc-watermark-color" type="color" className="doc-color-field" value={watermarkDraft.color || '#6e6e73'} onChange={event => setWatermarkDraft(draft => ({ ...draft, color: event.target.value }))} />
          <DialogFooter className="files-dialog-actions">
            <ProductAction variant="quiet" type="button" onClick={removeWatermark}>{t('Remove watermark')}</ProductAction>
            <span className="doc-dialog-spacer" />
            <ProductAction variant="quiet" type="button" onClick={() => setWatermarkOpen(false)}>{t('Cancel')}</ProductAction>
            <ProductAction variant="primary" type="submit">{t('Apply')}</ProductAction>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>

    <Dialog open={wordCountOpen} onOpenChange={setWordCountOpen}>
      <DialogContent className="files-dialog doc-word-count-dialog">
        <DialogHeader><DialogTitle>{t('Word count')}</DialogTitle><DialogDescription className="sr-only">{itemName}{tabs.length > 1 ? ' · ' + t('Current tab') : ''}</DialogDescription></DialogHeader>
        <dl className="doc-stats-grid">
          <div><dt>{t('Pages')}</dt><dd>{pages.length}</dd></div><div><dt>{t('Words')}</dt><dd>{stats.words}</dd></div>
          <div><dt>{t('Characters')}</dt><dd>{stats.chars}</dd></div><div><dt>{t('Characters excluding spaces')}</dt><dd>{stats.charsNoSpaces}</dd></div>
        </dl>
        <label className="doc-check"><input type="checkbox" checked={wordCountDraft} onChange={event => setWordCountDraft(event.target.checked)} />{t('Display word count while typing')}</label>
        <DialogFooter className="files-dialog-actions">
          <ProductAction variant="quiet" type="button" onClick={() => setWordCountOpen(false)}>{t('Cancel')}</ProductAction>
          <ProductAction variant="primary" type="button" onClick={applyWordCount}>{t('OK')}</ProductAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog open={preferencesOpen} onOpenChange={setPreferencesOpen}>
      <DialogContent className="files-dialog">
        <DialogHeader><DialogTitle>{t('Preferences')}</DialogTitle><DialogDescription>{t('Choose how typing helps format your document.')}</DialogDescription></DialogHeader>
        <div className="files-dialog-form">
          <label className="doc-check"><input type="checkbox" checked={content.docPreferences?.smartQuotes !== false} onChange={event => updateFields({ docPreferences: { ...(contentRef.current.docPreferences || {}), smartQuotes: event.target.checked } })} />{t('Use smart quotes')}</label>
          <label className="doc-check"><input type="checkbox" checked={content.docPreferences?.autoCapitalize !== false} onChange={event => updateFields({ docPreferences: { ...(contentRef.current.docPreferences || {}), autoCapitalize: event.target.checked } })} />{t('Capitalize the first letter of a paragraph')}</label>
          <label className="doc-check"><input type="checkbox" checked={content.docPreferences?.detectLinks !== false} onChange={event => updateFields({ docPreferences: { ...(contentRef.current.docPreferences || {}), detectLinks: event.target.checked } })} />{t('Automatically detect links when pasting')}</label>
          <DialogFooter className="files-dialog-actions"><ProductAction variant="primary" type="button" onClick={() => setPreferencesOpen(false)}>{t('Done')}</ProductAction></DialogFooter>
        </div>
      </DialogContent>
    </Dialog>

    <Dialog open={customSpacingOpen} onOpenChange={setCustomSpacingOpen}>
      <DialogContent className="files-dialog">
        <DialogHeader><DialogTitle>{t('Custom spacing')}</DialogTitle><DialogDescription>{t('Set line spacing and paragraph spacing for the current block.')}</DialogDescription></DialogHeader>
        <form className="files-dialog-form" onSubmit={applyCustomSpacing}>
          <div className="doc-margin-grid">
            <label>{t('Line spacing')}<input className="v-field" type="number" step="0.05" min={0.8} max={3} value={customSpacingDraft.lineHeight} onChange={event => setCustomSpacingDraft(draft => ({ ...draft, lineHeight: Number(event.target.value) || 1.15 }))} /></label>
            <label>{t('Paragraph spacing before (px)')}<input className="v-field" type="number" min={0} max={96} value={customSpacingDraft.spaceBefore} onChange={event => setCustomSpacingDraft(draft => ({ ...draft, spaceBefore: Number(event.target.value) || 0 }))} /></label>
            <label>{t('Paragraph spacing after (px)')}<input className="v-field" type="number" min={0} max={96} value={customSpacingDraft.spaceAfter} onChange={event => setCustomSpacingDraft(draft => ({ ...draft, spaceAfter: Number(event.target.value) || 0 }))} /></label>
          </div>
          <DialogFooter className="files-dialog-actions"><ProductAction variant="quiet" type="button" onClick={() => setCustomSpacingOpen(false)}>{t('Cancel')}</ProductAction><ProductAction variant="primary" type="submit">{t('Apply')}</ProductAction></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>

    <Dialog open={columnsOpen} onOpenChange={setColumnsOpen}>
      <DialogContent className="files-dialog">
        <DialogHeader><DialogTitle>{t('Column options')}</DialogTitle><DialogDescription>{t('Choose the number of columns, spacing and separator line.')}</DialogDescription></DialogHeader>
        <form className="files-dialog-form" onSubmit={applyColumnsOptions}>
          <label htmlFor="doc-column-count">{t('Number of columns')}</label>
          <select id="doc-column-count" className="v-field" value={columnsDraft.columns} onChange={event => setColumnsDraft(draft => ({ ...draft, columns: Number(event.target.value) }))}>
            <option value={1}>{t('One column')}</option><option value={2}>{t('Two columns')}</option><option value={3}>{t('Three columns')}</option>
          </select>
          <label htmlFor="doc-column-gap">{t('Column spacing (px)')}</label>
          <input id="doc-column-gap" className="v-field" type="number" min={12} max={96} value={columnsDraft.columnGap} onChange={event => setColumnsDraft(draft => ({ ...draft, columnGap: Number(event.target.value) || 36 }))} />
          <label className="doc-check"><input type="checkbox" checked={columnsDraft.columnLine} onChange={event => setColumnsDraft(draft => ({ ...draft, columnLine: event.target.checked }))} />{t('Add a line between columns')}</label>
          <DialogFooter className="files-dialog-actions"><ProductAction variant="quiet" type="button" onClick={() => setColumnsOpen(false)}>{t('Cancel')}</ProductAction><ProductAction variant="primary" type="submit">{t('Apply')}</ProductAction></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>

    <Dialog open={voiceOpen} onOpenChange={open => { if (!open) closeVoiceTyping(); else setVoiceOpen(true); }}>
      <DialogContent className="files-dialog doc-voice-dialog">
        <DialogHeader><DialogTitle>{t('Voice typing')}</DialogTitle><DialogDescription>{t('Speak to type into the current text block using your browser speech recognition.')}</DialogDescription></DialogHeader>
        <div className="files-dialog-form">
          <label htmlFor="doc-voice-language">{t('Language')}</label>
          <select id="doc-voice-language" className="v-field" value={voiceLang} disabled={voiceListening} onChange={event => setVoiceLang(event.target.value)}>
            {voiceLanguageOptions().map(([code, label]) => <option key={code} value={code}>{label}</option>)}
          </select>
          <div className="doc-voice-status" role="status" aria-live="polite" data-listening={voiceListening || undefined}>
            <Mic size={18} aria-hidden="true" />
            <span>{voiceListening ? t('Listening… Speak now.') : t('Microphone is off.')}</span>
            {voiceInterim && <em>{voiceInterim}</em>}
          </div>
          {voiceError && <p className="files-dialog-error" role="alert">{voiceError}</p>}
          <p className="apps-muted">{t('Speech recognition is provided by your browser and may send audio to its speech service. Place the cursor in a text block before you start.')}</p>
          <DialogFooter className="files-dialog-actions">
            <ProductAction variant="quiet" type="button" onClick={closeVoiceTyping}>{t('Close')}</ProductAction>
            {voiceListening
              ? <ProductAction variant="secondary" type="button" onClick={stopVoiceRecognition}>{t('Stop listening')}</ProductAction>
              : <ProductAction variant="primary" type="button" disabled={!editingAllowed} onClick={startVoiceRecognition}><Mic size={15} aria-hidden="true" />{t('Start listening')}</ProductAction>}
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>

    <CompareDocumentsDialog open={compareOpen} onOpenChange={setCompareOpen} currentContent={content} currentTitle={itemName} client={client} queryRoot={queryRoot} t={t} locale={locale} />

    <Dialog open={detailsOpen} onOpenChange={setDetailsOpen}>
      <DialogContent className="files-dialog doc-details-dialog">
        <DialogHeader><DialogTitle>{t('Document details')}</DialogTitle><DialogDescription>{itemName}</DialogDescription></DialogHeader>
        <dl className="doc-details-list">
          <div><dt>{t('Type')}</dt><dd>{t('Visionary document')}</dd></div>
          <div><dt>{t('Owner')}</dt><dd>{queryItem?.shared ? t('Shared with me') : t('You')}</dd></div>
          <div><dt>{t('Location')}</dt><dd>{queryItem?.parentId ? t('Folder') : t('My documents')}</dd></div>
          <div><dt>{t('Created')}</dt><dd>{formatWhen(queryItem?.createdAt, locale) || '-'}</dd></div>
          <div><dt>{t('Modified')}</dt><dd>{formatWhen(queryItem?.updatedAt, locale) || '-'}</dd></div>
          <div><dt>{t('Revision')}</dt><dd>{revision}</dd></div>
          <div><dt>{t('Pages')}</dt><dd>{pages.length}</dd></div>
          <div><dt>{t('Words')}</dt><dd>{stats.words}</dd></div>
          <div><dt>{t('Access')}</dt><dd>{t(queryItem?.capability === 'owner' ? 'Owner' : queryItem?.capability === 'editor' ? 'Editor' : queryItem?.capability === 'commenter' ? 'Commenter' : 'Viewer')}</dd></div>
        </dl>
        <DialogFooter className="files-dialog-actions"><ProductAction variant="primary" type="button" onClick={() => setDetailsOpen(false)}>{t('Close')}</ProductAction></DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog open={indentationOpen} onOpenChange={setIndentationOpen}>
      <DialogContent className="files-dialog">
        <DialogHeader><DialogTitle>{t('Indent options')}</DialogTitle><DialogDescription>{t('Set indentation for the current block in pixels.')}</DialogDescription></DialogHeader>
        <form className="files-dialog-form" onSubmit={applyIndentation}>
          <div className="doc-margin-grid">
            <label>{t('Left')}<input className="v-field" type="number" min={0} max={288} value={indentDraft.left} onChange={event => setIndentDraft(draft => ({ ...draft, left: Number(event.target.value) || 0 }))} /></label>
            <label>{t('Right')}<input className="v-field" type="number" min={0} max={288} value={indentDraft.right} onChange={event => setIndentDraft(draft => ({ ...draft, right: Number(event.target.value) || 0 }))} /></label>
            <label>{t('First line')}<input className="v-field" type="number" min={-96} max={288} value={indentDraft.first} onChange={event => setIndentDraft(draft => ({ ...draft, first: Number(event.target.value) || 0 }))} /></label>
          </div>
          <DialogFooter className="files-dialog-actions"><ProductAction variant="quiet" type="button" onClick={() => setIndentationOpen(false)}>{t('Cancel')}</ProductAction><ProductAction variant="primary" type="submit">{t('Apply')}</ProductAction></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>

    <Dialog open={bordersOpen} onOpenChange={setBordersOpen}>
      <DialogContent className="files-dialog">
        <DialogHeader><DialogTitle>{t('Borders and shading')}</DialogTitle><DialogDescription>{t('Style the current paragraph or block.')}</DialogDescription></DialogHeader>
        <form className="files-dialog-form" onSubmit={applyBorders}>
          <label className="doc-check"><input type="checkbox" checked={bordersDraft.border} onChange={event => setBordersDraft(draft => ({ ...draft, border: event.target.checked }))} />{t('Show border')}</label>
          {bordersDraft.border && <div className="doc-margin-grid">
            <label>{t('Border width')}<input className="v-field" type="number" min={1} max={12} value={bordersDraft.borderWidth} onChange={event => setBordersDraft(draft => ({ ...draft, borderWidth: Number(event.target.value) || 1 }))} /></label>
            <label>{t('Border style')}<select className="v-field" value={bordersDraft.borderStyle} onChange={event => setBordersDraft(draft => ({ ...draft, borderStyle: event.target.value }))}><option value="solid">{t('Solid')}</option><option value="dashed">{t('Dashed')}</option><option value="dotted">{t('Dotted')}</option><option value="double">{t('Double')}</option></select></label>
            <label>{t('Border colour')}<input type="color" className="doc-color-field" value={bordersDraft.borderColor} onChange={event => setBordersDraft(draft => ({ ...draft, borderColor: event.target.value }))} /></label>
          </div>}
          <label htmlFor="doc-shading">{t('Shading color')}</label>
          <div className="doc-shading-row"><input id="doc-shading" type="color" className="doc-color-field" value={bordersDraft.shading || '#f5f5f7'} onChange={event => setBordersDraft(draft => ({ ...draft, shading: event.target.value }))} />
            <button type="button" className="docs-link-button" onClick={() => setBordersDraft(draft => ({ ...draft, shading: '' }))}>{t('No shading')}</button></div>
          <DialogFooter className="files-dialog-actions"><ProductAction variant="quiet" type="button" onClick={() => setBordersOpen(false)}>{t('Cancel')}</ProductAction><ProductAction variant="primary" type="submit">{t('Apply')}</ProductAction></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>

    <Dialog open={tableOptionsOpen} onOpenChange={setTableOptionsOpen}>
      <DialogContent className="files-dialog doc-table-properties-dialog">
        <DialogHeader><DialogTitle>{t('Table properties')}</DialogTitle><DialogDescription>{t('Borders, cell background, padding and vertical alignment for this table.')}</DialogDescription></DialogHeader>
        <form className="files-dialog-form" onSubmit={applyTableOptions}>
          <div className="doc-image-options-grid">
            <label htmlFor="doc-table-border-color">{t('Border colour')}<input id="doc-table-border-color" type="color" className="doc-color-field" value={tableDraft.borderColor} onChange={event => setTableDraft(draft => ({ ...draft, borderColor: event.target.value }))} /></label>
            <label htmlFor="doc-table-border-width">{t('Border width')}<input id="doc-table-border-width" type="number" className="v-field" min="0" max="12" value={tableDraft.borderWidth} onChange={event => setTableDraft(draft => ({ ...draft, borderWidth: Math.max(0, Math.min(12, Number(event.target.value) || 0)) }))} /></label>
            <label htmlFor="doc-table-border-style">{t('Border style')}<select id="doc-table-border-style" className="v-field" value={tableDraft.borderStyle || 'solid'} onChange={event => setTableDraft(draft => ({ ...draft, borderStyle: event.target.value }))}>{TABLE_BORDER_STYLES.map(style => <option key={style} value={style}>{t(style === 'solid' ? 'Solid' : style === 'dashed' ? 'Dashed' : style === 'dotted' ? 'Dotted' : 'Double')}</option>)}</select></label>
            <label htmlFor="doc-table-header-bg">{t('Header background')}<input id="doc-table-header-bg" type="color" className="doc-color-field" value={tableDraft.headerBackground} onChange={event => setTableDraft(draft => ({ ...draft, headerBackground: event.target.value }))} /></label>
            <label htmlFor="doc-table-header-color">{t('Header text color')}<input id="doc-table-header-color" type="color" className="doc-color-field" value={tableDraft.headerColor} onChange={event => setTableDraft(draft => ({ ...draft, headerColor: event.target.value }))} /></label>
            <label htmlFor="doc-table-cell-bg">{t('Cell background')}<input id="doc-table-cell-bg" type="color" className="doc-color-field" value={tableDraft.cellBackground} onChange={event => setTableDraft(draft => ({ ...draft, cellBackground: event.target.value }))} /></label>
            <label htmlFor="doc-table-cell-padding">{t('Cell padding')}<input id="doc-table-cell-padding" type="number" className="v-field" min="0" max="24" value={tableDraft.cellPadding} onChange={event => setTableDraft(draft => ({ ...draft, cellPadding: Math.max(0, Math.min(24, Number(event.target.value) || 0)) }))} /></label>
            <label htmlFor="doc-table-valign">{t('Vertical alignment')}<select id="doc-table-valign" className="v-field" value={tableDraft.verticalAlign} onChange={event => setTableDraft(draft => ({ ...draft, verticalAlign: event.target.value }))}><option value="top">{t('Top')}</option><option value="middle">{t('Middle')}</option><option value="bottom">{t('Bottom')}</option></select></label>
          </div>
          <fieldset className="doc-table-size-fieldset">
            <legend>{t('Column widths (%)')}</legend>
            <div className="doc-table-size-grid">
              {(tableDraft.colWidths || []).map((width, index) => <label key={index}>{t('Column')} {index + 1}
                <input className="v-field" type="number" min="5" max="90" step="1" value={width} aria-label={`${t('Column')} ${index + 1} · ${t('Column widths (%)')}`}
                  onChange={event => setTableDraft(draft => ({ ...draft, resetColWidths: false, colWidths: (draft.colWidths || []).map((value, i) => i === index ? Math.max(5, Math.min(90, Number(event.target.value) || 5)) : value) }))} />
              </label>)}
            </div>
          </fieldset>
          <fieldset className="doc-table-size-fieldset">
            <legend>{t('Row heights (px)')}</legend>
            <div className="doc-table-size-grid">
              {(tableDraft.rowHeights || []).map((height, index) => <label key={index}>{t('Row')} {index + 1}
                <input className="v-field" type="number" min="0" max="1200" step="1" value={height} placeholder="0" aria-label={`${t('Row')} ${index + 1} · ${t('Row heights (px)')}`}
                  onChange={event => setTableDraft(draft => ({ ...draft, rowHeights: (draft.rowHeights || []).map((value, i) => i === index ? Math.max(0, Math.min(1200, Number(event.target.value) || 0)) : value) }))} />
              </label>)}
            </div>
          </fieldset>
          <fieldset className="doc-table-size-fieldset">
            <legend>{t('Per-side borders')}</legend>
            <div className="doc-table-borders-grid">
              {TABLE_BORDER_SIDES.map(side => {
                const label = side === 'top' ? 'Top' : side === 'right' ? 'Right' : side === 'bottom' ? 'Bottom' : side === 'left' ? 'Left' : side === 'insideH' ? 'Inside horizontal' : 'Inside vertical';
                const sideDraft = tableDraft.borders?.[side] || { style: '', width: tableDraft.borderWidth, color: tableDraft.borderColor };
                return <div key={side} className="doc-table-border-row" data-side={side}>
                  <span>{t(label)}</span>
                  <select className="v-field" aria-label={`${t(label)} · ${t('Border style')}`} value={sideDraft.style || ''}
                    onChange={event => setTableDraft(draft => ({ ...draft, borders: { ...(draft.borders || {}), [side]: { style: event.target.value, width: sideDraft.width, color: sideDraft.color } } }))}>
                    <option value="">{t('Default')}</option><option value="none">{t('None')}</option>
                    {TABLE_BORDER_STYLES.map(style => <option key={style} value={style}>{t(style === 'solid' ? 'Solid' : style === 'dashed' ? 'Dashed' : style === 'dotted' ? 'Dotted' : 'Double')}</option>)}
                  </select>
                  <input className="v-field" type="number" min="0" max="12" aria-label={`${t(label)} · ${t('Border width')}`} disabled={!sideDraft.style || sideDraft.style === 'none'} value={sideDraft.width}
                    onChange={event => setTableDraft(draft => ({ ...draft, borders: { ...(draft.borders || {}), [side]: { ...sideDraft, width: Math.max(0, Math.min(12, Number(event.target.value) || 0)) } } }))} />
                  <input type="color" aria-label={`${t(label)} · ${t('Border colour')}`} disabled={!sideDraft.style || sideDraft.style === 'none'} value={sideDraft.color}
                    onChange={event => setTableDraft(draft => ({ ...draft, borders: { ...(draft.borders || {}), [side]: { ...sideDraft, color: event.target.value } } }))} />
                </div>;
              })}
            </div>
          </fieldset>
          <div className="doc-table-size-actions">
            <button type="button" className="docs-link-button" onClick={() => setTableDraft(draft => ({ ...draft, resetColWidths: true, colWidths: normalizeTableColWidths([], (draft.colWidths || []).length), rowHeights: (draft.rowHeights || []).map(() => 0) }))}>{t('Reset column and row sizes')}</button>
            <button type="button" className="docs-link-button" onClick={() => { distributeActiveTableRows(); setTableOptionsOpen(false); }}>{t('Distribute rows')}</button>
            <button type="button" className="docs-link-button" onClick={() => { distributeActiveTableCols(); setTableOptionsOpen(false); }}>{t('Distribute columns')}</button>
          </div>
          {tableDraft.hasCellSelection && <fieldset className="doc-table-size-fieldset">
            <legend>{t('Selected cells')}</legend>
            <div className="doc-image-options-grid">
              <label htmlFor="doc-table-cell-border-color">{t('Border colour')}<input id="doc-table-cell-border-color" type="color" className="doc-color-field" value={tableDraft.cellBorderColor} onChange={event => setTableDraft(draft => ({ ...draft, cellFormatDirty: true, cellBorderColor: event.target.value }))} /></label>
              <label htmlFor="doc-table-cell-border-width">{t('Border width')}<input id="doc-table-cell-border-width" type="number" className="v-field" min="0" max="12" value={tableDraft.cellBorderWidth} onChange={event => setTableDraft(draft => ({ ...draft, cellFormatDirty: true, cellBorderWidth: Math.max(0, Math.min(12, Number(event.target.value) || 0)) }))} /></label>
              <label htmlFor="doc-table-cell-border-style">{t('Border style')}<select id="doc-table-cell-border-style" className="v-field" value={tableDraft.cellBorderStyle || 'solid'} onChange={event => setTableDraft(draft => ({ ...draft, cellFormatDirty: true, cellBorderStyle: event.target.value }))}>{TABLE_BORDER_STYLES.map(style => <option key={style} value={style}>{t(style === 'solid' ? 'Solid' : style === 'dashed' ? 'Dashed' : style === 'dotted' ? 'Dotted' : 'Double')}</option>)}</select></label>
            </div>
            <div className="doc-table-size-actions">
              <button type="button" className="docs-link-button" onClick={clearDialogCellFormatting}>{t('Clear formatting')}</button>
            </div>
          </fieldset>}
          <DialogFooter className="files-dialog-actions"><ProductAction variant="quiet" type="button" onClick={() => setTableOptionsOpen(false)}>{t('Cancel')}</ProductAction><ProductAction variant="primary" type="submit">{t('Apply')}</ProductAction></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>

    <Dialog open={imageOptionsOpen} onOpenChange={setImageOptionsOpen}>
      <DialogContent className="files-dialog doc-image-options-dialog">
        <DialogHeader><DialogTitle>{t('Image options')}</DialogTitle><DialogDescription>{t('Size, rotation, text wrapping, position, adjustments and alt text for this image.')}</DialogDescription></DialogHeader>
        <form className="files-dialog-form doc-options-form" onSubmit={applyImageOptions}>
          <section className="doc-options-section" data-section="size-rotation">
            <h3>{t('Size & rotation')}</h3>
            <label htmlFor="doc-image-width">{t('Width')} · {imageDraft.width}%</label>
            <input id="doc-image-width" type="range" min="10" max="100" value={imageDraft.width} onChange={event => setImageDraft(draft => ({ ...draft, width: Number(event.target.value) }))} />
            <div className="doc-image-options-grid">
              <label htmlFor="doc-image-rotation">{t('Rotation')}<input id="doc-image-rotation" type="number" className="v-field" min="-180" max="180" value={imageDraft.rotation} onChange={event => setImageDraft(draft => ({ ...draft, rotation: Number(event.target.value) || 0 }))} /></label>
              <label htmlFor="doc-image-border-width">{t('Border width')}<input id="doc-image-border-width" type="number" className="v-field" min="0" max="12" value={imageDraft.borderWidth} onChange={event => setImageDraft(draft => ({ ...draft, borderWidth: Math.max(0, Math.min(12, Number(event.target.value) || 0)) }))} /></label>
              <label htmlFor="doc-image-border-style">{t('Border style')}<select id="doc-image-border-style" className="v-field" value={imageDraft.borderStyle || 'solid'} onChange={event => setImageDraft(draft => ({ ...draft, borderStyle: normalizeImageBorderStyle(event.target.value) }))}><option value="solid">{t('Solid')}</option><option value="dashed">{t('Dashed')}</option><option value="dotted">{t('Dotted')}</option><option value="double">{t('Double')}</option></select></label>
              <label htmlFor="doc-image-border-color">{t('Border colour')}<input id="doc-image-border-color" type="color" className="doc-color-field" value={imageDraft.borderColor} onChange={event => setImageDraft(draft => ({ ...draft, borderColor: event.target.value }))} /></label>
            </div>
            <fieldset className="doc-image-crop-fieldset">
              <legend>{t('Crop (%)')}</legend>
              <div className="doc-image-crop-grid">
                {[['top', 'Top'], ['right', 'Right'], ['bottom', 'Bottom'], ['left', 'Left']].map(([side, label]) => {
                  const value = imageDraft.crop?.[side] || 0;
                  return <label key={side}>{t(label)}
                    <span className="doc-image-crop-control">
                      <input type="range" min="0" max="45" step="1" value={value} aria-label={t(label)}
                        onChange={event => setImageDraft(draft => ({ ...draft, crop: normalizeImageCrop({ ...(draft.crop || {}), [side]: Number(event.target.value) }) }))} />
                      <input type="number" className="v-field" min="0" max="45" step="1" value={value} aria-label={`${t(label)} · ${t('Crop (%)')}`}
                        onChange={event => setImageDraft(draft => ({ ...draft, crop: normalizeImageCrop({ ...(draft.crop || {}), [side]: Number(event.target.value) || 0 }) }))} />
                    </span>
                  </label>;
                })}
              </div>
              <div className="doc-dialog-inline-actions">
                <button type="button" className="docs-link-button" onClick={() => setImageDraft(draft => ({ ...draft, crop: normalizeImageCrop({}) }))}>{t('Reset crop')}</button>
              </div>
            </fieldset>
          </section>
          <section className="doc-options-section" data-section="text-wrapping">
            <h3>{t('Text wrapping')}</h3>
            <label htmlFor="doc-image-wrap" className="sr-only">{t('Text wrapping')}</label>
            <select id="doc-image-wrap" className="v-field" value={imageDraft.wrap} onChange={event => setImageDraft(draft => ({ ...draft, wrap: event.target.value }))}><option value="inline">{t('In line')}</option><option value="left">{t('Wrap left')}</option><option value="right">{t('Wrap right')}</option><option value="break">{t('Break text')}</option></select>
          </section>
          <section className="doc-options-section" data-section="position">
            <h3>{t('Position')}</h3>
            <div className="doc-image-options-grid">
              <label htmlFor="doc-image-align">{t('Alignment')}<select id="doc-image-align" className="v-field" value={imageDraft.align} onChange={event => setImageDraft(draft => ({ ...draft, align: event.target.value }))}><option value="left">{t('Left')}</option><option value="center">{t('Center')}</option><option value="right">{t('Right')}</option></select></label>
              <label htmlFor="doc-image-offset-x">{t('Horizontal offset')}<input id="doc-image-offset-x" type="number" className="v-field" min="-200" max="200" value={imageDraft.offsetX} onChange={event => setImageDraft(draft => ({ ...draft, offsetX: Number(event.target.value) || 0 }))} /></label>
              <label htmlFor="doc-image-offset-y">{t('Vertical offset')}<input id="doc-image-offset-y" type="number" className="v-field" min="-200" max="200" value={imageDraft.offsetY} onChange={event => setImageDraft(draft => ({ ...draft, offsetY: Number(event.target.value) || 0 }))} /></label>
            </div>
          </section>
          <section className="doc-options-section" data-section="recolour">
            <h3>{t('Recolour')}</h3>
            <div className="doc-recolor-grid" role="group" aria-label={t('Recolour')}>
              {IMAGE_RECOLOR_PRESETS.map(preset => <button key={preset.id} type="button" className="doc-recolor-swatch" data-preset={preset.id}
                aria-label={t(preset.label)} title={t(preset.label)} aria-pressed={normalizeImageRecolor(imageDraft.recolor) === preset.id}
                onClick={() => setImageDraft(draft => ({ ...draft, recolor: preset.id }))}>
                <span aria-hidden="true" style={{ filter: preset.filter || undefined }} />
                <small>{t(preset.label)}</small>
              </button>)}
            </div>
          </section>
          <section className="doc-options-section" data-section="adjustments">
            <h3>{t('Adjustments')}</h3>
            <label htmlFor="doc-image-opacity">{t('Opacity')}: {Math.round((Number(imageDraft.opacity) || 1) * 100)}%</label>
            <input id="doc-image-opacity" type="range" min="10" max="100" value={Math.round((Number(imageDraft.opacity) || 1) * 100)} onChange={event => setImageDraft(draft => ({ ...draft, opacity: Number(event.target.value) / 100 }))} />
            <label htmlFor="doc-image-brightness">{t('Brightness')}: {imageDraft.brightness}%</label>
            <input id="doc-image-brightness" type="range" min="0" max="200" step="5" value={imageDraft.brightness} onChange={event => setImageDraft(draft => ({ ...draft, brightness: Number(event.target.value) }))} />
            <label htmlFor="doc-image-contrast">{t('Contrast')}: {imageDraft.contrast}%</label>
            <input id="doc-image-contrast" type="range" min="0" max="200" step="5" value={imageDraft.contrast} onChange={event => setImageDraft(draft => ({ ...draft, contrast: Number(event.target.value) }))} />
            <label htmlFor="doc-image-saturation">{t('Saturation')}: {imageDraft.saturation}%</label>
            <input id="doc-image-saturation" type="range" min="0" max="200" step="5" value={imageDraft.saturation} onChange={event => setImageDraft(draft => ({ ...draft, saturation: Number(event.target.value) }))} />
          </section>
          <section className="doc-options-section" data-section="alt-text">
            <h3>{t('Alt text')}</h3>
            <label htmlFor="doc-image-alt" className="sr-only">{t('Alt text')}</label>
            <input id="doc-image-alt" className="v-field" maxLength={300} placeholder={t('Alt text')} value={imageDraft.alt} onChange={event => setImageDraft(draft => ({ ...draft, alt: event.target.value }))} />
            <label htmlFor="doc-image-caption">{t('Caption')}</label>
            <input id="doc-image-caption" className="v-field" maxLength={500} value={imageDraft.caption} onChange={event => setImageDraft(draft => ({ ...draft, caption: event.target.value }))} />
          </section>
          <DialogFooter className="files-dialog-actions"><ProductAction variant="quiet" type="button" onClick={() => setImageOptionsOpen(false)}>{t('Cancel')}</ProductAction><ProductAction variant="primary" type="submit">{t('Apply')}</ProductAction></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>

    <Dialog open={imageCropOpen} onOpenChange={setImageCropOpen}>
      <DialogContent className="files-dialog doc-image-crop-dialog">
        <DialogHeader><DialogTitle>{t('Crop image')}</DialogTitle><DialogDescription>{t('Trim the edges of the image.')}</DialogDescription></DialogHeader>
        <form className="files-dialog-form" onSubmit={applyImageCrop}>
          <fieldset className="doc-image-crop-fieldset">
            <legend>{t('Crop (%)')}</legend>
            <div className="doc-image-crop-grid">
              {[['top', 'Top'], ['right', 'Right'], ['bottom', 'Bottom'], ['left', 'Left']].map(([side, label]) => {
                const value = imageCropDraft?.[side] || 0;
                return <label key={side}>{t(label)}
                  <span className="doc-image-crop-control">
                    <input type="range" min="0" max="45" step="1" value={value} aria-label={t(label)}
                      onChange={event => setImageCropDraft(draft => normalizeImageCrop({ ...(draft || {}), [side]: Number(event.target.value) }))} />
                    <input type="number" className="v-field" min="0" max="45" step="1" value={value} aria-label={`${t(label)} · ${t('Crop (%)')}`}
                      onChange={event => setImageCropDraft(draft => normalizeImageCrop({ ...(draft || {}), [side]: Number(event.target.value) || 0 }))} />
                  </span>
                </label>;
              })}
            </div>
            <div className="doc-dialog-inline-actions">
              <button type="button" className="docs-link-button" onClick={() => setImageCropDraft(normalizeImageCrop({}))}>{t('Reset crop')}</button>
            </div>
          </fieldset>
          <DialogFooter className="files-dialog-actions"><ProductAction variant="quiet" type="button" onClick={() => setImageCropOpen(false)}>{t('Cancel')}</ProductAction><ProductAction variant="primary" type="submit">{t('Apply')}</ProductAction></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>

    <Dialog open={imageUrlOpen} onOpenChange={setImageUrlOpen}>
      <DialogContent className="files-dialog">
        <DialogHeader><DialogTitle>{imageUrlDraft.target === 'cover' ? t('Add cover image by URL') : imageUrlDraft.target === 'replace' ? t('Replace image by URL') : t('Insert image by URL')}</DialogTitle><DialogDescription>{t('Use a public image address that starts with http or https.')}</DialogDescription></DialogHeader>
        <form className="files-dialog-form" onSubmit={submitImageUrl}>
          <label htmlFor="doc-image-url">{t('Image URL')}</label>
          <input id="doc-image-url" className="v-field" type="url" autoFocus required value={imageUrlDraft.url} onChange={event => setImageUrlDraft(draft => ({ ...draft, url: event.target.value }))} placeholder="https://" />
          <label htmlFor="doc-image-url-alt">{t('Alt text')}</label>
          <input id="doc-image-url-alt" className="v-field" maxLength={300} value={imageUrlDraft.alt} onChange={event => setImageUrlDraft(draft => ({ ...draft, alt: event.target.value }))} />
          <DialogFooter className="files-dialog-actions"><ProductAction variant="quiet" type="button" onClick={() => setImageUrlOpen(false)}>{t('Cancel')}</ProductAction><ProductAction variant="primary" type="submit">{imageUrlDraft.target === 'replace' ? t('Replace') : t('Insert')}</ProductAction></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>

    <Dialog open={footnoteOpen} onOpenChange={setFootnoteOpen}>
      <DialogContent className="files-dialog">
        <DialogHeader><DialogTitle>{t('Footnote')}</DialogTitle><DialogDescription>{t('The footnote marker is inserted at the current cursor position.')}</DialogDescription></DialogHeader>
        <form className="files-dialog-form" onSubmit={submitFootnote}>
          <label htmlFor="doc-footnote-text">{t('Footnote text')}</label>
          <textarea id="doc-footnote-text" className="v-field" rows={4} maxLength={2000} autoFocus value={footnoteDraft} onChange={event => setFootnoteDraft(event.target.value)} />
          <DialogFooter className="files-dialog-actions"><ProductAction variant="quiet" type="button" onClick={() => setFootnoteOpen(false)}>{t('Cancel')}</ProductAction><ProductAction variant="primary" type="submit" disabled={!footnoteDraft.trim()}>{t('Insert')}</ProductAction></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>

    <Dialog open={tablePickerOpen} onOpenChange={setTablePickerOpen}>
      <DialogContent className="files-dialog doc-table-dialog">
        <DialogHeader><DialogTitle>{t('Insert table')}</DialogTitle><DialogDescription>{t('Choose {rows} rows × {cols} columns', { rows: tableGrid.rows, cols: tableGrid.cols })}</DialogDescription></DialogHeader>
        <div className="doc-table-grid" role="grid" aria-label={t('Table size')} onMouseLeave={() => setTableGrid({ rows: 3, cols: 3 })}>
          {Array.from({ length: 8 }, (_, r) => Array.from({ length: 8 }, (_, c) => <button key={`${r}-${c}`} type="button" role="gridcell"
            aria-label={t('{rows} rows × {cols} columns', { rows: r + 1, cols: c + 1 })} data-active={(r < tableGrid.rows && c < tableGrid.cols) || undefined}
            onMouseEnter={() => setTableGrid({ rows: r + 1, cols: c + 1 })} onFocus={() => setTableGrid({ rows: r + 1, cols: c + 1 })} onClick={() => insertTable(r + 1, c + 1)}><span className="sr-only">{r + 1} × {c + 1}</span></button>))}
        </div>
        <DialogFooter className="files-dialog-actions"><ProductAction variant="quiet" type="button" onClick={() => setTablePickerOpen(false)}>{t('Cancel')}</ProductAction><ProductAction variant="primary" type="button" onClick={() => insertTable(tableGrid.rows, tableGrid.cols)}>{t('Insert {rows} × {cols}', { rows: tableGrid.rows, cols: tableGrid.cols })}</ProductAction></DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog open={specialOpen} onOpenChange={setSpecialOpen}>
      <DialogContent className="files-dialog doc-symbol-dialog">
        <DialogHeader><DialogTitle>{t('Special characters')}</DialogTitle><DialogDescription>{t('Choose a symbol to insert into your document.')}</DialogDescription></DialogHeader>
        <SearchField label={t('Search characters')} value={specialQuery} onValueChange={setSpecialQuery} clearLabel={t('Clear search')} />
        <div className="doc-symbol-grid">{SPECIAL_CHARACTERS.filter(char => !specialQuery.trim() || char.includes(specialQuery.trim())).map(char => <button key={char} type="button" onClick={() => { insertTextAtCaret(char); setSpecialOpen(false); }} aria-label={char}>{char}</button>)}</div>
        <DialogFooter className="files-dialog-actions"><ProductAction variant="quiet" type="button" onClick={() => setSpecialOpen(false)}>{t('Close')}</ProductAction></DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog open={emojiOpen} onOpenChange={setEmojiOpen}>
      <DialogContent className="files-dialog doc-symbol-dialog">
        <DialogHeader><DialogTitle>{t('Emoji')}</DialogTitle><DialogDescription>{t('Insert an emoji into your document.')}</DialogDescription></DialogHeader>
        <SearchField label={t('Search emoji')} value={emojiQuery} onValueChange={setEmojiQuery} clearLabel={t('Clear search')} />
        <div className="doc-emoji-grid">{EMOJI_LIST.filter(char => !emojiQuery.trim() || char.includes(emojiQuery.trim())).map(char => <button key={char} type="button" onClick={() => { insertTextAtCaret(char); setEmojiOpen(false); }} aria-label={char}>{char}</button>)}</div>
        <DialogFooter className="files-dialog-actions"><ProductAction variant="quiet" type="button" onClick={() => setEmojiOpen(false)}>{t('Close')}</ProductAction></DialogFooter>
      </DialogContent>
    </Dialog>

    {insertDialog.open && insertDialog.at && <div ref={insertAtRef} className="doc-at-menu" role="menu" aria-label={t('Insert')}
      style={{ left: Math.max(8, Math.min(insertDialog.at.x, (typeof window !== 'undefined' ? window.innerWidth : 1280) - 336)), top: Math.max(8, Math.min(insertDialog.at.y, (typeof window !== 'undefined' ? window.innerHeight : 800) - 440)) }}>
      <section>
        <h3>{t('Smart chips')}</h3>
        <div className="doc-at-grid">
          {[['date', 'Date', CalendarDays], ['person', 'People', User], ['file', 'File', FileText], ['event', 'Calendar event', CalendarDays], ['place', 'Place', MapPin], ['dropdown', 'Dropdown', ListFilter], ['task', 'Task', Check], ['status', 'Status', Tag]].map(([kind, label, Icon]) => <button key={kind} type="button" role="menuitem" onClick={() => insertPreset('chip:' + kind, insertDialog.anchorId)}><Icon size={15} aria-hidden="true" /><span>{t(label)}</span></button>)}
        </div>
      </section>
      <section>
        <h3>{t('Building blocks')}</h3>
        <div className="doc-at-list">
          {[['meetingNotes', 'Meeting notes', CalendarDays], ['emailDraft', 'Email draft', Mail], ['calendarEvent', 'Calendar event draft', CalendarDays], ['code', 'Code block', Code], ['bookmark', 'Web bookmark', Bookmark], ['signature', 'Sign-off', Pencil], ['taskTracker', 'Task tracker', Table2], ['decisionLog', 'Decision log', Table2], ['reviewTracker', 'Review tracker', Table2]].map(([key, label, Icon]) => <button key={key} type="button" role="menuitem" onClick={() => insertPreset(key, insertDialog.anchorId)}><span className="doc-insert-icon" aria-hidden="true"><Icon size={16} /></span><span>{t(label)}</span></button>)}
        </div>
      </section>
      {(content.reusableBlocks || []).length > 0 && <section>
        <h3>{t('Saved blocks')}</h3>
        <div className="doc-at-list">
          {(content.reusableBlocks || []).map(saved => <button key={saved.id} type="button" role="menuitem" onClick={() => insertPreset('saved:' + saved.id, insertDialog.anchorId)}><span className="doc-insert-icon" aria-hidden="true"><Bookmark size={16} /></span><span>{saved.name}</span></button>)}
        </div>
      </section>}
    </div>}
    <Dialog open={insertDialog.open && !insertDialog.at} onOpenChange={open => { if (!open) setInsertDialog({ open: false, anchorId: null, at: null }); }}>
      <DialogContent className="files-dialog doc-insert-dialog">
        <DialogHeader><DialogTitle>{t('Insert')}</DialogTitle><DialogDescription>{t('Add a building block or smart chip to your document.')}</DialogDescription></DialogHeader>
        <div className="doc-insert-groups">
          <section><h3>{t('Insert block')}</h3><div className="doc-insert-chips">
            {[['paragraph', 'Add paragraph', Plus], ['heading2', 'Add heading', Type], ['table', 'Add table', Table2], ['image', 'Add image', ImageIcon], ['drawing', 'Drawing', Pencil], ['chart', 'Chart', BarChart3], ['math', 'Add formula', Sigma], ['divider', 'Add divider', Minus], ['pageBreak', 'Add page break', FileText]].map(([kind, label, Icon]) => <button key={kind} type="button" className="doc-insert-chip" onClick={() => {
              if (kind === 'table') { setInsertDialog({ open: false, anchorId: null }); openTablePicker(); return; }
              if (kind === 'image') { setInsertDialog({ open: false, anchorId: null }); insertImageFiles(); return; }
              if (kind === 'drawing') { insertBlocks([newBlock('drawing')], insertDialog.anchorId); setInsertDialog({ open: false, anchorId: null }); return; }
              if (kind === 'chart') { insertBlocks([newBlock('chart')], insertDialog.anchorId); setInsertDialog({ open: false, anchorId: null }); return; }
              insertBlocks([newBlock(kind, kind === 'math' ? 'E = mc^2' : '')], insertDialog.anchorId); setInsertDialog({ open: false, anchorId: null });
            }}><Icon size={17} aria-hidden="true" />{t(label)}</button>)}
          </div></section>
          <section><h3>{t('Building blocks')}</h3><div className="doc-insert-grid">
            {[['meetingNotes', 'Meeting notes', CalendarDays, 'Attendees, agenda, notes and action items'], ['emailDraft', 'Email draft', Mail, 'To, subject and message'], ['calendarEvent', 'Calendar event draft', CalendarDays, 'Event details and agenda'], ['code', 'Code block', Code, 'Monospace code with language'], ['bookmark', 'Web bookmark', Bookmark, 'A link card with title and description'], ['signature', 'Sign-off', Pencil, 'Typed sign-off block']].map(([key, label, Icon, detail]) => <button key={key} type="button" className="doc-insert-option" onClick={() => insertPreset(key, insertDialog.anchorId)}>
              <span className="doc-insert-icon" aria-hidden="true"><Icon size={18} /></span><span><strong>{t(label)}</strong><small>{t(detail)}</small></span>
            </button>)}
          </div>
            <details className="editor-position"><summary>{t('More building blocks')}</summary><div className="doc-insert-grid">
              {[['taskTracker', 'Task tracker', Table2, 'Tasks, owners, status and due dates'], ['decisionLog', 'Decision log', Table2, 'Decisions, owners, dates and status'], ['reviewTracker', 'Review tracker', Table2, 'Items, reviewers, status and due dates']].map(([key, label, Icon, detail]) => <button key={key} type="button" className="doc-insert-option" onClick={() => insertPreset(key, insertDialog.anchorId)}>
                <span className="doc-insert-icon" aria-hidden="true"><Icon size={18} /></span><span><strong>{t(label)}</strong><small>{t(detail)}</small></span>
              </button>)}
            </div></details>
          </section>
          <section><h3>{t('Smart chips')}</h3><div className="doc-insert-chips">
            {[['date', 'Date', CalendarDays], ['person', 'People', User], ['file', 'File', FileText], ['event', 'Calendar event', CalendarDays], ['place', 'Place', MapPin], ['dropdown', 'Dropdown', ListFilter], ['task', 'Task', Check], ['status', 'Status', Tag]].map(([kind, label, Icon]) => <button key={kind} type="button" className="doc-insert-chip" onClick={() => insertPreset('chip:' + kind, insertDialog.anchorId)}><Icon size={15} aria-hidden="true" />{t(label)}</button>)}
          </div></section>
          {(content.reusableBlocks || []).length > 0 && <section><h3>{t('Saved blocks')}</h3><div className="doc-insert-saved">
            {(content.reusableBlocks || []).map(saved => <div key={saved.id} className="doc-saved-row"><button type="button" onClick={() => insertPreset('saved:' + saved.id, insertDialog.anchorId)}><Bookmark size={15} aria-hidden="true" /><span>{saved.name}</span></button><button type="button" className="apps-icon-btn" aria-label={t('Remove saved block')} onClick={() => removeSavedBlock(saved.id)}><X size={15} aria-hidden="true" /></button></div>)}
          </div></section>}
        </div>
        <DialogFooter className="files-dialog-actions"><ProductAction variant="quiet" type="button" onClick={() => setInsertDialog({ open: false, anchorId: null })}>{t('Close')}</ProductAction></DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog open={savedDialog.open} onOpenChange={open => { if (!open) setSavedDialog({ open: false, blockId: null, name: '' }); }}>
      <DialogContent className="files-dialog">
        <DialogHeader><DialogTitle>{t('Save as reusable block')}</DialogTitle><DialogDescription>{t('Insert this block again from Insert or by typing @.')}</DialogDescription></DialogHeader>
        <form className="files-dialog-form" onSubmit={event => { event.preventDefault(); saveReusableBlock(); }}>
          <label htmlFor="doc-saved-name">{t('Saved block name')}</label>
          <input id="doc-saved-name" autoFocus className="v-field" maxLength={120} value={savedDialog.name} onChange={event => setSavedDialog(dialog => ({ ...dialog, name: event.target.value }))} required />
          <DialogFooter className="files-dialog-actions"><ProductAction variant="quiet" type="button" onClick={() => setSavedDialog({ open: false, blockId: null, name: '' })}>{t('Cancel')}</ProductAction><ProductAction variant="primary" type="submit" disabled={!savedDialog.name.trim()}>{t('Save block')}</ProductAction></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>

    <Dialog open={shortcutsOpen} onOpenChange={setShortcutsOpen}>
      <DialogContent className="files-dialog doc-shortcuts-dialog">
        <DialogHeader><DialogTitle>{t('Keyboard shortcuts')}</DialogTitle><DialogDescription>{t('Use these shortcuts while editing a document.')}</DialogDescription></DialogHeader>
        <div className="files-shortcuts-scroll">
          {shortcutHelpGroups(menus).map(group => <section key={group.section} className="files-shortcuts-group">
            <h3>{t(group.section)}</h3>
            <dl>{group.entries.map((entry, index) => <div key={entry.command.id + '-' + index}><dt>{t(entry.command.label)}</dt><dd><kbd>{shortcutLabel(entry.command.shortcut)}</kbd></dd></div>)}</dl>
          </section>)}
          <section className="files-shortcuts-group"><h3>{t('Editing')}</h3><dl>
            <div><dt>{t('Save now')}</dt><dd><kbd>{shortcutLabel('Mod+S')}</kbd></dd></div>
            <div><dt>{t('Search the menus')}</dt><dd><kbd>{shortcutLabel('Alt+/')}</kbd></dd></div>
            <div><dt>{t('Add a footnote')}</dt><dd><kbd>{shortcutLabel('Mod+Alt+F')}</kbd></dd></div>
          </dl></section>
        </div>
        <DialogFooter className="files-dialog-actions"><ProductAction variant="primary" type="button" onClick={() => setShortcutsOpen(false)}>{t('Close')}</ProductAction></DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog open={Boolean(tabEmojiTarget)} onOpenChange={open => { if (!open) setTabEmojiTarget(null); }}>
      <DialogContent className="files-dialog doc-symbol-dialog">
        <DialogHeader><DialogTitle>{t('Choose emoji')}</DialogTitle><DialogDescription>{t('Pick an emoji to show next to this tab.')}</DialogDescription></DialogHeader>
        <div className="doc-emoji-grid">{EMOJI_LIST.map(char => <button key={char} type="button" onClick={() => setTabIcon(tabEmojiTarget, char)} aria-label={char}>{char}</button>)}</div>
        <DialogFooter className="files-dialog-actions">
          <ProductAction variant="quiet" type="button" onClick={() => setTabEmojiTarget(null)}>{t('Cancel')}</ProductAction>
          <ProductAction variant="secondary" type="button" onClick={() => setTabIcon(tabEmojiTarget, '')}>{t('Clear emoji')}</ProductAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog open={trashConfirmOpen} onOpenChange={setTrashConfirmOpen}>
      <DialogContent className="files-dialog">
        <DialogHeader><DialogTitle>{t('Move to trash?')}</DialogTitle><DialogDescription>{itemName}</DialogDescription></DialogHeader>
        <p className="apps-muted">{t('You can restore this document from Trash later.')}</p>
        <DialogFooter className="files-dialog-actions"><ProductAction variant="quiet" type="button" onClick={() => setTrashConfirmOpen(false)}>{t('Cancel')}</ProductAction><ProductAction variant="secondary" type="button" onClick={() => void confirmTrash()}><Trash2 size={15} aria-hidden="true" />{t('Move to trash')}</ProductAction></DialogFooter>
      </DialogContent>
    </Dialog>

    {presentOpen && <EditorPresentation className="doc-present" onExit={() => setPresentOpen(false)} label={t('Presenting {title}', { title: itemName })}>
      <header className="doc-present-bar"><strong>{itemName}</strong><span>{blocks.length ? Math.min(presentIndex + 1, blocks.length) : 0} / {blocks.length}</span><button type="button" className="apps-icon-btn" onClick={() => setPresentOpen(false)} aria-label={t('Exit presentation')}><X size={20} aria-hidden="true" /></button></header>
      <div className="doc-present-stage"><div className="doc-present-card"><PresentBlock block={blocks[presentIndex]} filesClient={filesClient} t={t} /></div></div>
      <footer className="doc-present-controls"><ProductAction variant="secondary" disabled={presentIndex <= 0} onClick={() => setPresentIndex(index => Math.max(0, index - 1))}>← {t('Back')}</ProductAction><ProductAction variant="primary" disabled={presentIndex >= blocks.length - 1} onClick={() => setPresentIndex(index => Math.min(blocks.length - 1, index + 1))}>{t('Next')} →</ProductAction></footer>
    </EditorPresentation>}
  </div>;
}
