-- Email workflow engine. Replaces the unused immediate-fire client workflow trigger.
DROP TRIGGER IF EXISTS trg_client_workflows ON public.leads;
DROP FUNCTION IF EXISTS public.enqueue_client_workflows();
COMMENT ON TABLE public.client_workflows IS 'DEPRECATED: replaced by workflows';
COMMENT ON TABLE public.client_workflow_runs IS 'DEPRECATED: replaced by workflow_enrollments and workflow_logs';
COMMENT ON TABLE public.client_workflow_dispatch IS 'DEPRECATED: the workflow worker is called on a schedule instead';

CREATE TABLE public.workflows (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 broker_id uuid NOT NULL,
 name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
 description text NOT NULL DEFAULT '',
 active boolean NOT NULL DEFAULT false,
 trigger_type text NOT NULL CHECK (trigger_type IN ('lead_created','stage_changed','booking_created','booking_canceled','inactivity')),
 trigger_config jsonb NOT NULL DEFAULT '{}'::jsonb,
 entry_filter jsonb NOT NULL DEFAULT '{}'::jsonb,
 exit_conditions jsonb NOT NULL DEFAULT '[]'::jsonb,
 allow_reentry boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX workflows_broker_idx ON public.workflows (broker_id, trigger_type);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.workflows TO authenticated;
GRANT ALL ON public.workflows TO service_role;
ALTER TABLE public.workflows ENABLE ROW LEVEL SECURITY;
CREATE POLICY workflows_read ON public.workflows FOR SELECT TO authenticated USING (broker_id = (SELECT public.get_my_broker_id((SELECT auth.uid()))) OR (SELECT public.is_super_admin((SELECT auth.uid()))));
CREATE POLICY workflows_insert ON public.workflows FOR INSERT TO authenticated WITH CHECK ((broker_id = (SELECT auth.uid()) AND (SELECT public.has_role((SELECT auth.uid()), 'broker'))) OR (SELECT public.is_super_admin((SELECT auth.uid()))));
CREATE POLICY workflows_update ON public.workflows FOR UPDATE TO authenticated USING ((broker_id = (SELECT auth.uid()) AND (SELECT public.has_role((SELECT auth.uid()), 'broker'))) OR (SELECT public.is_super_admin((SELECT auth.uid())))) WITH CHECK ((broker_id = (SELECT auth.uid()) AND (SELECT public.has_role((SELECT auth.uid()), 'broker'))) OR (SELECT public.is_super_admin((SELECT auth.uid()))));
CREATE POLICY workflows_delete ON public.workflows FOR DELETE TO authenticated USING ((broker_id = (SELECT auth.uid()) AND (SELECT public.has_role((SELECT auth.uid()), 'broker'))) OR (SELECT public.is_super_admin((SELECT auth.uid()))));
CREATE TRIGGER workflows_updated BEFORE UPDATE ON public.workflows FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

-- Email only: there is no SMS step type.
CREATE TABLE public.workflow_steps (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workflow_id uuid NOT NULL REFERENCES public.workflows(id) ON DELETE CASCADE,
 position integer NOT NULL CHECK (position >= 0),
 type text NOT NULL CHECK (type IN ('wait','email','condition','set_stage','create_task')),
 config jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX workflow_steps_workflow_idx ON public.workflow_steps (workflow_id, position);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.workflow_steps TO authenticated;
GRANT ALL ON public.workflow_steps TO service_role;
ALTER TABLE public.workflow_steps ENABLE ROW LEVEL SECURITY;
-- Both sub-selects run under the workflows policies, so steps follow their workflow's access.
CREATE POLICY workflow_steps_read ON public.workflow_steps FOR SELECT TO authenticated USING (workflow_id IN (SELECT id FROM public.workflows));
CREATE POLICY workflow_steps_insert ON public.workflow_steps FOR INSERT TO authenticated WITH CHECK (workflow_id IN (SELECT id FROM public.workflows WHERE (broker_id = (SELECT auth.uid()) AND (SELECT public.has_role((SELECT auth.uid()), 'broker'))) OR (SELECT public.is_super_admin((SELECT auth.uid())))));
CREATE POLICY workflow_steps_update ON public.workflow_steps FOR UPDATE TO authenticated USING (workflow_id IN (SELECT id FROM public.workflows WHERE (broker_id = (SELECT auth.uid()) AND (SELECT public.has_role((SELECT auth.uid()), 'broker'))) OR (SELECT public.is_super_admin((SELECT auth.uid()))))) WITH CHECK (workflow_id IN (SELECT id FROM public.workflows WHERE (broker_id = (SELECT auth.uid()) AND (SELECT public.has_role((SELECT auth.uid()), 'broker'))) OR (SELECT public.is_super_admin((SELECT auth.uid())))));
CREATE POLICY workflow_steps_delete ON public.workflow_steps FOR DELETE TO authenticated USING (workflow_id IN (SELECT id FROM public.workflows WHERE (broker_id = (SELECT auth.uid()) AND (SELECT public.has_role((SELECT auth.uid()), 'broker'))) OR (SELECT public.is_super_admin((SELECT auth.uid())))));

CREATE TABLE public.workflow_enrollments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workflow_id uuid NOT NULL REFERENCES public.workflows(id) ON DELETE CASCADE,
 lead_id uuid NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
 broker_id uuid NOT NULL,
 status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','exited','failed','paused')),
 current_position integer NOT NULL DEFAULT 0,
 next_run_at timestamptz NOT NULL DEFAULT now(),
 enrolled_at timestamptz NOT NULL DEFAULT now(),
 finished_at timestamptz,
 exit_reason text,
 context jsonb NOT NULL DEFAULT '{}'::jsonb,
 -- Set when the lead changes, so the worker re-checks exit conditions without cutting a wait short.
 recheck boolean NOT NULL DEFAULT false,
 locked_until timestamptz
);
CREATE UNIQUE INDEX workflow_enrollments_one_active ON public.workflow_enrollments (workflow_id, lead_id) WHERE status = 'active';
CREATE INDEX workflow_enrollments_due_idx ON public.workflow_enrollments (status, next_run_at);
CREATE INDEX workflow_enrollments_lead_idx ON public.workflow_enrollments (lead_id);
CREATE INDEX workflow_enrollments_broker_idx ON public.workflow_enrollments (broker_id, enrolled_at DESC);
GRANT SELECT ON public.workflow_enrollments TO authenticated;
GRANT ALL ON public.workflow_enrollments TO service_role;
ALTER TABLE public.workflow_enrollments ENABLE ROW LEVEL SECURITY;
CREATE POLICY workflow_enrollments_read ON public.workflow_enrollments FOR SELECT TO authenticated USING (broker_id = (SELECT public.get_my_broker_id((SELECT auth.uid()))) OR (SELECT public.is_super_admin((SELECT auth.uid()))));

CREATE TABLE public.workflow_logs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 enrollment_id uuid NOT NULL REFERENCES public.workflow_enrollments(id) ON DELETE CASCADE,
 workflow_id uuid NOT NULL REFERENCES public.workflows(id) ON DELETE CASCADE,
 step_id uuid,
 step_position integer,
 lead_id uuid NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
 broker_id uuid NOT NULL,
 step_type text NOT NULL,
 status text NOT NULL CHECK (status IN ('success','skipped','failed','exited','sending')),
 detail text,
 provider_id text,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX workflow_logs_enrollment_idx ON public.workflow_logs (enrollment_id, created_at);
CREATE INDEX workflow_logs_workflow_idx ON public.workflow_logs (workflow_id);
CREATE INDEX workflow_logs_lead_idx ON public.workflow_logs (lead_id);
CREATE INDEX workflow_logs_broker_idx ON public.workflow_logs (broker_id);
-- One send per enrollment and step: the worker must win this row before it emails.
CREATE UNIQUE INDEX workflow_logs_one_send ON public.workflow_logs (enrollment_id, step_id) WHERE step_type = 'email' AND status IN ('sending','success');
GRANT SELECT ON public.workflow_logs TO authenticated;
GRANT ALL ON public.workflow_logs TO service_role;
ALTER TABLE public.workflow_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY workflow_logs_read ON public.workflow_logs FOR SELECT TO authenticated USING (broker_id = (SELECT public.get_my_broker_id((SELECT auth.uid()))) OR (SELECT public.is_super_admin((SELECT auth.uid()))));

-- Enrolls a lead in the switched-on workflows its change triggers. Never fails the lead write.
CREATE OR REPLACE FUNCTION public.enroll_lead_workflows() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE w public.workflows; v_types text[] := '{}'; v_cancel_events text[] := '{}';
 v_old jsonb; v_new jsonb := COALESCE(NEW.metadata, '{}'::jsonb); v_ctx jsonb;
BEGIN
 IF current_setting('app.status_rename', true) = 'on' THEN RETURN NEW; END IF;
 IF TG_OP = 'INSERT' THEN
  v_types := ARRAY['lead_created'];
 ELSE
  v_old := COALESCE(OLD.metadata, '{}'::jsonb);
  IF OLD.status IS DISTINCT FROM NEW.status OR OLD.wip_status IS DISTINCT FROM NEW.wip_status THEN v_types := v_types || 'stage_changed'::text; END IF;
  IF (NEW.wip_status = 'meeting_booked' AND OLD.wip_status IS DISTINCT FROM NEW.wip_status)
   OR (v_new->>'calendly_booked_at' IS NOT NULL AND v_new->>'calendly_booked_at' IS DISTINCT FROM v_old->>'calendly_booked_at') THEN v_types := v_types || 'booking_created'::text; END IF;
  IF v_new->>'calendly_canceled_at' IS NOT NULL AND v_new->>'calendly_canceled_at' IS DISTINCT FROM v_old->>'calendly_canceled_at' THEN v_cancel_events := v_cancel_events || 'canceled'::text; END IF;
  IF v_new->>'calendly_no_show_at' IS NOT NULL AND v_new->>'calendly_no_show_at' IS DISTINCT FROM v_old->>'calendly_no_show_at' THEN v_cancel_events := v_cancel_events || 'no_show'::text; END IF;
  IF cardinality(v_cancel_events) > 0 THEN v_types := v_types || 'booking_canceled'::text; END IF;
  -- Ask the worker to re-check exit conditions for this lead's running workflows.
  UPDATE public.workflow_enrollments SET recheck = true WHERE lead_id = NEW.id AND status = 'active' AND NOT recheck;
 END IF;
 IF cardinality(v_types) = 0 THEN RETURN NEW; END IF;
 v_ctx := jsonb_build_object('status', NEW.status, 'wip_status', NEW.wip_status, 'invitee_uri', v_new->>'calendly_invitee_uri');
 FOR w IN SELECT * FROM public.workflows WHERE broker_id = NEW.broker_id AND active AND trigger_type = ANY(v_types) AND to_jsonb(NEW) @> entry_filter LOOP
  IF w.trigger_type = 'stage_changed' AND NOT (
   (NOT w.trigger_config ? 'to_status' OR (NEW.status = w.trigger_config->>'to_status' AND OLD.status IS DISTINCT FROM NEW.status))
   AND (NOT w.trigger_config ? 'to_wip_status' OR (NEW.wip_status = w.trigger_config->>'to_wip_status' AND OLD.wip_status IS DISTINCT FROM NEW.wip_status))) THEN CONTINUE; END IF;
  IF w.trigger_type = 'booking_canceled' AND jsonb_typeof(w.trigger_config->'events') = 'array'
   AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(w.trigger_config->'events') e WHERE e = ANY(v_cancel_events)) THEN CONTINUE; END IF;
  IF w.trigger_type = 'booking_created' THEN
   -- A new booking replaces the run that belonged to the previous one.
   UPDATE public.workflow_enrollments SET status = 'exited', exit_reason = 'rebooked', finished_at = now()
    WHERE workflow_id = w.id AND lead_id = NEW.id AND status = 'active' AND context->>'invitee_uri' IS DISTINCT FROM v_new->>'calendly_invitee_uri';
  END IF;
  IF NOT w.allow_reentry AND EXISTS (SELECT 1 FROM public.workflow_enrollments WHERE workflow_id = w.id AND lead_id = NEW.id) THEN CONTINUE; END IF;
  INSERT INTO public.workflow_enrollments(workflow_id, lead_id, broker_id, context)
   VALUES (w.id, NEW.id, w.broker_id, v_ctx || jsonb_build_object('event', CASE WHEN w.trigger_type = 'booking_canceled' THEN v_cancel_events[1] ELSE w.trigger_type END))
   ON CONFLICT (workflow_id, lead_id) WHERE status = 'active' DO NOTHING;
 END LOOP;
 RETURN NEW;
EXCEPTION WHEN OTHERS THEN
 RAISE WARNING 'Could not enroll lead in workflows';
 RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.enroll_lead_workflows() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER trg_workflow_enroll_insert AFTER INSERT ON public.leads FOR EACH ROW EXECUTE FUNCTION public.enroll_lead_workflows();
CREATE TRIGGER trg_workflow_enroll_update AFTER UPDATE OF status, wip_status, metadata ON public.leads FOR EACH ROW
 WHEN (OLD.status IS DISTINCT FROM NEW.status OR OLD.wip_status IS DISTINCT FROM NEW.wip_status OR OLD.metadata IS DISTINCT FROM NEW.metadata)
 EXECUTE FUNCTION public.enroll_lead_workflows();

-- Hands the worker the runs that are due (or need an exit re-check), locked so two workers never share one.
CREATE OR REPLACE FUNCTION public.claim_due_workflow_enrollments(_limit integer DEFAULT 50) RETURNS SETOF public.workflow_enrollments LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
 WITH due AS (
  SELECT e.id FROM public.workflow_enrollments e JOIN public.workflows w ON w.id = e.workflow_id
  WHERE e.status = 'active' AND w.active AND (e.next_run_at <= now() OR e.recheck) AND (e.locked_until IS NULL OR e.locked_until < now())
  ORDER BY e.next_run_at LIMIT LEAST(GREATEST(_limit, 1), 200) FOR UPDATE OF e SKIP LOCKED)
 UPDATE public.workflow_enrollments e SET locked_until = now() + interval '5 minutes' FROM due WHERE e.id = due.id RETURNING e.*;
$$;
REVOKE ALL ON FUNCTION public.claim_due_workflow_enrollments(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_due_workflow_enrollments(integer) TO service_role;

-- Enrolls quiet leads in switched-on inactivity workflows. Only leads still on the Leads board qualify.
CREATE OR REPLACE FUNCTION public.enroll_inactive_leads() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE w public.workflows; v_cutoff timestamptz; v_added integer; v_total integer := 0;
BEGIN
 FOR w IN SELECT * FROM public.workflows WHERE active AND trigger_type = 'inactivity' LOOP
  BEGIN
   v_cutoff := now() - make_interval(days => GREATEST(COALESCE((w.trigger_config->>'days')::integer, 14), 1));
   INSERT INTO public.workflow_enrollments(workflow_id, lead_id, broker_id, context)
   SELECT w.id, l.id, w.broker_id, jsonb_build_object('status', l.status, 'wip_status', l.wip_status, 'invitee_uri', l.metadata->>'calendly_invitee_uri', 'event', 'inactivity')
   FROM public.leads l
   WHERE l.broker_id = w.broker_id AND to_jsonb(l) @> w.entry_filter
    AND l.status IN (SELECT jsonb_array_elements_text(CASE WHEN jsonb_typeof(w.trigger_config->'statuses') = 'array' THEN w.trigger_config->'statuses' ELSE '[]'::jsonb END))
    AND (l.wip_status IS NULL OR EXISTS (SELECT 1 FROM public.wip_statuses s WHERE s.name = l.wip_status AND s.dashboard = 'leads'))
    AND GREATEST(l.created_at, COALESCE(l.stage_entered_at, l.created_at)) < v_cutoff
    AND NOT EXISTS (SELECT 1 FROM public.lead_communications c WHERE c.lead_id = l.id AND GREATEST(c.occurred_at, c.created_at) >= v_cutoff)
    AND NOT EXISTS (SELECT 1 FROM public.notes n WHERE n.lead_id = l.id AND n.created_at >= v_cutoff)
    AND NOT EXISTS (SELECT 1 FROM public.tasks t WHERE t.lead_id = l.id AND GREATEST(t.created_at, t.updated_at) >= v_cutoff)
    AND NOT EXISTS (SELECT 1 FROM public.workflow_enrollments e WHERE e.workflow_id = w.id AND e.lead_id = l.id
     AND (NOT w.allow_reentry OR e.status = 'active' OR COALESCE(e.finished_at, e.enrolled_at) >= v_cutoff))
   LIMIT 200
   ON CONFLICT (workflow_id, lead_id) WHERE status = 'active' DO NOTHING;
   GET DIAGNOSTICS v_added = ROW_COUNT;
   v_total := v_total + v_added;
  EXCEPTION WHEN OTHERS THEN
   RAISE WARNING 'Could not check inactivity workflow %', w.id;
  END;
 END LOOP;
 RETURN v_total;
END; $$;
REVOKE ALL ON FUNCTION public.enroll_inactive_leads() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enroll_inactive_leads() TO service_role;

-- The four Margin Acquire workflows, switched off. Keyed on name so a re-run adds nothing.
INSERT INTO public.workflows(id, broker_id, name, description, active, trigger_type, trigger_config, entry_filter, exit_conditions, allow_reentry)
 SELECT 'a1000000-0000-4000-8000-000000000001', '88fa4fe4-2468-4665-8c52-a658582d78cc', $wft$Margin Acquire — Didn't Book Call$wft$, $wft$Follows up new Margin Acquire enquiries that have not booked a Property Strategy Call.$wft$, false, 'lead_created', $wfj${}$wfj$::jsonb, $wfj${"source": "Margin Acquire landing page"}$wfj$::jsonb, $wfj$[{"type": "booked"}, {"type": "status_in", "values": ["parked", "lost/archived"]}, {"type": "opted_out"}]$wfj$::jsonb, false
 WHERE NOT EXISTS (SELECT 1 FROM public.workflows WHERE broker_id = '88fa4fe4-2468-4665-8c52-a658582d78cc' AND name = $wft$Margin Acquire — Didn't Book Call$wft$);
INSERT INTO public.workflow_steps(workflow_id, position, type, config)
 SELECT 'a1000000-0000-4000-8000-000000000001', v.position, v.type, v.config FROM (VALUES
 (0, 'wait', $wfj${"amount": 8, "unit": "minutes"}$wfj$::jsonb),
 (1, 'condition', $wfj${"check": "not_booked", "on_false": "exit"}$wfj$::jsonb),
 (2, 'email', $wfj${"subject": "Lock in your Property Strategy Call", "body": "Hi {{first_name}},\n\nThanks for reaching out to Margin Finance. I've got your details and I'd love to have a quick chat about what you're looking to do.\n\nThe easiest next step is to grab a time for a free 20-minute Property Strategy Call that suits you:\n{{booking_link}}\n\nOn the call we'll go through where you're at, what you can comfortably borrow, and the clearest path forward. No pressure and no obligation.\n\nTalk soon,\n{{broker_name}}\nMargin Finance"}$wfj$::jsonb),
 (3, 'wait', $wfj${"amount": 2, "unit": "hours"}$wfj$::jsonb),
 (4, 'email', $wfj${"subject": "A quick follow-up on your enquiry", "body": "Hi {{first_name}},\n\nJust following up on your enquiry about {{loan_purpose}}. Every situation is a little different, so a short chat is usually the fastest way to work out the right next step for you.\n\nIf you'd like to lock in a time, you can book straight into my calendar here:\n{{booking_link}}\n\nCheers,\n{{broker_name}}\nMargin Finance"}$wfj$::jsonb),
 (5, 'wait', $wfj${"amount": 1, "unit": "days"}$wfj$::jsonb),
 (6, 'email', $wfj${"subject": "Checking in on your home loan plans", "body": "Hi {{first_name}},\n\nI wanted to check in and see if you had any questions about your plans. Whether you're just starting to look or ready to move soon, getting your lending sorted early makes everything that follows a lot easier.\n\nIf it helps, you can pick a time that works for you here:\n{{booking_link}}\n\nAnd if now isn't the right time, no worries at all. Just reply and let me know.\n\n{{broker_name}}\nMargin Finance"}$wfj$::jsonb),
 (7, 'wait', $wfj${"amount": 3, "unit": "days"}$wfj$::jsonb),
 (8, 'email', $wfj${"subject": "One last note from me", "body": "Hi {{first_name}},\n\nI don't want to fill up your inbox, so this will be my last email for now.\n\nIf you'd still like help with {{loan_purpose}}, my calendar is open whenever you're ready:\n{{booking_link}}\n\nOtherwise, I'll leave it with you. All the best with your next move.\n\n{{broker_name}}\nMargin Finance"}$wfj$::jsonb),
 (9, 'set_stage', $wfj${"field": "status", "value": "following_up"}$wfj$::jsonb),
 (10, 'create_task', $wfj${"title": "Call Margin Acquire lead — didn't book online", "description": "", "due_in_hours": 2, "assign_to": "lead_owner"}$wfj$::jsonb)
 ) AS v(position, type, config)
 WHERE EXISTS (SELECT 1 FROM public.workflows WHERE id = 'a1000000-0000-4000-8000-000000000001') AND NOT EXISTS (SELECT 1 FROM public.workflow_steps WHERE workflow_id = 'a1000000-0000-4000-8000-000000000001');
INSERT INTO public.workflows(id, broker_id, name, description, active, trigger_type, trigger_config, entry_filter, exit_conditions, allow_reentry)
 SELECT 'a1000000-0000-4000-8000-000000000002', '88fa4fe4-2468-4665-8c52-a658582d78cc', $wft$Margin Acquire — Pre-Call Show-Up$wft$, $wft$Confirms a booked Property Strategy Call and reminds the client the day before and an hour before.$wft$, false, 'booking_created', $wfj${}$wfj$::jsonb, $wfj${"source": "Margin Acquire landing page"}$wfj$::jsonb, $wfj$[{"type": "booking_canceled"}, {"type": "status_in", "values": ["parked", "lost/archived"]}, {"type": "opted_out"}]$wfj$::jsonb, true
 WHERE NOT EXISTS (SELECT 1 FROM public.workflows WHERE broker_id = '88fa4fe4-2468-4665-8c52-a658582d78cc' AND name = $wft$Margin Acquire — Pre-Call Show-Up$wft$);
INSERT INTO public.workflow_steps(workflow_id, position, type, config)
 SELECT 'a1000000-0000-4000-8000-000000000002', v.position, v.type, v.config FROM (VALUES
 (0, 'email', $wfj${"subject": "Your Property Strategy Call is confirmed", "body": "Hi {{first_name}},\n\nThanks for booking in. Your Property Strategy Call is locked in for {{call_time}}.\n\nTo get the most out of our 20 minutes, it helps to have a few things handy:\n1. A rough idea of your annual income (and your partner's, if you're buying together)\n2. How much you've saved so far towards a deposit\n3. Any properties or suburbs you've got your eye on\n\nDon't stress if you don't have it all. We'll work through it together.\n\nIf something comes up, you can reschedule using the link in your Calendly confirmation email.\n\nLooking forward to chatting,\n{{broker_name}}\nMargin Finance"}$wfj$::jsonb),
 (1, 'wait', $wfj${"relative_to": "call_time", "offset_minutes": -1440, "skip_next_if_past": true}$wfj$::jsonb),
 (2, 'email', $wfj${"subject": "Your call is tomorrow", "body": "Hi {{first_name}},\n\nJust a quick reminder that our Property Strategy Call is booked for {{call_time}}.\n\nIf you need to change the time, you can use the link in your Calendly confirmation email.\n\nTalk tomorrow,\n{{broker_name}}\nMargin Finance"}$wfj$::jsonb),
 (3, 'wait', $wfj${"relative_to": "call_time", "offset_minutes": -60, "skip_next_if_past": true}$wfj$::jsonb),
 (4, 'email', $wfj${"subject": "We're chatting in an hour", "body": "Hi {{first_name}},\n\nJust a heads up that our call is coming up at {{call_time}}. Speak soon.\n\n{{broker_name}}\nMargin Finance"}$wfj$::jsonb)
 ) AS v(position, type, config)
 WHERE EXISTS (SELECT 1 FROM public.workflows WHERE id = 'a1000000-0000-4000-8000-000000000002') AND NOT EXISTS (SELECT 1 FROM public.workflow_steps WHERE workflow_id = 'a1000000-0000-4000-8000-000000000002');
INSERT INTO public.workflows(id, broker_id, name, description, active, trigger_type, trigger_config, entry_filter, exit_conditions, allow_reentry)
 SELECT 'a1000000-0000-4000-8000-000000000003', '88fa4fe4-2468-4665-8c52-a658582d78cc', $wft$Margin Acquire — Missed Call & Cancel Recovery$wft$, $wft$Invites clients to rebook after a cancelled call or a no-show.$wft$, false, 'booking_canceled', $wfj${"events": ["canceled", "no_show"]}$wfj$::jsonb, $wfj${"source": "Margin Acquire landing page"}$wfj$::jsonb, $wfj$[{"type": "booked_after_enrollment"}, {"type": "status_in", "values": ["parked", "lost/archived"]}, {"type": "opted_out"}]$wfj$::jsonb, true
 WHERE NOT EXISTS (SELECT 1 FROM public.workflows WHERE broker_id = '88fa4fe4-2468-4665-8c52-a658582d78cc' AND name = $wft$Margin Acquire — Missed Call & Cancel Recovery$wft$);
INSERT INTO public.workflow_steps(workflow_id, position, type, config)
 SELECT 'a1000000-0000-4000-8000-000000000003', v.position, v.type, v.config FROM (VALUES
 (0, 'wait', $wfj${"amount": 15, "unit": "minutes"}$wfj$::jsonb),
 (1, 'email', $wfj${"subject": "Let's find a new time", "body": "Hi {{first_name}},\n\nLooks like our Property Strategy Call didn't go ahead. No problem at all, life gets busy.\n\nIf you'd still like to chat, you can grab a new time that suits you here:\n{{booking_link}}\n\n{{broker_name}}\nMargin Finance"}$wfj$::jsonb),
 (2, 'wait', $wfj${"amount": 1, "unit": "days"}$wfj$::jsonb),
 (3, 'email', $wfj${"subject": "Still keen to chat?", "body": "Hi {{first_name}},\n\nJust a quick nudge in case you'd still like to talk through your plans. It only takes 20 minutes and you can book here:\n{{booking_link}}\n\nCheers,\n{{broker_name}}\nMargin Finance"}$wfj$::jsonb),
 (4, 'wait', $wfj${"amount": 3, "unit": "days"}$wfj$::jsonb),
 (5, 'email', $wfj${"subject": "Checking in one last time", "body": "Hi {{first_name}},\n\nI'll leave it here for now so I'm not filling up your inbox. If you'd like to pick things back up, my calendar is open whenever you're ready:\n{{booking_link}}\n\nAll the best,\n{{broker_name}}\nMargin Finance"}$wfj$::jsonb),
 (6, 'set_stage', $wfj${"field": "status", "value": "attempting_contact", "clear_meeting_booked": true}$wfj$::jsonb),
 (7, 'create_task', $wfj${"title": "Call Margin Acquire lead — missed or cancelled call", "description": "", "due_in_hours": 2, "assign_to": "lead_owner"}$wfj$::jsonb)
 ) AS v(position, type, config)
 WHERE EXISTS (SELECT 1 FROM public.workflows WHERE id = 'a1000000-0000-4000-8000-000000000003') AND NOT EXISTS (SELECT 1 FROM public.workflow_steps WHERE workflow_id = 'a1000000-0000-4000-8000-000000000003');
INSERT INTO public.workflows(id, broker_id, name, description, active, trigger_type, trigger_config, entry_filter, exit_conditions, allow_reentry)
 SELECT 'a1000000-0000-4000-8000-000000000004', '88fa4fe4-2468-4665-8c52-a658582d78cc', $wft$Margin Acquire — Cold Lead Reactivation$wft$, $wft$Checks in with Margin Acquire leads that have gone quiet for 14 days.$wft$, false, 'inactivity', $wfj${"statuses": ["following_up", "attempting_contact", "parked"], "days": 14}$wfj$::jsonb, $wfj${"source": "Margin Acquire landing page"}$wfj$::jsonb, $wfj$[{"type": "booked"}, {"type": "stage_moved_forward"}, {"type": "status_in", "values": ["lost/archived"]}, {"type": "opted_out"}]$wfj$::jsonb, false
 WHERE NOT EXISTS (SELECT 1 FROM public.workflows WHERE broker_id = '88fa4fe4-2468-4665-8c52-a658582d78cc' AND name = $wft$Margin Acquire — Cold Lead Reactivation$wft$);
INSERT INTO public.workflow_steps(workflow_id, position, type, config)
 SELECT 'a1000000-0000-4000-8000-000000000004', v.position, v.type, v.config FROM (VALUES
 (0, 'email', $wfj${"subject": "Checking in on your property search", "body": "Hi {{first_name}},\n\nIt's been a little while since we last spoke, so I wanted to check in on how your property search in Victoria is going.\n\nIf your plans have moved along or you'd like a fresh look at what you can borrow, I'm happy to help. You can book a quick call here:\n{{booking_link}}\n\n{{broker_name}}\nMargin Finance"}$wfj$::jsonb),
 (1, 'wait', $wfj${"amount": 7, "unit": "days"}$wfj$::jsonb),
 (2, 'email', $wfj${"subject": "Still looking?", "body": "Hi {{first_name}},\n\nAre you still looking at buying? If so, just reply to this email or grab a time here and we'll pick up where we left off:\n{{booking_link}}\n\n{{broker_name}}\nMargin Finance"}$wfj$::jsonb),
 (3, 'wait', $wfj${"amount": 7, "unit": "days"}$wfj$::jsonb),
 (4, 'email', $wfj${"subject": "Should I close your file for now?", "body": "Hi {{first_name}},\n\nI haven't heard back, so I'm guessing now might not be the right time, and that's completely fine.\n\nUnless I hear from you, I'll close your file for now. If anything changes down the track, just reply to this email or book in here and we'll pick things straight back up:\n{{booking_link}}\n\n{{broker_name}}\nMargin Finance"}$wfj$::jsonb),
 (5, 'set_stage', $wfj${"field": "status", "value": "parked"}$wfj$::jsonb)
 ) AS v(position, type, config)
 WHERE EXISTS (SELECT 1 FROM public.workflows WHERE id = 'a1000000-0000-4000-8000-000000000004') AND NOT EXISTS (SELECT 1 FROM public.workflow_steps WHERE workflow_id = 'a1000000-0000-4000-8000-000000000004');
