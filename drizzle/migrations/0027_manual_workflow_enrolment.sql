-- Manual "Send to Workflow": the only way a signed-in person can add a lead to a workflow.
-- Mirrors enroll_lead_workflows (active only, entry filter, re-entry rule, one active run per workflow and lead).
CREATE OR REPLACE FUNCTION public.enroll_lead_in_workflow(_workflow_id uuid, _lead_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE w public.workflows; l public.leads; v_id uuid; v_rules text;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in to send a lead to a workflow' USING ERRCODE = '42501'; END IF;
 SELECT * INTO l FROM public.leads WHERE id = _lead_id;
 IF NOT FOUND OR NOT public.can_manage_lead(_lead_id) THEN RAISE EXCEPTION 'Lead not available' USING ERRCODE = '42501'; END IF;
 SELECT * INTO w FROM public.workflows WHERE id = _workflow_id;
 IF NOT FOUND OR w.broker_id IS DISTINCT FROM l.broker_id THEN RAISE EXCEPTION 'Workflow not available' USING ERRCODE = '42501'; END IF;
 IF NOT w.active THEN
  RETURN jsonb_build_object('enrolled', false, 'reason', 'workflow_off',
   'message', format('"%s" is switched off. Switch it on in Workflows before sending leads to it.', w.name));
 END IF;
 IF NOT (to_jsonb(l) @> w.entry_filter) THEN
  SELECT string_agg(format('%s is "%s"', replace(key, '_', ' '), value), ' and ') INTO v_rules FROM jsonb_each_text(w.entry_filter);
  RETURN jsonb_build_object('enrolled', false, 'reason', 'not_matching',
   'message', format('This lead cannot enter "%s": it only accepts leads whose %s.', w.name, COALESCE(v_rules, 'details match its entry rules')));
 END IF;
 IF EXISTS (SELECT 1 FROM public.workflow_enrollments WHERE workflow_id = w.id AND lead_id = l.id AND status = 'active') THEN
  RETURN jsonb_build_object('enrolled', false, 'reason', 'already_active', 'message', format('This lead is already in "%s".', w.name));
 END IF;
 IF NOT w.allow_reentry AND EXISTS (SELECT 1 FROM public.workflow_enrollments WHERE workflow_id = w.id AND lead_id = l.id) THEN
  RETURN jsonb_build_object('enrolled', false, 'reason', 'reentry_not_allowed',
   'message', format('This lead has already been through "%s", and it does not allow leads to enter twice.', w.name));
 END IF;
 INSERT INTO public.workflow_enrollments(workflow_id, lead_id, broker_id, context)
  VALUES (w.id, l.id, w.broker_id, jsonb_build_object('status', l.status, 'wip_status', l.wip_status,
   'invitee_uri', COALESCE(l.metadata, '{}'::jsonb)->>'calendly_invitee_uri', 'event', 'manual'))
  ON CONFLICT (workflow_id, lead_id) WHERE status = 'active' DO NOTHING
  RETURNING id INTO v_id;
 IF v_id IS NULL THEN
  RETURN jsonb_build_object('enrolled', false, 'reason', 'already_active', 'message', format('This lead is already in "%s".', w.name));
 END IF;
 INSERT INTO public.workflow_logs(enrollment_id, workflow_id, lead_id, broker_id, step_type, status, detail)
  VALUES (v_id, w.id, l.id, w.broker_id, 'workflow', 'success', 'Sent to the workflow manually');
 RETURN jsonb_build_object('enrolled', true, 'enrollment_id', v_id);
END; $$;
REVOKE ALL ON FUNCTION public.enroll_lead_in_workflow(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.enroll_lead_in_workflow(uuid, uuid) TO authenticated, service_role;