import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
export async function factFindCall(body: unknown) {
  const { data, error } = await supabase.functions.invoke('fact-find', { body });
  if (error) {
    const details = error instanceof FunctionsHttpError ? await error.context.json().catch(() => null) : null;
    throw new Error(details?.error ?? error.message);
  }
  return data;
}
export type { FactFindAnswers } from '../../supabase/functions/_shared/factFindAnswers';
export type FactFindLegal = { business_name: string; privacy_url: string; credit_guide_url: string; privacy_summary: string; privacy_version: string; approved: boolean };
export type FactFindTeamMember = { name: string; primary: boolean; self: boolean; signed_at: string | null; awaiting_review: boolean };
export type FactFindShared = Pick<import('../../supabase/functions/_shared/factFindAnswers').FactFindAnswers, 'properties' | 'super_balance' | 'savings' | 'vehicles' | 'liabilities'> & { name: string };
export type FactFindPartner = { id: string; name: string; email: string; phone: string; mode: 'link' | 'enter'; editable: boolean; started: boolean; signed: boolean; revision: number; answers: import('../../supabase/functions/_shared/factFindAnswers').FactFindAnswers | null };
export type FactFindTeam = { primary: boolean; team: FactFindTeamMember[]; shared: FactFindShared[]; partner: FactFindPartner | null; entered_by: string | null };
