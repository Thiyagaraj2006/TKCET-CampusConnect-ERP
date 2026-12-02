-- CampusConnect Digital ERP — Rollback SQL for 004_enable_rls.sql
-- Only run if you need to revert RLS changes.

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I DISABLE ROW LEVEL SECURITY', r.tablename);
  END LOOP;
END
$$;
