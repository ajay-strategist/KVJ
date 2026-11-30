-- =============================================================================
-- 14_COMBINED_ATTENDANCE_FIX.sql
-- Combines 12 + 13 into a single transaction:
--   1. Links remaining confirmed Training sessions (SJCET, Christ 2 BCom Aided, Aug MIM 1 MBA)
--   2. Soft-deletes Anoop's duplicate 2026-08-07 session
--   3. Caps the 4 Office forgotten/unclosed sessions to 5:30 PM IST (12:00 UTC)
--   4. Fixes the 4 Training forgotten clock-outs to their confirmed IST end times
-- Run in Supabase SQL Editor (KVJ-Alpha).
-- =============================================================================

BEGIN;

-- 1. Anoop 2026-11-11: SJCET - 2 MBA - 2026-2027 - Batch 1 - Data Analytics
UPDATE public.flwdsk_work_sessions
SET
  batch_id = '2db0b548-5f25-4dde-bf1b-c4e415e5558c',
  work_type = 'Training: SJCET - 2 MBA - 2026-2027 - Batch 1 - Data Analytics'
WHERE id = '8003ff3d-984c-4fa5-a1c7-8174ce627541'
  AND batch_id IS NULL;

-- 2. Linto 2026-09-14 & 2026-08-05: CHRIST - 2 BCom Aided - 2026-2027 - Batch 1 - Power BI
UPDATE public.flwdsk_work_sessions
SET
  batch_id = '5fb4617d-1c98-48e3-94b2-faf6bee7bcb6',
  work_type = 'Training: CHRIST - 2 BCom Aided - 2026-2027 - Batch 1 - Power BI'
WHERE id IN ('34edfab0-e7f1-4d46-989a-c13203e5e410', '19e2d659-0bfb-4174-8258-9a602340bf87')
  AND batch_id IS NULL;

-- 3. Aug 2026 MIM - 1 MBA Batch 1 -> Business Analytics
UPDATE public.flwdsk_work_sessions ws
SET
  batch_id = b.id,
  work_type = 'Training: ' || b.code
FROM public.flwdsk_batches b
WHERE ws.id IN ('bd0d9e52-25a9-47d6-bb30-d2d6591d8ec2', '866e9954-4ba8-43a7-8cf2-b71b70951137')
  AND ws.batch_id IS NULL
  AND b.deleted_at IS NULL
  AND b.code = 'MIM - 1 MBA - 2026-2027 - Batch 1 - Business Analytics';

-- 4. Aug 2026 MIM - 1 MBA Batch 2 -> Business Analytics
UPDATE public.flwdsk_work_sessions ws
SET
  batch_id = b.id,
  work_type = 'Training: ' || b.code
FROM public.flwdsk_batches b
WHERE ws.id IN (
    '64c33b04-af0e-4e48-b44c-a11249a56a97',
    'aba13f3c-86cc-4df6-b054-f4a4df84f34d',
    '22cb8162-a210-4de2-922e-497f6827a8b8'
  )
  AND ws.batch_id IS NULL
  AND b.deleted_at IS NULL
  AND b.code = 'MIM - 1 MBA - 2026-2027 - Batch 2 - Business Analytics';

-- 5. Aug 2026 MIM - 1 MBA Batch 3 -> Business Analytics
UPDATE public.flwdsk_work_sessions ws
SET
  batch_id = b.id,
  work_type = 'Training: ' || b.code
FROM public.flwdsk_batches b
WHERE ws.id IN (
    '1d33f992-16ba-4a4d-900f-ede1c0e16132',
    'd5b8a4e9-3603-4c8c-bf3b-ba2b029fd5aa',
    'a4eb0674-1ca2-402d-9abc-f96fd7655c8a',
    'a6e899a7-670d-449d-b2fb-bbea9e0b61b5',
    '4db2ba12-231d-431f-b0da-7f2c4def0129',
    '672b6f88-a212-4f9a-9c32-7e35c7710dd4'
  )
  AND ws.batch_id IS NULL
  AND b.deleted_at IS NULL
  AND b.code = 'MIM - 1 MBA - 2026-2027 - Batch 3 - Business Analytics';

-- 6. Soft-delete Anoop's duplicate 2026-08-07 session
UPDATE public.flwdsk_work_sessions
SET deleted_at = now()
WHERE id = '629440a5-131e-4d87-adce-f40351a6465a'
  AND deleted_at IS NULL;

-- 7. Cap Office forgotten/unclosed sessions to 5:30 PM IST (12:00 UTC)
UPDATE public.flwdsk_work_sessions ws
SET
  clock_out = (ar.work_date::text || 'T12:00:00Z')::timestamptz,
  notes = COALESCE(ws.notes, '') || ' [Corrected to 5:30 PM IST]'
FROM public.flwdsk_attendance_records ar
WHERE ws.attendance_record_id = ar.id
  AND ws.id IN (
    '2d8e0282-fcf9-4826-b18f-3787cffaaf14', -- Linto 2026-11-23 Office
    '87e6a14c-0c38-4049-a0f4-3807c26766ec', -- Linto 2026-10-15 Office
    'c622ef39-f9b6-4b4b-b41e-e9c48e368129', -- Linto 2026-09-30 Office
    '61283a0b-cd32-436d-a84d-242994800f6f'  -- Linto 2026-08-03 Office
  );

UPDATE public.flwdsk_attendance_records
SET last_clock_out = (work_date::text || 'T12:00:00Z')::timestamptz
WHERE id IN (
  '2926bba3-0cb5-47a5-976c-2137e369445d', -- Linto 2026-11-23
  '5db5329b-7736-4151-a18d-983f4cca1b49', -- Linto 2026-10-15
  '509c4c91-2649-495f-937c-8e29e18b1424', -- Linto 2026-09-30
  '39c29f58-84bb-4d32-8c82-8a6af7d8dab4'  -- Linto 2026-08-03
);

-- 8. Fix the 4 Training forgotten clock-outs to confirmed IST end times
UPDATE public.flwdsk_work_sessions
SET clock_out = '2026-11-18T10:30:00Z', notes = COALESCE(notes, '') || ' [Corrected to 4:00 PM IST]'
WHERE id = 'ab2cd86e-a348-48b9-b036-2f8e373344d4';
UPDATE public.flwdsk_attendance_records SET last_clock_out = '2026-11-18T10:30:00Z' WHERE id = '7b7a2ee4-d224-47f7-a9dd-08bea0b0be30';

UPDATE public.flwdsk_work_sessions
SET clock_out = '2026-11-16T10:00:00Z', notes = COALESCE(notes, '') || ' [Corrected to 3:30 PM IST]'
WHERE id = '27f7f8ad-52c1-4ea8-b0d4-60c03fdd6a30';
UPDATE public.flwdsk_attendance_records SET last_clock_out = '2026-11-16T10:00:00Z' WHERE id = '1aae7950-0e2a-48e1-a0ed-b164fc78c5bc';

UPDATE public.flwdsk_work_sessions
SET clock_out = '2026-10-23T11:00:00Z', notes = COALESCE(notes, '') || ' [Corrected to 4:30 PM IST]'
WHERE id = '4e8ff4a0-385a-4561-991c-bc7295b3025f';
UPDATE public.flwdsk_attendance_records SET last_clock_out = '2026-10-23T11:00:00Z' WHERE id = 'ff7c7853-f045-48db-837f-43a703473f52';

UPDATE public.flwdsk_work_sessions
SET clock_out = '2026-09-28T10:30:00Z', notes = COALESCE(notes, '') || ' [Corrected to 4:00 PM IST]'
WHERE id = 'a80cbca6-f4ca-4b50-b5c8-6748be9b91f4';
UPDATE public.flwdsk_attendance_records SET last_clock_out = '2026-09-28T10:30:00Z' WHERE id = '0cf47bfd-54cd-409b-90cc-5d0bac3d59e7';

COMMIT;
