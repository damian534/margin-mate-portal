CREATE OR REPLACE FUNCTION public.settlement_set_projected_date(_settlement_id uuid, _lead_id uuid, _new_date date)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO 'public'
AS $function$
DECLARE
  _s public.settlements%ROWTYPE;
  _l public.leads%ROWTYPE;
  _lead uuid := _lead_id;
  _old date;
  _n integer;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in to change a settlement date' USING ERRCODE = '42501'; END IF;
  IF _new_date IS NULL THEN RAISE EXCEPTION 'Choose a date' USING ERRCODE = '22004'; END IF;
  IF _settlement_id IS NULL AND _lead_id IS NULL THEN RAISE EXCEPTION 'Nothing to change' USING ERRCODE = '22004'; END IF;

  IF _settlement_id IS NOT NULL THEN
    SELECT * INTO _s FROM public.settlements WHERE id = _settlement_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'This settlement could not be found' USING ERRCODE = 'P0002'; END IF;
    IF _s.status = 'settled' THEN RAISE EXCEPTION 'This loan has settled, so its settlement date is not changed here' USING ERRCODE = 'P0001'; END IF;
    IF _lead_id IS NOT NULL AND _s.lead_id IS DISTINCT FROM _lead_id THEN RAISE EXCEPTION 'This settlement belongs to a different deal' USING ERRCODE = 'P0001'; END IF;
    _lead := _s.lead_id;
    _old := _s.settlement_date;
  END IF;

  IF _lead IS NOT NULL THEN
    SELECT * INTO _l FROM public.leads WHERE id = _lead FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'This deal could not be found' USING ERRCODE = 'P0002'; END IF;
    IF _l.settled_date IS NOT NULL OR _l.wip_status = 'settled' THEN RAISE EXCEPTION 'This loan has settled, so its settlement date is not changed here' USING ERRCODE = 'P0001'; END IF;
    _old := COALESCE(_old, _l.estimated_settlement_date);
    IF _old IS NOT DISTINCT FROM _new_date AND _l.estimated_settlement_date IS NOT DISTINCT FROM _new_date THEN
      RETURN jsonb_build_object('changed', false, 'lead_id', _lead, 'old_date', _old, 'new_date', _new_date);
    END IF;
    -- The deal is the source of truth; its own trigger moves the settlement row and writes the "Est. settlement" entry.
    UPDATE public.leads SET estimated_settlement_date = _new_date WHERE id = _lead;
    GET DIAGNOSTICS _n = ROW_COUNT;
    IF _n = 0 THEN RAISE EXCEPTION 'You cannot change this deal' USING ERRCODE = '42501'; END IF;
    -- Belt and braces: a row that had drifted from its deal is brought into line in the same transaction.
    UPDATE public.settlements SET settlement_date = _new_date
      WHERE lead_id = _lead AND status <> 'settled' AND settlement_date IS DISTINCT FROM _new_date;
    INSERT INTO public.notes (lead_id, content, author_id)
    VALUES (_lead, '📅 Projected settlement date changed from Settlements: ' || COALESCE(to_char(_old, 'DD/MM/YYYY'), '—') || ' → ' || to_char(_new_date, 'DD/MM/YYYY'), auth.uid());
  ELSE
    IF _old IS NOT DISTINCT FROM _new_date THEN
      RETURN jsonb_build_object('changed', false, 'lead_id', NULL, 'old_date', _old, 'new_date', _new_date);
    END IF;
    UPDATE public.settlements SET settlement_date = _new_date WHERE id = _settlement_id AND lead_id IS NULL AND status <> 'settled';
    GET DIAGNOSTICS _n = ROW_COUNT;
    IF _n = 0 THEN RAISE EXCEPTION 'You cannot change this settlement' USING ERRCODE = '42501'; END IF;
  END IF;

  RETURN jsonb_build_object('changed', true, 'lead_id', _lead, 'old_date', _old, 'new_date', _new_date);
END;
$function$;

REVOKE ALL ON FUNCTION public.settlement_set_projected_date(uuid, uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.settlement_set_projected_date(uuid, uuid, date) TO authenticated;