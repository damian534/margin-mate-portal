CREATE TABLE public.fact_find_reminders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  broker_id uuid NOT NULL,
  reminder_key text NOT NULL,
  name text NOT NULL,
  trigger_type text NOT NULL CHECK (trigger_type IN ('not_started','started_not_signed','documents_outstanding')),
  delay_days integer NOT NULL CHECK (delay_days >= 1 AND delay_days <= 365),
  channel text NOT NULL DEFAULT 'email' CHECK (channel = 'email'),
  enabled boolean NOT NULL DEFAULT false,
  subject text NOT NULL CHECK (length(btrim(subject)) > 0),
  body text NOT NULL CHECK (length(btrim(body)) > 0),
  display_order integer NOT NULL DEFAULT 0,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (broker_id, reminder_key)
);

GRANT SELECT, INSERT, UPDATE ON public.fact_find_reminders TO authenticated;
GRANT ALL ON public.fact_find_reminders TO service_role;

ALTER TABLE public.fact_find_reminders ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Brokerage manages own fact find reminders" ON public.fact_find_reminders
  FOR ALL TO authenticated
  USING (broker_id = public.get_my_broker_id((SELECT auth.uid())) OR public.is_super_admin((SELECT auth.uid())))
  WITH CHECK (broker_id = public.get_my_broker_id((SELECT auth.uid())) OR public.is_super_admin((SELECT auth.uid())));

CREATE POLICY "Staff only (partner portal retired)" ON public.fact_find_reminders
  AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_connect_staff((SELECT auth.uid())))
  WITH CHECK (public.is_connect_staff((SELECT auth.uid())));

CREATE TRIGGER fact_find_reminders_updated_at BEFORE UPDATE ON public.fact_find_reminders
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

-- Starting rows: the five default reminders for each existing brokerage, all off. Existing rows are never touched.
INSERT INTO public.fact_find_reminders (broker_id, reminder_key, name, trigger_type, delay_days, enabled, subject, body, display_order)
SELECT b.user_id, d.reminder_key, d.name, d.trigger_type, d.delay_days, false, d.subject, d.body, d.display_order
FROM (SELECT DISTINCT user_id FROM public.user_roles WHERE role IN ('broker','super_admin')) b
CROSS JOIN (VALUES
  ('day2_not_started', 'Day 2 — not started', 'not_started', 2, 1,
   'A quick nudge to get started, {{first_name}}',
   E'Hi {{first_name}},\n\nJust a friendly nudge — your fact find is ready and waiting whenever you are. It only takes a few minutes, and you can save and come back to it at any time.\n\n{{fact_find_link}}\n\nIf you have any questions, just reply to this email or give us a call.\n\nKind regards,\n{{broker_name}}\nMargin Finance'),
  ('day5_not_started', 'Day 5 — not started', 'not_started', 5, 2,
   'Your fact find is still waiting, {{first_name}}',
   E'Hi {{first_name}},\n\nWe noticed you haven''t had a chance to start your fact find yet. Completing it helps us understand your situation properly so we can look at the right options for you.\n\n{{fact_find_link}}\n\nIt only takes a few minutes, and your progress saves as you go.\n\nKind regards,\n{{broker_name}}\nMargin Finance'),
  ('day10_not_started', 'Day 10 — not started', 'not_started', 10, 3,
   'Shall we keep your file open, {{first_name}}?',
   E'Hi {{first_name}},\n\nIt''s been a little while since we sent your fact find, and we don''t want your file to go stale. If you''d still like us to help, completing it is the best next step.\n\n{{fact_find_link}}\n\nIf your plans have changed, just let us know — no problem at all.\n\nKind regards,\n{{broker_name}}\nMargin Finance'),
  ('started_not_signed', 'Started but not signed', 'started_not_signed', 3, 4,
   'You''re nearly there, {{first_name}} — just your signature to go',
   E'Hi {{first_name}},\n\nThanks for making a start on your fact find. It looks like it just needs your review and signature to finish it off.\n\n{{fact_find_link}}\n\nOnce it''s signed, we can get moving on the next steps for you.\n\nKind regards,\n{{broker_name}}\nMargin Finance'),
  ('documents_outstanding', 'Documents outstanding', 'documents_outstanding', 5, 5,
   'A few documents still outstanding, {{first_name}}',
   E'Hi {{first_name}},\n\nWe''re still waiting on a few documents to keep your application moving. You can upload them securely here:\n\n{{fact_find_link}}\n\nIf you''re having trouble finding anything, let us know and we''ll help you work through it.\n\nKind regards,\n{{broker_name}}\nMargin Finance')
) AS d(reminder_key, name, trigger_type, delay_days, display_order, subject, body)
ON CONFLICT (broker_id, reminder_key) DO NOTHING;