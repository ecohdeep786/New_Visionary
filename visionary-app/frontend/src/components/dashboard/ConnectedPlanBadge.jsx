import { useEffect, useMemo, useState } from 'react';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { useAuth } from '@/lib/AuthContext';
import { createBillingClient } from '@/services/billingClient';

const labels = {
  en: ['Checking plan…', 'Free account', 'Test billing', 'Billing status unavailable'],
  hi: ['प्लान की जाँच हो रही है…', 'मुफ़्त खाता', 'परीक्षण बिलिंग', 'बिलिंग की जानकारी उपलब्ध नहीं है'],
  bn: ['প্ল্যান দেখা হচ্ছে…', 'বিনামূল্যের অ্যাকাউন্ট', 'পরীক্ষামূলক বিলিং', 'বিলিংয়ের তথ্য পাওয়া যাচ্ছে না'],
};
const names = { start: 'Start', personal: 'Personal', family: 'Family' };

// Mounted when the account menu opens, so it reads the same saved account plan
// as Plans without treating a browser-local preview as a paid entitlement.
export default function ConnectedPlanBadge({ locale = 'en' }) {
  const [checking, free, test, unavailable] = labels[locale] || labels.en;
  const { account } = useAuth();
  const [label, setLabel] = useState(checking);
  const client = useMemo(() => createBillingClient({ getAccountId: () => firebaseAuth.currentProfile?.()?.id }), []);
  useEffect(() => {
    let current = true;
    setLabel(checking);
    if (account?.id) client.account().then(value => {
      if (!current) return;
      if (value.uid !== account.id || !Object.hasOwn(names, value.plan) || !['test', 'live'].includes(value.mode)) return setLabel(unavailable);
      setLabel(value.plan === 'start' ? free : value.mode === 'live' ? names[value.plan] : `${names[value.plan]} · ${test}`);
    }).catch(() => { if (current) setLabel(unavailable); });
    return () => { current = false; };
  }, [account?.id, checking, client, free, test, unavailable]);
  return <span lang={locale} data-account-billing>{label}</span>;
}
