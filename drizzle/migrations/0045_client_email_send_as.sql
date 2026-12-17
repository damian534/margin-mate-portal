ALTER TABLE public.broker_email_settings
  ADD COLUMN client_email_send_as text NOT NULL DEFAULT 'broker'
  CONSTRAINT broker_email_settings_client_email_send_as_check CHECK (client_email_send_as IN ('broker', 'margin_finance'));
COMMENT ON COLUMN public.broker_email_settings.client_email_send_as IS 'Who reminder, documents, close-off and fact-find invitation emails present as: broker (default; a brokerage with no row is also broker) or margin_finance. Replies always go to the broker.';