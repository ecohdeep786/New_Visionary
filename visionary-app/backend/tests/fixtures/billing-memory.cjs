// Isolated transactional repository. No Firebase SDK, credentials or network.
const { randomUUID } = require('node:crypto');
exports.billingMemory = () => {
  const clone = value => value && typeof value === 'object' ? typeof value.toMillis === 'function' && typeof value.toDate === 'function' ? value : Array.isArray(value) ? value.map(clone) : Object.fromEntries(Object.entries(value).map(([key, item]) => [key, clone(item)])) : value;
  const rows = new Map(); let queue = Promise.resolve();
  const snapshot = key => {
    const value = clone(rows.get(key));
    return { id: key.split('/').at(-1), exists: rows.has(key), data: () => clone(value), ref: document(key) };
  };
  const requirePath = (key, parity) => {
    if (typeof key !== 'string' || !key || key.includes('//') || key.split('/').some(part => !part) || key.split('/').length % 2 !== parity)
      throw Error('Invalid Firestore ' + (parity ? 'collection' : 'document') + ' path');
    return key;
  };
  const document = key => (requirePath(key, 0), { key, id: key.split('/').at(-1), get: async () => snapshot(key), collection: name => collection(`${key}/${name}`) });
  const isDocumentId = field => typeof field !== 'string' || field === '__name__';
  const fieldValue = ([name, row], field) => isDocumentId(field) ? name.split('/').at(-1) : field.split('.').reduce((value, part) => value?.[part], row);
  const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
  const collection = (key, conditions = [], maximum = Infinity, after = [], order = []) => (requirePath(key, 1), {
    doc: id => document(`${key}/${id || randomUUID()}`),
    where: (field, operator, value) => collection(key, [...conditions, [field, operator, value]], maximum, after, order),
    limit: count => collection(key, conditions, count, after, order),
    orderBy: (field, direction = 'asc') => collection(key, conditions, maximum, after, [...order, [field, direction === 'desc' ? -1 : 1]]),
    startAfter: (...values) => collection(key, conditions, maximum, values, order),
    count() {
      return { get: async () => {
        const count = (await this.get()).docs.length;
        return { data: () => ({ count }) };
      } };
    },
    select(...fields) {
      const source = this;
      return { get: async () => ({ docs: (await source.get()).docs.map(doc => {
        const row = doc.data();
        const mask = Object.fromEntries(fields.filter(field => Object.hasOwn(row, field)).map(field => [field, row[field]]));
        return { ...doc, data: () => clone(mask) };
      }) }) };
    },
    get: async () => {
      // Firestore appends the document ID to resolve equal ordering values.
      const last = order.at(-1);
      const indexes = last && isDocumentId(last[0]) ? order : [...order, [null, last?.[1] ?? 1]];
      const valuesOf = row => indexes.map(([field]) => fieldValue(row, field));
      const compareValues = (left, right) => indexes.slice(0, right.length).reduce((result, [, direction], i) => result || compare(left[i], right[i]) * direction, 0);
      const cursor = after[0]?.ref ? valuesOf([after[0].ref.key, after[0].data()]) : after;
      let selected = [...rows].filter(([name, data]) => name.startsWith(key + '/') && name.slice(key.length + 1).indexOf('/') < 0 && (!cursor.length || compareValues(valuesOf([name, data]), cursor) > 0) && conditions.every(([field, operator, value]) => {
        const actual = fieldValue([name, data], field);
        if (operator === '<') return actual < value;
        if (operator === '>=') return actual >= value;
        if (operator === '<=') return actual <= value;
        if (operator === '>') return actual > value;
        if (operator === 'in') return value.includes(actual);
        return actual === value;
      }));
      if (order.length) selected.sort((a, b) => compareValues(valuesOf(a), valuesOf(b)));
      return { docs: selected.slice(0, maximum).map(([name]) => snapshot(name)) };
    },
  });
  const db = { collection, runTransaction(action) {
    const pending = queue.then(async () => {
      const changes = []; let writing = false;
      const tx = { get: async ref => { if (writing) throw Error('Firestore requires reads before writes'); return ref.get(); },
        getAll: async (...refs) => { if (writing) throw Error('Firestore requires reads before writes'); return Promise.all(refs.map(ref => ref.get())); },
        set: (ref, value, options) => { writing = true; changes.push(['set', ref.key, clone(value), !!options?.merge]); },
        create: (ref, value) => { writing = true; changes.push(['create', ref.key, clone(value)]); },
        update: (ref, value) => { writing = true; changes.push(['update', ref.key, clone(value)]); },
        delete: ref => { writing = true; changes.push(['delete', ref.key]); } };
      const result = await action(tx), saved = new Map(rows);
      for (const [kind, key, value, merge] of changes) {
        if (kind === 'create' && saved.has(key)) throw Error('Already exists');
        if (kind === 'update' && !saved.has(key)) throw Error('Missing record');
        if (kind === 'delete') saved.delete(key);
        else if (merge) saved.set(key, { ...(saved.get(key) || {}), ...value });
        else saved.set(key, kind === 'update' ? { ...saved.get(key), ...value } : value);
      }
      rows.clear(); for (const [key, value] of saved) rows.set(key, value);
      return result;
    });
    queue = pending.catch(() => {}); return pending;
  } };
  return { db, rows };
};
