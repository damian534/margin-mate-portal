ALTER TABLE public.fact_find_links ADD COLUMN IF NOT EXISTS sent_to text;
COMMENT ON COLUMN public.fact_find_links.sent_to IS 'Email address this link was sent to by invitation; null when the link was only copied';
REVOKE ALL ON public.fact_find_links FROM anon, authenticated;
GRANT SELECT (id, applicant_id, created_at, expires_at, revoked_at, sent_to) ON public.fact_find_links TO authenticated;
GRANT ALL ON public.fact_find_links TO service_role;
ALTER TABLE public.fact_find_links ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS fact_find_links_applicant_id_idx ON public.fact_find_links (applicant_id);
CREATE POLICY "Broker reads link states on own fact finds" ON public.fact_find_links FOR SELECT TO authenticated
USING (applicant_id IN (SELECT a.id FROM public.fact_find_applicants a JOIN public.fact_finds f ON f.id = a.fact_find_id WHERE public.can_manage_lead(f.deal_id)));