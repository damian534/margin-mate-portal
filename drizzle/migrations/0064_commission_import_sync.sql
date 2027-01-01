SET LOCAL lock_timeout = '3s';
-- Monthly commission sync. Additive: one service-only function around the existing commission_import, which still works out every
-- statement identity and row fingerprint itself. All or nothing: a refused call changes no commission data.
CREATE OR REPLACE FUNCTION public.commission_import_sync(_rows jsonb, _run_id text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_errors jsonb; v_before jsonb; v_new_months text[]; v_result jsonb; v_audit bigint; v_repeated integer; v_statements jsonb; v_months jsonb;
  v_message text; v_received integer;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Only the monthly sync can use this import' USING ERRCODE = '42501';
  END IF;
  IF _rows IS NULL OR jsonb_typeof(_rows) <> 'array' THEN RAISE EXCEPTION 'Rows must be a list' USING ERRCODE = '22023'; END IF;
  v_received := jsonb_array_length(_rows);
  IF v_received NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION 'Send between 1 and 1000 rows' USING ERRCODE = '22023'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('commission_import_sync'));

  WITH sent AS (
    SELECT t.ord - 1 AS row_no, t.r->>'source' AS source, t.r->>'book' AS book, t.r->>'agreement' AS agreement, t.r->>'run_label' AS run_label,
      t.r->>'month' AS month, (t.r->>'invoiced_date')::date AS invoiced_date, t.r->>'filename' AS filename
    FROM jsonb_array_elements(_rows) WITH ORDINALITY AS t(r, ord)),
  files AS (
    SELECT source, agreement, run_label, period AS month, invoiced_date, filename FROM public.commission_statements
    UNION SELECT source, agreement, run_label, month, invoiced_date, filename FROM sent),
  found AS (
    SELECT s.row_no, 'book' AS field, 'unknown book; a new book is never created by the sync' AS message
      FROM sent s WHERE NOT EXISTS (SELECT 1 FROM public.commission_books b WHERE b.book = s.book)
    UNION ALL
    SELECT s.row_no, 'source', 'this book belongs to another source' FROM sent s JOIN public.commission_books b ON b.book = s.book WHERE b.source <> s.source
    UNION ALL
    -- The same statement under another file name would otherwise be counted twice (mailbox copies differ only in the leading message id).
    SELECT s.row_no, 'filename', 'this statement is already known under another file name' FROM sent s WHERE EXISTS (
      SELECT 1 FROM files f WHERE f.source = s.source AND f.month = s.month AND f.invoiced_date = s.invoiced_date AND f.filename <> s.filename
        AND f.agreement IS NOT DISTINCT FROM s.agreement AND f.run_label IS NOT DISTINCT FROM s.run_label
        AND (s.agreement IS NOT NULL OR regexp_replace(f.filename, '^[0-9a-f]{16}__', '') = regexp_replace(s.filename, '^[0-9a-f]{16}__', ''))
        AND NOT EXISTS (SELECT 1 FROM public.commission_statements h WHERE h.source = s.source AND h.agreement IS NOT DISTINCT FROM s.agreement
          AND h.run_label IS NOT DISTINCT FROM s.run_label AND h.invoiced_date = s.invoiced_date AND h.filename = s.filename)))
  SELECT jsonb_agg(jsonb_build_object('row', row_no, 'field', field, 'message', message) ORDER BY row_no, field) INTO v_errors FROM found;

  IF v_errors IS NULL THEN
    SELECT COALESCE(jsonb_object_agg(statement_id, row_count), '{}'::jsonb) INTO v_before FROM public.commission_statements;
    SELECT COALESCE(array_agg(DISTINCT t.r->>'month'), '{}'::text[]) INTO v_new_months FROM jsonb_array_elements(_rows) AS t(r)
      WHERE NOT EXISTS (SELECT 1 FROM public.commission_rows c WHERE c.month = t.r->>'month');
    BEGIN
      v_result := public.commission_import(_rows, true);
      v_audit := currval(pg_get_serial_sequence('public.commission_audit', 'id'));
      -- Optional values from the sender are only ever compared with the ones worked out here.
      SELECT jsonb_agg(jsonb_build_object('row', c.ord - 1, 'field', x.field, 'message', 'does not match the value Connect works out; leave it out or correct the row') ORDER BY c.ord)
        INTO v_errors FROM _ci c JOIN jsonb_array_elements(_rows) WITH ORDINALITY AS t(r, ord) ON t.ord = c.ord
        CROSS JOIN LATERAL (VALUES ('row_hash', c.row_hash), ('statement_id', c.statement_id)) x(field, expected)
        WHERE t.r->>x.field IS NOT NULL AND t.r->>x.field <> x.expected;
      -- A statement is sent whole. Different rows for one already held are refused, never added on top.
      IF v_errors IS NULL THEN
        SELECT jsonb_agg(jsonb_build_object('row', min_ord - 1, 'field', 'statement_id',
          'message', 'statement ' || s.statement_id || ' is already held with different rows')) INTO v_errors
          FROM (SELECT statement_id, min(ord) AS min_ord FROM _ci GROUP BY statement_id) q JOIN public.commission_statements s USING (statement_id)
          WHERE v_before ? s.statement_id AND s.row_count > (v_before->>s.statement_id)::integer;
      END IF;
      IF v_errors IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE = 'CSY01', MESSAGE = v_errors::text; END IF;
    EXCEPTION WHEN SQLSTATE 'CSY01' THEN
      GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
      v_errors := v_message::jsonb;
    END;
  END IF;

  IF v_errors IS NOT NULL THEN
    INSERT INTO public.commission_audit(actor, action, detail) VALUES (auth.uid(), 'import_rejected', jsonb_build_object(
      'via', 'monthly_sync', 'run_id', _run_id, 'received', v_received, 'imported', 0, 'duplicates', 0, 'rejected', v_received,
      'errors', (SELECT jsonb_agg(e) FROM (SELECT e FROM jsonb_array_elements(v_errors) e LIMIT 20) q)))
      RETURNING id INTO v_audit;
    RETURN jsonb_build_object('ok', false, 'received', v_received, 'imported', 0, 'duplicates', 0, 'rejected', v_received, 'audit_id', v_audit,
      'errors', (SELECT jsonb_agg(e) FROM (SELECT e FROM jsonb_array_elements(v_errors) e LIMIT 100) q));
  END IF;

  -- A month seen for the first time starts as partial. A month already labelled, or already complete, is left alone.
  INSERT INTO public.commission_periods(month, is_partial, note)
    SELECT m, true, 'Received from the monthly sync. Not yet confirmed complete.' FROM unnest(v_new_months) m ON CONFLICT (month) DO NOTHING;

  SELECT count(*) - count(DISTINCT row_hash) INTO v_repeated FROM _ci;
  SELECT jsonb_agg(jsonb_build_object('statement_id', s.statement_id, 'rows_held', s.row_count, 'new', NOT v_before ? s.statement_id) ORDER BY s.statement_id)
    INTO v_statements FROM public.commission_statements s WHERE s.statement_id IN (SELECT statement_id FROM _ci);
  SELECT jsonb_agg(jsonb_build_object('month', m.month, 'partial', COALESCE(p.is_partial, false)) ORDER BY m.month)
    INTO v_months FROM (SELECT DISTINCT month FROM _ci) m LEFT JOIN public.commission_periods p ON p.month = m.month;
  UPDATE public.commission_audit SET detail = detail || jsonb_build_object('via', 'monthly_sync', 'run_id', _run_id, 'rejected', 0,
    'repeated_in_request', v_repeated, 'statements', v_statements) WHERE id = v_audit;
  RETURN v_result || jsonb_build_object('ok', true, 'rejected', 0, 'repeated_in_request', v_repeated, 'statements', v_statements, 'months', v_months, 'audit_id', v_audit);
END; $$;
REVOKE ALL ON FUNCTION public.commission_import_sync(jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commission_import_sync(jsonb, text) TO service_role;
