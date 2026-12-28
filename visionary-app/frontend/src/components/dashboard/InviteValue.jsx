import { useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import ProductAction from '@/components/ui/ProductAction';

export default function InviteValue({ value, label, action, classCode = false, wrap = false, t }) {
  const field = useRef(null);
  const [message, setMessage] = useState('');

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setMessage('Copied');
    } catch {
      field.current?.focus();
      field.current?.select();
      setMessage('Use your device’s Copy command to copy the selected text.');
    }
  }

  const Field = classCode || wrap ? 'textarea' : 'input';
  const copied = message === 'Copied';
  const Icon = copied ? Check : Copy;
  return <div className="v-invite-value" data-class-code={classCode || undefined}>
    <label data-type="label">{t(label)}
      <Field dir="ltr" ref={field} className="v-field" readOnly value={value} rows={classCode || wrap ? 2 : undefined}
        spellCheck={false}
        onFocus={event => event.currentTarget.select()} />
    </label>
    <ProductAction data-copy-code={classCode || undefined} variant={classCode ? 'primary' : 'secondary'} onClick={copy}>
      <Icon size={20} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />{t(copied ? 'Copied' : action)}
    </ProductAction>
    <p role="status" data-type="secondary" className={message && !copied ? 'v-muted' : 'sr-only'}>{t(message)}</p>
  </div>;
}
