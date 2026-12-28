import { LockKeyhole } from 'lucide-react';
import RecoveryScreen from '@/components/ui/RecoveryScreen';

export default function UserNotRegisteredError() {
  return (
    <RecoveryScreen surface="product" icon={LockKeyhole} title="This account doesn’t have access" action="Go home">
      <p>Check that you’re using the right account. If you are, ask your administrator for access.</p>
    </RecoveryScreen>
  );
}
