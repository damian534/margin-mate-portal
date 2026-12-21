-- Month figures are returned unrounded so that year totals add up to the cent; the screens round for display.
CREATE OR REPLACE FUNCTION public.commission_dashboard(_books text[] DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_books text[] := public._commission_scope(_books); v_months jsonb;
BEGIN
  WITH s AS (SELECT * FROM public.commission_loan_months WHERE book = ANY(v_books)),
  m AS (
    SELECT month, COALESCE(sum(balance) FILTER (WHERE has_balance), 0) AS fum, count(*) FILTER (WHERE active) AS loans,
      sum(trail) AS trail, sum(upfront) AS upfront, sum(clawback) AS clawbacks, sum(clawback_count) AS clawback_count,
      sum(referrer) AS referrer, sum(net) AS net, sum(trail_all - trail) AS trail_excluded
    FROM s GROUP BY month),
  a AS (SELECT month, loan_key FROM s WHERE active),
  nw AS (SELECT c.month, count(*) AS n FROM a c
    WHERE NOT EXISTS (SELECT 1 FROM a p WHERE p.loan_key = c.loan_key AND p.month = public._commission_shift_month(c.month, -1)) GROUP BY c.month),
  dr AS (SELECT public._commission_shift_month(p.month, 1) AS month, count(*) AS n FROM a p
    WHERE NOT EXISTS (SELECT 1 FROM a c WHERE c.loan_key = p.loan_key AND c.month = public._commission_shift_month(p.month, 1)) GROUP BY 1)
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'month', m.month, 'partial', COALESCE(p.is_partial, false), 'partial_note', p.note,
      'fum', m.fum, 'loans', m.loans, 'trail', m.trail, 'upfront', m.upfront,
      'clawbacks', m.clawbacks, 'clawback_count', m.clawback_count, 'referrer', m.referrer, 'net', m.net,
      'trail_excluded', m.trail_excluded,
      'has_prior', EXISTS (SELECT 1 FROM m x WHERE x.month = public._commission_shift_month(m.month, -1)),
      'new_loans', COALESCE(nw.n, 0), 'dropped_loans', COALESCE(dr.n, 0)) ORDER BY m.month), '[]'::jsonb)
  INTO v_months
  FROM m LEFT JOIN nw ON nw.month = m.month LEFT JOIN dr ON dr.month = m.month LEFT JOIN public.commission_periods p ON p.month = m.month;
  RETURN jsonb_build_object('is_admin', public.commission_is_admin(), 'books', to_jsonb(v_books), 'months', v_months);
END; $$;
