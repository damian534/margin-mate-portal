CREATE OR REPLACE FUNCTION public.commission_drilldown(_kind text, _month text, _books text[] DEFAULT NULL, _fy integer DEFAULT NULL, _limit integer DEFAULT 100, _offset integer DEFAULT 0)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  -- Raises for anyone with no book; a book outside the caller's access is dropped and logged, never added.
  v_books text[] := public._commission_scope(_books);
  v_prev text; v_from text; v_to text;
  v_lim integer := LEAST(GREATEST(COALESCE(_limit, 100), 1), 500);
  v_off integer := GREATEST(COALESCE(_offset, 0), 0);
  v_tot jsonb; v_rows jsonb; v_move jsonb := NULL;
BEGIN
  IF _kind IS NULL OR NOT (_kind = ANY (ARRAY['dropped','new','fum','loans','trail','upfront','net','clawbacks'])) THEN
    RAISE EXCEPTION 'Unknown detail view' USING ERRCODE = '22023';
  END IF;
  IF _month IS NULL OR _month !~ '^\d{4}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION 'Unknown month' USING ERRCODE = '22023'; END IF;
  v_prev := public._commission_shift_month(_month, -1);

  IF _kind = 'dropped' THEN
    WITH d AS (
      SELECT p.loan_key, p.book, p.customer, p.lender, p.reference, p.balance, p.trail,
        (SELECT CASE WHEN c.discharged THEN 'Discharged' WHEN c.insurance THEN 'Insurance run-off' WHEN c.manual THEN 'Bank credit' ELSE 'No balance reported' END
           FROM public.commission_loan_months c WHERE c.month = _month AND c.loan_key = p.loan_key AND c.book = ANY(v_books)) AS now_status,
        (SELECT min(x.month) FROM public.commission_loan_months x WHERE x.loan_key = p.loan_key AND x.book = ANY(v_books) AND x.active AND x.month > _month) AS back_month
      FROM public.commission_loan_months p
      WHERE p.month = v_prev AND p.book = ANY(v_books) AND p.active
        AND NOT EXISTS (SELECT 1 FROM public.commission_loan_months c WHERE c.month = _month AND c.loan_key = p.loan_key AND c.book = ANY(v_books) AND c.active))
    SELECT (SELECT jsonb_build_object('count', count(*), 'fum', COALESCE(round(sum(balance), 2), 0), 'trail', COALESCE(round(sum(trail), 2), 0)) FROM d),
      (SELECT COALESCE(jsonb_agg(to_jsonb(t)), '[]'::jsonb) FROM (
        SELECT loan_key, book, customer, lender, reference, round(balance, 2) AS balance, round(trail, 2) AS trail, v_prev AS last_month, _month AS month, now_status, back_month
        FROM d ORDER BY balance DESC NULLS LAST, loan_key LIMIT v_lim OFFSET v_off) t)
    INTO v_tot, v_rows;

  ELSIF _kind = 'new' THEN
    WITH d AS (
      SELECT l.loan_key, l.book, l.customer, l.lender, l.reference, l.settlement_date, l.balance, l.trail, l.upfront,
        (SELECT min(x.month) FROM public.commission_loan_months x WHERE x.loan_key = l.loan_key AND x.book = ANY(v_books) AND x.active) AS first_month
      FROM public.commission_loan_months l
      WHERE l.month = _month AND l.book = ANY(v_books) AND l.active
        AND NOT EXISTS (SELECT 1 FROM public.commission_loan_months p WHERE p.month = v_prev AND p.loan_key = l.loan_key AND p.book = ANY(v_books) AND p.active))
    SELECT (SELECT jsonb_build_object('count', count(*), 'fum', COALESCE(round(sum(balance), 2), 0), 'trail', COALESCE(round(sum(trail), 2), 0), 'upfront', COALESCE(round(sum(upfront), 2), 0)) FROM d),
      (SELECT COALESCE(jsonb_agg(to_jsonb(t)), '[]'::jsonb) FROM (
        SELECT loan_key, book, customer, lender, reference, settlement_date, round(balance, 2) AS balance, round(trail, 2) AS trail, round(upfront, 2) AS upfront, _month AS month, first_month
        FROM d ORDER BY balance DESC NULLS LAST, loan_key LIMIT v_lim OFFSET v_off) t)
    INTO v_tot, v_rows;

  ELSE
    -- Clawbacks can be listed for a whole financial year (July to June); everything else is one month.
    IF _kind = 'clawbacks' AND _fy IS NOT NULL THEN v_from := (_fy - 1)::text || '-07'; v_to := _fy::text || '-06'; ELSE v_from := _month; v_to := _month; END IF;
    WITH d AS (
      SELECT l.month, l.loan_key, l.book, l.customer, l.lender, l.reference, l.balance, l.has_balance, l.active,
        CASE WHEN l.active THEN NULL WHEN l.insurance THEN 'Insurance run-off' WHEN l.manual THEN 'Bank credit' WHEN l.discharged THEN 'Discharged' ELSE 'No balance' END AS status,
        l.trail, l.upfront, l.clawback, l.clawback_count, l.net,
        CASE _kind WHEN 'fum' THEN l.balance WHEN 'loans' THEN l.balance WHEN 'trail' THEN l.trail WHEN 'upfront' THEN l.upfront WHEN 'net' THEN l.net ELSE -l.clawback END AS k
      FROM public.commission_loan_months l
      WHERE l.month BETWEEN v_from AND v_to AND l.book = ANY(v_books)
        AND CASE _kind WHEN 'fum' THEN l.has_balance WHEN 'loans' THEN l.active WHEN 'trail' THEN l.trail <> 0 WHEN 'upfront' THEN l.upfront <> 0
              WHEN 'net' THEN l.net <> 0 ELSE (l.clawback <> 0 OR l.clawback_count > 0) END)
    SELECT (SELECT jsonb_build_object('count', count(*), 'fum', COALESCE(round(sum(balance) FILTER (WHERE has_balance), 2), 0), 'trail', COALESCE(round(sum(trail), 2), 0),
              'upfront', COALESCE(round(sum(upfront), 2), 0), 'clawbacks', COALESCE(round(sum(clawback), 2), 0), 'clawback_count', COALESCE(sum(clawback_count), 0), 'net', COALESCE(round(sum(net), 2), 0)) FROM d),
      (SELECT COALESCE(jsonb_agg(to_jsonb(t)), '[]'::jsonb) FROM (
        SELECT month, loan_key, book, customer, lender, reference, round(balance, 2) AS balance, status, round(trail, 2) AS trail, round(upfront, 2) AS upfront,
          round(clawback, 2) AS clawback, clawback_count, round(net, 2) AS net
        FROM d ORDER BY k DESC NULLS LAST, month, loan_key LIMIT v_lim OFFSET v_off) t)
    INTO v_tot, v_rows;

    IF _kind IN ('fum', 'trail') THEN
      WITH c AS (SELECT loan_key, active, CASE WHEN _kind = 'fum' THEN CASE WHEN has_balance THEN COALESCE(balance, 0) ELSE 0 END ELSE trail END AS v
                 FROM public.commission_loan_months WHERE month = _month AND book = ANY(v_books)),
           p AS (SELECT loan_key, active, CASE WHEN _kind = 'fum' THEN CASE WHEN has_balance THEN COALESCE(balance, 0) ELSE 0 END ELSE trail END AS v
                 FROM public.commission_loan_months WHERE month = v_prev AND book = ANY(v_books))
      SELECT jsonb_build_object('prev_month', v_prev,
        'prev', round(COALESCE((SELECT sum(v) FROM p), 0), 2), 'now', round(COALESCE((SELECT sum(v) FROM c), 0), 2),
        'new', round(COALESCE((SELECT sum(c.v) FROM c WHERE c.active AND NOT EXISTS (SELECT 1 FROM p WHERE p.loan_key = c.loan_key AND p.active)), 0), 2),
        'dropped', round(COALESCE((SELECT sum(p.v) FROM p WHERE p.active AND NOT EXISTS (SELECT 1 FROM c WHERE c.loan_key = p.loan_key AND c.active)), 0), 2))
      INTO v_move;
    END IF;
  END IF;

  RETURN jsonb_build_object('kind', _kind, 'month', _month, 'prev_month', v_prev, 'fy', CASE WHEN _kind = 'clawbacks' THEN _fy END,
    'books', to_jsonb(v_books), 'totals', v_tot, 'rows', v_rows, 'movement', v_move, 'limit', v_lim, 'offset', v_off);
END; $function$;

REVOKE ALL ON FUNCTION public.commission_drilldown(text, text, text[], integer, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.commission_drilldown(text, text, text[], integer, integer, integer) TO authenticated, service_role;