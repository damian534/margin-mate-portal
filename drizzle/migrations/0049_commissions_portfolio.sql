-- Commissions / Portfolio: additive, default deny at every layer.

CREATE TABLE public.commission_books (
  book text PRIMARY KEY,
  source text NOT NULL,
  introducer text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.commission_access_grants (
  user_id uuid NOT NULL,
  book text NOT NULL REFERENCES public.commission_books(book),
  granted_by uuid,
  granted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, book)
);
CREATE INDEX commission_access_grants_book_idx ON public.commission_access_grants (book);

CREATE TABLE public.commission_statements (
  statement_id text PRIMARY KEY,
  source text NOT NULL,
  agreement text,
  period text NOT NULL,
  run_label text,
  invoiced_date date,
  filename text NOT NULL,
  row_count integer NOT NULL DEFAULT 0,
  imported_at timestamptz NOT NULL DEFAULT now(),
  imported_by uuid
);

CREATE TABLE public.commission_rows (
  row_hash text PRIMARY KEY,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  statement_id text NOT NULL REFERENCES public.commission_statements(statement_id),
  source text NOT NULL,
  source_account text,
  agreement text,
  run_label text,
  invoiced_date date NOT NULL,
  month text NOT NULL CHECK (month ~ '^[0-9]{4}-[0-9]{2}$'),
  book text NOT NULL REFERENCES public.commission_books(book),
  introducer text, reference text, customer text, referrer text, salesperson text,
  original_loan_amount numeric, loan_amount numeric, loan_balance numeric, income numeric,
  settlement_date date, lender text,
  payment_type text NOT NULL,
  payment_type_raw text,
  amt_ex_gst numeric NOT NULL DEFAULT 0, gst numeric, amt_inc_gst numeric,
  arrears_amount numeric, discharge_date date, fee_split numeric, net numeric,
  loan_key text NOT NULL, filename text NOT NULL, message_id text, comments text,
  is_insurance boolean NOT NULL DEFAULT false,
  imported_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX commission_rows_statement_hash ON public.commission_rows (statement_id, row_hash);
CREATE INDEX commission_rows_book_month ON public.commission_rows (book, month);
CREATE INDEX commission_rows_month_loan ON public.commission_rows (month, loan_key);
CREATE INDEX commission_rows_loan ON public.commission_rows (loan_key);

CREATE TABLE public.commission_loan_months (
  month text NOT NULL,
  loan_key text NOT NULL,
  book text NOT NULL REFERENCES public.commission_books(book),
  source text NOT NULL,
  customer text, lender text, reference text, introducer text, settlement_date date,
  balance numeric, has_balance boolean NOT NULL DEFAULT false,
  insurance boolean NOT NULL DEFAULT false, manual boolean NOT NULL DEFAULT false, discharged boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT false,
  trail_all numeric NOT NULL DEFAULT 0, trail numeric NOT NULL DEFAULT 0,
  upfront numeric NOT NULL DEFAULT 0, clawback numeric NOT NULL DEFAULT 0, clawback_count integer NOT NULL DEFAULT 0,
  referrer numeric NOT NULL DEFAULT 0, other numeric NOT NULL DEFAULT 0, net numeric NOT NULL DEFAULT 0,
  row_count integer NOT NULL DEFAULT 0,
  PRIMARY KEY (month, loan_key)
);
CREATE INDEX commission_loan_months_book_month ON public.commission_loan_months (book, month);
CREATE INDEX commission_loan_months_loan ON public.commission_loan_months (loan_key, month);

CREATE TABLE public.commission_periods (
  month text PRIMARY KEY CHECK (month ~ '^[0-9]{4}-[0-9]{2}$'),
  is_partial boolean NOT NULL DEFAULT false,
  note text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);

CREATE TABLE public.commission_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor uuid,
  action text NOT NULL,
  target_user uuid,
  book text,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX commission_audit_at_idx ON public.commission_audit (at DESC);

-- Read-only for signed-in people (the policies decide which rows); no direct writes for anyone but the service role; nothing for anon.
GRANT SELECT ON public.commission_books, public.commission_access_grants, public.commission_statements, public.commission_rows,
  public.commission_loan_months, public.commission_periods, public.commission_audit TO authenticated;
GRANT ALL ON public.commission_books, public.commission_access_grants, public.commission_statements, public.commission_rows,
  public.commission_loan_months, public.commission_periods, public.commission_audit TO service_role;

ALTER TABLE public.commission_books ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commission_access_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commission_statements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commission_rows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commission_loan_months ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commission_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commission_audit ENABLE ROW LEVEL SECURITY;

-- ---------- Who may see what (always derived from the signed-in user, never from a parameter) ----------
CREATE OR REPLACE FUNCTION public.commission_is_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() IS NOT NULL AND public.is_super_admin(auth.uid());
$$;

CREATE OR REPLACE FUNCTION public.commission_allowed_books() RETURNS text[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN auth.uid() IS NULL THEN '{}'::text[]
    WHEN public.is_super_admin(auth.uid()) THEN COALESCE((SELECT array_agg(book ORDER BY book) FROM public.commission_books), '{}'::text[])
    WHEN public.is_connect_staff(auth.uid()) THEN COALESCE((SELECT array_agg(g.book ORDER BY g.book) FROM public.commission_access_grants g WHERE g.user_id = auth.uid()), '{}'::text[])
    ELSE '{}'::text[]
  END;
$$;
REVOKE ALL ON FUNCTION public.commission_is_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.commission_allowed_books() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.commission_is_admin() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.commission_allowed_books() TO authenticated, service_role;

CREATE POLICY commission_books_read ON public.commission_books FOR SELECT TO authenticated
  USING (book = ANY ((SELECT public.commission_allowed_books())::text[]));
CREATE POLICY commission_rows_read ON public.commission_rows FOR SELECT TO authenticated
  USING (book = ANY ((SELECT public.commission_allowed_books())::text[]));
CREATE POLICY commission_loan_months_read ON public.commission_loan_months FOR SELECT TO authenticated
  USING (book = ANY ((SELECT public.commission_allowed_books())::text[]));
CREATE POLICY commission_grants_read ON public.commission_access_grants FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.commission_is_admin()));
CREATE POLICY commission_statements_read ON public.commission_statements FOR SELECT TO authenticated
  USING ((SELECT public.commission_is_admin()));
CREATE POLICY commission_audit_read ON public.commission_audit FOR SELECT TO authenticated
  USING ((SELECT public.commission_is_admin()));
CREATE POLICY commission_periods_read ON public.commission_periods FOR SELECT TO authenticated
  USING (cardinality((SELECT public.commission_allowed_books())::text[]) > 0);

-- ---------- Helpers (not callable by app users) ----------
CREATE OR REPLACE FUNCTION public._commission_shift_month(_month text, _by integer) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT to_char(to_date(_month || '-01', 'YYYY-MM-DD') + make_interval(months => _by), 'YYYY-MM');
$$;

-- The caller's books, narrowed by an optional request. A request can only narrow; books outside the caller's access are dropped and recorded.
CREATE OR REPLACE FUNCTION public._commission_scope(_books text[]) RETURNS text[]
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_allowed text[] := public.commission_allowed_books(); v_out text[]; v_outside text[];
BEGIN
  IF cardinality(v_allowed) = 0 THEN RAISE EXCEPTION 'You do not have access to commissions' USING ERRCODE = '42501'; END IF;
  IF _books IS NULL OR cardinality(_books) = 0 THEN RETURN v_allowed; END IF;
  SELECT COALESCE(array_agg(b), '{}'::text[]) INTO v_out FROM unnest(v_allowed) b WHERE b = ANY(_books);
  SELECT COALESCE(array_agg(b), '{}'::text[]) INTO v_outside FROM unnest(_books) b WHERE NOT (b = ANY(v_allowed));
  IF cardinality(v_outside) > 0 THEN
    INSERT INTO public.commission_audit(actor, action, detail) VALUES (auth.uid(), 'scope_request_ignored', jsonb_build_object('requested_outside_access', to_jsonb(v_outside)));
  END IF;
  RETURN v_out;
END; $$;
REVOKE ALL ON FUNCTION public._commission_scope(text[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._commission_shift_month(text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._commission_shift_month(text, integer) TO authenticated, service_role;

-- Rebuilds the one-line-per-loan-per-month summary from the imported rows, for every month from _from onwards.
CREATE OR REPLACE FUNCTION public._commission_rebuild(_from text DEFAULT NULL) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_count integer;
BEGIN
  DELETE FROM public.commission_loan_months WHERE month >= COALESCE(_from, '0000-00');
  INSERT INTO public.commission_loan_months (month, loan_key, book, source, customer, lender, reference, introducer, settlement_date,
    balance, has_balance, insurance, manual, discharged, active, trail_all, trail, upfront, clawback, clawback_count, referrer, other, net, row_count)
  WITH base AS (SELECT * FROM public.commission_rows WHERE month >= COALESCE(_from, '0000-00')),
  bal AS (
    SELECT DISTINCT ON (month, loan_key) month, loan_key, loan_balance FROM base
    WHERE payment_type <> 'discharged' AND loan_balance IS NOT NULL
    ORDER BY month, loan_key, invoiced_date DESC, seq DESC),
  info AS (
    SELECT DISTINCT ON (month, loan_key) month, loan_key, book, source, customer, lender, reference, introducer, settlement_date FROM base
    ORDER BY month, loan_key, invoiced_date DESC, seq DESC),
  dis AS (SELECT loan_key, min(month) AS first_month FROM public.commission_rows WHERE discharge_date IS NOT NULL GROUP BY loan_key),
  agg AS (
    SELECT month, loan_key, bool_or(is_insurance) AS insurance, bool_or(source = 'connective') AS manual,
      COALESCE(sum(amt_ex_gst) FILTER (WHERE payment_type = 'trail'), 0) AS trail_all,
      COALESCE(sum(amt_ex_gst) FILTER (WHERE payment_type = 'upfront' AND amt_ex_gst > 0), 0) AS upfront,
      COALESCE(sum(amt_ex_gst) FILTER (WHERE amt_ex_gst < 0 AND (payment_type = 'upfront' OR (source = 'choice' AND payment_type = 'discharged'))), 0) AS clawback,
      count(*) FILTER (WHERE amt_ex_gst < 0 AND (payment_type = 'upfront' OR (source = 'choice' AND payment_type = 'discharged')))::integer AS clawback_count,
      COALESCE(sum(amt_ex_gst) FILTER (WHERE payment_type = 'referrer_deduction'), 0) AS referrer,
      COALESCE(sum(amt_ex_gst) FILTER (WHERE payment_type NOT IN ('trail', 'upfront', 'referrer_deduction')
        AND NOT (amt_ex_gst < 0 AND source = 'choice' AND payment_type = 'discharged')), 0) AS other,
      count(*)::integer AS row_count
    FROM base GROUP BY month, loan_key)
  SELECT a.month, a.loan_key, i.book, i.source, i.customer, i.lender, i.reference, i.introducer, i.settlement_date,
    b.loan_balance, b.loan_key IS NOT NULL, a.insurance, a.manual, COALESCE(d.first_month <= a.month, false),
    b.loan_key IS NOT NULL AND NOT a.insurance AND NOT a.manual AND NOT COALESCE(d.first_month <= a.month, false),
    a.trail_all,
    CASE WHEN a.insurance OR COALESCE(d.first_month <= a.month, false) THEN 0 ELSE a.trail_all END,
    a.upfront, a.clawback, a.clawback_count, a.referrer, a.other,
    CASE WHEN a.insurance OR COALESCE(d.first_month <= a.month, false) THEN 0 ELSE a.trail_all END + a.upfront + a.clawback + a.referrer,
    a.row_count
  FROM agg a JOIN info i ON i.month = a.month AND i.loan_key = a.loan_key
  LEFT JOIN bal b ON b.month = a.month AND b.loan_key = a.loan_key
  LEFT JOIN dis d ON d.loan_key = a.loan_key;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END; $$;
REVOKE ALL ON FUNCTION public._commission_rebuild(text) FROM PUBLIC, anon, authenticated;

-- ---------- Import (super admin or the service only; safe to run twice) ----------
CREATE OR REPLACE FUNCTION public.commission_import(_rows jsonb, _rebuild boolean DEFAULT true) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_received integer; v_imported integer := 0; v_statements integer := 0; v_min text; v_bad integer;
BEGIN
  IF NOT (COALESCE(auth.role(), '') = 'service_role' OR public.commission_is_admin()) THEN
    RAISE EXCEPTION 'Only the super admin can import commission rows' USING ERRCODE = '42501';
  END IF;
  IF _rows IS NULL OR jsonb_typeof(_rows) <> 'array' THEN RAISE EXCEPTION 'Rows must be a list' USING ERRCODE = '22023'; END IF;
  CREATE TEMP TABLE _ci ON COMMIT DROP AS
  SELECT t.ord,
    NULLIF(btrim(t.r->>'source'), '') AS source, t.r->>'source_account' AS source_account, t.r->>'agreement' AS agreement,
    t.r->>'run_label' AS run_label, NULLIF(t.r->>'invoiced_date', '')::date AS invoiced_date, NULLIF(btrim(t.r->>'month'), '') AS month,
    NULLIF(btrim(t.r->>'book'), '') AS book, t.r->>'introducer' AS introducer, t.r->>'reference' AS reference, t.r->>'customer' AS customer,
    t.r->>'referrer' AS referrer, t.r->>'salesperson' AS salesperson,
    (t.r->>'original_loan_amount')::numeric AS original_loan_amount, (t.r->>'loan_amount')::numeric AS loan_amount,
    (t.r->>'loan_balance')::numeric AS loan_balance, (t.r->>'income')::numeric AS income,
    NULLIF(t.r->>'settlement_date', '')::date AS settlement_date, t.r->>'lender' AS lender,
    NULLIF(btrim(t.r->>'payment_type'), '') AS payment_type, t.r->>'payment_type_raw' AS payment_type_raw,
    COALESCE((t.r->>'amt_ex_gst')::numeric, 0) AS amt_ex_gst, (t.r->>'gst')::numeric AS gst, (t.r->>'amt_inc_gst')::numeric AS amt_inc_gst,
    (t.r->>'arrears_amount')::numeric AS arrears_amount, NULLIF(t.r->>'discharge_date', '')::date AS discharge_date,
    (t.r->>'fee_split')::numeric AS fee_split, (t.r->>'net')::numeric AS net,
    NULLIF(btrim(t.r->>'loan_key'), '') AS loan_key, NULLIF(btrim(t.r->>'filename'), '') AS filename, t.r->>'message_id' AS message_id, t.r->>'comments' AS comments,
    NULL::text AS statement_id, NULL::text AS row_hash
  FROM jsonb_array_elements(_rows) WITH ORDINALITY AS t(r, ord);
  SELECT count(*), count(*) FILTER (WHERE source IS NULL OR invoiced_date IS NULL OR month IS NULL OR month !~ '^[0-9]{4}-[0-9]{2}$' OR book IS NULL OR payment_type IS NULL OR loan_key IS NULL OR filename IS NULL)
    INTO v_received, v_bad FROM _ci;
  IF v_bad > 0 THEN RAISE EXCEPTION '% row(s) are missing a source, date, month, book, payment type, loan key or file name', v_bad USING ERRCODE = '22023'; END IF;
  -- Statement identity and the row fingerprint are always worked out here, never taken from the sender.
  UPDATE _ci SET
    statement_id = concat_ws('|', source, COALESCE(agreement, '-'), month, COALESCE(run_label, '-'), invoiced_date::text, filename),
    row_hash = encode(sha256(convert_to(concat_ws('|', source, COALESCE(agreement, ''), COALESCE(run_label, ''), invoiced_date::text, COALESCE(introducer, ''),
      COALESCE(reference, ''), COALESCE(customer, ''), payment_type, trim_scale(amt_ex_gst)::text, COALESCE(trim_scale(loan_balance)::text, ''), filename), 'UTF8')), 'hex');
  INSERT INTO public.commission_books(book, source, introducer)
    SELECT DISTINCT ON (book) book, source, COALESCE(introducer, '') FROM _ci ORDER BY book, ord ON CONFLICT (book) DO NOTHING;
  INSERT INTO public.commission_statements(statement_id, source, agreement, period, run_label, invoiced_date, filename, imported_by)
    SELECT DISTINCT ON (statement_id) statement_id, source, agreement, month, run_label, invoiced_date, filename, auth.uid() FROM _ci ORDER BY statement_id, ord
    ON CONFLICT (statement_id) DO NOTHING;
  GET DIAGNOSTICS v_statements = ROW_COUNT;
  INSERT INTO public.commission_rows(row_hash, statement_id, source, source_account, agreement, run_label, invoiced_date, month, book, introducer, reference, customer,
    referrer, salesperson, original_loan_amount, loan_amount, loan_balance, income, settlement_date, lender, payment_type, payment_type_raw, amt_ex_gst, gst, amt_inc_gst,
    arrears_amount, discharge_date, fee_split, net, loan_key, filename, message_id, comments, is_insurance)
  SELECT row_hash, statement_id, source, source_account, agreement, run_label, invoiced_date, month, book, introducer, reference, customer,
    referrer, salesperson, original_loan_amount, loan_amount, loan_balance, income, settlement_date, lender, payment_type, payment_type_raw, amt_ex_gst, gst, amt_inc_gst,
    arrears_amount, discharge_date, fee_split, net, loan_key, filename, message_id, comments,
    source = 'loanmarket' AND (COALESCE(lender, '') ILIKE '%insurance%' OR COALESCE(comments, '') ILIKE '%insurance%')
  FROM _ci ORDER BY ord
  ON CONFLICT (row_hash) DO NOTHING;
  GET DIAGNOSTICS v_imported = ROW_COUNT;
  IF v_imported > 0 THEN
    UPDATE public.commission_statements s SET row_count = c.n
      FROM (SELECT statement_id, count(*)::integer AS n FROM public.commission_rows WHERE statement_id IN (SELECT DISTINCT statement_id FROM _ci) GROUP BY statement_id) c
      WHERE s.statement_id = c.statement_id;
    IF _rebuild THEN
      SELECT min(month) INTO v_min FROM _ci;
      PERFORM public._commission_rebuild(v_min);
    END IF;
  END IF;
  INSERT INTO public.commission_audit(actor, action, detail)
    VALUES (auth.uid(), 'import', jsonb_build_object('received', v_received, 'imported', v_imported, 'duplicates', v_received - v_imported, 'new_statements', v_statements));
  RETURN jsonb_build_object('received', v_received, 'imported', v_imported, 'duplicates', v_received - v_imported, 'new_statements', v_statements);
END; $$;
REVOKE ALL ON FUNCTION public.commission_import(jsonb, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.commission_import(jsonb, boolean) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.commission_rebuild() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (COALESCE(auth.role(), '') = 'service_role' OR public.commission_is_admin()) THEN
    RAISE EXCEPTION 'Only the super admin can rebuild commission figures' USING ERRCODE = '42501';
  END IF;
  RETURN public._commission_rebuild(NULL);
END; $$;
REVOKE ALL ON FUNCTION public.commission_rebuild() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.commission_rebuild() TO authenticated, service_role;

-- ---------- Reading (every figure is worked out only over the caller's books) ----------
CREATE OR REPLACE FUNCTION public.commission_my_access() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'can_view', cardinality(public.commission_allowed_books()) > 0,
    'is_admin', public.commission_is_admin(),
    'books', to_jsonb(public.commission_allowed_books()));
$$;
REVOKE ALL ON FUNCTION public.commission_my_access() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.commission_my_access() TO authenticated, service_role;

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
      'fum', round(m.fum, 2), 'loans', m.loans, 'trail', round(m.trail, 2), 'upfront', round(m.upfront, 2),
      'clawbacks', round(m.clawbacks, 2), 'clawback_count', m.clawback_count, 'referrer', round(m.referrer, 2), 'net', round(m.net, 2),
      'trail_excluded', round(m.trail_excluded, 2),
      'has_prior', EXISTS (SELECT 1 FROM m x WHERE x.month = public._commission_shift_month(m.month, -1)),
      'new_loans', COALESCE(nw.n, 0), 'dropped_loans', COALESCE(dr.n, 0)) ORDER BY m.month), '[]'::jsonb)
  INTO v_months
  FROM m LEFT JOIN nw ON nw.month = m.month LEFT JOIN dr ON dr.month = m.month LEFT JOIN public.commission_periods p ON p.month = m.month;
  RETURN jsonb_build_object('is_admin', public.commission_is_admin(), 'books', to_jsonb(v_books), 'months', v_months);
END; $$;
REVOKE ALL ON FUNCTION public.commission_dashboard(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.commission_dashboard(text[]) TO authenticated, service_role;

-- Per-book breakdown for one month: super admin only.
CREATE OR REPLACE FUNCTION public.commission_book_breakdown(_month text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.commission_is_admin() THEN RAISE EXCEPTION 'Only the super admin can see the per-book breakdown' USING ERRCODE = '42501'; END IF;
  RETURN (SELECT COALESCE(jsonb_agg(jsonb_build_object('book', b.book, 'source', b.source,
      'fum', round(COALESCE(x.fum, 0), 2), 'loans', COALESCE(x.loans, 0), 'trail', round(COALESCE(x.trail, 0), 2), 'upfront', round(COALESCE(x.upfront, 0), 2),
      'clawbacks', round(COALESCE(x.clawbacks, 0), 2), 'clawback_count', COALESCE(x.clawback_count, 0), 'referrer', round(COALESCE(x.referrer, 0), 2),
      'net', round(COALESCE(x.net, 0), 2)) ORDER BY b.book), '[]'::jsonb)
    FROM public.commission_books b LEFT JOIN (
      SELECT book, sum(balance) FILTER (WHERE has_balance) AS fum, count(*) FILTER (WHERE active) AS loans, sum(trail) AS trail, sum(upfront) AS upfront,
        sum(clawback) AS clawbacks, sum(clawback_count) AS clawback_count, sum(referrer) AS referrer, sum(net) AS net
      FROM public.commission_loan_months WHERE month = _month GROUP BY book) x ON x.book = b.book);
END; $$;
REVOKE ALL ON FUNCTION public.commission_book_breakdown(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.commission_book_breakdown(text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.commission_loans(_month text, _books text[] DEFAULT NULL, _search text DEFAULT NULL, _limit integer DEFAULT 50, _offset integer DEFAULT 0) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_books text[] := public._commission_scope(_books); v_q text := NULLIF(btrim(COALESCE(_search, '')), ''); v_total integer; v_rows jsonb;
BEGIN
  IF v_q IS NOT NULL THEN v_q := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%'; END IF;
  SELECT count(*) INTO v_total FROM public.commission_loan_months l
    WHERE l.month = _month AND l.book = ANY(v_books) AND (v_q IS NULL OR l.customer ILIKE v_q OR l.reference ILIKE v_q OR l.lender ILIKE v_q);
  SELECT COALESCE(jsonb_agg(to_jsonb(t)), '[]'::jsonb) INTO v_rows FROM (
    SELECT l.loan_key, l.book, l.customer, l.lender, l.reference, l.settlement_date, round(l.balance, 2) AS balance, l.active, l.insurance, l.manual, l.discharged,
      round(l.trail, 2) AS trail, round(l.upfront, 2) AS upfront, round(l.clawback, 2) AS clawback, round(l.referrer, 2) AS referrer, round(l.net, 2) AS net
    FROM public.commission_loan_months l
    WHERE l.month = _month AND l.book = ANY(v_books) AND (v_q IS NULL OR l.customer ILIKE v_q OR l.reference ILIKE v_q OR l.lender ILIKE v_q)
    ORDER BY l.balance DESC NULLS LAST, l.loan_key
    LIMIT LEAST(GREATEST(COALESCE(_limit, 50), 1), 200) OFFSET GREATEST(COALESCE(_offset, 0), 0)) t;
  RETURN jsonb_build_object('total', v_total, 'rows', v_rows, 'books', to_jsonb(v_books));
END; $$;
REVOKE ALL ON FUNCTION public.commission_loans(text, text[], text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.commission_loans(text, text[], text, integer, integer) TO authenticated, service_role;

-- The statement lines behind one loan in one month, so any figure can be traced to its source.
CREATE OR REPLACE FUNCTION public.commission_loan_rows(_month text, _loan_key text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_books text[] := public._commission_scope(NULL);
BEGIN
  RETURN (SELECT COALESCE(jsonb_agg(to_jsonb(t)), '[]'::jsonb) FROM (
    SELECT r.invoiced_date, r.payment_type, r.payment_type_raw, r.amt_ex_gst, r.gst, r.loan_balance, r.discharge_date, r.comments, r.run_label,
      r.filename, r.statement_id, r.row_hash, r.imported_at
    FROM public.commission_rows r WHERE r.month = _month AND r.loan_key = _loan_key AND r.book = ANY(v_books)
    ORDER BY r.invoiced_date, r.seq) t);
END; $$;
REVOKE ALL ON FUNCTION public.commission_loan_rows(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.commission_loan_rows(text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.commission_export(_month text, _books text[] DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_books text[] := public._commission_scope(_books); v_rows jsonb; v_count integer;
BEGIN
  SELECT COALESCE(jsonb_agg(to_jsonb(t)), '[]'::jsonb), count(*) INTO v_rows, v_count FROM (
    SELECT l.month, l.book, l.customer, l.lender, l.reference, l.settlement_date, round(l.balance, 2) AS balance,
      CASE WHEN l.active THEN 'Active' WHEN l.insurance THEN 'Insurance run-off' WHEN l.manual THEN 'Bank credit (no loan detail)' WHEN l.discharged THEN 'Discharged' ELSE 'No balance reported' END AS status,
      round(l.trail, 2) AS trail, round(l.upfront, 2) AS upfront, round(l.clawback, 2) AS clawbacks, round(l.referrer, 2) AS referrer, round(l.net, 2) AS net
    FROM public.commission_loan_months l WHERE l.month = _month AND l.book = ANY(v_books)
    ORDER BY l.book, l.balance DESC NULLS LAST, l.loan_key) t;
  INSERT INTO public.commission_audit(actor, action, detail) VALUES (auth.uid(), 'export', jsonb_build_object('month', _month, 'books', to_jsonb(v_books), 'rows', v_count));
  RETURN jsonb_build_object('rows', v_rows, 'books', to_jsonb(v_books));
END; $$;
REVOKE ALL ON FUNCTION public.commission_export(text, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.commission_export(text, text[]) TO authenticated, service_role;

-- ---------- Access grants (super admin only, always audited) ----------
CREATE OR REPLACE FUNCTION public.commission_set_grant(_user_id uuid, _book text, _on boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_changed integer := 0;
BEGIN
  IF NOT public.commission_is_admin() THEN RAISE EXCEPTION 'Only the super admin can change commission access' USING ERRCODE = '42501'; END IF;
  IF _user_id IS NULL OR _user_id = auth.uid() THEN RAISE EXCEPTION 'Choose another staff member' USING ERRCODE = '22023'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.commission_books WHERE book = _book) THEN RAISE EXCEPTION 'Unknown book' USING ERRCODE = '22023'; END IF;
  IF _on THEN
    IF NOT public.is_connect_staff(_user_id) THEN RAISE EXCEPTION 'Access can only be given to staff accounts' USING ERRCODE = '22023'; END IF;
    INSERT INTO public.commission_access_grants(user_id, book, granted_by) VALUES (_user_id, _book, auth.uid()) ON CONFLICT DO NOTHING;
  ELSE
    DELETE FROM public.commission_access_grants WHERE user_id = _user_id AND book = _book;
  END IF;
  GET DIAGNOSTICS v_changed = ROW_COUNT;
  INSERT INTO public.commission_audit(actor, action, target_user, book, detail)
    VALUES (auth.uid(), CASE WHEN _on THEN 'grant' ELSE 'revoke' END, _user_id, _book, jsonb_build_object('changed', v_changed > 0));
  RETURN jsonb_build_object('ok', true, 'changed', v_changed > 0);
END; $$;
REVOKE ALL ON FUNCTION public.commission_set_grant(uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.commission_set_grant(uuid, text, boolean) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.commission_set_period(_month text, _partial boolean, _note text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.commission_is_admin() THEN RAISE EXCEPTION 'Only the super admin can change this' USING ERRCODE = '42501'; END IF;
  IF _month IS NULL OR _month !~ '^[0-9]{4}-[0-9]{2}$' THEN RAISE EXCEPTION 'Month must look like 2026-12' USING ERRCODE = '22023'; END IF;
  INSERT INTO public.commission_periods(month, is_partial, note, updated_by) VALUES (_month, COALESCE(_partial, false), NULLIF(btrim(COALESCE(_note, '')), ''), auth.uid())
    ON CONFLICT (month) DO UPDATE SET is_partial = EXCLUDED.is_partial, note = EXCLUDED.note, updated_at = now(), updated_by = EXCLUDED.updated_by;
  INSERT INTO public.commission_audit(actor, action, detail) VALUES (auth.uid(), 'period', jsonb_build_object('month', _month, 'partial', COALESCE(_partial, false)));
  RETURN jsonb_build_object('ok', true);
END; $$;
REVOKE ALL ON FUNCTION public.commission_set_period(text, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.commission_set_period(text, boolean, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.commission_admin_overview() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.commission_is_admin() THEN RAISE EXCEPTION 'Only the super admin can see commission access' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'books', (SELECT COALESCE(jsonb_agg(jsonb_build_object('book', b.book, 'source', b.source,
        'rows', (SELECT count(*) FROM public.commission_rows r WHERE r.book = b.book)) ORDER BY b.book), '[]'::jsonb) FROM public.commission_books b),
    'staff', (SELECT COALESCE(jsonb_agg(jsonb_build_object('user_id', p.user_id, 'name', p.full_name, 'email', p.email,
        'roles', (SELECT COALESCE(jsonb_agg(r.role ORDER BY r.role), '[]'::jsonb) FROM public.user_roles r WHERE r.user_id = p.user_id),
        'is_admin', public.is_super_admin(p.user_id),
        'books', (SELECT COALESCE(jsonb_agg(g.book ORDER BY g.book), '[]'::jsonb) FROM public.commission_access_grants g WHERE g.user_id = p.user_id)) ORDER BY p.full_name), '[]'::jsonb)
      FROM public.profiles p WHERE p.user_id IS NOT NULL AND public.is_connect_staff(p.user_id)),
    'audit', (SELECT COALESCE(jsonb_agg(to_jsonb(t)), '[]'::jsonb) FROM (
        SELECT a.id, a.at, a.action, a.book, a.detail,
          (SELECT full_name FROM public.profiles WHERE user_id = a.actor LIMIT 1) AS actor_name,
          (SELECT full_name FROM public.profiles WHERE user_id = a.target_user LIMIT 1) AS target_name
        FROM public.commission_audit a ORDER BY a.at DESC, a.id DESC LIMIT 100) t),
    'statements', (SELECT count(*) FROM public.commission_statements),
    'rows', (SELECT count(*) FROM public.commission_rows),
    'last_import', (SELECT max(imported_at) FROM public.commission_rows),
    'periods', (SELECT COALESCE(jsonb_agg(jsonb_build_object('month', month, 'partial', is_partial, 'note', note) ORDER BY month), '[]'::jsonb) FROM public.commission_periods));
END; $$;
REVOKE ALL ON FUNCTION public.commission_admin_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.commission_admin_overview() TO authenticated, service_role;

-- ---------- Starting rows ----------
INSERT INTO public.commission_books(book, source, introducer) VALUES
  ('Choice — Aldo Anile', 'choice', 'Aldo Anile'),
  ('Choice — Damian Medici', 'choice', 'Damian Medici'),
  ('Choice — Hamish Riley', 'choice', 'Hamish Riley'),
  ('Choice — John Magnone', 'choice', 'John Magnone'),
  ('Choice — Sam Polizzi', 'choice', 'Sam Polizzi'),
  ('Connective — Damian Medici', 'connective', 'Damian Medici'),
  ('Finsure — Damian Medici', 'finsure', 'Damian Medici'),
  ('Finsure — Emrah Canata', 'finsure', 'Emrah Canata'),
  ('Loan Market — Damian Medici (own book)', 'loanmarket', 'Damian Medici'),
  ('Loan Market — Taylor Campbell (purchased)', 'loanmarket', 'Taylor Campbell'),
  ('Loan Market — Tony Spies (purchased)', 'loanmarket', 'Tony Spies');
INSERT INTO public.commission_periods(month, is_partial, note) VALUES
  ('2026-12', true, 'Loan Market Run 1 and Choice Run 653 only. Choice Run 654, Loan Market Runs 2 and 3, Finsure and Connective are still to come.');
-- Sam Polizzi: his own book only, as set out in the build brief of 21 Dec 2026.
INSERT INTO public.commission_access_grants(user_id, book, granted_by)
  SELECT 'c8b6edbf-bad8-4135-8b71-1c851cbd918a', 'Choice — Sam Polizzi', NULL
  WHERE EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = 'c8b6edbf-bad8-4135-8b71-1c851cbd918a');
INSERT INTO public.commission_audit(actor, action, target_user, book, detail)
  SELECT NULL, 'grant', 'c8b6edbf-bad8-4135-8b71-1c851cbd918a', 'Choice — Sam Polizzi', jsonb_build_object('changed', true, 'source', 'Set up with the section, per the build brief of 21 Dec 2026')
  WHERE EXISTS (SELECT 1 FROM public.commission_access_grants WHERE user_id = 'c8b6edbf-bad8-4135-8b71-1c851cbd918a');