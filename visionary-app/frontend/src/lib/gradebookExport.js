// Names and assignment titles are untrusted text. Quoting alone does not
// prevent spreadsheet programs from interpreting a cell as a formula.
function csvCell(value) {
  const raw = String(value ?? '');
  const literal = /^[\s\u200b-\u200f\ufeff]*[=+\-@＝＋－＠]/u.test(raw) || /^[\r\n\t]/u.test(raw) ? "'" + raw : raw;
  return '"' + literal.replaceAll('"', '""') + '"';
}

export function gradebookCsv(rows, t, states) {
  const header = ['Learner', 'Assignment', 'Status', 'Points', 'Maximum points'].map(label => t(label));
  const data = rows.map(item => [item.learnerName, item.title, t(states[item.state]), item.points, item.maxPoints]);
  return '\ufeff' + [header, ...data].map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export async function exportRows(client, classId, filters, signal) {
  const rows = [];
  const seen = new Set();
  let after = null;
  do {
    signal.throwIfAborted();
    const page = await client.gradebook(classId, after, signal, filters);
    signal.throwIfAborted();
    for (const row of page.items) {
      if (seen.has(row.submissionId)) throw Error('Repeated gradebook entry');
      seen.add(row.submissionId);
      rows.push(row);
    }
    after = page.nextAfter;
    if (after && after !== page.items.at(-1)?.submissionId) throw Error('Unexpected gradebook cursor');
  } while (after);
  return rows;
}
