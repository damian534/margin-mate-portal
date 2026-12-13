CREATE OR REPLACE FUNCTION public.fact_find_auto_documents_requested()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _find public.fact_finds%ROWTYPE;
  _from text;
  _now timestamptz := now();
  _labels jsonb := '{"pending_fact_find":"Pending fact find","fact_find_completed":"Fact find completed","documents_requested":"Documents requested","documents_complete":"Documents complete"}'::jsonb;
BEGIN
  BEGIN
    -- Locked first, so two applicants signing at the same moment are handled one after the other.
    SELECT * INTO _find FROM public.fact_finds WHERE id = NEW.fact_find_id FOR UPDATE;
    IF NOT FOUND THEN RETURN NEW; END IF;
    -- Only once every applicant has personally signed.
    IF EXISTS (SELECT 1 FROM public.fact_find_applicants a WHERE a.fact_find_id = _find.id AND a.signed_at IS NULL) THEN RETURN NEW; END IF;
    -- Forward only: already there, or moved further by a broker, is never touched (no duplicate entry, no bounce back).
    IF _find.stage IN ('documents_requested', 'documents_complete') THEN RETURN NEW; END IF;
    _from := COALESCE(_find.stage, 'pending_fact_find');
    UPDATE public.fact_finds
       SET stage = 'documents_requested', stage_basis = 'documents_requested', stage_set_at = _now, stage_set_by = NULL,
           stage_history = COALESCE(stage_history, '[]'::jsonb) || jsonb_build_object('at', _now, 'auto', true, 'reason', 'signed', 'from', _from, 'to', 'documents_requested')
     WHERE id = _find.id;
    INSERT INTO public.notes (lead_id, author_id, content, notify_partner)
    VALUES (_find.deal_id, NULL, '🔄 Fact find stage moved automatically: ' || (_labels ->> _from) || ' → Documents requested (fact find signed)', false);
  EXCEPTION WHEN OTHERS THEN
    -- A signature must never fail because the stage could not be recorded; the screens still derive the stage.
    RAISE WARNING 'fact_find_auto_documents_requested failed: %', SQLERRM;
  END;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fact_find_auto_documents_requested() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_fact_find_auto_documents_requested ON public.fact_find_applicants;
CREATE TRIGGER trg_fact_find_auto_documents_requested
AFTER UPDATE OF signed_at ON public.fact_find_applicants
FOR EACH ROW
WHEN (OLD.signed_at IS NULL AND NEW.signed_at IS NOT NULL)
EXECUTE FUNCTION public.fact_find_auto_documents_requested();

-- Existing fully signed fact finds with no stage yet land in Documents requested; a later load shows Documents complete
-- instead when every document is already in. Runs once: rows that already hold a stage are skipped.
UPDATE public.fact_finds f
   SET stage = 'documents_requested', stage_basis = 'documents_requested', stage_set_at = now(),
       stage_history = COALESCE(f.stage_history, '[]'::jsonb) || jsonb_build_object('at', now(), 'auto', true, 'reason', 'backfill', 'from', 'pending_fact_find', 'to', 'documents_requested')
 WHERE f.stage IS NULL
   AND EXISTS (SELECT 1 FROM public.fact_find_applicants a WHERE a.fact_find_id = f.id)
   AND NOT EXISTS (SELECT 1 FROM public.fact_find_applicants a WHERE a.fact_find_id = f.id AND a.signed_at IS NULL);