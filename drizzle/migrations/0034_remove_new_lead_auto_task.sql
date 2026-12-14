-- New leads no longer get an automatic "New Lead" task. Existing tasks are left exactly as they are.
DROP TRIGGER IF EXISTS trg_create_new_lead_task ON public.leads;
DROP FUNCTION IF EXISTS public.create_new_lead_task();