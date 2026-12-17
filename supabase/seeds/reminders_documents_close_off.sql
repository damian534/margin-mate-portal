-- Starting rows for the Documents and Close Off reminders (18 Dec 2026): four new reminders for each existing
-- brokerage, all off. Rows that already exist — the five fact find reminders and any edits — are never touched.
INSERT INTO public.fact_find_reminders (broker_id, reminder_key, name, trigger_type, delay_days, grace_days, enabled, subject, body, display_order)
SELECT b.user_id, d.reminder_key, d.name, d.trigger_type, d.delay_days, d.grace_days, false, d.subject, d.body, d.display_order
FROM (SELECT DISTINCT user_id FROM public.user_roles WHERE role IN ('broker','super_admin')) b
CROSS JOIN (VALUES
  ('documents_none_uploaded', E'Documents requested — none uploaded yet', 'documents_none_uploaded', 3, NULL::integer, 6,
   E'A quick reminder about your documents, {{first_name}}',
   E'Hi {{first_name}},\n\nJust a friendly reminder about the documents we requested for your finance application — we haven''t received any just yet.\n\nWe still need:\n{{documents_outstanding}}\n\nYou can upload them securely here:\n\n{{fact_find_link}}\n\nIf you''re having trouble finding anything, just reply to this email or give us a call and we''ll help you work through it.\n\nKind regards,\n{{broker_name}}\nMargin Finance'),
  ('documents_partial', E'Documents partially uploaded', 'documents_partial', 7, NULL::integer, 7,
   E'Thanks for uploading — a few documents still to go, {{first_name}}',
   E'Hi {{first_name}},\n\nThanks for the documents you''ve uploaded so far. There are still a few outstanding before we can keep your application moving:\n\n{{documents_outstanding}}\n\nYou can upload the rest securely here:\n\n{{fact_find_link}}\n\nIf anything on the list is tricky to get hold of, let us know and we''ll help you work through it.\n\nKind regards,\n{{broker_name}}\nMargin Finance'),
  ('close_off_warning', E'Close-off warning', 'close_off_warning', 14, 7::integer, 8,
   E'We Haven''t Heard From You',
   E'Hi {{first_name}},\n\nI''ve reached out via phone and email a few times to check in on your progress with providing us with the documentation required to assist you with your finance application.\n\nIf I don''t hear back from you by {{close_date}}, I will be closing off your file.\n\nIf you''d like to continue, please let me know, and I''ll gladly reopen it and assist with the next steps.\n\nThank you\n\nKind regards,\nCorina Spiteri\nExecutive Assistant\nEmail sent on behalf of {{broker_name}}\nMargin Finance'),
  ('close_off_final', E'Close-off final — closes the file', 'close_off_final', 7, NULL::integer, 9,
   E'We Are Closing Off Your File',
   E'Hi {{first_name}},\n\nI''ve reached out via phone and email a few times to check in on your progress with providing us with the documentation required to assist you with your finance application.\n\nAs I haven''t heard back, we''ll be closing your file for now.\n\nIf you''d like to continue, please let me know, and I''ll gladly reopen it and assist with the next steps.\n\nThank you\n\nKind regards,\nCorina Spiteri\nExecutive Assistant\nEmail sent on behalf of {{broker_name}}\nMargin Finance')
) AS d(reminder_key, name, trigger_type, delay_days, grace_days, display_order, subject, body)
ON CONFLICT (broker_id, reminder_key) DO NOTHING;
