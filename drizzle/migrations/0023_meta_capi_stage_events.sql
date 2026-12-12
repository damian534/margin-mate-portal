CREATE TABLE public.meta_capi_stage_jobs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 lead_id uuid NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
 stage text NOT NULL,
 meta_event text NOT NULL,
 event_id text NOT NULL,
 dispatch_token uuid NOT NULL DEFAULT gen_random_uuid(),
 status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sending','accepted','failed','skipped')),
 error_details text,
 created_at timestamptz DEFAULT now(),
 processed_at timestamptz,
 UNIQUE (lead_id, meta_event)
);
GRANT ALL ON public.meta_capi_stage_jobs TO service_role;
REVOKE ALL ON public.meta_capi_stage_jobs FROM anon, authenticated;
ALTER TABLE public.meta_capi_stage_jobs ENABLE ROW LEVEL SECURITY;
-- Stage -> Meta event (kept in step with supabase/functions/meta-capi-stage/rules.ts):
--   wip_status lite_onboard | pending_fact_find | sent_for_onboarding -> CompleteRegistration (once per lead)
--   wip_status lodged                                                -> SubmitApplication
--   wip_status settled or status settled                             -> Purchase
-- Only the stage a lead has just entered counts, and only for leads from the Meta-ad landing page.
CREATE OR REPLACE FUNCTION public.queue_meta_capi_stage() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE job public.meta_capi_stage_jobs; v_stage text; v_event text;
BEGIN
 IF current_setting('app.status_rename', true) = 'on' THEN RETURN NEW; END IF;
 IF (NEW.source = 'Margin Acquire landing page' OR COALESCE(NEW.metadata, '{}'::jsonb) ? 'meta_tracking') IS NOT TRUE THEN RETURN NEW; END IF;
 IF (NEW.wip_status = 'settled' AND OLD.wip_status IS DISTINCT FROM NEW.wip_status) OR (NEW.status = 'settled' AND OLD.status IS DISTINCT FROM NEW.status) THEN
  v_stage := 'settled'; v_event := 'Purchase';
 ELSIF OLD.wip_status IS DISTINCT FROM NEW.wip_status AND NEW.wip_status IN ('lite_onboard','pending_fact_find','sent_for_onboarding') THEN
  v_stage := NEW.wip_status; v_event := 'CompleteRegistration';
 ELSIF OLD.wip_status IS DISTINCT FROM NEW.wip_status AND NEW.wip_status = 'lodged' THEN
  v_stage := 'lodged'; v_event := 'SubmitApplication';
 ELSE
  RETURN NEW;
 END IF;
 INSERT INTO public.meta_capi_stage_jobs(lead_id, stage, meta_event, event_id)
  VALUES (NEW.id, v_stage, v_event, 'stage_' || NEW.id || '_' || v_stage)
  ON CONFLICT (lead_id, meta_event) DO NOTHING RETURNING * INTO job;
 IF job.id IS NOT NULL THEN
  PERFORM net.http_post(url := 'https://capydxuqpclcwadhwgvz.supabase.co/functions/v1/meta-capi-stage', headers := jsonb_build_object('Content-Type','application/json'), body := jsonb_build_object('job_id', job.id, 'dispatch_token', job.dispatch_token), timeout_milliseconds := 15000);
 END IF;
 RETURN NEW;
EXCEPTION WHEN OTHERS THEN
 RAISE WARNING 'Could not queue Meta CAPI stage event';
 RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.queue_meta_capi_stage() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER trg_meta_capi_stage AFTER UPDATE OF status, wip_status ON public.leads FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status OR OLD.wip_status IS DISTINCT FROM NEW.wip_status) EXECUTE FUNCTION public.queue_meta_capi_stage();