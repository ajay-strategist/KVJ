-- =============================================================================
-- 13_FIX_TRAINING_CLOCKOUTS.sql
-- Fixes the 4 Training forgotten clock-outs to their confirmed IST end times.
-- Run in Supabase SQL Editor (KVJ-Alpha).
-- =============================================================================

BEGIN;

-- 1. Linto George 2026-11-18 -> 4:00 PM IST (10:30 UTC)
UPDATE public.flwdsk_work_sessions
SET
  clock_out = '2026-11-18T10:30:00Z',
  notes = COALESCE(notes, '') || ' [Corrected to 4:00 PM IST]'
WHERE id = 'ab2cd86e-a348-48b9-b036-2f8e373344d4';

UPDATE public.flwdsk_attendance_records
SET last_clock_out = '2026-11-18T10:30:00Z'
WHERE id = '7b7a2ee4-d224-47f7-a9dd-08bea0b0be30';

-- 2. Linto George 2026-11-16 -> 3:30 PM IST (10:00 UTC)
UPDATE public.flwdsk_work_sessions
SET
  clock_out = '2026-11-16T10:00:00Z',
  notes = COALESCE(notes, '') || ' [Corrected to 3:30 PM IST]'
WHERE id = '27f7f8ad-52c1-4ea8-b0d4-60c03fdd6a30';

UPDATE public.flwdsk_attendance_records
SET last_clock_out = '2026-11-16T10:00:00Z'
WHERE id = '1aae7950-0e2a-48e1-a0ed-b164fc78c5bc';

-- 3. Anoop Baiju 2026-10-23 -> 4:30 PM IST (11:00 UTC)
UPDATE public.flwdsk_work_sessions
SET
  clock_out = '2026-10-23T11:00:00Z',
  notes = COALESCE(notes, '') || ' [Corrected to 4:30 PM IST]'
WHERE id = '4e8ff4a0-385a-4561-991c-bc7295b3025f';

UPDATE public.flwdsk_attendance_records
SET last_clock_out = '2026-10-23T11:00:00Z'
WHERE id = 'ff7c7853-f045-48db-837f-43a703473f52';

-- 4. Linto George 2026-09-28 -> 4:00 PM IST (10:30 UTC)
UPDATE public.flwdsk_work_sessions
SET
  clock_out = '2026-09-28T10:30:00Z',
  notes = COALESCE(notes, '') || ' [Corrected to 4:00 PM IST]'
WHERE id = 'a80cbca6-f4ca-4b50-b5c8-6748be9b91f4';

UPDATE public.flwdsk_attendance_records
SET last_clock_out = '2026-09-28T10:30:00Z'
WHERE id = '0cf47bfd-54cd-409b-90cc-5d0bac3d59e7';

COMMIT;
