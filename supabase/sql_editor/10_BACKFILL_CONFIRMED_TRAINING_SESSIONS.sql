-- =============================================================================
-- 10_BACKFILL_CONFIRMED_TRAINING_SESSIONS.sql
-- Links & standardizes work_type for the confirmed SJCET & MIM 1 MBA sessions.
-- Run in Supabase SQL Editor (KVJ-Alpha).
-- =============================================================================

BEGIN;

-- 1. SJCET - 2 MBA - Batch 1 (2026-10-26 to 2026-10-30) -> Excel Expert 365
UPDATE public.flwdsk_work_sessions
SET
  batch_id = 'd749ef07-1bb4-4d5e-b4bb-8b513833d785',
  work_type = 'Training: SJCET - 2 MBA - 2026-2027 - Batch 1 - Excel Expert 365'
WHERE id IN (
    'ab006cf3-4189-4029-bf6a-bf1909c8d57d',
    '7034599a-2d59-4984-ba50-134b67cff971',
    'b1249edc-eab8-4ea3-b797-31e12665ad75',
    'e11836b8-dd98-432f-a149-b89fd95c3167',
    'a8286419-f81e-4fdf-900e-da177bcb5c9f',
    'b7ed6305-8e0e-4b6f-9e6f-5cfec760311b'
  )
  AND batch_id IS NULL;

-- 2a. MIM - 1 MBA - Batch 1 (2026-11-17 & 2026-11-21) -> Business Analytics
UPDATE public.flwdsk_work_sessions ws
SET
  batch_id = b.id,
  work_type = 'Training: ' || b.code
FROM public.flwdsk_batches b
WHERE ws.id IN (
    '3bd7967f-d132-4ced-abc5-9718447ec4ff',
    'eb7e1fb2-c5d4-4187-8968-94b734c93566',
    'af52925f-a98f-402d-9650-2234cc6a7a15'
  )
  AND ws.batch_id IS NULL
  AND b.deleted_at IS NULL
  AND b.code = 'MIM - 1 MBA - 2026-2027 - Batch 1 - Business Analytics';

-- 2b. MIM - 1 MBA - Batch 2 (2026-11-16 & 2026-11-17) -> Business Analytics
UPDATE public.flwdsk_work_sessions ws
SET
  batch_id = b.id,
  work_type = 'Training: ' || b.code
FROM public.flwdsk_batches b
WHERE ws.id IN (
    'ce05863d-505b-4837-8b92-01c8273831d7',
    'ad686de8-cab6-46f7-bace-d9eaa3c52666'
  )
  AND ws.batch_id IS NULL
  AND b.deleted_at IS NULL
  AND b.code = 'MIM - 1 MBA - 2026-2027 - Batch 2 - Business Analytics';

-- 2c. MIM - 1 MBA - Batch 3 (2026-11-16 to 2026-11-21) -> Business Analytics
UPDATE public.flwdsk_work_sessions ws
SET
  batch_id = b.id,
  work_type = 'Training: ' || b.code
FROM public.flwdsk_batches b
WHERE ws.id IN (
    '087dac93-aab5-49f7-99e0-9d0b0821ffb1',
    '5432ba71-8ac6-42fd-a893-7ecd6f9b6a06',
    '8e1f0e66-6107-4757-8f7d-ff4905b07ed3',
    '6d35e181-2456-4d57-af1d-76afe5b73395',
    '673f5bff-9bf7-4d7e-9f50-56a131d300bd',
    '0f693a50-b18a-40cd-bd05-949584b3e1f5',
    '09f23ebf-c561-44cb-b4ef-28ccd37951ed',
    'e891c705-7364-4097-8786-60c8aa8c8f65',
    'b20b0c9a-cba0-468a-b2c5-0cf258fcb7d5',
    'ab2cd86e-a348-48b9-b036-2f8e373344d4',
    'f92bab56-a30f-4525-8be8-0a08f29b0144',
    '27f7f8ad-52c1-4ea8-b0d4-60c03fdd6a30'
  )
  AND ws.batch_id IS NULL
  AND b.deleted_at IS NULL
  AND b.code = 'MIM - 1 MBA - 2026-2027 - Batch 3 - Business Analytics';

COMMIT;
