UPDATE public.fact_find_reminders SET name = $w$Started but not finished$w$ WHERE reminder_key = 'started_not_signed' AND name = $w$Started but not signed$w$;
UPDATE public.fact_find_reminders SET subject = $w$You're nearly there, {{first_name}} — just a few details to go$w$ WHERE reminder_key = 'started_not_signed' AND subject = $w$You're nearly there, {{first_name}} — just your signature to go$w$;
UPDATE public.fact_find_reminders SET body = $w$Hi {{first_name}},

Thanks for making a start on your fact find. It looks like there are just a few details left before you can submit it.

{{fact_find_link}}

Once it's submitted, we can get moving on the next steps for you.

Kind regards,
{{broker_name}}
Margin Finance$w$ WHERE reminder_key = 'started_not_signed' AND body = $w$Hi {{first_name}},

Thanks for making a start on your fact find. It looks like it just needs your review and signature to finish it off.

{{fact_find_link}}

Once it's signed, we can get moving on the next steps for you.

Kind regards,
{{broker_name}}
Margin Finance$w$;
UPDATE public.fact_find_reminders SET name = $w$Day 10 — close-off warning$w$ WHERE reminder_key = 'close_off_warning' AND name = $w$Close-off warning$w$;
UPDATE public.fact_find_reminders SET body = $w$Hi {{first_name}},

I've reached out via phone and email a few times to check in on your progress with providing us with the information required to assist you with your finance application.

Your fact find has not been finished yet. Please complete and submit it by {{close_date}}. If it is not finished by then, I will be closing off your file.

{{fact_find_link}}

If you need more time or would like a hand with it, please let me know before then.

Thank you

Kind regards,
Corina Spiteri
Executive Assistant
Email sent on behalf of {{broker_name}}
Margin Finance$w$ WHERE reminder_key = 'close_off_warning' AND body = $w$Hi {{first_name}},

I've reached out via phone and email a few times to check in on your progress with providing us with the documentation required to assist you with your finance application.

If I don't hear back from you by {{close_date}}, I will be closing off your file.

If you'd like to continue, please let me know, and I'll gladly reopen it and assist with the next steps.

Thank you

Kind regards,
Corina Spiteri
Executive Assistant
Email sent on behalf of {{broker_name}}
Margin Finance$w$;
UPDATE public.fact_find_reminders SET name = $w$Day 12 — file closed$w$ WHERE reminder_key = 'close_off_final' AND name = $w$Close-off final — closes the file$w$;
UPDATE public.fact_find_reminders SET subject = $w$Your File Has Been Closed$w$ WHERE reminder_key = 'close_off_final' AND subject = $w$We Are Closing Off Your File$w$;
UPDATE public.fact_find_reminders SET body = $w$Hi {{first_name}},

I've reached out via phone and email a few times to check in on your progress with providing us with the information required to assist you with your finance application.

As I haven't heard back and the deadline has now passed, your file has been closed.

If you'd like to continue, please let me know, and I'll gladly reopen it and assist with the next steps.

Thank you

Kind regards,
Corina Spiteri
Executive Assistant
Email sent on behalf of {{broker_name}}
Margin Finance$w$ WHERE reminder_key = 'close_off_final' AND body = $w$Hi {{first_name}},

I've reached out via phone and email a few times to check in on your progress with providing us with the documentation required to assist you with your finance application.

As I haven't heard back, we'll be closing your file for now.

If you'd like to continue, please let me know, and I'll gladly reopen it and assist with the next steps.

Thank you

Kind regards,
Corina Spiteri
Executive Assistant
Email sent on behalf of {{broker_name}}
Margin Finance$w$;
UPDATE public.fact_find_reminders SET name = $w$Day 7 — not started$w$ WHERE reminder_key = 'day10_not_started' AND name = $w$Day 10 — not started$w$ AND delay_days = 10;
UPDATE public.fact_find_reminders SET delay_days = 7 WHERE reminder_key = 'day10_not_started' AND delay_days = 10 AND name = $w$Day 7 — not started$w$;
UPDATE public.fact_find_reminders SET delay_days = 10 WHERE reminder_key = 'close_off_warning' AND delay_days = 14;
UPDATE public.fact_find_reminders SET grace_days = 2 WHERE reminder_key = 'close_off_warning' AND grace_days = 7;
UPDATE public.fact_find_reminders SET delay_days = 2 WHERE reminder_key = 'close_off_final' AND delay_days = 7;
UPDATE public.fact_find_reminders SET enabled = true WHERE reminder_key IN ('close_off_warning', 'close_off_final') AND broker_id = '88fa4fe4-2468-4665-8c52-a658582d78cc';
