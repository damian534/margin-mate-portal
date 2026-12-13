-- Private PDF attachments for workflow email steps. Folder = the brokerage's broker id.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'workflow_attachments_read') THEN
    CREATE POLICY workflow_attachments_read ON storage.objects FOR SELECT TO authenticated USING (
      bucket_id = 'workflow-attachments' AND (
        public.is_super_admin(auth.uid())
        OR (public.has_role(auth.uid(), 'broker'::public.app_role) AND (storage.foldername(name))[1] = auth.uid()::text)
        OR (public.has_role(auth.uid(), 'broker_staff'::public.app_role) AND (storage.foldername(name))[1] = public.get_my_broker_id(auth.uid())::text)
      ));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'workflow_attachments_insert') THEN
    CREATE POLICY workflow_attachments_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (
      bucket_id = 'workflow-attachments' AND (
        public.is_super_admin(auth.uid())
        OR (public.has_role(auth.uid(), 'broker'::public.app_role) AND (storage.foldername(name))[1] = auth.uid()::text)
      ));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'workflow_attachments_delete') THEN
    CREATE POLICY workflow_attachments_delete ON storage.objects FOR DELETE TO authenticated USING (
      bucket_id = 'workflow-attachments' AND (
        public.is_super_admin(auth.uid())
        OR (public.has_role(auth.uid(), 'broker'::public.app_role) AND (storage.foldername(name))[1] = auth.uid()::text)
      ));
  END IF;
END $$;

-- Pre-Call Show-Up: a 15-minute wait and the Pre-Call Guide email go in straight after the confirmation email.
-- Safe to re-run: existing steps only move down while the new steps are not there yet.
UPDATE public.workflow_steps SET position = position + 2
WHERE workflow_id = 'a1000000-0000-4000-8000-000000000002' AND position >= 1
  AND NOT EXISTS (SELECT 1 FROM public.workflow_steps WHERE id = 'a2000000-0000-4000-8000-000000000021');

INSERT INTO public.workflow_steps (id, workflow_id, position, type, config) VALUES
  ('a2000000-0000-4000-8000-000000000021', 'a1000000-0000-4000-8000-000000000002', 1, 'wait', '{"amount": 15, "unit": "minutes"}'::jsonb),
  ('a2000000-0000-4000-8000-000000000022', 'a1000000-0000-4000-8000-000000000002', 2, 'email', jsonb_build_object(
    'subject', 'Your Margin Acquire Pre-Call Guide and recent results',
    'body', $body$Hi {{first_name}},

I've attached our 2-page Margin Acquire Pre-Call Guide. It covers what we'll walk through on your Property Strategy Call, plus 8 recent Victorian homes we secured under guide, averaging $40.5k under guide.

Have a quick skim before {{call_time}}. If you already have 1–2 suburbs or a listing in mind, just hit reply and we'll pull the numbers before we jump on.

{{broker_name}}
Margin$body$,
    'attachments', jsonb_build_array(jsonb_build_object(
      'name', 'Margin-Acquire-Pre-Call-Guide.pdf', 'bucket', 'workflow-attachments',
      'path', 'margin-acquire/Margin-Acquire-Pre-Call-Guide.pdf', 'contentType', 'application/pdf'))))
ON CONFLICT (id) DO NOTHING;