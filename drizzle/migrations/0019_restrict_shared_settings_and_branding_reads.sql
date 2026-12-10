CREATE OR REPLACE FUNCTION public.has_any_role(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id)
$$;
REVOKE ALL ON FUNCTION public.has_any_role(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_any_role(uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS "Anyone authenticated can view lead_sources" ON public.lead_sources;
CREATE POLICY "Connect users can view lead sources" ON public.lead_sources
  FOR SELECT TO authenticated USING (public.has_any_role(auth.uid()));

DROP POLICY IF EXISTS "Anyone authenticated can view statuses" ON public.lead_statuses;
CREATE POLICY "Connect users can view lead statuses" ON public.lead_statuses
  FOR SELECT TO authenticated USING (public.has_any_role(auth.uid()));

DROP POLICY IF EXISTS "Anyone authenticated can view wip statuses" ON public.wip_statuses;
CREATE POLICY "Connect users can view wip statuses" ON public.wip_statuses
  FOR SELECT TO authenticated USING (public.has_any_role(auth.uid()));

DROP POLICY IF EXISTS "Authenticated users can read tool visibility" ON public.tool_visibility;
CREATE POLICY "Connect users can read tool visibility" ON public.tool_visibility
  FOR SELECT TO authenticated USING (public.has_any_role(auth.uid()));

DROP POLICY IF EXISTS "Anyone can read tenant branding files" ON storage.objects;
CREATE POLICY "Tenant members can read branding files" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'tenant-branding'
    AND (
      public.is_super_admin(auth.uid())
      OR public.is_platform_owner(auth.uid())
      OR (storage.foldername(name))[1] = (public.get_my_tenant_id(auth.uid()))::text
    )
  );