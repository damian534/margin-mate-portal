-- Fact-find process changes, 18 Dec 2026 (Damian):
--   1. a client submits their fact find without a signature step;
--   2. an internal five-step "Next steps" checklist on a completed fact find, with who and when;
--   3. the fact-find close-off timeline (Day 10 warning, Day 12 close): a per-brokerage switch that starts OFF,
--      a log of every automatic send, skip and close, a per-deal pause / extend, and the close step itself;
--   4. the year or period on year-bearing documents is saved on each document request.
-- Nothing here sends anything and no schedule is created here.

-- ── 1. Submit without a signature ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.fact_find_submit(_applicant_id uuid, _revision integer, _answers jsonb, _ip text, _user_agent text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE _find uuid; _all boolean;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.fact_find_consents WHERE applicant_id = _applicant_id AND privacy_accepted) THEN RAISE EXCEPTION 'Consent required'; END IF;
  -- signed_at is the moment the applicant finished. No typed signature or declaration is recorded for a submission.
  UPDATE public.fact_find_applicants
     SET answers = _answers, current_step = 6, revision = revision + 1, updated_at = now(),
         signed_at = now(), signature_name = NULL, declaration_text = NULL, signature_ip = _ip, signature_user_agent = left(COALESCE(_user_agent, ''), 2000)
   WHERE id = _applicant_id AND revision = _revision AND signed_at IS NULL
  RETURNING fact_find_id INTO _find;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT NOT EXISTS (SELECT 1 FROM public.fact_find_applicants a WHERE a.fact_find_id = _find AND a.signed_at IS NULL) INTO _all;
  UPDATE public.fact_finds f
     SET status = CASE WHEN _all THEN 'signed' ELSE 'in_progress' END,
         submitted_at = CASE WHEN _all THEN now() ELSE f.submitted_at END,
         progress_pct = (SELECT round(avg(CASE WHEN a.signed_at IS NOT NULL THEN 100 ELSE a.current_step * 15 END)) FROM public.fact_find_applicants a WHERE a.fact_find_id = f.id)
   WHERE f.id = _find;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.fact_find_submit(uuid, integer, jsonb, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fact_find_submit(uuid, integer, jsonb, text, text) TO service_role;

-- The stage move on completion says "completed", and records whether it was a submission or an earlier signature.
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
    SELECT * INTO _find FROM public.fact_finds WHERE id = NEW.fact_find_id FOR UPDATE;
    IF NOT FOUND THEN RETURN NEW; END IF;
    IF EXISTS (SELECT 1 FROM public.fact_find_applicants a WHERE a.fact_find_id = _find.id AND a.signed_at IS NULL) THEN RETURN NEW; END IF;
    IF NEW.doc_mode IS DISTINCT FROM 'manual' THEN RETURN NEW; END IF;
    IF _find.stage IN ('fact_find_completed', 'documents_requested', 'documents_complete') THEN RETURN NEW; END IF;
    _from := COALESCE(_find.stage, 'pending_fact_find');
    UPDATE public.fact_finds
       SET stage = 'fact_find_completed', stage_basis = 'documents_requested', stage_set_at = _now, stage_set_by = NULL,
           stage_history = COALESCE(stage_history, '[]'::jsonb) || jsonb_build_object('at', _now, 'auto', true, 'reason', CASE WHEN NEW.signature_name IS NULL THEN 'submitted' ELSE 'signed' END, 'from', _from, 'to', 'fact_find_completed')
     WHERE id = _find.id;
    INSERT INTO public.notes (lead_id, author_id, content, notify_partner)
    VALUES (_find.deal_id, NULL, '🔄 Fact find stage moved automatically: ' || (_labels ->> _from) || ' → Fact find completed — awaiting review (the client submitted their fact find; no documents requested yet)', false);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'fact_find_auto_documents_requested failed: %', SQLERRM;
  END;
  RETURN NEW;
END;
$$;

-- ── 2. Next steps checklist, and the per-deal hold on the automatic close-off ─────────────────────────────────
ALTER TABLE public.fact_finds
  ADD COLUMN IF NOT EXISTS next_steps jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS next_steps_history jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS close_off_paused boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS close_off_extended_until timestamptz,
  ADD COLUMN IF NOT EXISTS close_off_history jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE OR REPLACE FUNCTION public.fact_find_next_step(_fact_find_id uuid, _step text, _done boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _find public.fact_finds%ROWTYPE;
  _order text[] := ARRAY['review', 'mycrm', 'hello_pack', 'select_documents', 'send_request'];
  _labels jsonb := '{"review":"Review the fact find","mycrm":"Upload the fact find to MyCRM","hello_pack":"Send the Hello Pack","select_documents":"Select the documents to request","send_request":"Send the document request"}'::jsonb;
  _pos int; _i int; _actor text; _now timestamptz := now(); _entry jsonb; _steps jsonb;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  _pos := array_position(_order, _step);
  IF _pos IS NULL OR _done IS NULL THEN RAISE EXCEPTION 'Unknown step.' USING ERRCODE = '22023'; END IF;
  SELECT * INTO _find FROM public.fact_finds WHERE id = _fact_find_id FOR UPDATE;
  IF NOT FOUND OR NOT public.can_manage_lead(_find.deal_id) THEN RAISE EXCEPTION 'You cannot access this fact find.' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.fact_find_applicants a WHERE a.fact_find_id = _find.id)
     OR EXISTS (SELECT 1 FROM public.fact_find_applicants a WHERE a.fact_find_id = _find.id AND a.signed_at IS NULL) THEN
    RAISE EXCEPTION 'The next steps start once every applicant has completed the fact find.' USING ERRCODE = '22023';
  END IF;
  _steps := COALESCE(_find.next_steps, '{}'::jsonb);
  IF _done THEN
    IF _steps ? _step THEN RETURN jsonb_build_object('changed', false, 'next_steps', _steps); END IF;
    FOR _i IN 1 .. _pos - 1 LOOP
      IF NOT (_steps ? _order[_i]) THEN RAISE EXCEPTION 'Finish step % first: %.', _i, _labels ->> _order[_i] USING ERRCODE = '22023'; END IF;
    END LOOP;
  ELSE
    IF NOT (_steps ? _step) THEN RETURN jsonb_build_object('changed', false, 'next_steps', _steps); END IF;
    FOR _i IN _pos + 1 .. 5 LOOP
      IF _steps ? _order[_i] THEN RAISE EXCEPTION 'Untick step % first: %.', _i, _labels ->> _order[_i] USING ERRCODE = '22023'; END IF;
    END LOOP;
  END IF;
  SELECT COALESCE(NULLIF(trim(full_name), ''), email, 'A team member') INTO _actor FROM public.profiles WHERE user_id = _uid LIMIT 1;
  _actor := COALESCE(_actor, 'A team member');
  _entry := jsonb_build_object('at', _now, 'by', _uid, 'by_name', _actor, 'step', _step, 'done', _done);
  _steps := CASE WHEN _done THEN _steps || jsonb_build_object(_step, jsonb_build_object('at', _now, 'by', _uid, 'by_name', _actor)) ELSE _steps - _step END;
  UPDATE public.fact_finds
     SET next_steps = _steps,
         next_steps_history = (
           SELECT COALESCE(jsonb_agg(e ORDER BY ord), '[]'::jsonb) FROM (
             SELECT e, ord FROM jsonb_array_elements(COALESCE(next_steps_history, '[]'::jsonb) || _entry) WITH ORDINALITY AS t(e, ord) ORDER BY ord DESC LIMIT 100
           ) kept)
   WHERE id = _find.id;
  -- Ticking a step is a record only: it never sends anything to the client.
  INSERT INTO public.notes (lead_id, author_id, content, notify_partner)
  VALUES (_find.deal_id, _uid, CASE WHEN _done THEN '☑️ Next steps — step ' ELSE '↩️ Next steps — step ' END || _pos || ' of 5 ' || CASE WHEN _done THEN 'ticked: ' ELSE 'unticked: ' END
    || (_labels ->> _step) || ' (by ' || _actor || '). Nothing was sent to the client.', false);
  RETURN jsonb_build_object('changed', true, 'next_steps', _steps, 'entry', _entry);
END;
$$;
REVOKE ALL ON FUNCTION public.fact_find_next_step(uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fact_find_next_step(uuid, text, boolean) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.fact_find_close_off_hold(_fact_find_id uuid, _action text, _until timestamptz, _reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _find public.fact_finds%ROWTYPE;
  _actor text; _now timestamptz := now(); _entry jsonb; _note text;
  _why text := NULLIF(left(trim(COALESCE(_reason, '')), 300), '');
  _paused boolean; _extended timestamptz;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  IF _action IS NULL OR _action NOT IN ('pause', 'resume', 'extend', 'clear_extension') THEN RAISE EXCEPTION 'Unknown action.' USING ERRCODE = '22023'; END IF;
  SELECT * INTO _find FROM public.fact_finds WHERE id = _fact_find_id FOR UPDATE;
  IF NOT FOUND OR NOT public.can_manage_lead(_find.deal_id) THEN RAISE EXCEPTION 'You cannot access this fact find.' USING ERRCODE = '42501'; END IF;
  _paused := _find.close_off_paused; _extended := _find.close_off_extended_until;
  IF _action = 'pause' THEN
    IF _paused THEN RETURN jsonb_build_object('changed', false, 'paused', _paused, 'extended_until', _extended); END IF;
    _paused := true; _note := '⏸️ Automatic fact-find reminders and close-off paused for this file';
  ELSIF _action = 'resume' THEN
    IF NOT _paused THEN RETURN jsonb_build_object('changed', false, 'paused', _paused, 'extended_until', _extended); END IF;
    _paused := false; _note := '▶️ Automatic fact-find reminders and close-off resumed for this file';
  ELSIF _action = 'extend' THEN
    IF _until IS NULL OR _until <= _now OR _until > _now + interval '366 days' THEN RAISE EXCEPTION 'Choose a date in the future, within a year.' USING ERRCODE = '22023'; END IF;
    _extended := _until; _note := '🗓️ Close-off deadline extended for this file: nothing automatic before ' || to_char(_until AT TIME ZONE 'Australia/Melbourne', 'FMDay, FMDD FMMonth YYYY, FMHH12:MI am') || ' (Melbourne time)';
  ELSE
    IF _extended IS NULL THEN RETURN jsonb_build_object('changed', false, 'paused', _paused, 'extended_until', _extended); END IF;
    _extended := NULL; _note := '🗓️ Close-off deadline extension removed for this file';
  END IF;
  SELECT COALESCE(NULLIF(trim(full_name), ''), email, 'A team member') INTO _actor FROM public.profiles WHERE user_id = _uid LIMIT 1;
  _actor := COALESCE(_actor, 'A team member');
  _entry := jsonb_build_object('at', _now, 'by', _uid, 'by_name', _actor, 'action', _action, 'until', _extended, 'reason', _why);
  UPDATE public.fact_finds
     SET close_off_paused = _paused, close_off_extended_until = _extended,
         close_off_history = (
           SELECT COALESCE(jsonb_agg(e ORDER BY ord), '[]'::jsonb) FROM (
             SELECT e, ord FROM jsonb_array_elements(COALESCE(close_off_history, '[]'::jsonb) || _entry) WITH ORDINALITY AS t(e, ord) ORDER BY ord DESC LIMIT 100
           ) kept)
   WHERE id = _find.id;
  INSERT INTO public.notes (lead_id, author_id, content, notify_partner)
  VALUES (_find.deal_id, _uid, _note || ' by ' || _actor || '.' || CASE WHEN _why IS NULL THEN '' ELSE ' Reason: ' || _why || '.' END || ' Nothing was sent to the client.', false);
  RETURN jsonb_build_object('changed', true, 'paused', _paused, 'extended_until', _extended, 'entry', _entry);
END;
$$;
REVOKE ALL ON FUNCTION public.fact_find_close_off_hold(uuid, text, timestamptz, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fact_find_close_off_hold(uuid, text, timestamptz, text) TO authenticated, service_role;

-- ── 3. Automatic sending: a per-brokerage switch that starts OFF ───────────────────────────────────────────────
ALTER TABLE public.broker_email_settings
  ADD COLUMN IF NOT EXISTS reminders_auto boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS reminders_auto_since timestamptz,
  ADD COLUMN IF NOT EXISTS reminders_auto_history jsonb NOT NULL DEFAULT '[]'::jsonb;

-- Only the broker (or a super admin) switches it. Switching on stamps the time on the server: nothing that fell due
-- before that moment is ever sent, so there is no catch-up.
CREATE OR REPLACE FUNCTION public.reminders_set_automation(_broker_id uuid, _on boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE _uid uuid := auth.uid(); _actor text; _now timestamptz := now(); _was boolean; _since timestamptz;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  IF _broker_id IS NULL OR _on IS NULL THEN RAISE EXCEPTION 'Unknown brokerage.' USING ERRCODE = '22023'; END IF;
  IF NOT (public.is_connect_staff(_uid) AND (_broker_id = _uid OR public.is_super_admin(_uid))) THEN
    RAISE EXCEPTION 'Only the broker can switch automatic sending on or off.' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.broker_email_settings (broker_id) VALUES (_broker_id) ON CONFLICT (broker_id) DO NOTHING;
  SELECT reminders_auto, reminders_auto_since INTO _was, _since FROM public.broker_email_settings WHERE broker_id = _broker_id FOR UPDATE;
  IF _was = _on THEN RETURN jsonb_build_object('changed', false, 'on', _was, 'since', _since); END IF;
  SELECT COALESCE(NULLIF(trim(full_name), ''), email, 'A team member') INTO _actor FROM public.profiles WHERE user_id = _uid LIMIT 1;
  UPDATE public.broker_email_settings
     SET reminders_auto = _on, reminders_auto_since = CASE WHEN _on THEN _now ELSE reminders_auto_since END,
         reminders_auto_history = (
           SELECT COALESCE(jsonb_agg(e ORDER BY ord), '[]'::jsonb) FROM (
             SELECT e, ord FROM jsonb_array_elements(COALESCE(reminders_auto_history, '[]'::jsonb) || jsonb_build_object('at', _now, 'by', _uid, 'by_name', COALESCE(_actor, 'A team member'), 'on', _on)) WITH ORDINALITY AS t(e, ord) ORDER BY ord DESC LIMIT 50
           ) kept)
   WHERE broker_id = _broker_id;
  RETURN jsonb_build_object('changed', true, 'on', _on, 'since', CASE WHEN _on THEN _now ELSE _since END);
END;
$$;
REVOKE ALL ON FUNCTION public.reminders_set_automation(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reminders_set_automation(uuid, boolean) TO authenticated, service_role;

-- The switch and its start time can only be changed through the function above, never by a direct save.
CREATE OR REPLACE FUNCTION public.reminders_automation_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_setting('app.reminders_automation', true) = 'on' OR current_user IN ('postgres', 'supabase_admin', 'service_role') OR auth.role() = 'service_role' THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.reminders_auto := false; NEW.reminders_auto_since := NULL; NEW.reminders_auto_history := '[]'::jsonb;
  ELSE
    NEW.reminders_auto := OLD.reminders_auto; NEW.reminders_auto_since := OLD.reminders_auto_since; NEW.reminders_auto_history := OLD.reminders_auto_history;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_reminders_automation_guard ON public.broker_email_settings;
CREATE TRIGGER trg_reminders_automation_guard BEFORE INSERT OR UPDATE ON public.broker_email_settings
  FOR EACH ROW EXECUTE FUNCTION public.reminders_automation_guard();

-- Every automatic send, skip, failure and close: one row per reminder per invitation, so nothing is ever sent twice.
CREATE TABLE IF NOT EXISTS public.fact_find_reminder_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  broker_id uuid NOT NULL,
  lead_id uuid NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  fact_find_id uuid NOT NULL REFERENCES public.fact_finds(id) ON DELETE CASCADE,
  applicant_id uuid,
  cycle_at timestamptz NOT NULL,
  reminder_key text NOT NULL,
  status text NOT NULL DEFAULT 'sending' CHECK (status IN ('sending', 'sent', 'skipped', 'failed', 'closed')),
  reason text,
  sent_to text,
  subject text,
  due_at timestamptz,
  close_at timestamptz,
  resend_id text,
  link_id uuid,
  test boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (fact_find_id, cycle_at, reminder_key, test)
);
CREATE INDEX IF NOT EXISTS fact_find_reminder_log_lead_idx ON public.fact_find_reminder_log (lead_id);
CREATE INDEX IF NOT EXISTS fact_find_reminder_log_broker_idx ON public.fact_find_reminder_log (broker_id, created_at DESC);
GRANT SELECT ON public.fact_find_reminder_log TO authenticated;
GRANT ALL ON public.fact_find_reminder_log TO service_role;
ALTER TABLE public.fact_find_reminder_log ENABLE ROW LEVEL SECURITY;
-- Staff read the log for deals they can manage. Only the sending function (service role) writes it.
CREATE POLICY "Staff read the reminder log of their deals" ON public.fact_find_reminder_log FOR SELECT TO authenticated
  USING (public.is_connect_staff((SELECT auth.uid())) AND public.can_manage_lead(lead_id));

CREATE OR REPLACE FUNCTION public._deal_close_to_lost(_lead_id uuid, _reason text, _email jsonb, _check_only boolean, _system boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _lead public.leads%ROWTYPE;
  _stage record;
  _label text;
  _onboarding boolean := false;
  _close_off boolean := _email IS NOT NULL;
  _lost text;
  _actor text;
  _why text := NULLIF(left(trim(COALESCE(_reason, '')), 300), '');
  _links int := 0; _active int := 0; _portal int := 0; _portal_active int := 0;
  _now timestamptz := now();
  _entry jsonb;
BEGIN
  -- _system is the automatic Day 12 close-off: no person is signed in, so there is no personal access check.
  -- Only the service role may call this function at all.
  IF _system THEN _uid := NULL; ELSIF _uid IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _lead FROM public.leads WHERE id = _lead_id FOR UPDATE;
  IF NOT FOUND OR (NOT _system AND NOT public.can_manage_lead(_lead_id)) THEN
    RAISE EXCEPTION 'You cannot access this deal.' USING ERRCODE = '42501';
  END IF;
  SELECT name INTO _lost FROM public.lead_statuses WHERE dashboard = 'lost' ORDER BY display_order, name LIMIT 1;
  IF _lost IS NULL THEN RAISE EXCEPTION 'There is no Lost stage to move this deal to.' USING ERRCODE = '22023'; END IF;
  SELECT name, label INTO _stage FROM public.wip_statuses WHERE name = _lead.wip_status AND dashboard = 'onboarding';
  _onboarding := FOUND;
  IF _onboarding THEN _label := _stage.label; END IF;
  IF _close_off THEN
    -- The manual close-off may be used on any open file. It must not run on one already on the Lost board or settled.
    IF EXISTS (SELECT 1 FROM public.lead_statuses s WHERE s.name = _lead.status AND s.dashboard IN ('lost', 'settled'))
       OR lower(COALESCE(_lead.status, '')) IN ('lost', 'settled')
       OR EXISTS (SELECT 1 FROM public.wip_statuses w WHERE w.name = _lead.wip_status AND w.dashboard IN ('lost', 'settled'))
       OR lower(COALESCE(_lead.wip_status, '')) IN ('lost', 'settled') THEN
      RAISE EXCEPTION 'This file is already closed or settled, so a close-off email cannot be sent for it.' USING ERRCODE = '22023';
    END IF;
    IF _label IS NULL THEN
      SELECT label INTO _label FROM public.wip_statuses WHERE name = _lead.wip_status LIMIT 1;
      IF _label IS NULL THEN SELECT label INTO _label FROM public.lead_statuses WHERE name = _lead.status LIMIT 1; END IF;
      _label := COALESCE(_label, NULLIF(_lead.wip_status, ''), _lead.status);
    END IF;
  ELSIF NOT _onboarding
     OR EXISTS (SELECT 1 FROM public.lead_statuses s WHERE s.name = _lead.status AND s.dashboard IN ('parked', 'lost', 'settled'))
     OR lower(COALESCE(_lead.status, '')) IN ('parked', 'lost', 'settled') THEN
    RAISE EXCEPTION 'This deal is not on the Onboarding board.' USING ERRCODE = '22023';
  END IF;

  SELECT count(*) INTO _active FROM public.fact_find_links k
   WHERE k.revoked_at IS NULL AND k.expires_at > _now
     AND k.applicant_id IN (SELECT a.id FROM public.fact_find_applicants a JOIN public.fact_finds f ON f.id = a.fact_find_id WHERE f.deal_id = _lead_id);
  SELECT count(*) INTO _portal_active FROM public.client_portal_tokens t
   WHERE t.lead_id = _lead_id AND t.is_active AND (t.expires_at IS NULL OR t.expires_at > _now);

  IF _check_only THEN
    RETURN jsonb_build_object('ok', true, 'stage_label', _label, 'onboarding', _onboarding, 'links_active', _active, 'portal_links_active', _portal_active);
  END IF;

  -- Every personal link of the deal's fact find stops working; a deal without a fact find has none.
  UPDATE public.fact_find_links k SET revoked_at = _now
   WHERE k.revoked_at IS NULL
     AND k.applicant_id IN (SELECT a.id FROM public.fact_find_applicants a JOIN public.fact_finds f ON f.id = a.fact_find_id WHERE f.deal_id = _lead_id);
  GET DIAGNOSTICS _links = ROW_COUNT;
  -- A close-off also switches off the deal's document portal links. The rows are kept.
  IF _close_off THEN
    UPDATE public.client_portal_tokens t SET is_active = false WHERE t.lead_id = _lead_id AND t.is_active;
    GET DIAGNOSTICS _portal = ROW_COUNT;
  END IF;

  IF _system THEN _actor := 'Connect (automatic close-off)';
  ELSE
    SELECT COALESCE(NULLIF(trim(full_name), ''), email, 'A team member') INTO _actor FROM public.profiles WHERE user_id = _uid LIMIT 1;
    _actor := COALESCE(_actor, 'A team member');
  END IF;
  _entry := jsonb_build_object('kind', 'closed', 'at', _now, 'by', _uid, 'by_name', _actor, 'reason', _why,
    'from_status', _lead.status, 'from_wip_status', _lead.wip_status, 'from_label', _label,
    'lost_status', _lost, 'links_revoked', _links, 'links_active', _active);
  IF _system THEN _entry := _entry || jsonb_build_object('auto', true); END IF;
  IF _close_off THEN
    _entry := _entry || jsonb_build_object('emailed_to', _email ->> 'to', 'email_subject', _email ->> 'subject', 'portal_links_revoked', _portal, 'portal_links_active', _portal_active);
  END IF;

  -- Quiet move: no workflow enrolment and no Meta report (running workflows only re-check their exits).
  PERFORM set_config('app.fact_find_stage_move', 'on', true);
  UPDATE public.leads
     SET status = _lost, wip_status = NULL,
         close_history = (
           SELECT COALESCE(jsonb_agg(e ORDER BY ord), '[]'::jsonb) FROM (
             SELECT e, ord FROM jsonb_array_elements(COALESCE(close_history, '[]'::jsonb) || _entry) WITH ORDINALITY AS t(e, ord) ORDER BY ord DESC LIMIT 50
           ) kept)
   WHERE id = _lead_id;
  PERFORM set_config('app.fact_find_stage_move', 'off', true);

  IF NOT _close_off THEN
    INSERT INTO public.notes (lead_id, author_id, content, notify_partner)
    VALUES (_lead_id, _uid, '🗂️ File closed and moved to Lost by ' || _actor || '. '
      || CASE WHEN _why IS NULL THEN 'No reason given.' ELSE 'Reason: ' || _why END
      || ' Was in Onboarding: ' || _label || '. '
      || _links || ' personal fact-find link(s) cancelled. Everything on the file was kept and nothing was sent to the client.', false);
  ELSE
    INSERT INTO public.notes (lead_id, author_id, content, notify_partner)
    VALUES (_lead_id, _uid, '✉️🗂️ Close-off email “' || COALESCE(_email ->> 'subject', '') || '” sent to ' || COALESCE(_email ->> 'to', 'the client')
      || ', then file closed and moved to Lost by ' || _actor || '. '
      || CASE WHEN _why IS NULL THEN 'No reason given.' ELSE 'Reason: ' || _why END
      || CASE WHEN _onboarding THEN ' Was in Onboarding: ' ELSE ' Was in: ' END || COALESCE(_label, 'an open stage') || '. '
      || _links || ' personal fact-find link(s) and ' || _portal || ' document portal link(s) cancelled. Everything on the file was kept; no other message was sent.', false);
  END IF;

  RETURN _entry;
END;
$function$;
-- The existing four-argument step (Close file and the manual close-off) is unchanged: it is the same step, run by a person.
CREATE OR REPLACE FUNCTION public._deal_close_to_lost(_lead_id uuid, _reason text, _email jsonb, _check_only boolean)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$ SELECT public._deal_close_to_lost(_lead_id, _reason, _email, _check_only, false) $$;
REVOKE ALL ON FUNCTION public._deal_close_to_lost(uuid, text, jsonb, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._deal_close_to_lost(uuid, text, jsonb, boolean) TO service_role;
REVOKE ALL ON FUNCTION public._deal_close_to_lost(uuid, text, jsonb, boolean, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._deal_close_to_lost(uuid, text, jsonb, boolean, boolean) TO service_role;

-- The automatic Day 12 close. Service role only. Everything is re-checked here, in the same step that closes:
-- the fact find is still not finished, nothing is paused or extended, and the warning's deadline has passed.
-- A test run may only ever touch a record whose name contains TEST.
CREATE OR REPLACE FUNCTION public.fact_find_scheduled_close(_lead_id uuid, _log_id uuid, _sent_to text, _subject text, _reason text, _check_only boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE _log public.fact_find_reminder_log%ROWTYPE; _find public.fact_finds%ROWTYPE; _entry jsonb;
BEGIN
  SELECT * INTO _log FROM public.fact_find_reminder_log WHERE id = _log_id AND lead_id = _lead_id AND reminder_key = 'close_off_final' AND status = 'sending' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'No close-off is in progress for this file.' USING ERRCODE = '22023'; END IF;
  SELECT * INTO _find FROM public.fact_finds WHERE id = _log.fact_find_id AND deal_id = _lead_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'The fact find for this file was not found.' USING ERRCODE = '22023'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.fact_find_applicants a WHERE a.fact_find_id = _find.id AND a.signed_at IS NULL) THEN
    RAISE EXCEPTION 'The fact find has been completed, so the file is not closed.' USING ERRCODE = '22023';
  END IF;
  IF _log.test THEN
    IF NOT EXISTS (SELECT 1 FROM public.leads l WHERE l.id = _lead_id AND concat_ws(' ', l.first_name, l.last_name, l.opportunity_name) LIKE '%TEST%') THEN
      RAISE EXCEPTION 'A test close-off can only run on a record with TEST in its name.' USING ERRCODE = '22023';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.fact_find_reminder_log w WHERE w.fact_find_id = _find.id AND w.reminder_key = 'close_off_warning' AND w.status = 'sent' AND w.test) THEN
      RAISE EXCEPTION 'Send the test warning first.' USING ERRCODE = '22023';
    END IF;
  ELSE
    IF _find.close_off_paused OR (_find.close_off_extended_until IS NOT NULL AND _find.close_off_extended_until > now()) THEN
      RAISE EXCEPTION 'The close-off is paused or extended for this file.' USING ERRCODE = '22023';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.fact_find_reminder_log w
                    WHERE w.fact_find_id = _find.id AND w.cycle_at = _log.cycle_at AND w.reminder_key = 'close_off_warning'
                      AND w.status = 'sent' AND NOT w.test AND w.close_at IS NOT NULL AND w.close_at <= now()) THEN
      RAISE EXCEPTION 'The warning deadline has not passed, so the file is not closed.' USING ERRCODE = '22023';
    END IF;
  END IF;
  IF NULLIF(trim(COALESCE(_sent_to, '')), '') IS NULL AND NOT _check_only THEN RAISE EXCEPTION 'The close-off email address is missing.' USING ERRCODE = '22023'; END IF;
  _entry := public._deal_close_to_lost(_lead_id, _reason,
    jsonb_build_object('to', left(trim(COALESCE(_sent_to, '')), 320), 'subject', left(trim(COALESCE(_subject, '')), 200)), _check_only, true);
  IF NOT _check_only THEN
    UPDATE public.fact_find_reminder_log SET status = 'closed', sent_to = left(trim(_sent_to), 320), subject = left(trim(COALESCE(_subject, '')), 200), updated_at = now() WHERE id = _log_id;
  END IF;
  RETURN _entry;
END;
$$;
REVOKE ALL ON FUNCTION public.fact_find_scheduled_close(uuid, uuid, text, text, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fact_find_scheduled_close(uuid, uuid, text, text, text, boolean) TO service_role;

-- ── 4. The year or period on a document request ───────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.fact_find_request_documents(_fact_find_id uuid, _from text, _basis text, _requests jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _find public.fact_finds%ROWTYPE;
  _app public.fact_find_applicants%ROWTYPE;
  _actor text;
  _now timestamptz := now();
  _stages jsonb := '{"pending_fact_find":"Pending fact find","fact_find_completed":"Fact find completed","documents_requested":"Documents requested","documents_complete":"Documents complete"}'::jsonb;
  _items jsonb := '{"photo_id":"Photo ID","medicare":"Medicare card","payslip_recent":"Most recent payslip","payslip_previous":"Previous payslip","income_statement":"Income statement","bank_statements":"Everyday account statements","bank_savings":"Savings account statements","tax_returns":"Tax returns","noa":"ATO Notices of Assessment","company_tax_returns":"Company / trust tax returns","bas":"BAS statements","business_bank":"Business bank statements","loan_statements":"Existing loan statements","rates_notice":"Council rates notice","rental_income":"Rental income evidence","rental_ledger":"Rental ledger","contract_of_sale":"Contract of sale"}'::jsonb;
  _req jsonb; _c jsonb; _k text; _name text;
  _new_items text[]; _old_items text[]; _new_custom jsonb; _old_custom jsonb; _locked text[]; _added text[]; _removed text[];
  _seen uuid[] := '{}';
  _summary jsonb := '[]'::jsonb;
  _first boolean; _changed boolean := false; _any_added boolean := false; _move boolean := false;
  _deal_from text; _entry jsonb; _note text;
  _year_keys text[] := ARRAY['income_statement','tax_returns','noa','company_tax_returns','bas'];
  _year_defaults jsonb := '{"income_statement":"2025"}'::jsonb;
  _years jsonb; _old_years jsonb; _yc text[]; _yv text;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  IF _from IS NULL OR _basis IS NULL OR NOT (_stages ? _from) OR NOT (_stages ? _basis) THEN RAISE EXCEPTION 'Unknown fact find stage.' USING ERRCODE = '22023'; END IF;
  IF _requests IS NULL OR jsonb_typeof(_requests) <> 'array' OR jsonb_array_length(_requests) NOT BETWEEN 1 AND 10 THEN RAISE EXCEPTION 'Choose the documents to request.' USING ERRCODE = '22023'; END IF;
  SELECT * INTO _find FROM public.fact_finds WHERE id = _fact_find_id FOR UPDATE;
  IF NOT FOUND OR NOT public.can_manage_lead(_find.deal_id) THEN RAISE EXCEPTION 'You cannot access this fact find.' USING ERRCODE = '42501'; END IF;
  _first := NOT EXISTS (SELECT 1 FROM public.fact_find_applicants a WHERE a.fact_find_id = _find.id AND a.doc_request IS NOT NULL);

  FOR _req IN SELECT e FROM jsonb_array_elements(_requests) e LOOP
    IF COALESCE(_req ->> 'applicant_id', '') !~ '^[0-9a-fA-F-]{36}$' THEN RAISE EXCEPTION 'Unknown applicant.' USING ERRCODE = '22023'; END IF;
    SELECT * INTO _app FROM public.fact_find_applicants WHERE id = (_req ->> 'applicant_id')::uuid AND fact_find_id = _find.id FOR UPDATE;
    IF NOT FOUND OR _app.id = ANY(_seen) THEN RAISE EXCEPTION 'Unknown applicant.' USING ERRCODE = '22023'; END IF;
    _seen := _seen || _app.id;
    IF _app.signed_at IS NULL THEN RAISE EXCEPTION '% has not completed their fact find yet.', _app.name USING ERRCODE = '22023'; END IF;

    _old_items := COALESCE(ARRAY(SELECT v FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(_app.doc_request -> 'items') = 'array' THEN _app.doc_request -> 'items' ELSE '[]'::jsonb END) v), '{}');
    _old_custom := CASE WHEN jsonb_typeof(_app.doc_request -> 'custom') = 'array' THEN _app.doc_request -> 'custom' ELSE '[]'::jsonb END;

    -- The year or period chosen for year-bearing items (for example 2026, or FY2026 Q1). Saved on the request itself,
    -- so a later change to a template never changes a request already made.
    _old_years := CASE WHEN jsonb_typeof(_app.doc_request -> 'years') = 'object' THEN _app.doc_request -> 'years' ELSE '{}'::jsonb END;
    _years := '{}'::jsonb;
    IF jsonb_typeof(_req -> 'years') = 'object' THEN
      FOR _k, _yv IN SELECT key, btrim(value) FROM jsonb_each_text(_req -> 'years') LOOP
        IF NOT (_k = ANY(_year_keys)) OR length(_yv) > 20 THEN RAISE EXCEPTION 'Check the year or period on each document (20 characters at most).' USING ERRCODE = '22023'; END IF;
        _years := _years || jsonb_build_object(_k, _yv);
      END LOOP;
    END IF;

    -- Extra items the broker typed in.
    _new_custom := '[]'::jsonb;
    FOR _c IN SELECT e FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_req -> 'custom') = 'array' THEN _req -> 'custom' ELSE '[]'::jsonb END) e LOOP
      _k := _c ->> 'key'; _name := btrim(COALESCE(_c ->> 'name', ''));
      IF _k IS NULL OR _k !~ '^custom_[a-z0-9]{6,20}$' OR length(_name) NOT BETWEEN 1 AND 120 THEN RAISE EXCEPTION 'Give each extra document a short name.' USING ERRCODE = '22023'; END IF;
      IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(_new_custom) x WHERE x ->> 'key' = _k) THEN
        _new_custom := _new_custom || jsonb_build_object('key', _k, 'name', _name);
      END IF;
    END LOOP;

    _new_items := COALESCE(ARRAY(SELECT v FROM (SELECT v, min(ord) AS first_at FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(_req -> 'items') = 'array' THEN _req -> 'items' ELSE '[]'::jsonb END) WITH ORDINALITY AS t(v, ord) GROUP BY v) d ORDER BY first_at), '{}');
    IF cardinality(_new_items) > 60 OR EXISTS (SELECT 1 FROM unnest(_new_items) k WHERE NOT (_items ? k) AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(_new_custom) x WHERE x ->> 'key' = k)) THEN
      RAISE EXCEPTION 'Unknown document.' USING ERRCODE = '22023';
    END IF;
    -- An extra item that is not ticked is not kept.
    _new_custom := COALESCE((SELECT jsonb_agg(x) FROM jsonb_array_elements(_new_custom) x WHERE x ->> 'key' = ANY(_new_items)), '[]'::jsonb);

    -- Anything the client has already sent (or the broker marked received / reviewed) stays requested.
    _locked := COALESCE(ARRAY(SELECT DISTINCT CASE WHEN r.fact_find_item IN ('licence_front', 'licence_back', 'passport') THEN 'photo_id' ELSE r.fact_find_item END
                                FROM public.document_requests r WHERE r.fact_find_applicant_id = _app.id AND r.fact_find_item IS NOT NULL AND r.superseded_at IS NULL), '{}');
    FOREACH _k IN ARRAY _locked LOOP
      IF NOT (_k = ANY(_new_items)) THEN
        IF _items ? _k THEN
          _new_items := _new_items || _k;
        ELSIF EXISTS (SELECT 1 FROM jsonb_array_elements(_old_custom) x WHERE x ->> 'key' = _k) THEN
          _new_items := _new_items || _k;
          _new_custom := _new_custom || (SELECT x FROM jsonb_array_elements(_old_custom) x WHERE x ->> 'key' = _k LIMIT 1);
        END IF;
      END IF;
    END LOOP;
    IF jsonb_array_length(_new_custom) > 10 THEN RAISE EXCEPTION 'You can add up to 10 extra documents per applicant.' USING ERRCODE = '22023'; END IF;

    -- A year not sent this time keeps what was saved; only requested items carry a year.
    FOREACH _k IN ARRAY _year_keys LOOP
      IF NOT (_years ? _k) AND (_old_years ? _k) THEN _years := _years || jsonb_build_object(_k, _old_years ->> _k); END IF;
    END LOOP;
    _years := COALESCE((SELECT jsonb_object_agg(key, value) FROM jsonb_each(_years) WHERE key = ANY(_new_items)), '{}'::jsonb);
    _yc := ARRAY(SELECT (_items ->> k) || ': ' || COALESCE(NULLIF(COALESCE(_old_years ->> k, _year_defaults ->> k, ''), ''), 'no year') || ' → ' || COALESCE(NULLIF(COALESCE(_years ->> k, _year_defaults ->> k, ''), ''), 'no year')
                   FROM unnest(_year_keys) WITH ORDINALITY AS t(k, ord)
                  WHERE k = ANY(_new_items) AND k = ANY(_old_items)
                    AND COALESCE(_old_years ->> k, _year_defaults ->> k, '') IS DISTINCT FROM COALESCE(_years ->> k, _year_defaults ->> k, '') ORDER BY ord);

    _added := ARRAY(SELECT k FROM unnest(_new_items) WITH ORDINALITY AS t(k, ord) WHERE NOT (k = ANY(_old_items)) ORDER BY ord);
    _removed := ARRAY(SELECT k FROM unnest(_old_items) WITH ORDINALITY AS t(k, ord) WHERE NOT (k = ANY(_new_items)) ORDER BY ord);
    IF _app.doc_request IS NULL OR cardinality(_added) > 0 OR cardinality(_removed) > 0 OR cardinality(_yc) > 0 THEN
      UPDATE public.fact_find_applicants
         SET doc_mode = 'manual',
             doc_request = jsonb_build_object('items', to_jsonb(_new_items), 'custom', _new_custom, 'years', _years, 'requested_at', COALESCE(_app.doc_request -> 'requested_at', to_jsonb(_now)), 'updated_at', to_jsonb(_now), 'by', _uid)
       WHERE id = _app.id;
      _summary := _summary || jsonb_build_object('applicant', _app.name, 'years', to_jsonb(_yc),
        'added', COALESCE((SELECT jsonb_agg(COALESCE(_items ->> k, (SELECT x ->> 'name' FROM jsonb_array_elements(_new_custom) x WHERE x ->> 'key' = k LIMIT 1), k) ORDER BY ord) FROM unnest(_added) WITH ORDINALITY AS t(k, ord)), '[]'::jsonb),
        'removed', COALESCE((SELECT jsonb_agg(COALESCE(_items ->> k, (SELECT x ->> 'name' FROM jsonb_array_elements(_old_custom) x WHERE x ->> 'key' = k LIMIT 1), k) ORDER BY ord) FROM unnest(_removed) WITH ORDINALITY AS t(k, ord)), '[]'::jsonb));
      _changed := true;
      IF cardinality(_added) > 0 THEN _any_added := true; END IF;
    END IF;
  END LOOP;

  IF NOT _changed THEN RETURN jsonb_build_object('changed', false); END IF;

  SELECT COALESCE(NULLIF(trim(full_name), ''), email, 'A team member') INTO _actor FROM public.profiles WHERE user_id = _uid LIMIT 1;
  _actor := COALESCE(_actor, 'A team member');
  -- Stage: moves to (or stays at) Documents requested. From Documents complete it returns only when something new was asked for.
  _move := _find.stage IS DISTINCT FROM 'documents_requested' AND (_from IN ('pending_fact_find', 'fact_find_completed') OR (_from = 'documents_complete' AND _any_added));
  -- Deal: forward only, only from an earlier Onboarding column, never parked/lost/settled, no workflow enrolment (same helper as a stage move).
  IF _move OR _first THEN _deal_from := public.fact_find_deal_to_pending_documents(_find.deal_id); END IF;

  _entry := jsonb_build_object('at', _now, 'by', _uid, 'by_name', _actor, 'first', _first, 'applicants', _summary);
  IF _move THEN _entry := _entry || jsonb_build_object('stage_from', _from, 'stage_to', 'documents_requested'); END IF;
  IF _deal_from IS NOT NULL THEN _entry := _entry || jsonb_build_object('deal_from', _deal_from, 'deal_to', 'Pending Documents'); END IF;

  UPDATE public.fact_finds
     SET request_history = (
           SELECT COALESCE(jsonb_agg(e ORDER BY ord), '[]'::jsonb) FROM (
             SELECT e, ord FROM jsonb_array_elements(COALESCE(request_history, '[]'::jsonb) || _entry) WITH ORDINALITY AS t(e, ord) ORDER BY ord DESC LIMIT 100
           ) kept),
         stage = CASE WHEN _move THEN 'documents_requested' ELSE stage END,
         stage_basis = CASE WHEN _move THEN _basis ELSE stage_basis END,
         stage_set_at = CASE WHEN _move THEN _now ELSE stage_set_at END,
         stage_set_by = CASE WHEN _move THEN _uid ELSE stage_set_by END
   WHERE id = _find.id;

  _note := '📄 ' || CASE WHEN _first THEN 'Documents requested' ELSE 'Document request changed' END || ' (by ' || _actor || ')'
    || COALESCE((SELECT string_agg(' — ' || (s ->> 'applicant') || ': '
         || concat_ws('; ',
              CASE WHEN jsonb_array_length(s -> 'added') > 0 THEN 'added ' || (SELECT string_agg(v, ', ') FROM jsonb_array_elements_text(s -> 'added') v) END,
              CASE WHEN jsonb_array_length(s -> 'removed') > 0 THEN 'removed ' || (SELECT string_agg(v, ', ') FROM jsonb_array_elements_text(s -> 'removed') v) END,
              CASE WHEN jsonb_array_length(COALESCE(s -> 'years', '[]'::jsonb)) > 0 THEN 'year changed — ' || (SELECT string_agg(v, ', ') FROM jsonb_array_elements_text(s -> 'years') v) END,
              CASE WHEN jsonb_array_length(s -> 'added') = 0 AND jsonb_array_length(s -> 'removed') = 0 AND jsonb_array_length(COALESCE(s -> 'years', '[]'::jsonb)) = 0 THEN 'nothing beyond what is already in' END), '' ORDER BY ord)
        FROM jsonb_array_elements(_summary) WITH ORDINALITY AS t(s, ord)), '')
    || CASE WHEN _move THEN '. Fact find stage: ' || (_stages ->> _from) || ' → Documents requested' ELSE '' END
    || CASE WHEN _deal_from IS NOT NULL THEN '. Deal moved on the Onboarding board: ' || _deal_from || ' → Pending Documents' ELSE '' END
    || '. Nothing was sent to the client.';
  INSERT INTO public.notes (lead_id, author_id, content, notify_partner) VALUES (_find.deal_id, _uid, _note, false);

  RETURN jsonb_build_object('changed', true, 'first', _first, 'at', _now, 'by_name', _actor, 'stage_moved', _move, 'deal_moved', _deal_from IS NOT NULL, 'deal_from', _deal_from, 'applicants', _summary);
END;
$$;
REVOKE ALL ON FUNCTION public.fact_find_request_documents(uuid, text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fact_find_request_documents(uuid, text, text, jsonb) TO authenticated, service_role;
