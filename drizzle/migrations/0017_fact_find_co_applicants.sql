ALTER TABLE public.fact_find_applicants
  ADD COLUMN added_by_applicant_id uuid REFERENCES public.fact_find_applicants(id) ON DELETE SET NULL,
  ADD COLUMN entered_by_applicant_id uuid REFERENCES public.fact_find_applicants(id) ON DELETE SET NULL,
  ADD COLUMN partner_entered_at timestamptz;
CREATE INDEX fact_find_applicants_added_by_idx ON public.fact_find_applicants (added_by_applicant_id);
CREATE INDEX fact_find_applicants_entered_by_idx ON public.fact_find_applicants (entered_by_applicant_id);