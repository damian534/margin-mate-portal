# Tasks section

- Date groups, chip counts, snooze dates and the Acquire/Mortgage split live in src/lib/taskTriage.ts and use Melbourne calendar days, so every task view agrees and the rules stay testable.
- Row actions reach the list, board and day views through TaskActionsContext (TaskQuickActions renders nothing without it), so each view needs one line rather than its own handlers.
- Stage moves call the CRM's own stage handler passed in by AdminCRM, so boards and settlement rules stay in step; never write wip_status directly when that handler is present.
- Sending a lead to a workflow calls the enroll_lead_in_workflow database function; enrolment tables are read-only to signed-in users.
- Sample (preview) mode changes local state only and never calls the backend.
