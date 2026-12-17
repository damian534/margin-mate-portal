-- The manual close-off (email, then close) may be used on any open file, not only Onboarding ones. Plain Close file
-- is unchanged: Onboarding only. Nothing here sends, schedules or removes anything.
SET LOCAL lock_timeout = '3s';
CREATE OR REPLACE FUNCTION public._deal_close_to_lost(_lead_id uuid, _reason text, _email jsonb, _check_only boolean)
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
  IF _uid IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _lead FROM public.leads WHERE id = _lead_id FOR UPDATE;
  IF NOT FOUND OR NOT public.can_manage_lead(_lead_id) THEN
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

  SELECT COALESCE(NULLIF(trim(full_name), ''), email, 'A team member') INTO _actor FROM public.profiles WHERE user_id = _uid LIMIT 1;
  _actor := COALESCE(_actor, 'A team member');
  _entry := jsonb_build_object('kind', 'closed', 'at', _now, 'by', _uid, 'by_name', _actor, 'reason', _why,
    'from_status', _lead.status, 'from_wip_status', _lead.wip_status, 'from_label', _label,
    'lost_status', _lost, 'links_revoked', _links, 'links_active', _active);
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
-- The close-off check runs in close-off mode (an empty email marks it); it still only reads.
CREATE OR REPLACE FUNCTION public.deal_close_off_check(_lead_id uuid)
 RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path TO 'public'
AS $function$ SELECT public._deal_close_to_lost(_lead_id, NULL, '{}'::jsonb, true); $function$;
REVOKE ALL ON FUNCTION public._deal_close_to_lost(uuid, text, jsonb, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._deal_close_to_lost(uuid, text, jsonb, boolean) TO service_role;
REVOKE ALL ON FUNCTION public.deal_close_off_check(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.deal_close_off_check(uuid) TO authenticated, service_role;
