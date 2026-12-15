-- Partner portal retired (Dec 2026): a referral-partner account, or an account with no staff role, can read and write
-- no CRM data through the API. Access removal only: no row, table or column is deleted and no source field is changed.
-- Only fast rule changes run here; access is verified afterwards through the API with real sign-ins.

-- Never queue behind a busy table: give up at once instead of holding the app up.
SET LOCAL lock_timeout = '4s';

CREATE OR REPLACE FUNCTION public.is_connect_staff(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id AND role IN ('broker', 'broker_staff', 'super_admin', 'tenant_owner', 'platform_owner')
  )
$$;
REVOKE EXECUTE ON FUNCTION public.is_connect_staff(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_connect_staff(uuid) TO authenticated, service_role;

-- 2. Remove the rules that existed only for referral partners and partner company directors.
DROP POLICY IF EXISTS "Partners can view their own company" ON public.companies;
DROP POLICY IF EXISTS "Partners view competitions for their company" ON public.competitions;
DROP POLICY IF EXISTS "Partners can view files on own leads" ON public.document_request_files;
DROP POLICY IF EXISTS "Partners can view document requests on own leads" ON public.document_requests;
DROP POLICY IF EXISTS "Partners can view fact finds on own leads" ON public.fact_find_responses;
DROP POLICY IF EXISTS "Partners view applicants on own leads" ON public.lead_applicants;
DROP POLICY IF EXISTS "Partners view entities on own leads" ON public.lead_entities;
DROP POLICY IF EXISTS "Partners view entity flows on own leads" ON public.lead_entity_flows;
DROP POLICY IF EXISTS "Partners view entity roles on own leads" ON public.lead_entity_roles;
DROP POLICY IF EXISTS "Partners view finance ext on own leads" ON public.lead_finance_extensions;
DROP POLICY IF EXISTS "Partners view pre-appr conds on own leads" ON public.lead_pre_approval_conditions;
DROP POLICY IF EXISTS "Partners view pre-appr docs on own leads" ON public.lead_pre_approval_documents;
DROP POLICY IF EXISTS "Partners view pro contacts on own leads" ON public.lead_professional_contacts;
DROP POLICY IF EXISTS "Directors can view company leads" ON public.leads;
DROP POLICY IF EXISTS "Partners can insert own leads" ON public.leads;
DROP POLICY IF EXISTS "Partners can view own leads" ON public.leads;
DROP POLICY IF EXISTS "Partners view splits on own leads" ON public.loan_splits;
DROP POLICY IF EXISTS "Partners view meeting notes on own leads" ON public.meeting_notes;
DROP POLICY IF EXISTS "Partners view attachments on own leads" ON public.note_attachments;
DROP POLICY IF EXISTS "Directors can view company lead notes" ON public.notes;
DROP POLICY IF EXISTS "Partners can view notes on own leads" ON public.notes;
DROP POLICY IF EXISTS "Directors can view company profiles" ON public.profiles;
DROP POLICY IF EXISTS "Partners view note files on own leads" ON storage.objects;

-- 3. One staff-only rule on every table that has access rules (user_roles is left so an account can still read its
--    own role and be shown the staff-only notice). It is RESTRICTIVE: it can only narrow access, never widen it.
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.broker_activity;
CREATE POLICY "Staff only (partner portal retired)" ON public.broker_activity AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.broker_activity_targets;
CREATE POLICY "Staff only (partner portal retired)" ON public.broker_activity_targets AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.broker_email_settings;
CREATE POLICY "Staff only (partner portal retired)" ON public.broker_email_settings AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.client_portal_tokens;
CREATE POLICY "Staff only (partner portal retired)" ON public.client_portal_tokens AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.client_workflow_optouts;
CREATE POLICY "Staff only (partner portal retired)" ON public.client_workflow_optouts AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.client_workflow_runs;
CREATE POLICY "Staff only (partner portal retired)" ON public.client_workflow_runs AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.client_workflows;
CREATE POLICY "Staff only (partner portal retired)" ON public.client_workflows AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.companies;
CREATE POLICY "Staff only (partner portal retired)" ON public.companies AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.company_notes;
CREATE POLICY "Staff only (partner portal retired)" ON public.company_notes AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.company_reminders;
CREATE POLICY "Staff only (partner portal retired)" ON public.company_reminders AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.competitions;
CREATE POLICY "Staff only (partner portal retired)" ON public.competitions AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.contact_financials;
CREATE POLICY "Staff only (partner portal retired)" ON public.contact_financials AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.contacts;
CREATE POLICY "Staff only (partner portal retired)" ON public.contacts AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.conversation_members;
CREATE POLICY "Staff only (partner portal retired)" ON public.conversation_members AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.conversations;
CREATE POLICY "Staff only (partner portal retired)" ON public.conversations AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.document_reminder_sends;
CREATE POLICY "Staff only (partner portal retired)" ON public.document_reminder_sends AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.document_request_files;
CREATE POLICY "Staff only (partner portal retired)" ON public.document_request_files AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.document_requests;
CREATE POLICY "Staff only (partner portal retired)" ON public.document_requests AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.document_templates;
CREATE POLICY "Staff only (partner portal retired)" ON public.document_templates AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.email_campaign_sends;
CREATE POLICY "Staff only (partner portal retired)" ON public.email_campaign_sends AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.email_campaigns;
CREATE POLICY "Staff only (partner portal retired)" ON public.email_campaigns AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.email_events;
CREATE POLICY "Staff only (partner portal retired)" ON public.email_events AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.email_suppressions;
CREATE POLICY "Staff only (partner portal retired)" ON public.email_suppressions AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.esign_documents;
CREATE POLICY "Staff only (partner portal retired)" ON public.esign_documents AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.esign_events;
CREATE POLICY "Staff only (partner portal retired)" ON public.esign_events AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.esign_fields;
CREATE POLICY "Staff only (partner portal retired)" ON public.esign_fields AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.esign_signers;
CREATE POLICY "Staff only (partner portal retired)" ON public.esign_signers AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.fact_find_applicants;
CREATE POLICY "Staff only (partner portal retired)" ON public.fact_find_applicants AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.fact_find_consents;
CREATE POLICY "Staff only (partner portal retired)" ON public.fact_find_consents AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.fact_find_links;
CREATE POLICY "Staff only (partner portal retired)" ON public.fact_find_links AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.fact_find_responses;
CREATE POLICY "Staff only (partner portal retired)" ON public.fact_find_responses AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.fact_find_settings;
CREATE POLICY "Staff only (partner portal retired)" ON public.fact_find_settings AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.fact_finds;
CREATE POLICY "Staff only (partner portal retired)" ON public.fact_finds AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.invite_codes;
CREATE POLICY "Staff only (partner portal retired)" ON public.invite_codes AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.lead_addresses;
CREATE POLICY "Staff only (partner portal retired)" ON public.lead_addresses AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.lead_applicants;
CREATE POLICY "Staff only (partner portal retired)" ON public.lead_applicants AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.lead_communications;
CREATE POLICY "Staff only (partner portal retired)" ON public.lead_communications AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.lead_consents;
CREATE POLICY "Staff only (partner portal retired)" ON public.lead_consents AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.lead_entities;
CREATE POLICY "Staff only (partner portal retired)" ON public.lead_entities AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.lead_entity_flows;
CREATE POLICY "Staff only (partner portal retired)" ON public.lead_entity_flows AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.lead_entity_roles;
CREATE POLICY "Staff only (partner portal retired)" ON public.lead_entity_roles AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.lead_finance_extensions;
CREATE POLICY "Staff only (partner portal retired)" ON public.lead_finance_extensions AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.lead_pre_approval_conditions;
CREATE POLICY "Staff only (partner portal retired)" ON public.lead_pre_approval_conditions AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.lead_pre_approval_documents;
CREATE POLICY "Staff only (partner portal retired)" ON public.lead_pre_approval_documents AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.lead_professional_contacts;
CREATE POLICY "Staff only (partner portal retired)" ON public.lead_professional_contacts AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.lead_referrals;
CREATE POLICY "Staff only (partner portal retired)" ON public.lead_referrals AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.lead_sources;
CREATE POLICY "Staff only (partner portal retired)" ON public.lead_sources AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.lead_statuses;
CREATE POLICY "Staff only (partner portal retired)" ON public.lead_statuses AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.leads;
CREATE POLICY "Staff only (partner portal retired)" ON public.leads AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.lenders;
CREATE POLICY "Staff only (partner portal retired)" ON public.lenders AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.loan_splits;
CREATE POLICY "Staff only (partner portal retired)" ON public.loan_splits AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.meeting_notes;
CREATE POLICY "Staff only (partner portal retired)" ON public.meeting_notes AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.meetings;
CREATE POLICY "Staff only (partner portal retired)" ON public.meetings AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.message_attachments;
CREATE POLICY "Staff only (partner portal retired)" ON public.message_attachments AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.message_reactions;
CREATE POLICY "Staff only (partner portal retired)" ON public.message_reactions AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.messages;
CREATE POLICY "Staff only (partner portal retired)" ON public.messages AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.milestone_email_templates;
CREATE POLICY "Staff only (partner portal retired)" ON public.milestone_email_templates AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.mir_requests;
CREATE POLICY "Staff only (partner portal retired)" ON public.mir_requests AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.note_attachments;
CREATE POLICY "Staff only (partner portal retired)" ON public.note_attachments AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.notes;
CREATE POLICY "Staff only (partner portal retired)" ON public.notes AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.pinned_messages;
CREATE POLICY "Staff only (partner portal retired)" ON public.pinned_messages AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.profiles;
CREATE POLICY "Staff only (partner portal retired)" ON public.profiles AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.settlement_targets;
CREATE POLICY "Staff only (partner portal retired)" ON public.settlement_targets AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.settlements;
CREATE POLICY "Staff only (partner portal retired)" ON public.settlements AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.task_templates;
CREATE POLICY "Staff only (partner portal retired)" ON public.task_templates AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.tasks;
CREATE POLICY "Staff only (partner portal retired)" ON public.tasks AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.tenants;
CREATE POLICY "Staff only (partner portal retired)" ON public.tenants AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.tool_scenarios;
CREATE POLICY "Staff only (partner portal retired)" ON public.tool_scenarios AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.tool_visibility;
CREATE POLICY "Staff only (partner portal retired)" ON public.tool_visibility AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.wip_statuses;
CREATE POLICY "Staff only (partner portal retired)" ON public.wip_statuses AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.workflow_enrollments;
CREATE POLICY "Staff only (partner portal retired)" ON public.workflow_enrollments AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.workflow_logs;
CREATE POLICY "Staff only (partner portal retired)" ON public.workflow_logs AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.workflow_steps;
CREATE POLICY "Staff only (partner portal retired)" ON public.workflow_steps AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON public.workflows;
CREATE POLICY "Staff only (partner portal retired)" ON public.workflows AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff only (partner portal retired)" ON storage.objects;
CREATE POLICY "Staff only (partner portal retired)" ON storage.objects AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_connect_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_connect_staff((SELECT auth.uid()))));

-- 4. Invite codes: only staff and broker codes can ever be active. Existing partner codes are switched off, not deleted.
CREATE OR REPLACE FUNCTION public.invite_codes_staff_only()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF COALESCE(NEW.target_role, 'referral_partner') NOT IN ('broker', 'broker_staff') THEN
    NEW.is_active := false;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_invite_codes_staff_only ON public.invite_codes;
CREATE TRIGGER trg_invite_codes_staff_only BEFORE INSERT OR UPDATE ON public.invite_codes
  FOR EACH ROW EXECUTE FUNCTION public.invite_codes_staff_only();
UPDATE public.invite_codes SET is_active = false
  WHERE is_active AND COALESCE(target_role, 'referral_partner') NOT IN ('broker', 'broker_staff');
REVOKE EXECUTE ON FUNCTION public.get_or_create_company_invite_code(uuid) FROM PUBLIC, anon, authenticated;

-- 5. The team directory used by chat lists staff to staff only.
CREATE OR REPLACE FUNCTION public.chat_directory()
RETURNS TABLE(user_id uuid, full_name text, email text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT p.user_id, p.full_name, p.email
  FROM public.profiles p
  WHERE public.is_connect_staff(auth.uid())
    AND p.user_id IS NOT NULL
    AND p.tenant_id IS NOT NULL
    AND p.tenant_id = public.get_my_tenant_id(auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = p.user_id
        AND ur.role IN ('broker','broker_staff','super_admin','platform_owner','tenant_owner')
    )
  ORDER BY p.full_name
$function$;

-- 6. A cheap check that undoes everything if a partner invite code is somehow still active.
DO $check$
DECLARE _codes bigint;
BEGIN
  SELECT count(*) INTO _codes FROM public.invite_codes WHERE is_active AND COALESCE(target_role, 'referral_partner') NOT IN ('broker', 'broker_staff');
  IF _codes > 0 THEN RAISE EXCEPTION '% partner invite codes are still active', _codes; END IF;
END $check$;
