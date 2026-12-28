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

// Confirm the saved question before leaving the editor. A timed-out Send
// retries the same command and can also be confirmed by its existing run.
export async function firstQuestion(client, attempt, detail, signal) {
  const { conversationId, text, send } = attempt;
  if (!text) return detail;
  if (send && attempt.sendId && detail.run?.id === attempt.sendId && detail.run.draftRevision === attempt.revision) return detail;
  if (detail.context?.state === 'unavailable' || detail.conversation?.archivedAt ||
      detail.draft?.text !== text || !detail.draft?.revision || detail.run ||
      (attempt.revision && attempt.revision !== detail.draft.revision)) {
    throw Object.assign(new Error('The saved draft changed.'), { status: 409 });
  }
  if (!send) return detail;
  attempt.revision = detail.draft.revision;
  attempt.sendId ??= crypto.randomUUID();
  signal.throwIfAborted();
  const receipt = await client.submit(conversationId, {
    commandId: attempt.sendId, expectedRevision: attempt.revision,
  }, signal);
  const result = await client.detail(conversationId, signal);
  if (!receipt.runId || result.run?.id !== receipt.runId || result.run.draftRevision !== attempt.revision)
    throw Error('The reply could not be confirmed.');
  return result;
}
