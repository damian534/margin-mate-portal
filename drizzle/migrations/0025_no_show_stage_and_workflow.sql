-- "No Show" deal stage (Leads board, immediately after Meeting Booked) and the switched-off "Margin Acquire — No Show" workflow.
-- Idempotent: a re-run changes nothing.
DO $noshow$
DECLARE
  _after integer;
BEGIN
  IF EXISTS (SELECT 1 FROM public.wip_statuses WHERE name = 'no_show') THEN
    RETURN;
  END IF;
  SELECT display_order INTO _after FROM public.wip_statuses WHERE name = 'meeting_booked';
  IF _after IS NULL THEN
    -- No Meeting Booked stage to sit after: place it last on the Leads board without moving anything.
    SELECT COALESCE(MAX(display_order), 0) INTO _after FROM public.wip_statuses WHERE dashboard = 'leads';
  ELSE
    UPDATE public.wip_statuses SET display_order = display_order + 1 WHERE display_order > _after;
  END IF;
  INSERT INTO public.wip_statuses(name, label, color, display_order, amber_after_days, red_after_days, dashboard)
  VALUES ('no_show', 'No Show', '#f59e0b', _after + 1, 4, 7, 'leads');
END
$noshow$;

-- The plain "booked" exit and a "not_booked" condition are deliberately not used: a no-show lead still carries
-- calendly_booked_at, so the run would end at once. stage_moved_forward compares with the stage at enrolment (no_show).
INSERT INTO public.workflows(id, broker_id, name, description, active, trigger_type, trigger_config, entry_filter, exit_conditions, allow_reentry)
 SELECT 'a1000000-0000-4000-8000-000000000005', '88fa4fe4-2468-4665-8c52-a658582d78cc', $wft$Margin Acquire — No Show$wft$, $wft$Follows up Margin Acquire leads who missed their Property Strategy Call and have been moved to the No Show stage.$wft$, false, 'stage_changed', $wfj${"to_wip_status": "no_show"}$wfj$::jsonb, $wfj${"source": "Margin Acquire landing page"}$wfj$::jsonb, $wfj$[{"type": "booked_after_enrollment"}, {"type": "stage_moved_forward"}, {"type": "status_in", "values": ["parked", "lost/archived"]}, {"type": "opted_out"}]$wfj$::jsonb, true
 WHERE NOT EXISTS (SELECT 1 FROM public.workflows WHERE broker_id = '88fa4fe4-2468-4665-8c52-a658582d78cc' AND name = $wft$Margin Acquire — No Show$wft$);
INSERT INTO public.workflow_steps(workflow_id, position, type, config)
 SELECT 'a1000000-0000-4000-8000-000000000005', v.position, v.type, v.config FROM (VALUES
 (0, 'wait', $wfj${"amount": 15, "unit": "minutes"}$wfj$::jsonb),
 (1, 'email', $wfj${"subject": "Sorry we missed you", "body": "Hi {{first_name}},\n\nSorry we missed each other for your Property Strategy Call. No stress at all, things come up.\n\nIf you'd still like to chat, you can pick a new time that suits you here:\n{{booking_link}}\n\nIt's a free 20-minute call where we go through where you're at and the clearest path forward for your Victorian property purchase and finance.\n\n{{broker_name}}\nMargin Finance"}$wfj$::jsonb),
 (2, 'wait', $wfj${"amount": 2, "unit": "days"}$wfj$::jsonb),
 (3, 'email', $wfj${"subject": "Your Property Strategy Call spot is still open", "body": "Hi {{first_name}},\n\nJust a quick note to say your spot for a Property Strategy Call is still open. In 20 minutes we can start mapping out your Victorian property purchase and your finance together, so you know the clearest next step.\n\nYou can grab a time here:\n{{booking_link}}\n\n{{broker_name}}\nMargin Finance"}$wfj$::jsonb),
 (4, 'wait', $wfj${"amount": 3, "unit": "days"}$wfj$::jsonb),
 (5, 'email', $wfj${"subject": "A last note before I close your file for now", "body": "Hi {{first_name}},\n\nI don't want to fill up your inbox, so this will be my last note for now.\n\nUnless you grab a time, I'll close out your file for now. If you'd like to pick things back up later, my calendar is open whenever you're ready:\n{{booking_link}}\n\nAll the best with your property plans.\n\n{{broker_name}}\nMargin Finance"}$wfj$::jsonb)
 ) AS v(position, type, config)
 WHERE EXISTS (SELECT 1 FROM public.workflows WHERE id = 'a1000000-0000-4000-8000-000000000005') AND NOT EXISTS (SELECT 1 FROM public.workflow_steps WHERE workflow_id = 'a1000000-0000-4000-8000-000000000005');