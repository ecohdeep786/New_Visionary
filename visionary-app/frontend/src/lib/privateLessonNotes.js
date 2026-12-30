// Explicit, editable copies in the owner's Guide. These are never worker
// messages, training data or trusted model input. No audio is copied.
const conflict = () => Object.assign(Error('Lesson copy changed'), { status: 409 });
const deny = () => Object.assign(Error('Access changed'), { status: 403 });

export function lessonCopyTitle(name, teacher) {
  return (teacher ? 'Teach' : 'Learn') + ' · ' + name;
}

export function lessonExchange({ ready, busy, confirming, error, heard, lines, method }) {
  if (!ready || busy || confirming || error || !method || typeof heard !== 'string' || !Array.isArray(lines) || !lines.length ||
      ![heard, ...lines].every(line => typeof line === 'string' && line.trim() && !/[\p{Cc}\p{Surrogate}]/u.test(line))) return '';
  return 'Question: ' + heard + '\nReply: ' + lines.join('\n');
}

// Each dialog starts a new copy. Append only to our own last verified
// revision. A retry reuses all command IDs, including after a lost receipt.
export function lessonNotebook(title) {
  let prior, pending, saving = false;
  return async function save(client, exchange, authorized, signal) {
    if (saving || !exchange || exchange.length > 4000 || !title || title.length > 180) throw conflict();
    function check() {
      signal.throwIfAborted();
      if (!authorized()) throw deny();
    }
    check();
    if (pending && pending.exchange !== exchange) throw conflict();
    const joined = prior ? prior.text + '\n\n' + exchange : exchange;
    const append = prior && joined.length <= 4000;
    const command = pending ??= {
      exchange, text: append ? joined : exchange, revision: append ? prior.revision : 0,
      id: append ? prior.id : crypto.randomUUID(), create: crypto.randomUUID(),
      save: crypto.randomUUID(), rename: crypto.randomUUID(),
    };
    const { id, text, revision } = command;
    function matches(read, value, expected) {
      return read.conversation.id === id && !read.conversation.archivedAt && read.conversation.title === title &&
        !read.context && !read.turns.length && !read.run && read.draft?.text === value && read.draft.revision === expected;
    }
    saving = true;
    try {
      if (!revision && !command.created) {
        await client.create({ commandId: command.create, conversationId: id, context: null }, signal);
        command.created = true;
      }
      check();
      if (!command.written) {
        if (revision) {
          const current = await client.detail(id, signal);
          check();
          if (!matches(current, prior.text, revision) && !(command.attempted && matches(current, text, revision + 1)))
            throw conflict();
        }
        command.attempted = true;
        const receipt = await client.save(id, { commandId: command.save, expectedRevision: revision,
          text, selectionStart: 0, selectionEnd: 0, scrollTop: 0 }, signal);
        if (receipt.revision !== revision + 1) throw conflict();
        command.written = true;
      }
      check();
      if (!revision && !command.named) {
        await client.rename(id, { commandId: command.rename, expectedRevision: 0, title }, signal);
        command.named = true;
      }
      check();
      const read = await client.detail(id, signal);
      check();
      if (!matches(read, text, revision + 1)) throw conflict();
      prior = { id, text, revision: read.draft.revision };
      pending = null;
      return id;
    } finally {
      saving = false;
    }
  };
}
