-- =============================================================================
-- 08_CHECK_ALL_TRAINING_ATTENDANCE.sql
-- Lists all Training attendance sessions across ALL employees so you can spot
-- unlinked (batch_id IS NULL), mismatched, or ambiguous batch records.
-- Run in Supabase SQL Editor (KVJ-Alpha).
-- =============================================================================

SELECT
  ar.work_date,
  e.first_name || ' ' || e.last_name AS employee_name,
  ws.id AS work_session_id,
  ws.work_type,
  ws.batch_id,
  b.code AS linked_batch_code,
  CASE
    WHEN ws.batch_id IS NOT NULL AND b.id IS NOT NULL THEN 'OK (linked via batch_id)'
    WHEN ws.batch_id IS NOT NULL AND b.id IS NULL THEN 'BROKEN (batch_id not found)'
    ELSE 'UNLINKED (batch_id is NULL)'
  END AS link_status,
  ws.notes,
  ws.clock_in,
  ws.clock_out
FROM public.flwdsk_work_sessions ws
JOIN public.flwdsk_attendance_records ar ON ar.id = ws.attendance_record_id
JOIN public.flwdsk_employees e ON e.id = ar.employee_id
LEFT JOIN public.flwdsk_batches b ON b.id = ws.batch_id
WHERE ar.deleted_at IS NULL
  AND ws.deleted_at IS NULL
  AND (
    ws.batch_id IS NOT NULL
    OR LOWER(COALESCE(ws.work_type, '')) LIKE '%training%'
    OR LOWER(COALESCE(ws.notes, '')) LIKE '%training%'
  )
ORDER BY ar.work_date DESC, employee_name ASC, ws.clock_in ASC;
