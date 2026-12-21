import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { loadAccess } from '@/lib/commissionsApi';
import { NO_ACCESS } from '@/lib/commissions';

/** Whether the signed-in person may open Commissions, as the database answers it. No access until it says otherwise. */
export function useCommissionAccess() {
  const { user, isPreviewMode, isBrokerOrAdmin } = useAuth();
  const enabled = !!user && !isPreviewMode && isBrokerOrAdmin;
  const query = useQuery({ queryKey: ['commission-access', user?.id ?? null], queryFn: loadAccess, enabled, staleTime: 60_000 });
  return { access: enabled ? query.data ?? NO_ACCESS : NO_ACCESS, loading: enabled && query.isLoading };
}
