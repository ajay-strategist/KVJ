-- =============================================================================
-- 11_CHECK_ENTIRE_ATTENDANCE.sql
-- Full attendance audit across ALL employees and ALL work types (Office, WFH,
-- Training, Marketing, etc.). Issues/anomalies float to the top.
-- Run in Supabase SQL Editor (KVJ-Alpha).
-- =============================================================================

WITH dup_dates AS (
  SELECT employee_id, work_date
  FROM public.flwdsk_attendance_records
  WHERE deleted_at IS NULL
  GROUP BY employee_id, work_date
  HAVING COUNT(*) > 1
)
SELECT
  CASE
    WHEN dd.employee_id IS NOT NULL THEN 'DUPLICATE_ATTENDANCE_DATE'
    WHEN ws.id IS NULL AND ar.first_clock_in IS NOT NULL THEN 'NO_WORK_SESSION_ROW'
    WHEN ws.id IS NOT NULL AND ws.clock_out IS NULL AND ar.work_date < CURRENT_DATE THEN 'UNCLOSED_PAST_SESSION'
    WHEN ws.id IS NOT NULL AND ws.clock_out IS NOT NULL AND ws.clock_out <= ws.clock_in THEN 'INVALID_CLOCK_OUT_BEFORE_IN'
    WHEN ws.id IS NOT NULL AND ws.clock_out IS NOT NULL AND EXTRACT(EPOCH FROM (ws.clock_out - ws.clock_in)) / 3600.0 > 16 THEN 'OVER_16_HOURS_SESSION'
    WHEN (LOWER(COALESCE(ws.work_type, '')) LIKE '%training%' OR LOWER(COALESCE(ws.notes, '')) LIKE '%training%')
         AND (ws.batch_id IS NULL OR b.id IS NULL) THEN 'UNLINKED_TRAINING_BATCH'
    ELSE 'OK'
  END AS audit_flag,
  ar.work_date,
  e.first_name || ' ' || e.last_name AS employee_name,
  ar.status AS record_status,
  ws.work_type,
  b.code AS linked_batch_code,
  ws.clock_in,
  ws.clock_out,
  ROUND((EXTRACT(EPOCH FROM (ws.clock_out - ws.clock_in)) / 3600.0)::numeric, 2) AS session_hours,
  ar.total_break_minutes,
  ws.notes,
  ar.id AS attendance_record_id,
  ws.id AS work_session_id
FROM public.flwdsk_attendance_records ar
JOIN public.flwdsk_employees e ON e.id = ar.employee_id
LEFT JOIN public.flwdsk_work_sessions ws ON ws.attendance_record_id = ar.id AND ws.deleted_at IS NULL
LEFT JOIN public.flwdsk_batches b ON b.id = ws.batch_id
LEFT JOIN dup_dates dd ON dd.employee_id = ar.employee_id AND dd.work_date = ar.work_date
WHERE ar.deleted_at IS NULL
ORDER BY
  CASE
    WHEN dd.employee_id IS NOT NULL
      OR (ws.id IS NULL AND ar.first_clock_in IS NOT NULL)
      OR (ws.id IS NOT NULL AND ws.clock_out IS NULL AND ar.work_date < CURRENT_DATE)
      OR (ws.id IS NOT NULL AND ws.clock_out IS NOT NULL AND ws.clock_out <= ws.clock_in)
      OR (ws.id IS NOT NULL AND ws.clock_out IS NOT NULL AND EXTRACT(EPOCH FROM (ws.clock_out - ws.clock_in)) / 3600.0 > 16)
      OR ((LOWER(COALESCE(ws.work_type, '')) LIKE '%training%' OR LOWER(COALESCE(ws.notes, '')) LIKE '%training%') AND (ws.batch_id IS NULL OR b.id IS NULL))
    THEN 0
    ELSE 1
  END ASC,
  ar.work_date DESC,
  employee_name ASC,
  ws.clock_in ASC;
