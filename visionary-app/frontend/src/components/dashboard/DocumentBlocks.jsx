import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Bookmark, Image as ImageIcon } from 'lucide-react';
import {
  blockDirectionOf, blockPlainText, imageBlockStyle, isTocBlock, paragraphStyleOf, runsToHtml, serializeEditable,
  tableCellBorderStyle, tableCellInlineStyle, tableCellStyleAt, tableColWidths, tableRenderRows, tableRowHeights,
  tableStyleOf, hasPerSideTableBorders, normalizeTableCellStyles,
} from '@/lib/documentFormat';
import { chartSvg, drawingSvg, normalizeChart, normalizeDrawing } from '@/lib/documentVisuals';
import { chipExternalHref } from '@/lib/documentInterconnections';

const SAFE_PASTE_TAGS = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'DEL', 'SUP', 'SUB', 'A', 'BR', 'P', 'DIV', 'SPAN', 'FONT', 'MARK']);
const SAFE_STYLE_KEYS = new Set(['color', 'background-color', 'font-family', 'font-size', 'font-weight', 'font-style', 'text-decoration', 'font-variant']);

export function blockParagraphStyle(block) {
  if (!block) return undefined;
  const style = {};
  if (block.direction === 'rtl' || block.direction === 'ltr') style.direction = block.direction;
  if (block.align) style.textAlign = block.align;
  else if (block.direction === 'rtl') style.textAlign = 'right';
  if (block.fontSize) { style.fontSize = `${Number(block.fontSize) || 15}px`; style['--doc-block-size'] = `${Number(block.fontSize) || 15}px`; }
  if (block.fontFamily) style.fontFamily = block.fontFamily;
  if (block.fontWeight) style.fontWeight = block.fontWeight;
  if (block.color) style.color = block.color;
  if (block.lineHeight) { style.lineHeight = block.lineHeight; style['--doc-block-line-height'] = block.lineHeight; }
  if (block.spaceBefore) style.marginTop = `${Math.max(0, Number(block.spaceBefore) || 0)}px`;
  if (block.spaceAfter) style.marginBottom = `${Math.max(0, Number(block.spaceAfter) || 0)}px`;
  if (block.indent) style.marginInlineStart = `${Math.min(12, Number(block.indent) || 0) * 24}px`;
  if (block.leftIndent) style.marginInlineStart = `${Math.min(288, Math.max(0, Number(block.leftIndent) || 0))}px`;
  if (block.rightIndent) style.marginInlineEnd = `${Math.min(288, Math.max(0, Number(block.rightIndent) || 0))}px`;
  if (block.firstLineIndent) style.textIndent = `${Math.max(-96, Math.min(288, Number(block.firstLineIndent) || 0))}px`;
  if (block.smallCaps) style.fontVariant = 'small-caps';
  if (block.shading) { style.background = block.shading; style.padding = '8px 10px'; style.borderRadius = '6px'; }
  if (block.border) {
    style.border = `${Math.max(1, Math.min(12, Number(block.borderWidth) || 1))}px ${['solid', 'dashed', 'dotted', 'double'].includes(block.borderStyle) ? block.borderStyle : 'solid'} ${block.borderColor || 'var(--v-border)'}`;
    style.padding = '8px 10px'; style.borderRadius = '6px';
  }
  if (block.columns) style.columns = Number(block.columns);
  return style;
}

export function sanitizePastedHtml(html) {
  if (!html) return '';
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  function walk(node) {
    if (node.nodeType === 3) return document.createTextNode(node.nodeValue || '');
    if (node.nodeType !== 1) return null;
    const tag = node.tagName;
    if (['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'IMG', 'SVG', 'MATH'].includes(tag)) return document.createTextNode(node.textContent || '');
    const children = [...node.childNodes].map(walk).filter(Boolean);
    if (!SAFE_PASTE_TAGS.has(tag)) {
      const fragment = document.createDocumentFragment();
      children.forEach(child => fragment.appendChild(child));
      return fragment;
    }
    const el = document.createElement(tag.toLowerCase());
    if (tag === 'A') {
      const href = node.getAttribute('href') || '';
      if (!/^(https?:|mailto:)/i.test(href)) {
        const fragment = document.createDocumentFragment();
        children.forEach(child => fragment.appendChild(child));
        return fragment;
      }
      el.setAttribute('href', href);
      el.setAttribute('target', '_blank');
      el.setAttribute('rel', 'noreferrer');
    }
    if (tag === 'FONT') {
      const color = node.getAttribute('color');
      const face = node.getAttribute('face');
      if (color && /^#[0-9a-f]{3,6}$/i.test(color)) el.setAttribute('color', color);
      if (face) el.setAttribute('face', face.slice(0, 60));
    }
    const style = node.getAttribute('style') || '';
    const cleanStyle = style.split(';').map(part => part.trim()).filter(Boolean).filter(part => {
      const colon = part.indexOf(':');
      return colon > 0 && SAFE_STYLE_KEYS.has(part.slice(0, colon).trim().toLowerCase()) && !/url\s*\(|expression|javascript:/i.test(part);
    }).join(';');
    if (cleanStyle) el.setAttribute('style', cleanStyle);
    if (['P', 'DIV'].includes(tag) && children.length) {
      const wrapper = document.createElement('div');
      children.forEach(child => wrapper.appendChild(child));
      return wrapper;
    }
    children.forEach(child => el.appendChild(child));
    return el;
  }
  const container = document.createElement('div');
  [...parsed.body.childNodes].map(walk).filter(Boolean).forEach(node => container.appendChild(node));
  return container.innerHTML;
}

function selectionPrefix(root) {
  const selection = window.getSelection();
  if (!root || !selection || !selection.rangeCount || !root.contains(selection.anchorNode)) return '';
  try {
    const range = document.createRange();
    range.selectNodeContents(root);
    range.setEnd(selection.anchorNode, selection.anchorOffset);
    return range.toString();
  } catch { return ''; }
}

// Local input records its own HTML before React renders. A different value
// here can be a collaborator's edit to the paragraph still holding the caret.
function syncRichBlock(el, html, lastHtml, suggesting) {
  if (!el || lastHtml.current === html) return;
  const focused = el.ownerDocument.activeElement === el;
  if (focused && suggesting && runsToHtml(serializeEditable(el)) !== lastHtml.current) return;
  if (el.innerHTML !== html) {
    const selection = focused && el.ownerDocument.getSelection();
    const inside = selection?.rangeCount && el.contains(selection.anchorNode) && el.contains(selection.focusNode);
    const offset = (node, position) => {
      const range = el.ownerDocument.createRange();
      range.selectNodeContents(el);
      range.setEnd(node, position);
      return range.toString().length;
    };
    const oldText = el.textContent;
    const anchor = inside && offset(selection.anchorNode, selection.anchorOffset);
    const focus = inside && offset(selection.focusNode, selection.focusOffset);
    el.innerHTML = html;
    if (inside) {
      // Keep the selection (including its direction) across inline formatting
      // and shift offsets when the other editor inserts text before it.
      const text = el.textContent;
      let prefix = 0;
      while (prefix < oldText.length && oldText[prefix] === text[prefix]) prefix++;
      let suffix = 0;
      while (suffix < Math.min(oldText.length, text.length) - prefix &&
             oldText[oldText.length - suffix - 1] === text[text.length - suffix - 1]) suffix++;
      function point(index) {
        let remaining = index <= prefix ? index : index >= oldText.length - suffix
          ? index + text.length - oldText.length : Math.min(index, text.length - suffix);
        const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (remaining <= node.length) return [node, remaining];
          remaining -= node.length;
        }
        return [el, el.childNodes.length];
      }
      selection.setBaseAndExtent(...point(anchor), ...point(focus));
    }
  }
  lastHtml.current = html;
}

export function RichBlock({ block, initialHtml, label, placeholder, onChange, onFocus, onBlurBlock, disabled, onAtTrigger, spellCheck = true, preferences = null, onSelectionChange, suggesting = false, onSuggestRuns = null }) {
  const ref = useRef(null);
  const lastHtml = useRef(null);
  useLayoutEffect(() => {
    syncRichBlock(ref.current, initialHtml, lastHtml, suggesting);
  }, [initialHtml, suggesting]);
  function input() {
    if (!ref.current || suggesting) return;
    const runs = serializeEditable(ref.current);
    lastHtml.current = runsToHtml(runs);
    onChange(runs);
    onSelectionChange?.();
  }
  function paste(event) {
    if (disabled) return;
    event.preventDefault();
    const html = event.clipboardData?.getData('text/html') || '';
    const text = event.clipboardData?.getData('text/plain') || '';
    const plainOnly = event.shiftKey === true;
    if (html && !plainOnly) {
      const safe = sanitizePastedHtml(html);
      if (safe) { document.execCommand('insertHTML', false, safe); input(); return; }
    }
    if (text) {
      const trimmed = text.trim();
      if (!plainOnly && preferences?.detectLinks && /^https?:\/\/\S+$/i.test(trimmed) && !/\s/.test(trimmed)) {
        const escaped = trimmed.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
        document.execCommand('insertHTML', false, `<a href="${escaped}">${escaped}</a>`);
      } else document.execCommand('insertText', false, text.slice(0, 20000));
      input();
    }
  }
  function blur() {
    if (suggesting && ref.current && onSuggestRuns) {
      const runs = serializeEditable(ref.current);
      const original = Array.isArray(block.runs) ? block.runs : [{ text: '' }];
      if (runsToHtml(runs) !== runsToHtml(original)) {
        onSuggestRuns(runs);
        ref.current.innerHTML = initialHtml;
        lastHtml.current = initialHtml;
      }
    }
    onBlurBlock?.();
  }
  function beforeInput(event) {
    if (suggesting || disabled || !preferences) return;
    const data = event.nativeEvent?.data;
    if (!data || data.length !== 1) return;
    if (preferences.autoCapitalize && /^[a-z]$/i.test(data)) {
      const prefix = selectionPrefix(ref.current);
      if (!prefix.trim()) {
        event.preventDefault();
        document.execCommand('insertText', false, data.toUpperCase());
        input();
        return;
      }
    }
    if (preferences.smartQuotes && (data === '"' || data === "'")) {
      const prefix = selectionPrefix(ref.current);
      const opening = !prefix || /[\s([{\-–—]$/.test(prefix);
      const replacement = data === '"' ? (opening ? '“' : '”') : (opening ? '‘' : '’');
      event.preventDefault();
      document.execCommand('insertText', false, replacement);
      input();
    }
  }
  const style = blockParagraphStyle(block);
  const paragraphStyle = paragraphStyleOf(block);
  const direction = blockDirectionOf(block);
  return <div
    ref={ref}
    data-block-editor={block.id}
    dir={block.direction === 'rtl' ? 'rtl' : block.direction === 'ltr' ? 'ltr' : 'auto'}
    data-direction={direction}
    className="doc-rich" data-type={block.type} data-paragraph-style={paragraphStyle !== 'normal' ? paragraphStyle : undefined}
    data-suggesting={suggesting || undefined}
    style={style}
    contentEditable={!disabled} suppressContentEditableWarning role="textbox" aria-multiline="true"
    aria-label={label} aria-placeholder={placeholder} aria-readonly={disabled}
    aria-description={suggesting ? 'Suggesting mode: edits become suggestions when you leave the text block.' : undefined}
    spellCheck={spellCheck}
    onInput={input} onPaste={paste} onBeforeInput={beforeInput}
    onKeyDown={event => {
      if (disabled || suggesting || event.key !== '@' || !onAtTrigger) return;
      const text = ref.current?.textContent || '';
      if (!text.trim() || /\s$/.test(text)) {
        event.preventDefault();
        let at = null;
        try {
          const selection = window.getSelection();
          if (selection && selection.rangeCount) {
            const range = selection.getRangeAt(0).cloneRange();
            const rect = range.getBoundingClientRect();
            if (rect && (rect.width > 0 || rect.height > 0)) at = { x: rect.left, y: rect.bottom + 6 };
          }
        } catch { /* caret rectangle is optional */ }
        if (!at) {
          const box = ref.current?.getBoundingClientRect();
          if (box) at = { x: box.left + 8, y: box.top + 32 };
        }
        onAtTrigger(block.id, at);
      }
    }}
    onFocus={() => onFocus?.(block.id)} onBlur={blur}
    onMouseUp={onSelectionChange} onKeyUp={onSelectionChange} />;
}

export function FileImage({ itemId, src = '', filesClient, client = null, parentItemId = null, alt, t, style = null }) {
  const [url, setUrl] = useState(src || '');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true, objectUrl = '';
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    setFailed(false);
    if (src) { setUrl(src); return undefined; }
    setUrl('');
    if (!itemId || !filesClient) return undefined;
    (async () => {
      let result = null;
      if (parentItemId && client && typeof client.embeddedMedia === 'function') {
        try {
          result = await client.embeddedMedia(parentItemId, itemId, controller?.signal);
        } catch (error) {
          if (error?.name === 'AbortError' || !alive) return;
          result = null;
        }
      }
      const embeddedBlob = result?.blob || (typeof Blob !== 'undefined' && result instanceof Blob ? result : null);
      const blob = embeddedBlob || (await filesClient.content(itemId, controller ? { signal: controller.signal } : undefined))?.blob;
      if (!alive || !blob) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    })().catch(error => { if (alive && error?.name !== 'AbortError') setFailed(true); });
    return () => { alive = false; controller?.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [itemId, src, filesClient, client, parentItemId]);
  if (!itemId && !src) return <div className="doc-image-empty"><ImageIcon size={22} aria-hidden="true" /><span>{t('No image selected')}</span></div>;
  if (failed) return <div className="doc-image-empty"><ImageIcon size={22} aria-hidden="true" /><span>{t('Image unavailable')}</span></div>;
  if (!url) return <div className="doc-image-empty" role="status">{t('Loading image…')}</div>;
  return <img className="doc-image" src={url} alt={alt || t('Attached image')} style={style} onError={() => setFailed(true)} />;
}

export function PresentBlock({ block, filesClient, client = null, parentItemId = null, t }) {
  if (!block) return null;
  if (block.type === 'code') return <pre className="doc-present-code"><code>{block.code || ''}</code></pre>;
  if (block.type === 'chips') return <div className="doc-present-chips">{(block.chips || []).map(chip => {
    const href = chipExternalHref(chip);
    const body = <><strong>{chip.label}</strong>{chip.detail && <small>{chip.detail}</small>}</>;
    return href
      ? <a key={chip.id || chip.label} className="doc-chip doc-chip-static" data-kind={chip.kind} href={href} target={href.startsWith('/') ? undefined : '_blank'} rel={href.startsWith('/') ? undefined : 'noreferrer'}>{body}</a>
      : <span key={chip.id || chip.label} className="doc-chip doc-chip-static" data-kind={chip.kind}>{body}</span>;
  })}</div>;
  if (block.type === 'bookmark') return <div className="doc-bookmark doc-present-bookmark"><Bookmark size={20} aria-hidden="true" /><div><strong>{block.title || block.url}</strong><span>{block.description}</span><a href={/^(https?:|mailto:)/i.test(block.url || '') ? block.url : '#'} target="_blank" rel="noreferrer">{block.url}</a></div></div>;
  if (block.type === 'signature') return <div className="doc-signature doc-present-signature"><span className="doc-signature-script">{block.signer || t('Unsigned')}</span><span>{block.role}</span><small>{block.date}{block.note ? ' · ' + block.note : ''}</small></div>;
  if (block.type === 'table') {
    const style = tableStyleOf(block);
    const widths = tableColWidths(block);
    const heights = tableRowHeights(block);
    const cellStyles = normalizeTableCellStyles(block);
    const perSide = hasPerSideTableBorders(block, style, cellStyles);
    const hasWidths = Array.isArray(block.colWidths) && block.colWidths.length > 0;
    return <div className="doc-present-table"><table className="doc-table" style={{
      borderCollapse: 'collapse', width: '100%', tableLayout: hasWidths ? 'fixed' : undefined,
      '--doc-table-border': style.borderColor, '--doc-table-border-width': `${style.borderWidth}px`, '--doc-table-border-style': style.borderStyle,
      '--doc-table-cell-bg': style.cellBackground, '--doc-table-header-bg': style.headerBackground,
      '--doc-table-header-color': style.headerColor, '--doc-table-cell-pad': `${style.cellPadding}px`,
      '--doc-table-valign': style.verticalAlign,
    }}>
      {hasWidths && <colgroup>{widths.map((width, index) => <col key={index} style={{ width: `${width}%` }} />)}</colgroup>}
      <tbody>{tableRenderRows(block).map((line, lineIndex) => <tr key={lineIndex} style={heights[lineIndex] ? { height: heights[lineIndex] } : undefined}>
        {line.map(cell => {
          const Tag = cell.header ? 'th' : 'td';
          const cellStyle = tableCellStyleAt(block, cell.r, cell.c);
          const inline = tableCellInlineStyle(cellStyle, style);
          if (perSide) delete inline.border;
          const borderCss = perSide ? tableCellBorderStyle(block, cell, style, cellStyle) : null;
          return <Tag key={`${cell.r}:${cell.c}`} rowSpan={cell.rowSpan > 1 ? cell.rowSpan : undefined} colSpan={cell.colSpan > 1 ? cell.colSpan : undefined}
            style={{
              ...(perSide ? borderCss : { border: `${style.borderWidth}px ${style.borderStyle} ${style.borderColor}` }),
              padding: style.cellPadding, verticalAlign: cellStyle.verticalAlign || style.verticalAlign,
              background: cell.header ? style.headerBackground : style.cellBackground, color: cell.header ? style.headerColor : '#1f1f1f', ...inline,
            }}>{cell.value}</Tag>;
        })}
      </tr>)}</tbody>
    </table></div>;
  }
  if (block.type === 'image') return <figure className="doc-present-image" dir={block.direction || undefined}><FileImage itemId={block.itemId} src={block.src} filesClient={filesClient} client={client} parentItemId={parentItemId} alt={block.alt || block.caption || t('Attached image')} t={t} style={imageBlockStyle(block)} />{block.caption && <figcaption>{block.caption}</figcaption>}</figure>;
  if (block.type === 'drawing') return <div className="doc-present-drawing" dangerouslySetInnerHTML={{ __html: drawingSvg(normalizeDrawing(block), { blockId: block.id, title: block.alt || t('Drawing') }) }} />;
  if (block.type === 'chart') return <div className="doc-present-chart" dangerouslySetInnerHTML={{ __html: chartSvg(normalizeChart(block)) }} />;
  if (block.type === 'math') return <div className="doc-present-math" dir={block.direction || undefined}>{block.text || ''}</div>;
  if (block.type === 'divider' || block.type === 'pageBreak') return <hr className="doc-divider" />;
  if (isTocBlock(block)) return <div className="doc-present-text">{t('Table of contents')}</div>;
  if (Array.isArray(block.items)) {
    const Tag = block.type === 'numbers' ? 'ol' : 'ul';
    return <Tag className="doc-present-list" dir={block.direction === 'rtl' ? 'rtl' : block.direction === 'ltr' ? 'ltr' : undefined}>{(block.items || []).map((item, i) => <li key={i}>{block.type === 'checklist' ? (item.done ? '☑ ' : '☐ ') : ''}{typeof item === 'string' ? item : item.text}</li>)}</Tag>;
  }
  const styleKey = paragraphStyleOf(block);
  const level = block.type === 'heading1' || styleKey === 'title' ? 'h1' : block.type === 'heading2' || styleKey === 'subtitle' ? 'h2' : block.type === 'heading3' || styleKey === 'heading4' ? 'h3' : 'p';
  const Tag = level;
  return <Tag className="doc-present-text" dir={block.direction === 'rtl' ? 'rtl' : block.direction === 'ltr' ? 'ltr' : undefined} style={blockParagraphStyle(block)} dangerouslySetInnerHTML={{ __html: runsToHtml(block.runs || [{ text: '' }]) }} />;
}

export function BlockPlainPreview({ block, t }) {
  const text = useMemo(() => blockPlainText(block), [block]);
  if (!text) return <span className="doc-thumb-empty">{t('Empty')}</span>;
  return <span>{text.slice(0, 80)}</span>;
}
