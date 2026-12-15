CREATE UNIQUE INDEX IF NOT EXISTS settlement_targets_broker_quarter_unique
  ON public.settlement_targets (broker_id, target_year, target_month)
  WHERE target_period = 'quarterly' AND target_month IS NOT NULL;

ALTER TABLE public.settlement_targets
  ADD CONSTRAINT settlement_targets_quarter_start_month
  CHECK (target_period <> 'quarterly' OR target_month IN (1, 4, 7, 10));

CREATE POLICY "Brokers can clear own targets" ON public.settlement_targets
  FOR DELETE TO authenticated
  USING (
    ((select public.has_role((select auth.uid()), 'broker'::public.app_role)) AND broker_id = (select auth.uid()))
    OR ((select public.has_role((select auth.uid()), 'broker_staff'::public.app_role)) AND broker_id = (select public.get_my_broker_id((select auth.uid()))))
  );

COMMENT ON COLUMN public.settlement_targets.target_month IS 'For target_period = quarterly: the first month of the calendar quarter (1, 4, 7 or 10), with target_year the calendar year. Monthly targets are no longer used by the Settlements page.';
COMMENT ON COLUMN public.settlements.photo_gift IS 'DEPRECATED: Photo / Gift was removed from the Settlements Whiteboard on 15 Dec 2026. Kept for history; no longer read or written.';