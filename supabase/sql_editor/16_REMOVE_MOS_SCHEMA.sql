-- =============================================================================
-- 16_REMOVE_MOS_SCHEMA.sql
-- Removes the isolated 'mos' schema and all 20 MOS Tracker tables from KVJ-Alpha.
-- Does NOT touch any tables in 'public' (flwdsk_*).
-- Run in Supabase SQL Editor (KVJ-Alpha) ONLY after backing up / moving MOS
-- to its own database.
-- =============================================================================

BEGIN;

DROP SCHEMA IF EXISTS mos CASCADE;

COMMIT;

-- Verify 'public' schema tables are intact and 'mos' schema is gone
SELECT
  table_schema,
  COUNT(*) AS table_count
FROM information_schema.tables
WHERE table_schema IN ('public', 'mos')
GROUP BY table_schema
ORDER BY table_schema;
