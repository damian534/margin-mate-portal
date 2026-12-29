-- The Day 12 "file closed" email is signed by the team, not Corina. Only that sign-off block is replaced; a row without
-- the exact block (already changed, or reworded by hand) is not matched, so running this again does nothing.
UPDATE public.fact_find_reminders
SET body = replace(
  body,
  E'Kind regards,\nCorina Spiteri\nExecutive Assistant\nEmail sent on behalf of {{broker_name}}\nMargin Finance',
  E'Kind regards,\nThe Margin Finance team'
)
WHERE reminder_key = 'close_off_final'
  AND position(E'Kind regards,\nCorina Spiteri\nExecutive Assistant\nEmail sent on behalf of {{broker_name}}\nMargin Finance' IN body) > 0;
