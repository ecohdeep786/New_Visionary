import { drawingPlainText, normalizeChart, normalizeDrawing } from './documentVisuals.js';

// Older workspace revisions understand tables and paragraphs. Keep the values
// editable there, and round-trip presentation settings in a versioned field.
function compatibleBlock(block) {
  if (block.type === 'chart') {
    const { labels, values, id, type, ...options } = normalizeChart(block);
    return {
      id, type: 'table', headerRow: false, rows: labels.map((label, i) => [label, String(values[i])]),
      visual: { version: 1, type, options },
    };
  }
  if (block.type === 'drawing') {
    const drawing = normalizeDrawing(block);
    return {
      id: block.id, type: 'paragraph', runs: [{ text: drawingPlainText(drawing).slice(0, 2000) || '[Drawing]' }],
      visual: { version: 1, type: 'drawing', options: drawing },
    };
  }
  return block;
}

export function readDocumentVisual(block) {
  const visual = block?.visual;
  if (visual?.version !== 1 || !visual.options || typeof visual.options !== 'object' || Array.isArray(visual.options)) return block;
  if (block.type === 'table' && visual.type === 'chart') {
    const { rows } = block;
    // Older editors can change the table. Preserve it if it no longer fits a chart.
    if (!Array.isArray(rows) || !rows.length || rows.length > 12 || !rows.every(row =>
      Array.isArray(row) && row.length === 2 && typeof row[0] === 'string' && row[0].length <= 80 &&
      typeof row[1] === 'string' && row[1].trim() && Number.isFinite(Number(row[1])) && Math.abs(Number(row[1])) <= 1e9)) return block;
    const options = visual.options;
    const chart = normalizeChart({
      id: block.id, type: 'chart', chartType: options.chartType, title: options.title,
      labels: rows.map(row => row[0]), values: rows.map(row => Number(row[1])),
      color: options.color, showLegend: options.showLegend, showValues: options.showValues, gridlines: options.gridlines,
    });
    for (const key of ['sourceSheetId', 'sourceTitle', 'sourceTabId', 'sourceSheetName', 'sourceRange', 'sourceChartId', 'sourceError']) {
      if (typeof options[key] === 'string' || options[key] === null) chart[key] = options[key];
    }
    return chart;
  }
  if (block.type === 'paragraph' && visual.type === 'drawing') {
    const drawing = normalizeDrawing(visual.options);
    const caption = drawingPlainText(drawing).slice(0, 2000) || '[Drawing]';
    if (block.runs?.length === 1 && block.runs[0]?.text === caption) return { id: block.id, type: 'drawing', ...drawing };
  }
  return block;
}

// Some older app services ignore the trash filter and return live documents.
// Never expose Delete forever or Empty trash for such a response.
export function checkedDocumentTrash(list) {
  if (!Array.isArray(list?.items) || list.items.some(item =>
    !item?.id || typeof item.trashedAt !== 'string' || !Number.isFinite(Date.parse(item.trashedAt)) || item.shared)) {
    throw Error('The document trash list is unavailable.');
  }
  return list;
}

export function documentWriter(client) {
  let needsTables = false;
  async function write(content, send) {
    const groups = [content, ...(content?.tabs || []), ...(content?.reusableBlocks || [])];
    if (!groups.some(group => group?.blocks?.some(block => ['chart', 'drawing'].includes(block.type)))) return send(content);
    if (!needsTables) {
      try { return await send(content); }
      catch (error) {
        // Never retry a permission denial, conflict, transport failure or ambiguous write.
        if (error?.status !== 400 || error.message !== 'Unsupported document block.') throw error;
      }
    }
    const encode = group => Array.isArray(group.blocks) ? { ...group, blocks: group.blocks.map(compatibleBlock) } : group;
    const encoded = { ...encode(content) };
    if (content.tabs) encoded.tabs = content.tabs.map(encode);
    if (content.reusableBlocks) encoded.reusableBlocks = content.reusableBlocks.map(encode);
    const result = await send(encoded);
    needsTables = true;
    return result;
  }
  return {
    ...client,
    save: (id, content, revision, signal) => write(content, value => client.save(id, value, revision, signal)),
    appCreate: (app, name, content, signal, parent) => app === 'documents'
      ? write(content, value => client.appCreate(app, name, value, signal, parent))
      : client.appCreate(app, name, content, signal, parent),
  };
}
