-- =============================================================================
-- 09_BACKFILL_UNAMBIGUOUS_TRAINING_SESSIONS.sql
-- Links & standardizes work_type for all UNLINKED training sessions where the
-- target batch is 100% unambiguous.
-- Safe to run in Supabase SQL Editor (KVJ-Alpha).
-- =============================================================================

BEGIN;

-- 1. MIM - UG - 2026 - 2027 - Batch 1 -> MIM - UG - 2026-2027 - Batch 1 - Business Analytics
UPDATE public.flwdsk_work_sessions
SET
  batch_id = '6c26f1af-658a-4233-b479-3a87fec36a95',
  work_type = 'Training: MIM - UG - 2026-2027 - Batch 1 - Business Analytics'
WHERE batch_id IS NULL
  AND deleted_at IS NULL
  AND work_type = 'Training: MIM - UG - 2026 - 2027 - Batch 1';

-- 2. Ajay 2026-11-20: MIM - 1 MBA - 2026-2027 - Batch 1 - Business Analytics
UPDATE public.flwdsk_work_sessions ws
SET
  batch_id = b.id,
  work_type = 'Training: ' || b.code
FROM public.flwdsk_batches b
WHERE ws.id = '4590d38b-5a4d-4b0f-a60d-42af7e4e7581'
  AND ws.batch_id IS NULL
  AND b.deleted_at IS NULL
  AND b.code = 'MIM - 1 MBA - 2026-2027 - Batch 1 - Business Analytics';

-- 3. Jomon 2026-11-11 & 2026-11-12: CHRIST - 2 BCOM Professional - 2026-2027 - Batch 1 - Power BI
UPDATE public.flwdsk_work_sessions
SET
  batch_id = '83f285fd-4ff8-4134-8625-7b1b7e1f5886',
  work_type = 'Training: CHRIST - 2 BCOM Professional - 2026-2027 - Batch 1 - Power BI'
WHERE id IN ('c2213223-c49f-448e-8de6-7c7bef96d3fb', '1eff7d93-f9e0-4fe4-907d-0af9ea80bbf4')
  AND batch_id IS NULL;

-- 4. Jomon 2026-11-09: SJCET - 2 MBA - 2026-2027 - Batch 1 - Data Analytics
UPDATE public.flwdsk_work_sessions
SET
  batch_id = '2db0b548-5f25-4dde-bf1b-c4e415e5558c',
  work_type = 'Training: SJCET - 2 MBA - 2026-2027 - Batch 1 - Data Analytics'
WHERE id = 'ce7de6ab-6f01-49c1-9987-662620345bff'
  AND batch_id IS NULL;

-- 5. Ajay 2026-11-06: CHRIST - 3 BCOM Self - 2026-2027 - Batch 1 - Data Analytics
UPDATE public.flwdsk_work_sessions ws
SET
  batch_id = b.id,
  work_type = 'Training: ' || b.code
FROM public.flwdsk_batches b
WHERE ws.id = 'e83ca5c0-6a33-4a7e-a3a1-12d3a8a9651e'
  AND ws.batch_id IS NULL
  AND b.deleted_at IS NULL
  AND b.code ILIKE 'CHRIST - 3 BCOM Self - 2026-2027 - Batch 1%';

-- 6. Ajay 2026-10-24: SB - 2 MBA - 2026-2027 - Batch 1 - Excel Expert 365
UPDATE public.flwdsk_work_sessions
SET
  batch_id = '6ff6a1bd-226e-460d-a6c3-acb6fa7217ef',
  work_type = 'Training: SB - 2 MBA - 2026-2027 - Batch 1 - Excel Expert 365'
WHERE id = 'f21faf5d-fc1b-40b8-8520-1b7f47deeb7d'
  AND batch_id IS NULL;

-- 7. Linto 2026-10-16 & 2026-10-17: CHRIST - Christ Teachers - 2026-2027 - Batch 1 - Python for beginners
UPDATE public.flwdsk_work_sessions
SET
  batch_id = '24103485-ebc8-44d1-8230-ccf4ab8227b4',
  work_type = 'Training: CHRIST - Christ Teachers - 2026-2027 - Batch 1 - Python for beginners'
WHERE id IN ('3730dd27-f43e-4c0b-b4d7-44bb23908ba8', 'e80d4c5e-69ea-4248-b317-5fbf00bb1a0f')
  AND batch_id IS NULL;

-- 8. Linto 2026-10-12, 13, 14: Asian School of Business - 2 MBA - Batch 2
UPDATE public.flwdsk_work_sessions ws
SET
  batch_id = b.id,
  work_type = 'Training: ' || b.code
FROM public.flwdsk_batches b
WHERE ws.id IN (
    'b6d09b38-4741-46ae-a4ae-bb21c00d7a33',
    '92e8394a-bc6b-492a-9c63-bdc225d1ea75',
    '09321538-f074-4917-b05c-ac5d0c3cc650'
  )
  AND ws.batch_id IS NULL
  AND b.deleted_at IS NULL
  AND (b.college ILIKE '%Asian School%' OR b.code ILIKE 'ASB%')
  AND b.batch_no = 'Batch 2';

COMMIT;
