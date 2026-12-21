REVOKE ALL ON public.commission_books, public.commission_access_grants, public.commission_statements, public.commission_rows,
  public.commission_loan_months, public.commission_periods, public.commission_audit FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.commission_books, public.commission_access_grants, public.commission_statements, public.commission_rows,
  public.commission_loan_months, public.commission_periods, public.commission_audit TO authenticated;