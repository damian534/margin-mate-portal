ALTER TABLE public.fact_finds ADD COLUMN doc_purpose text CHECK (doc_purpose IN ('buying','refinancing','building','investing','other'));
ALTER TABLE public.fact_find_applicants ADD COLUMN doc_id_type text CHECK (doc_id_type IN ('licence','passport'));
ALTER TABLE public.document_requests
  ADD COLUMN fact_find_applicant_id uuid REFERENCES public.fact_find_applicants(id) ON DELETE SET NULL,
  ADD COLUMN fact_find_item text;
CREATE UNIQUE INDEX document_requests_fact_find_item_key ON public.document_requests (fact_find_applicant_id, fact_find_item) WHERE fact_find_applicant_id IS NOT NULL;