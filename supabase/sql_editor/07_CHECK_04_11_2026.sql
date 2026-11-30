-- =============================================================================
-- 07_CHECK_04_11_2026.sql
-- Diagnostic & fix script for Ajay Thomas's 2026-11-04 attendance session
-- Run in Supabase SQL Editor (KVJ-Alpha)
-- =============================================================================

-- 1. Inspect Ajay Thomas's attendance record & work sessions on 2026-11-04
SELECT
  ar.id AS attendance_record_id,
  ar.work_date,
  e.first_name || ' ' || e.last_name AS employee_name,
  ws.id AS work_session_id,
  ws.work_type,
  ws.batch_id,
  b.code AS linked_batch_code,
  b.training_name AS linked_course,
  ws.notes,
  ws.clock_in,
  ws.clock_out
FROM public.flwdsk_attendance_records ar
JOIN public.flwdsk_employees e ON e.id = ar.employee_id
LEFT JOIN public.flwdsk_work_sessions ws ON ws.attendance_record_id = ar.id AND ws.deleted_at IS NULL
LEFT JOIN public.flwdsk_batches b ON b.id = ws.batch_id
WHERE ar.work_date = '2026-11-04'
  AND ar.deleted_at IS NULL
  AND LOWER(e.first_name || ' ' || e.last_name) LIKE '%ajay%';

-- 2. List all SJCET batches in flwdsk_batches so you can pick the correct batch id
SELECT id, code, program, academic_year, batch_no, training_name, start_date, end_date
FROM public.flwdsk_batches
WHERE deleted_at IS NULL
  AND (UPPER(COALESCE(college, '')) LIKE '%SJCET%' OR UPPER(COALESCE(code, '')) LIKE '%SJCET%')
ORDER BY code;

-- 3. (Optional) Once you confirm the correct batch ID from Step 2,
--    replace <CORRECT_BATCH_UUID> and <WORK_SESSION_UUID> below and run:
-- UPDATE public.flwdsk_work_sessions ws
-- SET
--   batch_id = '<CORRECT_BATCH_UUID>',
--   work_type = 'Training: ' || (SELECT code FROM public.flwdsk_batches WHERE id = '<CORRECT_BATCH_UUID>')
-- WHERE ws.id = '<WORK_SESSION_UUID>';
