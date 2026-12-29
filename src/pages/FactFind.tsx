import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { AppHeader } from '@/components/AppHeader';
import { Button } from '@/components/ui/button';
import { dealFilePath, fileTabFrom } from '@/lib/dealFileTabs';
import { sampleFactFinds } from '@/lib/factFindSamples';
import { sampleOnboardingDealId } from '@/lib/leadSamples';

/**
 * The old address of a fact find's own page. It now lives in its deal's file, so saved links land on that deal's
 * Fact Find tab (or Documents, when the link asks for it); without a fact find they go to the Onboarding board.
 */
export default function FactFind() {
  const { isPreviewMode } = useAuth(); const [params] = useSearchParams(); const { hash } = useLocation(); const id = params.get('id');
  const [deal, setDeal] = useState<string | null>(null); const [problem, setProblem] = useState('');
  useEffect(() => {
    let current = true; setDeal(null); setProblem('');
    if (!id) return;
    if (isPreviewMode) { if (sampleFactFinds().some(find => find.id === id)) setDeal(sampleOnboardingDealId(id)); else setProblem('This fact find could not be found.'); return; }
    void supabase.from('fact_finds').select('deal_id').eq('id', id).maybeSingle().then(({ data, error }) => {
      if (!current) return;
      if (data) setDeal(data.deal_id); else setProblem(error ? 'This fact find could not be opened. Please try again.' : 'This fact find could not be found.');
    });
    return () => { current = false; };
  }, [id, isPreviewMode]);
  const board = `/admin?tab=onboarding${isPreviewMode ? '&preview=true' : ''}`;
  if (!id) return <Navigate to={board} replace />;
  if (deal) return <Navigate to={dealFilePath(deal, fileTabFrom(params, hash) ?? 'fact_find', isPreviewMode)} replace />;
  return <div className="min-h-screen bg-background"><AppHeader /><main className="ff-paper px-4 py-8 md:p-8 space-y-4">
    <p role={problem ? 'alert' : 'status'} className="text-muted-foreground">{problem || 'Opening the fact find…'}</p>
    {problem && <Button asChild variant="outline"><Link to={board}>Back to Onboarding</Link></Button>}
  </main></div>;
}
