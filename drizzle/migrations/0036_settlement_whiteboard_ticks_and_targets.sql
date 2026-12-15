ALTER TABLE public.settlements
  ADD COLUMN IF NOT EXISTS discharge_submitted_date date,
  ADD COLUMN IF NOT EXISTS photo_gift boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS referrer_paid boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS commission_paid boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.settlements.discharge_submitted_date IS 'Whiteboard checklist: date the discharge was submitted to the outgoing lender (OFI)';
COMMENT ON COLUMN public.settlements.photo_gift IS 'Whiteboard checklist: settlement photo / gift done';
COMMENT ON COLUMN public.settlements.referrer_paid IS 'Whiteboard checklist: referrer has been paid';
COMMENT ON COLUMN public.settlements.commission_paid IS 'Whiteboard checklist: commission has been received';

CREATE INDEX IF NOT EXISTS settlements_broker_date_idx ON public.settlements (broker_id, settlement_date);

CREATE UNIQUE INDEX IF NOT EXISTS settlement_targets_broker_month_unique
  ON public.settlement_targets (broker_id, target_year, target_month)
  WHERE target_period = 'monthly' AND target_month IS NOT NULL;

CREATE POLICY "Brokers can add own targets" ON public.settlement_targets
  FOR INSERT TO authenticated
  WITH CHECK (
    ((select public.has_role((select auth.uid()), 'broker'::public.app_role)) AND broker_id = (select auth.uid()))
    OR ((select public.has_role((select auth.uid()), 'broker_staff'::public.app_role)) AND broker_id = (select public.get_my_broker_id((select auth.uid()))))
  );

CREATE POLICY "Brokers can change own targets" ON public.settlement_targets
  FOR UPDATE TO authenticated
  USING (
    ((select public.has_role((select auth.uid()), 'broker'::public.app_role)) AND broker_id = (select auth.uid()))
    OR ((select public.has_role((select auth.uid()), 'broker_staff'::public.app_role)) AND broker_id = (select public.get_my_broker_id((select auth.uid()))))
  )
  WITH CHECK (
    ((select public.has_role((select auth.uid()), 'broker'::public.app_role)) AND broker_id = (select auth.uid()))
    OR ((select public.has_role((select auth.uid()), 'broker_staff'::public.app_role)) AND broker_id = (select public.get_my_broker_id((select auth.uid()))))
  );