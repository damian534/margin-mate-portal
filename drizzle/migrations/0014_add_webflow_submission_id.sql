ALTER TABLE public.leads ADD COLUMN webflow_submission_id text;
CREATE UNIQUE INDEX leads_webflow_submission_id_unique ON public.leads (webflow_submission_id) WHERE webflow_submission_id IS NOT NULL;