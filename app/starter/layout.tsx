import { ProtectedRoute } from '@/components/protected-route';
import { ConsentGate } from '@/components/consent-gate';

/** Setup needs an account, and asks for terms and age first, like the app itself. */
export default function StarterLayout({ children }: { children: React.ReactNode }) {
  return (
    <ProtectedRoute>
      <ConsentGate>{children}</ConsentGate>
    </ProtectedRoute>
  );
}
