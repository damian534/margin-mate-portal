CREATE TABLE public.report_targets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  broker_id uuid NOT NULL,
  metric text NOT NULL CHECK (metric IN ('leads', 'lodgements', 'lodgement_value')),
  target_year integer NOT NULL CHECK (target_year BETWEEN 2000 AND 2100),
  target_month integer NOT NULL CHECK (target_month IN (1, 4, 7, 10)),
  target_amount numeric NOT NULL CHECK (target_amount > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT report_targets_one_per_quarter UNIQUE (broker_id, metric, target_year, target_month)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.report_targets TO authenticated;
GRANT ALL ON public.report_targets TO service_role;

ALTER TABLE public.report_targets ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Staff can view their brokerage report targets" ON public.report_targets
  FOR SELECT TO authenticated
  USING (public.is_connect_staff((SELECT auth.uid())) AND (broker_id = (SELECT auth.uid()) OR broker_id = public.get_my_broker_id((SELECT auth.uid())) OR public.is_super_admin((SELECT auth.uid()))));

CREATE POLICY "Brokers can add own report targets" ON public.report_targets
  FOR INSERT TO authenticated
  WITH CHECK (public.is_connect_staff((SELECT auth.uid())) AND (broker_id = (SELECT auth.uid()) OR public.is_super_admin((SELECT auth.uid()))));

CREATE POLICY "Brokers can change own report targets" ON public.report_targets
  FOR UPDATE TO authenticated
  USING (public.is_connect_staff((SELECT auth.uid())) AND (broker_id = (SELECT auth.uid()) OR public.is_super_admin((SELECT auth.uid()))))
  WITH CHECK (public.is_connect_staff((SELECT auth.uid())) AND (broker_id = (SELECT auth.uid()) OR public.is_super_admin((SELECT auth.uid()))));

CREATE POLICY "Brokers can clear own report targets" ON public.report_targets
  FOR DELETE TO authenticated
  USING (public.is_connect_staff((SELECT auth.uid())) AND (broker_id = (SELECT auth.uid()) OR public.is_super_admin((SELECT auth.uid()))));

CREATE TRIGGER report_targets_updated_at BEFORE UPDATE ON public.report_targets
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();