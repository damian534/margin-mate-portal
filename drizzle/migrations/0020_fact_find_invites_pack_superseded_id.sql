ALTER TABLE public.fact_find_applicants
  ADD COLUMN IF NOT EXISTS pack_path text,
  ADD COLUMN IF NOT EXISTS pack_generated_at timestamptz,
  ADD COLUMN IF NOT EXISTS invited_at timestamptz,
  ADD COLUMN IF NOT EXISTS invited_to text;
ALTER TABLE public.document_requests
  ADD COLUMN IF NOT EXISTS superseded_at timestamptz;
COMMENT ON COLUMN public.document_requests.superseded_at IS 'Set when a fact-find client switches photo ID type: the files are kept but no longer count.';