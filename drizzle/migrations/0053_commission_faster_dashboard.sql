CREATE OR REPLACE FUNCTION public.commission_dashboard(_books text[] DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_books text[] := public._commission_scope(_books); v_months jsonb;
BEGIN
  WITH s AS (SELECT l.*, (left(l.month, 4)::integer * 12 + right(l.month, 2)::integer) AS idx FROM public.commission_loan_months l WHERE l.book = ANY(v_books)),
  m AS (
    SELECT month, idx, COALESCE(sum(balance) FILTER (WHERE has_balance), 0) AS fum, count(*) FILTER (WHERE active) AS loans,
      sum(trail) AS trail, sum(upfront) AS upfront, sum(clawback) AS clawbacks, sum(clawback_count) AS clawback_count,
      sum(referrer) AS referrer, sum(net) AS net, sum(trail_all - trail) AS trail_excluded
    FROM s GROUP BY month, idx),
  -- One pass per loan: the month before and the month after in which it was active, within the caller's books only.
  a AS (SELECT idx, lag(idx) OVER w AS prev, lead(idx) OVER w AS nxt FROM s WHERE active WINDOW w AS (PARTITION BY loan_key ORDER BY idx)),
  nw AS (SELECT idx, count(*) AS n FROM a WHERE prev IS DISTINCT FROM idx - 1 GROUP BY idx),
  dr AS (SELECT idx + 1 AS idx, count(*) AS n FROM a WHERE nxt IS DISTINCT FROM idx + 1 GROUP BY idx)
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'month', m.month, 'partial', COALESCE(p.is_partial, false), 'partial_note', p.note,
      'fum', m.fum, 'loans', m.loans, 'trail', m.trail, 'upfront', m.upfront,
      'clawbacks', m.clawbacks, 'clawback_count', m.clawback_count, 'referrer', m.referrer, 'net', m.net,
      'trail_excluded', m.trail_excluded,
      'has_prior', EXISTS (SELECT 1 FROM m x WHERE x.idx = m.idx - 1),
      'new_loans', COALESCE(nw.n, 0), 'dropped_loans', COALESCE(dr.n, 0)) ORDER BY m.month), '[]'::jsonb)
  INTO v_months
  FROM m LEFT JOIN nw ON nw.idx = m.idx LEFT JOIN dr ON dr.idx = m.idx LEFT JOIN public.commission_periods p ON p.month = m.month;
  RETURN jsonb_build_object('is_admin', public.commission_is_admin(), 'books', to_jsonb(v_books), 'months', v_months);
END; $$;

CREATE OR REPLACE FUNCTION public.commission_admin_overview() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.commission_is_admin() THEN RAISE EXCEPTION 'Only the super admin can see commission access' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'books', (SELECT COALESCE(jsonb_agg(jsonb_build_object('book', b.book, 'source', b.source, 'rows', COALESCE(c.n, 0)) ORDER BY b.book), '[]'::jsonb)
      FROM public.commission_books b LEFT JOIN (SELECT book, sum(row_count) AS n FROM public.commission_loan_months GROUP BY book) c ON c.book = b.book),
    'staff', (SELECT COALESCE(jsonb_agg(jsonb_build_object('user_id', u.user_id, 'name', p.full_name, 'email', p.email, 'roles', u.roles,
        'is_admin', u.is_admin,
        'books', (SELECT COALESCE(jsonb_agg(g.book ORDER BY g.book), '[]'::jsonb) FROM public.commission_access_grants g WHERE g.user_id = u.user_id)) ORDER BY p.full_name), '[]'::jsonb)
      FROM (SELECT r.user_id, jsonb_agg(r.role ORDER BY r.role) AS roles, bool_or(r.role = 'super_admin') AS is_admin
            FROM public.user_roles r GROUP BY r.user_id
            HAVING bool_or(r.role IN ('broker', 'broker_staff', 'super_admin', 'tenant_owner', 'platform_owner'))) u
      LEFT JOIN LATERAL (SELECT full_name, email FROM public.profiles WHERE user_id = u.user_id ORDER BY created_at LIMIT 1) p ON true),
    'audit', (SELECT COALESCE(jsonb_agg(to_jsonb(t)), '[]'::jsonb) FROM (
        SELECT a.id, a.at, a.action, a.book, a.detail,
          (SELECT full_name FROM public.profiles WHERE user_id = a.actor LIMIT 1) AS actor_name,
          (SELECT full_name FROM public.profiles WHERE user_id = a.target_user LIMIT 1) AS target_name
        FROM public.commission_audit a ORDER BY a.at DESC, a.id DESC LIMIT 100) t),
    'statements', (SELECT count(*) FROM public.commission_statements),
    'rows', (SELECT COALESCE(sum(row_count), 0) FROM public.commission_statements),
    'last_import', (SELECT max(imported_at) FROM public.commission_statements),
    'periods', (SELECT COALESCE(jsonb_agg(jsonb_build_object('month', month, 'partial', is_partial, 'note', note) ORDER BY month), '[]'::jsonb) FROM public.commission_periods));
END; $$;