SET LOCAL lock_timeout = '5s';

CREATE TABLE public.phone_verification_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('send', 'check')),
  phone_hash text NOT NULL,
  ip_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX phone_verification_attempts_phone_idx ON public.phone_verification_attempts (phone_hash, kind, created_at);
CREATE INDEX phone_verification_attempts_ip_idx ON public.phone_verification_attempts (ip_hash, kind, created_at);

-- Service role only: RLS is on with no policies, and no other role is granted access.
REVOKE ALL ON public.phone_verification_attempts FROM anon, authenticated;
GRANT ALL ON public.phone_verification_attempts TO service_role;
ALTER TABLE public.phone_verification_attempts ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE public.phone_verification_attempts IS 'Rate-limit log for SMS code verification on the Acquire enquiry form. Hashed values only; service role only.';