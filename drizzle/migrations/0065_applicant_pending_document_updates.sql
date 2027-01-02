-- What has been asked of each applicant but not emailed yet: { item key: { at, sent_at? , reupload? } }.
ALTER TABLE public.fact_find_applicants ADD COLUMN IF NOT EXISTS doc_updates jsonb NOT NULL DEFAULT '{}'::jsonb;
COMMENT ON COLUMN public.fact_find_applicants.doc_updates IS 'Document updates for this applicant by item key: at (added), sent_at (emailed), reupload (declined item to ask for again).';

-- Every way of saving a request goes through doc_request, so new items are noted here whichever screen added them.
CREATE OR REPLACE FUNCTION public.fact_find_note_new_documents()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _old jsonb; _new jsonb; _k text; _automatic boolean;
BEGIN
  IF NEW.doc_request IS NOT DISTINCT FROM OLD.doc_request THEN RETURN NEW; END IF;
  _old := CASE WHEN jsonb_typeof(OLD.doc_request -> 'items') = 'array' THEN OLD.doc_request -> 'items' ELSE '[]'::jsonb END;
  _new := CASE WHEN jsonb_typeof(NEW.doc_request -> 'items') = 'array' THEN NEW.doc_request -> 'items' ELSE '[]'::jsonb END;
  -- A record on the automatic checklist already shows its standard items to the client; only extra ones are new.
  _automatic := OLD.signed_at IS NOT NULL AND OLD.doc_mode IS DISTINCT FROM 'manual' AND jsonb_typeof(OLD.doc_request -> 'items') IS DISTINCT FROM 'array';
  FOR _k IN SELECT v FROM jsonb_array_elements_text(_new) v WHERE NOT (_old ? v) LOOP
    IF NOT _automatic OR _k LIKE 'custom\_%' THEN NEW.doc_updates := NEW.doc_updates || jsonb_build_object(_k, jsonb_build_object('at', clock_timestamp())); END IF;
  END LOOP;
  FOR _k IN SELECT v FROM jsonb_array_elements_text(_old) v WHERE NOT (_new ? v) LOOP
    NEW.doc_updates := CASE WHEN _k = 'photo_id' THEN NEW.doc_updates - ARRAY['photo_id', 'licence_front', 'licence_back', 'passport'] ELSE NEW.doc_updates - _k END;
  END LOOP;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.fact_find_note_new_documents() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER trg_note_new_documents BEFORE UPDATE OF doc_request ON public.fact_find_applicants FOR EACH ROW EXECUTE FUNCTION public.fact_find_note_new_documents();

-- A new upload or review settles whatever was pending on that document; asking again is a fresh choice.
CREATE OR REPLACE FUNCTION public.fact_find_settle_document_update()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  UPDATE public.fact_find_applicants SET doc_updates = doc_updates - NEW.fact_find_item WHERE id = NEW.fact_find_applicant_id AND doc_updates ? NEW.fact_find_item;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.fact_find_settle_document_update() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER trg_settle_document_update AFTER UPDATE OF status ON public.document_requests FOR EACH ROW
  WHEN (NEW.fact_find_applicant_id IS NOT NULL AND NEW.fact_find_item IS NOT NULL AND OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION public.fact_find_settle_document_update();

-- "Ask [Name] to re-upload": adds a declined document to that applicant's pending updates, or takes it off. Sends nothing.
CREATE OR REPLACE FUNCTION public.fact_find_ask_reupload(_applicant_id uuid, _item text, _on boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _uid uuid := auth.uid(); _deal uuid;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  SELECT f.deal_id INTO _deal FROM public.fact_find_applicants a JOIN public.fact_finds f ON f.id = a.fact_find_id WHERE a.id = _applicant_id;
  IF _deal IS NULL OR NOT COALESCE(public.can_manage_lead(_deal), false) OR public.is_onboarding_assistant(_uid) THEN RAISE EXCEPTION 'You cannot change documents on this fact find.' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.document_requests r WHERE r.fact_find_applicant_id = _applicant_id AND r.fact_find_item = _item AND r.status = 'rejected' AND r.removed_at IS NULL) THEN
    RAISE EXCEPTION 'This document is no longer declined. Refresh and check it again.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.fact_find_applicants SET doc_updates = CASE WHEN _on THEN doc_updates || jsonb_build_object(_item, jsonb_build_object('at', clock_timestamp(), 'by', _uid, 'reupload', true)) ELSE doc_updates - _item END WHERE id = _applicant_id;
END $$;
REVOKE ALL ON FUNCTION public.fact_find_ask_reupload(uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fact_find_ask_reupload(uuid, text, boolean) TO authenticated;

-- Marks exactly the updates an email carried. One changed since (a different time) stays pending.
CREATE OR REPLACE FUNCTION public.fact_find_updates_sent(_applicant_id uuid, _entries jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  UPDATE public.fact_find_applicants a SET doc_updates = a.doc_updates || COALESCE((
    SELECT jsonb_object_agg(e.key, (a.doc_updates -> e.key) || jsonb_build_object('sent_at', clock_timestamp()))
      FROM jsonb_each_text(_entries) e WHERE a.doc_updates -> e.key ->> 'at' = e.value), '{}'::jsonb)
   WHERE a.id = _applicant_id;
$$;
REVOKE ALL ON FUNCTION public.fact_find_updates_sent(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fact_find_updates_sent(uuid, jsonb) TO service_role;