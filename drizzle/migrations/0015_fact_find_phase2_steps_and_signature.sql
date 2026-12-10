ALTER TABLE public.fact_finds DROP CONSTRAINT fact_finds_status_check;
ALTER TABLE public.fact_finds ADD CONSTRAINT fact_finds_status_check CHECK (status IN ('not_started','in_progress','submitted','signed'));
ALTER TABLE public.fact_find_applicants DROP CONSTRAINT fact_find_applicants_current_step_check;
ALTER TABLE public.fact_find_applicants ADD CONSTRAINT fact_find_applicants_current_step_check CHECK (current_step BETWEEN 0 AND 6);
ALTER TABLE public.fact_find_applicants
  ADD COLUMN signed_at timestamptz,
  ADD COLUMN signature_name text,
  ADD COLUMN declaration_text text,
  ADD COLUMN signature_ip text,
  ADD COLUMN signature_user_agent text;

CREATE OR REPLACE FUNCTION public.fact_find_save_draft(_applicant_id uuid, _revision integer, _answers jsonb, _step integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
DECLARE _find uuid;
BEGIN
 IF _step NOT BETWEEN 0 AND 6 THEN RAISE EXCEPTION 'Invalid screen'; END IF;
 IF _step>0 AND NOT EXISTS(SELECT 1 FROM public.fact_find_consents WHERE applicant_id=_applicant_id AND privacy_accepted AND credit_accepted) THEN RAISE EXCEPTION 'Consent required'; END IF;
 UPDATE public.fact_find_applicants SET answers=_answers,current_step=_step,revision=revision+1,updated_at=now()
  WHERE id=_applicant_id AND revision=_revision AND signed_at IS NULL RETURNING fact_find_id INTO _find;
 IF NOT FOUND THEN RETURN false; END IF;
 UPDATE public.fact_finds f SET status='in_progress',
  progress_pct=(SELECT round(avg(CASE WHEN a.signed_at IS NOT NULL THEN 100 ELSE a.current_step*15 END)) FROM public.fact_find_applicants a WHERE a.fact_find_id=f.id)
  WHERE f.id=_find AND f.status<>'signed';
 RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.fact_find_save_draft(uuid,integer,jsonb,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fact_find_save_draft(uuid,integer,jsonb,integer) TO service_role;

CREATE OR REPLACE FUNCTION public.fact_find_sign(_applicant_id uuid, _revision integer, _answers jsonb, _name text, _declaration text, _ip text, _user_agent text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
DECLARE _find uuid; _all boolean;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.fact_find_consents WHERE applicant_id=_applicant_id AND privacy_accepted AND credit_accepted) THEN RAISE EXCEPTION 'Consent required'; END IF;
 IF length(trim(coalesce(_name,'')))<2 OR length(coalesce(_declaration,''))<10 THEN RAISE EXCEPTION 'Signature required'; END IF;
 UPDATE public.fact_find_applicants SET answers=_answers,current_step=6,revision=revision+1,updated_at=now(),
  signed_at=now(),signature_name=trim(_name),declaration_text=_declaration,signature_ip=_ip,signature_user_agent=_user_agent
  WHERE id=_applicant_id AND revision=_revision AND signed_at IS NULL RETURNING fact_find_id INTO _find;
 IF NOT FOUND THEN RETURN false; END IF;
 SELECT NOT EXISTS(SELECT 1 FROM public.fact_find_applicants a WHERE a.fact_find_id=_find AND a.signed_at IS NULL) INTO _all;
 UPDATE public.fact_finds f SET status=CASE WHEN _all THEN 'signed' ELSE 'in_progress' END,
  submitted_at=CASE WHEN _all THEN now() ELSE f.submitted_at END,
  progress_pct=(SELECT round(avg(CASE WHEN a.signed_at IS NOT NULL THEN 100 ELSE a.current_step*15 END)) FROM public.fact_find_applicants a WHERE a.fact_find_id=f.id)
  WHERE f.id=_find;
 RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.fact_find_sign(uuid,integer,jsonb,text,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fact_find_sign(uuid,integer,jsonb,text,text,text,text) TO service_role;