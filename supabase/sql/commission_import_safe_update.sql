-- The import's own working table update needs an explicit filter under the database's safe-update rule.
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
      COALESCE(reference, ''), COALESCE(customer, ''), payment_type, trim_scale(amt_ex_gst)::text, COALESCE(trim_scale(loan_balance)::text, ''), filename), 'UTF8')), 'hex')
  WHERE ord > 0;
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
