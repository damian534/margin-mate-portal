ALTER TABLE public.fact_finds ADD COLUMN IF NOT EXISTS email_history jsonb NOT NULL DEFAULT '[]'::jsonb;
COMMENT ON COLUMN public.fact_finds.email_history IS 'Emails a broker sent to the client from Connect: at, by, by_name, kind, to, subject, resend_id, link_id. Never the body or the personal link.';

CREATE OR REPLACE FUNCTION public.connect_email_record(_lead_id uuid, _fact_find_id uuid, _actor uuid, _kind text, _to text, _subject text, _resend_id text, _link_id uuid, _off_file boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _name text;
  _client text;
  _label text;
  _now timestamptz := now();
  _entry jsonb;
BEGIN
  IF _kind IS NULL OR _kind NOT IN ('document_request', 'general') THEN RAISE EXCEPTION 'Unknown email type.' USING ERRCODE = '22023'; END IF;
  IF COALESCE(btrim(_resend_id), '') = '' OR COALESCE(btrim(_to), '') = '' OR _actor IS NULL THEN RAISE EXCEPTION 'Incomplete email record.' USING ERRCODE = '22023'; END IF;
  SELECT NULLIF(btrim(concat_ws(' ', first_name, last_name)), '') INTO _client FROM public.leads WHERE id = _lead_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Deal not found.' USING ERRCODE = '22023'; END IF;
  IF _fact_find_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.fact_finds WHERE id = _fact_find_id AND deal_id = _lead_id) THEN
    RAISE EXCEPTION 'Fact find does not belong to this deal.' USING ERRCODE = '22023';
  END IF;
  -- One record per sent message, even if the same send is reported twice.
  PERFORM pg_advisory_xact_lock(hashtextextended('connect-email:' || _resend_id, 0));
  IF EXISTS (SELECT 1 FROM public.lead_communications WHERE lead_id = _lead_id AND resend_id = _resend_id) THEN
    RETURN jsonb_build_object('recorded', false, 'duplicate', true);
  END IF;
  SELECT COALESCE(NULLIF(trim(full_name), ''), email, 'A team member') INTO _name FROM public.profiles WHERE user_id = _actor LIMIT 1;
  _name := COALESCE(_name, 'A team member');
  _label := CASE _kind WHEN 'document_request' THEN 'Document request email' ELSE 'Email' END;

  INSERT INTO public.lead_communications (lead_id, direction, channel, subject, body, participant_name, participant_contact, occurred_at, resend_id, created_by)
  VALUES (_lead_id, 'outbound', 'email', left(_subject, 200), _label || ' sent from Connect by ' || _name || '. The message text is not kept here.', _client, _to, _now, _resend_id, _actor);

  INSERT INTO public.notes (lead_id, author_id, content, notify_partner)
  VALUES (_lead_id, _actor, '📧 ' || _label || ' sent to ' || _to || ' (by ' || _name || ')'
    || CASE WHEN _off_file THEN ' — not the email on file' ELSE '' END || ' · Subject: "' || left(_subject, 200) || '"', false);

  IF _fact_find_id IS NOT NULL THEN
    _entry := jsonb_build_object('at', _now, 'by', _actor, 'by_name', _name, 'kind', _kind, 'to', _to, 'subject', left(_subject, 200), 'resend_id', _resend_id);
    IF _link_id IS NOT NULL THEN _entry := _entry || jsonb_build_object('link_id', _link_id); END IF;
    UPDATE public.fact_finds
       SET email_history = (
             SELECT COALESCE(jsonb_agg(e ORDER BY ord), '[]'::jsonb) FROM (
               SELECT e, ord FROM jsonb_array_elements(COALESCE(email_history, '[]'::jsonb) || _entry) WITH ORDINALITY AS t(e, ord) ORDER BY ord DESC LIMIT 100
             ) kept)
     WHERE id = _fact_find_id;
  END IF;
  RETURN jsonb_build_object('recorded', true, 'at', _now, 'by_name', _name);
END;
$function$;

REVOKE ALL ON FUNCTION public.connect_email_record(uuid, uuid, uuid, text, text, text, text, uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.connect_email_record(uuid, uuid, uuid, text, text, text, text, uuid, boolean) TO service_role;