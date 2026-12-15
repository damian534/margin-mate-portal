# Backend function rules
- Calendly accepts a fixed event-type list plus optional secret extras (exact) and known slugs; {{booking_link}} comes from the workflow entry filter via bookingLinkForWorkflow.
- Staff only: any function that uses the service key on behalf of a signed-in caller, or sends email, calls callerIsStaff (_shared/staffOnly.ts) before reading the request; partner and no-role accounts get 403. company-leaderboard and notify-partner stay inert.
- Database: every table with access rules carries the RESTRICTIVE policy "Staff only (partner portal retired)", written as plain public.is_connect_staff(auth.uid()) with no sub-select (a sub-select makes self-referencing tables such as profiles fail with policy recursion). Add it to each new table; user_roles is the one exception.
- Migrations run on the live database: only quick statements with SET LOCAL lock_timeout, never a long check or loop inside one; verify afterwards through the API.
