import { supabase } from '@/integrations/supabase/client';

// Connect no longer emails referral partners (Dec 2026): there is no partner note or status email here any more.

export async function notifyNewLead(
  lead: {
    first_name: string;
    last_name: string;
    email?: string | null;
    phone?: string | null;
    loan_amount?: number | null;
    loan_purpose?: string | null;
    source?: string | null;
    referral_partner_id?: string | null;
    source_contact_id?: string | null;
    referred_by_contact_id?: string | null;
  },
  brokerId: string | null
) {
  if (!brokerId) return;
  try {
    console.log("[notifications] calling notify-new-lead");
    const { error } = await supabase.functions.invoke('notify-new-lead', {
      body: { lead, broker_id: brokerId },
    });
    if (error) console.error("[notifications] notify-new-lead error:", error);
  } catch (err) {
    console.error("[notifications] notify-new-lead call failed:", err);
  }
}
