ALTER TABLE public.document_requests ADD COLUMN rejected_copies_before timestamptz;
COMMENT ON COLUMN public.document_requests.rejected_copies_before IS 'Files uploaded at or before this moment were rejected and then replaced by a newer upload. Set by trigger only; read by the lender pack.';

CREATE OR REPLACE FUNCTION public.note_rejected_copies()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  -- Only a new upload after the rejection replaces the older copies. Undoing a rejection, or approving the same file after all, does not.
  IF OLD.reviewed_at IS NOT NULL AND NEW.uploaded_at > OLD.reviewed_at THEN
    NEW.rejected_copies_before := OLD.reviewed_at;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER trg_note_rejected_copies BEFORE UPDATE OF status ON public.document_requests
FOR EACH ROW WHEN (OLD.status = 'rejected' AND NEW.status IS DISTINCT FROM OLD.status)
EXECUTE FUNCTION public.note_rejected_copies();