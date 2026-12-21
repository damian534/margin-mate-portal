CREATE OR REPLACE FUNCTION public.settlement_reopen_deal(_lead_id uuid, _stage text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO 'public'
AS $$
DECLARE
  _l public.leads%ROWTYPE;
  _date date;
  _n integer;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in to reopen a deal' USING ERRCODE = '42501'; END IF;
  IF _lead_id IS NULL THEN RAISE EXCEPTION 'Nothing to change' USING ERRCODE = '22004'; END IF;
  IF _stage IS NULL OR _stage = 'settled' OR NOT EXISTS (SELECT 1 FROM public.wip_statuses w WHERE w.name = _stage) THEN
    RAISE EXCEPTION 'Choose the stage to move this deal back to' USING ERRCODE = '22004';
  END IF;
  SELECT * INTO _l FROM public.leads WHERE id = _lead_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This deal could not be found' USING ERRCODE = 'P0002'; END IF;
  IF _l.settled_date IS NULL AND _l.wip_status IS DISTINCT FROM 'settled' THEN
    RAISE EXCEPTION 'This deal is not settled, so there is nothing to reopen' USING ERRCODE = 'P0001';
  END IF;
  -- Keep the deal visible in Settlements as not yet settled: its projected date, or the date it had been settled on.
  _date := COALESCE(_l.estimated_settlement_date, _l.settled_date);
  UPDATE public.leads
     SET wip_status = _stage,
         settled_date = NULL,
         estimated_settlement_date = _date,
         status = CASE WHEN status = 'settled' THEN 'in_progress' ELSE status END
   WHERE id = _lead_id;
  GET DIAGNOSTICS _n = ROW_COUNT;
  IF _n = 0 THEN RAISE EXCEPTION 'You cannot change this deal' USING ERRCODE = '42501'; END IF;
  -- The deal's own settlement record follows it out of Settled, so it is counted as settled nowhere.
  UPDATE public.settlements
     SET status = 'booked', settlement_date = COALESCE(_date, settlement_date), updated_at = now()
   WHERE lead_id = _lead_id AND status = 'settled';
  INSERT INTO public.notes (lead_id, content, author_id)
  VALUES (_lead_id, '↩️ Reopened from Settlements: Settled → ' || _stage || COALESCE('; settled date ' || to_char(_l.settled_date, 'DD/MM/YYYY') || ' removed', ''), auth.uid());
  RETURN jsonb_build_object('lead_id', _lead_id, 'stage', _stage, 'projected_date', _date);
END;
$$;
REVOKE ALL ON FUNCTION public.settlement_reopen_deal(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.settlement_reopen_deal(uuid, text) TO authenticated;