-- Same rule as every other table: staff only, as a restrictive policy.
CREATE POLICY "Staff only (partner portal retired)" ON public.fact_find_reminder_log AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_connect_staff(auth.uid())) WITH CHECK (public.is_connect_staff(auth.uid()));