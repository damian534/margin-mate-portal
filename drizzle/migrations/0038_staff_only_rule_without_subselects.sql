-- The staff-only rule added in 0037 wrapped its check in sub-selects. On a table whose own rules look the table up
-- again (profiles does, to stop someone changing their own director or broker fields), that made every save fail with
-- "infinite recursion detected in policy". The same check is now written without sub-selects, on every table, so each
-- table's rules behave for staff exactly as they did before 0037. Who is allowed is unchanged: staff roles only.
SET LOCAL lock_timeout = '4s';

ALTER POLICY "Staff only (partner portal retired)" ON public.broker_activity
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.broker_activity_targets
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.broker_email_settings
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.client_portal_tokens
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.client_workflow_optouts
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.client_workflow_runs
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.client_workflows
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.companies
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.company_notes
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.company_reminders
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.competitions
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.contact_financials
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.contacts
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.conversation_members
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.conversations
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.document_reminder_sends
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.document_request_files
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.document_requests
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.document_templates
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.email_campaign_sends
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.email_campaigns
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.email_events
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.email_suppressions
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.esign_documents
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.esign_events
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.esign_fields
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.esign_signers
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.fact_find_applicants
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.fact_find_consents
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.fact_find_links
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.fact_find_responses
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.fact_find_settings
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.fact_finds
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.invite_codes
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.lead_addresses
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.lead_applicants
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.lead_communications
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.lead_consents
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.lead_entities
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.lead_entity_flows
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.lead_entity_roles
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.lead_finance_extensions
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.lead_pre_approval_conditions
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.lead_pre_approval_documents
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.lead_professional_contacts
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.lead_referrals
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.lead_sources
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.lead_statuses
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.leads
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.lenders
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.loan_splits
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.meeting_notes
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.meetings
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.message_attachments
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.message_reactions
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.messages
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.milestone_email_templates
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.mir_requests
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.note_attachments
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.notes
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.pinned_messages
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.profiles
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.settlement_targets
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.settlements
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.task_templates
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.tasks
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.tenants
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.tool_scenarios
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.tool_visibility
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.wip_statuses
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.workflow_enrollments
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.workflow_logs
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.workflow_steps
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON public.workflows
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
ALTER POLICY "Staff only (partner portal retired)" ON storage.objects
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));
