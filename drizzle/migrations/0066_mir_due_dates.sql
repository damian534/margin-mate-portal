ALTER TABLE public.mir_requests ADD COLUMN due_date date;
COMMENT ON COLUMN public.mir_requests.due_date IS 'When the lender needs the documents (a Melbourne calendar date). Null: no date.';

ALTER TABLE public.document_reminder_sends ADD COLUMN mir_request_id uuid REFERENCES public.mir_requests(id) ON DELETE SET NULL, ADD COLUMN mir_due_date date;
COMMENT ON COLUMN public.document_reminder_sends.mir_request_id IS 'Set on a lender due-date reminder; day_offset is then days until due as a negative number (-2) or 0 on the day.';
-- One reminder per person, per lender request, per stage, per due date: an overlapping run cannot send twice, and a moved date starts afresh.
CREATE UNIQUE INDEX document_reminder_sends_mir_once ON public.document_reminder_sends (mir_request_id, mir_due_date, day_offset, lower(recipient_email), lower(coalesce(recipient_name, ''))) WHERE mir_request_id IS NOT NULL;

-- A lender request is a person's decision: the assistant's account may not make or change one.
CREATE TRIGGER trg_assistant_mir_requests BEFORE INSERT OR UPDATE OR DELETE ON public.mir_requests FOR EACH ROW EXECUTE FUNCTION public.refuse_onboarding_assistant();