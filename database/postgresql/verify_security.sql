-- CampusConnect Digital ERP — Security Verification Queries
-- Run these read-only queries in Supabase SQL Editor after applying 004 & 005.

-- 1. Verify RLS is enabled on all tables in `public` (expected: 0 rows with rowsecurity = false)
SELECT tablename, rowsecurity
FROM pg_tables
WHERE schemaname = 'public'
ORDER BY tablename;

-- 2. Verify no unintended permissive policies exist for anon or authenticated
SELECT schemaname, tablename, policyname, roles, cmd
FROM pg_policies
WHERE schemaname = 'public';

-- 3. Verify no table grants remain for PUBLIC, anon, or authenticated
SELECT table_schema, table_name, grantee, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND grantee IN ('PUBLIC', 'anon', 'authenticated');
