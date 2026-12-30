SET LOCAL lock_timeout = '5s';

-- ── 1. Who is who: always the verified sign-in record, never an editable profile or anything the browser sends ─────
CREATE FUNCTION public.is_onboarding_assistant(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = _user_id AND lower(u.email) = 'damian+onboarding@margin.com.au') $$;
CREATE FUNCTION public.is_assistant_approver(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = _user_id AND lower(u.email) = 'damian@margin.com.au' AND u.email_confirmed_at IS NOT NULL) $$;
REVOKE ALL ON FUNCTION public.is_onboarding_assistant(uuid), public.is_assistant_approver(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_onboarding_assistant(uuid), public.is_assistant_approver(uuid) TO service_role;

-- ── 2. Requests to the assistant ───────────────────────────────────────────────────────────────────────────────
CREATE TABLE public.fact_find_assistant_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fact_find_id uuid NOT NULL REFERENCES public.fact_finds(id) ON DELETE CASCADE,
  step text NOT NULL CHECK (step IN ('mycrm_pack', 'credit_check', 'select_documents', 'review_documents')),
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'in_progress', 'waiting_client', 'needs_damian', 'done', 'failed')),
  reason text CHECK (reason IS NULL OR length(reason) <= 300),
  -- A draft only: the documents the assistant suggests asking for, or its suggested review of uploads. Never a document request.
  proposal jsonb,
  proposal_status text CHECK (proposal_status IS NULL OR proposal_status IN ('draft', 'approved', 'dismissed')),
  decided_by uuid,
  decided_at timestamptz,
  requested_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((proposal IS NULL) = (proposal_status IS NULL))
);
CREATE UNIQUE INDEX fact_find_assistant_one_active ON public.fact_find_assistant_requests (fact_find_id, step)
  WHERE status IN ('requested', 'in_progress', 'waiting_client', 'needs_damian');
CREATE INDEX fact_find_assistant_requests_find_idx ON public.fact_find_assistant_requests (fact_find_id, created_at DESC);
REVOKE ALL ON public.fact_find_assistant_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.fact_find_assistant_requests TO authenticated;
GRANT ALL ON public.fact_find_assistant_requests TO service_role;
ALTER TABLE public.fact_find_assistant_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Staff read assistant requests on their deals" ON public.fact_find_assistant_requests FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.fact_finds f WHERE f.id = fact_find_id AND public.can_manage_lead(f.deal_id)));
CREATE POLICY "Staff only (partner portal retired)" ON public.fact_find_assistant_requests AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
CREATE TRIGGER update_fact_find_assistant_requests_updated_at BEFORE UPDATE ON public.fact_find_assistant_requests
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

-- ── 3. Shared rules ────────────────────────────────────────────────────────────────────────────────────────────
-- Step 2 was two steps before 30 Dec 2026: it reads as done from its own tick, or when BOTH earlier ticks are there.
CREATE FUNCTION public._next_step_done(_steps jsonb, _step text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$ SELECT CASE WHEN _step = 'mycrm_pack' THEN COALESCE(_steps, '{}'::jsonb) ? 'mycrm_pack' OR COALESCE(_steps, '{}'::jsonb) ?& ARRAY['mycrm', 'hello_pack'] ELSE COALESCE(_steps, '{}'::jsonb) ? _step END $$;
CREATE FUNCTION public._deal_is_closed(_deal_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT NOT EXISTS (SELECT 1 FROM public.leads l WHERE l.id = _deal_id
    AND lower(COALESCE(l.status, '')) NOT IN ('lost', 'settled') AND lower(COALESCE(l.wip_status, '')) NOT IN ('lost', 'settled')
    AND NOT EXISTS (SELECT 1 FROM public.lead_statuses s WHERE s.name = l.status AND s.dashboard IN ('lost', 'settled'))
    AND NOT EXISTS (SELECT 1 FROM public.wip_statuses w WHERE w.name = l.wip_status AND w.dashboard IN ('lost', 'settled'))) $$;
REVOKE ALL ON FUNCTION public._next_step_done(jsonb, text), public._deal_is_closed(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._next_step_done(jsonb, text), public._deal_is_closed(uuid) TO service_role;

-- ── 4. The checklist: seven steps, same function, still accepting the earlier step names ───────────────────────
CREATE OR REPLACE FUNCTION public.fact_find_next_step(_fact_find_id uuid, _step text, _done boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _find public.fact_finds%ROWTYPE;
  _order text[] := ARRAY['review', 'mycrm_pack', 'credit_check', 'select_documents', 'send_request', 'review_documents', 'documents_complete'];
  _labels jsonb := '{"review":"Review the fact find","mycrm_pack":"Enter in MyCRM and send the Hello Pack","credit_check":"Credit check","select_documents":"Select the documents to request","send_request":"Send the document request","review_documents":"Review uploaded documents","documents_complete":"Documents complete","mycrm":"Upload the fact find to MyCRM","hello_pack":"Send the Hello Pack"}'::jsonb;
  -- A page loaded before the seven steps still ticks the two halves of step 2 one at a time.
  _old_half boolean := _step IN ('mycrm', 'hello_pack');
  _assistant boolean;
  _pos int; _i int; _actor text; _now timestamptz := now(); _entry jsonb; _steps jsonb;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Please sign in.' USING ERRCODE = '42501'; END IF;
  _pos := CASE WHEN _old_half THEN 2 ELSE array_position(_order, _step) END;
  IF _pos IS NULL OR _done IS NULL THEN RAISE EXCEPTION 'Unknown step.' USING ERRCODE = '22023'; END IF;
  SELECT * INTO _find FROM public.fact_finds WHERE id = _fact_find_id FOR UPDATE;
  IF NOT FOUND OR NOT public.can_manage_lead(_find.deal_id) THEN RAISE EXCEPTION 'You cannot access this fact find.' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.fact_find_applicants a WHERE a.fact_find_id = _find.id)
     OR EXISTS (SELECT 1 FROM public.fact_find_applicants a WHERE a.fact_find_id = _find.id AND a.signed_at IS NULL) THEN
    RAISE EXCEPTION 'The next steps start once every applicant has completed the fact find.' USING ERRCODE = '22023';
  END IF;
  _steps := COALESCE(_find.next_steps, '{}'::jsonb);

  -- The assistant's account may only record its own work, on a step Damian asked it to do. Every other step is a person's decision.
  _assistant := public.is_onboarding_assistant(_uid);
  IF _assistant THEN
    IF _step NOT IN ('mycrm_pack', 'credit_check') THEN RAISE EXCEPTION 'Step % is for Damian: the assistant cannot tick or untick it.', _pos USING ERRCODE = '42501'; END IF;
    IF public._deal_is_closed(_find.deal_id) THEN RAISE EXCEPTION 'This deal is closed.' USING ERRCODE = '42501'; END IF;
    IF _done AND NOT (public._next_step_done(_steps, _step)) AND NOT EXISTS (SELECT 1 FROM public.fact_find_assistant_requests r WHERE r.fact_find_id = _find.id AND r.step = _step AND r.status IN ('requested', 'in_progress', 'waiting_client', 'needs_damian')) THEN
      RAISE EXCEPTION 'The assistant has not been asked to do step %.', _pos USING ERRCODE = '42501';
    END IF;
    IF NOT _done AND _steps ? _step AND (_steps -> _step ->> 'by') IS DISTINCT FROM _uid::text THEN RAISE EXCEPTION 'The assistant can only untick its own tick.' USING ERRCODE = '42501'; END IF;
    IF NOT _done AND NOT (_steps ? _step) THEN RETURN jsonb_build_object('changed', false, 'next_steps', _steps); END IF;
  END IF;

  IF _done THEN
    IF _steps ? _step OR public._next_step_done(_steps, _order[_pos]) THEN RETURN jsonb_build_object('changed', false, 'next_steps', _steps); END IF;
    FOR _i IN 1 .. _pos - 1 LOOP
      -- Files worked through the five earlier steps never had a credit check step, and a page loaded before it existed cannot
      -- tick it: on those files only, it does not hold up the two steps that page still offers. No tick is ever made up for it.
      CONTINUE WHEN _order[_i] = 'credit_check' AND _step IN ('select_documents', 'send_request') AND _steps ?& ARRAY['mycrm', 'hello_pack'];
      IF NOT public._next_step_done(_steps, _order[_i]) THEN RAISE EXCEPTION 'Finish step % first: %.', _i, _labels ->> _order[_i] USING ERRCODE = '22023'; END IF;
    END LOOP;
    IF _step = 'hello_pack' AND NOT (_steps ? 'mycrm') THEN RAISE EXCEPTION 'Finish step 2 first: %.', _labels ->> 'mycrm' USING ERRCODE = '22023'; END IF;
  ELSE
    IF NOT (_steps ? _step) AND (_old_half OR NOT public._next_step_done(_steps, _step)) THEN RETURN jsonb_build_object('changed', false, 'next_steps', _steps); END IF;
    IF _step = 'mycrm' AND _steps ? 'hello_pack' THEN RAISE EXCEPTION 'Untick step 3 first: %.', _labels ->> 'hello_pack' USING ERRCODE = '22023'; END IF;
    FOR _i IN _pos + 1 .. array_length(_order, 1) LOOP
      IF _steps ? _order[_i] THEN RAISE EXCEPTION 'Untick step % first: %.', _i, _labels ->> _order[_i] USING ERRCODE = '22023'; END IF;
    END LOOP;
  END IF;
  SELECT COALESCE(NULLIF(trim(full_name), ''), email, 'A team member') INTO _actor FROM public.profiles WHERE user_id = _uid LIMIT 1;
  _actor := COALESCE(_actor, 'A team member');
  _entry := jsonb_build_object('at', _now, 'by', _uid, 'by_name', _actor, 'step', _step, 'done', _done);
  IF _done THEN
    _steps := _steps || jsonb_build_object(_step, jsonb_build_object('at', _now, 'by', _uid, 'by_name', _actor));
  ELSE
    _steps := _steps - _step;
    -- Step 2 done through both earlier ticks is unticked as a whole; one earlier tick on its own is left where it is.
    IF _step = 'mycrm_pack' AND _steps ?& ARRAY['mycrm', 'hello_pack'] THEN _steps := _steps - ARRAY['mycrm', 'hello_pack']; END IF;
  END IF;
  UPDATE public.fact_finds
     SET next_steps = _steps,
         next_steps_history = (
           SELECT COALESCE(jsonb_agg(e ORDER BY ord), '[]'::jsonb) FROM (
             SELECT e, ord FROM jsonb_array_elements(COALESCE(next_steps_history, '[]'::jsonb) || _entry) WITH ORDINALITY AS t(e, ord) ORDER BY ord DESC LIMIT 100
           ) kept)
   WHERE id = _find.id;
  -- A finished step has nothing left to ask the assistant for.
  IF _done THEN
    UPDATE public.fact_find_assistant_requests SET status = 'done', reason = left('Step ticked by ' || _actor, 300)
     WHERE fact_find_id = _find.id AND step = _order[_pos] AND status IN ('requested', 'in_progress', 'waiting_client', 'needs_damian')
       AND public._next_step_done(_steps, _order[_pos]);
  END IF;
  -- Ticking a step is a record only: it never sends anything to the client.
  INSERT INTO public.notes (lead_id, author_id, content, notify_partner)
  VALUES (_find.deal_id, _uid, CASE WHEN _done THEN '☑️ Next steps — step ' ELSE '↩️ Next steps — step ' END || _pos || ' of 7 ' || CASE WHEN _old_half THEN '(one half) ' ELSE '' END || CASE WHEN _done THEN 'ticked: ' ELSE 'unticked: ' END
    || (_labels ->> _step) || ' (by ' || _actor || '). Nothing was sent to the client.', false);
  RETURN jsonb_build_object('changed', true, 'next_steps', _steps, 'entry', _entry);
END;
$$;
REVOKE ALL ON FUNCTION public.fact_find_next_step(uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fact_find_next_step(uuid, text, boolean) TO authenticated, service_role;

-- ── 5. Asking: only the server function may create a request, after checking who is asking ─────────────────────
CREATE FUNCTION public.fact_find_assistant_create(_fact_find_id uuid, _step text, _requested_by uuid, _check_only boolean)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  _find public.fact_finds%ROWTYPE; _row public.fact_find_assistant_requests%ROWTYPE; _client text; _i int; _pos int;
  _order text[] := ARRAY['review', 'mycrm_pack', 'credit_check', 'select_documents', 'send_request', 'review_documents'];
BEGIN
  IF NOT public.is_assistant_approver(_requested_by) THEN RAISE EXCEPTION 'Only Damian can ask the assistant.' USING ERRCODE = '42501'; END IF;
  IF _step IS NULL OR _step NOT IN ('mycrm_pack', 'credit_check', 'select_documents', 'review_documents') THEN RAISE EXCEPTION 'The assistant cannot help with this step.' USING ERRCODE = '22023'; END IF;
  SELECT * INTO _find FROM public.fact_finds WHERE id = _fact_find_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This fact find no longer exists.' USING ERRCODE = '22023'; END IF;
  IF public._deal_is_closed(_find.deal_id) THEN RAISE EXCEPTION 'This deal is closed, so the assistant was not asked.' USING ERRCODE = '22023'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.fact_find_applicants a WHERE a.fact_find_id = _find.id)
     OR EXISTS (SELECT 1 FROM public.fact_find_applicants a WHERE a.fact_find_id = _find.id AND a.signed_at IS NULL) THEN
    RAISE EXCEPTION 'The next steps start once every applicant has completed the fact find.' USING ERRCODE = '22023';
  END IF;
  _pos := array_position(_order, _step);
  IF public._next_step_done(_find.next_steps, _step) THEN RAISE EXCEPTION 'Step % is already ticked.', _pos USING ERRCODE = '22023'; END IF;
  FOR _i IN 1 .. _pos - 1 LOOP
    IF NOT public._next_step_done(_find.next_steps, _order[_i]) THEN RAISE EXCEPTION 'Finish step % first.', _i USING ERRCODE = '22023'; END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM public.fact_find_assistant_requests r WHERE r.fact_find_id = _find.id AND r.step = _step AND r.status IN ('requested', 'in_progress', 'waiting_client', 'needs_damian')) THEN
    RAISE EXCEPTION 'The assistant already has this step.' USING ERRCODE = '22023';
  END IF;
  IF _check_only THEN RETURN jsonb_build_object('ok', true); END IF;
  SELECT left(btrim(concat_ws(' ', first_name, last_name)), 120) INTO _client FROM public.leads WHERE id = _find.deal_id;
  INSERT INTO public.fact_find_assistant_requests (fact_find_id, step, requested_by) VALUES (_find.id, _step, _requested_by) RETURNING * INTO _row;
  RETURN jsonb_build_object('ok', true, 'id', _row.id, 'created_at', _row.created_at, 'client_name', _client);
END;
$$;
REVOKE ALL ON FUNCTION public.fact_find_assistant_create(uuid, text, uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fact_find_assistant_create(uuid, text, uuid, boolean) TO service_role;

-- ── 6. The assistant's draft, checked and tidied before it is kept ─────────────────────────────────────────────
CREATE FUNCTION public._assistant_proposal(_find_id uuid, _step text, _raw jsonb)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  _known text[] := ARRAY['photo_id','medicare','payslip_recent','payslip_previous','income_statement','bank_statements','bank_savings','tax_returns','noa','company_tax_returns','bas','business_bank','loan_statements','rates_notice','rental_income','rental_ledger','contract_of_sale'];
  _entry jsonb; _items jsonb; _custom jsonb; _out jsonb := '[]'::jsonb; _seen text[] := '{}'; _id text; _name text; _why text; _total int := 0;
BEGIN
  IF _step = 'select_documents' THEN
    IF jsonb_typeof(_raw -> 'applicants') IS DISTINCT FROM 'array' OR jsonb_array_length(_raw -> 'applicants') NOT BETWEEN 1 AND 10 THEN RAISE EXCEPTION 'Give the proposed documents for each applicant.' USING ERRCODE = '22023'; END IF;
    FOR _entry IN SELECT e FROM jsonb_array_elements(_raw -> 'applicants') e LOOP
      _id := COALESCE(_entry ->> 'applicant_id', '');
      IF _id = ANY(_seen) OR NOT EXISTS (SELECT 1 FROM public.fact_find_applicants a WHERE a.fact_find_id = _find_id AND a.id::text = _id) THEN RAISE EXCEPTION 'Unknown applicant.' USING ERRCODE = '22023'; END IF;
      _seen := _seen || _id;
      _items := CASE WHEN jsonb_typeof(_entry -> 'items') = 'array' THEN _entry -> 'items' ELSE '[]'::jsonb END;
      _custom := CASE WHEN jsonb_typeof(_entry -> 'custom') = 'array' THEN _entry -> 'custom' ELSE '[]'::jsonb END;
      IF EXISTS (SELECT 1 FROM jsonb_array_elements_text(_items) k WHERE NOT (k = ANY(_known))) THEN RAISE EXCEPTION 'Unknown document.' USING ERRCODE = '22023'; END IF;
      IF jsonb_array_length(_custom) > 10 OR EXISTS (SELECT 1 FROM jsonb_array_elements(_custom) c WHERE jsonb_typeof(c) <> 'string' OR length(btrim(c #>> '{}')) NOT BETWEEN 1 AND 120) THEN RAISE EXCEPTION 'Give each extra document a short name (10 at most).' USING ERRCODE = '22023'; END IF;
      _items := COALESCE((SELECT jsonb_agg(DISTINCT k) FROM jsonb_array_elements_text(_items) k), '[]'::jsonb);
      _custom := COALESCE((SELECT jsonb_agg(jsonb_build_object('key', 'custom_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10), 'name', btrim(c #>> '{}'))) FROM jsonb_array_elements(_custom) c), '[]'::jsonb);
      _total := _total + jsonb_array_length(_items) + jsonb_array_length(_custom);
      _out := _out || jsonb_build_object('applicant_id', _id, 'items', _items, 'custom', _custom);
    END LOOP;
    IF _total = 0 THEN RAISE EXCEPTION 'Propose at least one document.' USING ERRCODE = '22023'; END IF;
    RETURN jsonb_build_object('applicants', _out);
  ELSIF _step = 'review_documents' THEN
    IF jsonb_typeof(_raw -> 'reviews') IS DISTINCT FROM 'array' OR jsonb_array_length(_raw -> 'reviews') NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Give a recommendation for each document.' USING ERRCODE = '22023'; END IF;
    FOR _entry IN SELECT e FROM jsonb_array_elements(_raw -> 'reviews') e LOOP
      _id := COALESCE(_entry ->> 'document_request_id', ''); _why := NULLIF(left(btrim(COALESCE(_entry ->> 'reason', '')), 300), ''); _name := NULL;
      SELECT d.name || COALESCE(' — ' || a.name, '') INTO _name FROM public.document_requests d JOIN public.fact_finds f ON f.deal_id = d.lead_id LEFT JOIN public.fact_find_applicants a ON a.id = d.fact_find_applicant_id
       WHERE f.id = _find_id AND d.id::text = _id AND d.removed_at IS NULL AND d.superseded_at IS NULL;
      IF _name IS NULL OR _id = ANY(_seen) THEN RAISE EXCEPTION 'Unknown document.' USING ERRCODE = '22023'; END IF;
      _seen := _seen || _id;
      IF COALESCE(_entry ->> 'recommend', '') NOT IN ('checked', 'decline') THEN RAISE EXCEPTION 'Recommend checked or decline.' USING ERRCODE = '22023'; END IF;
      IF _entry ->> 'recommend' = 'decline' AND _why IS NULL THEN RAISE EXCEPTION 'A suggested decline needs a draft reason.' USING ERRCODE = '22023'; END IF;
      _out := _out || jsonb_build_object('document_request_id', _id, 'name', _name, 'recommend', _entry ->> 'recommend', 'reason', _why);
    END LOOP;
    RETURN jsonb_build_object('reviews', _out);
  END IF;
  RAISE EXCEPTION 'This step takes no draft.' USING ERRCODE = '22023';
END;
$$;
REVOKE ALL ON FUNCTION public._assistant_proposal(uuid, text, jsonb) FROM PUBLIC, anon, authenticated;

-- ── 7. Progress: only the assistant's account, only on an open request ─────────────────────────────────────────
CREATE FUNCTION public.fact_find_assistant_update(_request_id uuid, _status text, _reason text DEFAULT NULL, _proposal jsonb DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid(); _find public.fact_finds%ROWTYPE; _row public.fact_find_assistant_requests%ROWTYPE;
  _find_id uuid; _why text := NULLIF(btrim(COALESCE(_reason, '')), ''); _draft jsonb;
BEGIN
  IF _uid IS NULL OR NOT public.is_onboarding_assistant(_uid) THEN RAISE EXCEPTION 'Only the assistant can update this request.' USING ERRCODE = '42501'; END IF;
  IF _status IS NULL OR _status NOT IN ('in_progress', 'waiting_client', 'needs_damian', 'done', 'failed') THEN RAISE EXCEPTION 'Unknown status.' USING ERRCODE = '22023'; END IF;
  IF length(_why) > 300 THEN RAISE EXCEPTION 'Keep the reason to 300 characters.' USING ERRCODE = '22023'; END IF;
  IF _status IN ('needs_damian', 'failed') AND _why IS NULL THEN RAISE EXCEPTION 'Give a short reason.' USING ERRCODE = '22023'; END IF;
  SELECT fact_find_id INTO _find_id FROM public.fact_find_assistant_requests WHERE id = _request_id;
  SELECT * INTO _find FROM public.fact_finds WHERE id = _find_id FOR UPDATE;
  IF NOT FOUND OR NOT public.can_manage_lead(_find.deal_id) THEN RAISE EXCEPTION 'You cannot access this request.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _row FROM public.fact_find_assistant_requests WHERE id = _request_id FOR UPDATE;
  IF _row.status NOT IN ('requested', 'in_progress', 'waiting_client', 'needs_damian') THEN RAISE EXCEPTION 'This request is closed.' USING ERRCODE = '22023'; END IF;
  IF _status <> 'failed' AND public._deal_is_closed(_find.deal_id) THEN RAISE EXCEPTION 'This deal is closed.' USING ERRCODE = '22023'; END IF;
  IF _status = 'done' AND _row.step NOT IN ('mycrm_pack', 'credit_check') THEN RAISE EXCEPTION 'This step ends with Damian''s decision: use needs_damian.' USING ERRCODE = '42501'; END IF;
  IF _proposal IS NOT NULL THEN
    IF _status <> 'needs_damian' THEN RAISE EXCEPTION 'A draft goes to Damian: use needs_damian.' USING ERRCODE = '22023'; END IF;
    _draft := public._assistant_proposal(_find.id, _row.step, _proposal);
  END IF;
  -- Finishing step 2 or 3 ticks it through the same function a person uses, so the order, history and deal note are the same.
  IF _status = 'done' THEN PERFORM public.fact_find_next_step(_find.id, _row.step, true); END IF;
  UPDATE public.fact_find_assistant_requests
     SET status = _status, reason = _why, proposal = COALESCE(_draft, proposal), proposal_status = CASE WHEN _draft IS NOT NULL THEN 'draft' ELSE proposal_status END
   WHERE id = _row.id RETURNING * INTO _row;
  RETURN jsonb_build_object('ok', true, 'status', _row.status, 'updated_at', _row.updated_at);
END;
$$;
REVOKE ALL ON FUNCTION public.fact_find_assistant_update(uuid, text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fact_find_assistant_update(uuid, text, text, jsonb) TO authenticated;

-- ── 8. Damian's side: cancel a request, or approve or dismiss a proposed list. Nothing is requested or sent ────
CREATE FUNCTION public.fact_find_assistant_decide(_request_id uuid, _decision text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE _uid uuid := auth.uid(); _find public.fact_finds%ROWTYPE; _row public.fact_find_assistant_requests%ROWTYPE; _find_id uuid;
BEGIN
  IF _uid IS NULL OR NOT public.is_assistant_approver(_uid) THEN RAISE EXCEPTION 'Only Damian can decide this.' USING ERRCODE = '42501'; END IF;
  IF _decision IS NULL OR _decision NOT IN ('approve', 'dismiss', 'cancel') THEN RAISE EXCEPTION 'Unknown decision.' USING ERRCODE = '22023'; END IF;
  SELECT fact_find_id INTO _find_id FROM public.fact_find_assistant_requests WHERE id = _request_id;
  SELECT * INTO _find FROM public.fact_finds WHERE id = _find_id FOR UPDATE;
  IF NOT FOUND OR NOT public.can_manage_lead(_find.deal_id) THEN RAISE EXCEPTION 'You cannot access this request.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _row FROM public.fact_find_assistant_requests WHERE id = _request_id FOR UPDATE;
  IF _row.status NOT IN ('requested', 'in_progress', 'waiting_client', 'needs_damian') THEN RAISE EXCEPTION 'This request is already closed.' USING ERRCODE = '22023'; END IF;
  IF _decision = 'cancel' THEN
    UPDATE public.fact_find_assistant_requests SET status = 'failed', reason = 'Cancelled by Damian' WHERE id = _row.id;
    RETURN jsonb_build_object('ok', true);
  END IF;
  IF _row.step <> 'select_documents' OR _row.proposal_status IS DISTINCT FROM 'draft' THEN RAISE EXCEPTION 'There is no draft list to decide on.' USING ERRCODE = '22023'; END IF;
  UPDATE public.fact_find_assistant_requests
     SET status = 'done', proposal_status = CASE _decision WHEN 'approve' THEN 'approved' ELSE 'dismissed' END, decided_by = _uid, decided_at = now(),
         reason = CASE _decision WHEN 'approve' THEN 'Draft list approved by Damian' ELSE 'Draft list dismissed by Damian' END
   WHERE id = _row.id;
  INSERT INTO public.notes (lead_id, author_id, content, notify_partner)
  VALUES (_find.deal_id, _uid, '🤖 Next steps — step 4 of 7: the assistant''s draft document list was ' || CASE _decision WHEN 'approve' THEN 'approved' ELSE 'dismissed' END || ' by Damian. No document was requested and nothing was sent to the client.', false);
  RETURN jsonb_build_object('ok', true);
END;
$$;
REVOKE ALL ON FUNCTION public.fact_find_assistant_decide(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fact_find_assistant_decide(uuid, text) TO authenticated;

-- ── 9. The assistant's account cannot record a person's decision by any other route ────────────────────────────
CREATE FUNCTION public.refuse_onboarding_assistant()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND public.is_onboarding_assistant(auth.uid()) THEN
    RAISE EXCEPTION 'The assistant account cannot do this. It needs Damian or a team member.' USING ERRCODE = '42501';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;
REVOKE ALL ON FUNCTION public.refuse_onboarding_assistant() FROM PUBLIC, anon, authenticated;
-- Requesting, approving, declining, removing and uploading documents.
CREATE TRIGGER trg_assistant_document_requests BEFORE INSERT OR UPDATE OR DELETE ON public.document_requests FOR EACH ROW EXECUTE FUNCTION public.refuse_onboarding_assistant();
CREATE TRIGGER trg_assistant_document_files BEFORE INSERT OR UPDATE OR DELETE ON public.document_request_files FOR EACH ROW EXECUTE FUNCTION public.refuse_onboarding_assistant();
CREATE TRIGGER trg_assistant_applicants BEFORE INSERT OR UPDATE OR DELETE ON public.fact_find_applicants FOR EACH ROW EXECUTE FUNCTION public.refuse_onboarding_assistant();
-- The fact find's own stage, requests, holds and deletion.
CREATE TRIGGER trg_assistant_fact_finds BEFORE DELETE OR UPDATE OF stage, stage_history, request_history, doc_purpose, close_off_paused, close_off_extended_until, close_off_history ON public.fact_finds FOR EACH ROW EXECUTE FUNCTION public.refuse_onboarding_assistant();
-- Moving, settling or deleting the deal.
CREATE TRIGGER trg_assistant_deal_move BEFORE UPDATE OF status, wip_status, settled_date ON public.leads FOR EACH ROW
  WHEN (OLD.status IS DISTINCT FROM NEW.status OR OLD.wip_status IS DISTINCT FROM NEW.wip_status OR OLD.settled_date IS DISTINCT FROM NEW.settled_date) EXECUTE FUNCTION public.refuse_onboarding_assistant();
CREATE TRIGGER trg_assistant_deal_delete BEFORE DELETE ON public.leads FOR EACH ROW EXECUTE FUNCTION public.refuse_onboarding_assistant();