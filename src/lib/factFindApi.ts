import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
/** `status` is the server's reply code, 408 when the call took too long, 0 when the server could not be reached. */
export class FactFindError extends Error { constructor(message: string, public status = 0) { super(message); } }
const TIMEOUT_MS = 20_000;
/** Never hangs: a call that gets no answer fails after 20 seconds so the screen can offer a retry. */
export async function factFindCall(body: unknown) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new FactFindError('That took too long. Please check your connection and try again.', 408)), TIMEOUT_MS); });
  try {
    const { data, error } = await Promise.race([supabase.functions.invoke('fact-find', { body }), timeout]);
    if (error) {
      if (!(error instanceof FunctionsHttpError)) throw new FactFindError('We couldn’t reach the server. Please check your connection and try again.', 0);
      const details = await error.context.json().catch(() => null);
      throw new FactFindError(details?.error ?? error.message, error.context.status ?? 500);
    }
    return data;
  } finally { clearTimeout(timer); }
}
/** Address suggestions are a convenience: any failure returns null so the client can simply keep typing. */
export async function addressLookup(body: Record<string, unknown>): Promise<{ suggestions?: { id: string; text: string }[]; address?: string } | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), 8_000); });
  try {
    const result = await Promise.race([supabase.functions.invoke('fact-find-address', { body }), timeout]);
    return result && !result.error ? result.data : null;
  } catch { return null; } finally { clearTimeout(timer); }
}
export type { FactFindAnswers } from '../../supabase/functions/_shared/factFindAnswers';
export type FactFindTeamMember = { name: string; primary: boolean; self: boolean; signed_at: string | null; awaiting_review: boolean };
export type FactFindShared = Pick<import('../../supabase/functions/_shared/factFindAnswers').FactFindAnswers, 'properties' | 'super_balance' | 'savings' | 'vehicles' | 'liabilities' | 'accounts' | 'shares' | 'home_contents' | 'other_assets'> & { name: string };
export type FactFindPartner = { id: string; name: string; email: string; phone: string; mode: 'link' | 'enter'; editable: boolean; started: boolean; signed: boolean; revision: number; answers: import('../../supabase/functions/_shared/factFindAnswers').FactFindAnswers | null };
export type FactFindTeam = { primary: boolean; team: FactFindTeamMember[]; shared: FactFindShared[]; partner: FactFindPartner | null; entered_by: string | null };
