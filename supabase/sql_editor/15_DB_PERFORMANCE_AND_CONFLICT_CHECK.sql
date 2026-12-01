-- =============================================================================
-- 15_DB_PERFORMANCE_AND_CONFLICT_CHECK.sql
-- Run in Supabase SQL Editor (KVJ-Alpha) to diagnose delays & contention
-- between flwdsk_* tables and the new mos* application tables.
-- =============================================================================

-- 1. Check active connections, waiting locks, and slow running queries
SELECT
  pid,
  usename,
  application_name,
  state,
  wait_event_type,
  wait_event,
  EXTRACT(EPOCH FROM (now() - query_start))::numeric(10,2) AS running_seconds,
  LEFT(query, 180) AS query_preview
FROM pg_stat_activity
WHERE datname = current_database()
  AND pid <> pg_backend_pid()
ORDER BY running_seconds DESC NULLS LAST;

-- 2. Check table sizes & full-table scans (seq_scan) for flwdsk_* and mos* tables
SELECT
  relname AS table_name,
  n_live_tup AS live_rows,
  seq_scan AS full_table_scans,
  idx_scan AS index_scans,
  n_dead_tup AS dead_rows,
  pg_size_pretty(pg_total_relation_size(relid)) AS total_size
FROM pg_stat_user_tables
WHERE schemaname = 'public'
  AND (relname LIKE 'flwdsk_%' OR relname LIKE 'mos%')
ORDER BY seq_scan DESC, n_live_tup DESC;

-- 3. Check if auth.users has shared triggers firing for both apps
SELECT
  tgname AS trigger_name,
  proname AS function_name,
  tgenabled
FROM pg_trigger t
JOIN pg_proc p ON p.oid = t.tgfoid
JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'auth'
  AND c.relname = 'users'
  AND NOT t.tgisinternal;

-- 4. Check which tables are in supabase_realtime publication
SELECT schemaname, tablename
FROM pg_publication_tables
WHERE pubname = 'supabase_realtime'
ORDER BY tablename;
