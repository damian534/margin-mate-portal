-- The old job calls send-document-reminders without a credential, which the function now refuses.
-- Its replacement, send-document-reminders-daily-secured (0 23 * * *), is a Lovable-managed schedule
-- held in the draft; Lovable adds its credential, so no secret or HTTP call is written here.
DO $$
BEGIN
  PERFORM cron.unschedule('send-document-reminders-daily');
EXCEPTION
  WHEN invalid_schema_name OR undefined_function THEN
    RAISE NOTICE 'No scheduler in this database: nothing to retire.';
  WHEN OTHERS THEN
    -- Only "the job is not there" is acceptable; anything else stops the migration.
    IF SQLERRM NOT LIKE 'could not find valid entry for job%' THEN RAISE; END IF;
    RAISE NOTICE 'The old document reminder job is not present: nothing to retire.';
END $$;