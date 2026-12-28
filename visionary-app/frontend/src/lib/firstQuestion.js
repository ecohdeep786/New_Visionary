// A retry must have the same destination and the same explicit send or
// save choice. Otherwise start a separate conversation with fresh commands.
export function questionAttempt(pending, text, send, context) {
  if (pending && pending.text === text && pending.send === send &&
      pending.context?.id === context?.id && pending.context?.kind === context?.kind) return pending;
  return { commandId: crypto.randomUUID(), conversationId: crypto.randomUUID(), context, text, send };
}

// The first draft is plain text. Keep a selected example separate from the
// editable question until the user explicitly chooses Save or Send.
export function composeQuestion(text, reading) {
  if (!reading) return text.trim();
  return text.trim() ? text.trim() + '\n\n' + reading.line : '';
}

export function submitOnEnter(event, touch) {
  return event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229 &&
    !event.repeat && (!touch || event.ctrlKey || event.metaKey);
}

// Submit only the revision created by the explicit Send action. If a request
// times out, retry that command, never a second generation for the same text.
export async function firstQuestion(client, attempt, detail, signal) {
  const { conversationId, text, send } = attempt;
  if (!text || !send) return detail;
  if (attempt.sendId && detail.run?.id === attempt.sendId && detail.run.draftRevision === attempt.revision) return detail;
  if (detail.context?.state === 'unavailable' || detail.conversation.archivedAt ||
      detail.draft?.text !== text || !detail.draft?.revision || detail.run ||
      (attempt.revision && attempt.revision !== detail.draft.revision)) {
    throw Object.assign(new Error('The saved draft changed.'), { status: 409 });
  }
  attempt.revision = detail.draft.revision;
  attempt.sendId ??= crypto.randomUUID();
  signal.throwIfAborted();
  const receipt = await client.submit(conversationId, {
    commandId: attempt.sendId, expectedRevision: attempt.revision,
  }, signal);
  const result = await client.detail(conversationId, signal);
  if (!receipt.runId || result.run?.id !== receipt.runId) throw Error('The reply could not be confirmed.');
  return result;
}
