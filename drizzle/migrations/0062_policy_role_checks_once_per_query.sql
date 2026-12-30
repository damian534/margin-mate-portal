-- The access rules on these tables called the role checks once per row (9,334 contacts, several checks each), which starved the
-- database under load. Wrapping each check as (SELECT ...) runs it once per query. The conditions themselves are unchanged.
-- The block compares what every staff login can read before and after, and rolls everything back if anything differs.
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '100s';
SET LOCAL search_path = public;

DO $$
DECLARE
  _tables text[] := ARRAY['contacts','leads','tasks','document_requests','document_request_files','fact_finds','notes'];
  _fn text := '(has_role|is_super_admin|is_connect_staff|get_my_broker_id)\(\(SELECT auth\.uid\(\)\)(, ''[a-z_]+''::app_role)?\)';
  _p record; _u record; _t text; _q text; _c text; _pass int; _sum text; _before jsonb := '{}'; _key text;
BEGIN
  FOR _pass IN 1 .. 2 LOOP
    IF _pass = 2 THEN
      FOR _p IN SELECT tablename, policyname, qual, with_check FROM pg_policies WHERE schemaname = 'public' AND tablename = ANY(_tables) LOOP
        CONTINUE WHEN concat(_p.qual, _p.with_check) ~* 'SELECT auth\.uid\(\)';
        _q := regexp_replace(replace(_p.qual, 'auth.uid()', '(SELECT auth.uid())'), _fn, '(SELECT public.\1(auth.uid()\2))', 'g');
        _c := regexp_replace(replace(_p.with_check, 'auth.uid()', '(SELECT auth.uid())'), _fn, '(SELECT public.\1(auth.uid()\2))', 'g');
        IF _q IS DISTINCT FROM _p.qual OR _c IS DISTINCT FROM _p.with_check THEN
          EXECUTE format('ALTER POLICY %I ON public.%I', _p.policyname, _p.tablename) || COALESCE(' USING (' || _q || ')', '') || COALESCE(' WITH CHECK (' || _c || ')', '');
        END IF;
      END LOOP;
    END IF;
    FOR _u IN SELECT user_id FROM public.user_roles GROUP BY user_id
              HAVING bool_or(role <> 'referral_partner') OR user_id = (SELECT min(user_id::text)::uuid FROM public.user_roles WHERE role = 'referral_partner') LOOP
      PERFORM set_config('request.jwt.claims', json_build_object('sub', _u.user_id, 'role', 'authenticated')::text, true);
      PERFORM set_config('role', 'authenticated', true);
      FOREACH _t IN ARRAY _tables LOOP
        EXECUTE format('SELECT count(*) || '':'' || COALESCE(md5(string_agg(id::text, '','' ORDER BY id)), '''') FROM public.%I', _t) INTO _sum;
        _key := _u.user_id::text || ' ' || _t;
        IF _pass = 1 THEN _before := _before || jsonb_build_object(_key, _sum);
        ELSIF _before ->> _key IS DISTINCT FROM _sum THEN PERFORM set_config('role', 'none', true); RAISE EXCEPTION 'Access would change on %: nothing was applied.', _t;
        END IF;
      END LOOP;
      PERFORM set_config('role', 'none', true);
    END LOOP;
  END LOOP;
  PERFORM set_config('request.jwt.claims', '', true);
END $$;