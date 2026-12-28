// Pasted addresses stay local until a deliberate Share action. The server
// alone resolves accounts and determines which permissions may be granted.
export function fileRecipients(text) {
  const emails = text.trim().split(/[,;\r\n]/).map(entry => entry.trim().toLowerCase());
  const multiple = emails.length > 1;
  if (emails.length > 20) return { multiple, error: 'Share with up to 20 people at a time.' };
  for (const email of emails) {
    if (email.length > 254 || !/^[^\s@<>,;]{1,64}@[^\s@<>,;]{1,190}\.[^\s@<>,;]{2,24}$/u.test(email)
        || email.startsWith('.') || email.includes('..') || email.includes('.@') || email.includes('@.')) {
      return { multiple, error: 'Enter complete email addresses, separated by commas.' };
    }
  }
  if (new Set(emails).size !== emails.length) return { multiple, error: 'Remove repeated email addresses.' };
  return { multiple, emails };
}

export function recipientError(code) {
  switch (code) {
    case 'invalid_recipients': return 'Check each address and remove any duplicates.';
    case 'recipient_unavailable': return 'One or more accounts are unavailable. No access was added.';
    case 'direct_share_exists': return 'Someone already has direct access. Review the list and remove existing recipients.';
    case 'file_unavailable': return 'This item is no longer available.';
    case 'command_conflict': return 'Reopen Share to review the latest access.';
    default: return 'Could not confirm sharing. Try again to check the same request.';
  }
}
