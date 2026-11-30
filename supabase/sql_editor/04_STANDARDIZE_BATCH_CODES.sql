-- =============================================================================
-- Flowdesk Phase 1.5 — Safe 5-Part Batch Code Standardization
-- Target: KVJ-Alpha (PostgreSQL 17.x) via Supabase SQL Editor
-- Guarantees:
--   - Preserves original code in flwdsk_batches.legacy_code before updating
--   - Backfills missing program & academic_year from existing code / defaults
--   - Updates flwdsk_batches.code ONLY when all 5 segments exist and the
--     resulting 5-part code has zero collisions with other active batches
--   - Zero deletes, zero UUID changes, zero RLS/GRANT changes
-- =============================================================================

BEGIN;

CREATE TEMP TABLE _code_std_report (
  batch_id       UUID,
  legacy_code    TEXT,
  program        TEXT,
  academic_year  TEXT,
  new_code       TEXT,
  action         TEXT
) ON COMMIT DROP;

-- 1. Preserve original code in legacy_code (additive, non-destructive)
ALTER TABLE public.flwdsk_batches
  ADD COLUMN IF NOT EXISTS legacy_code TEXT;

UPDATE public.flwdsk_batches
SET legacy_code = code
WHERE legacy_code IS NULL
  AND code IS NOT NULL;

-- 2. Backfill missing program & academic_year from existing code where NULL
DO $$
DECLARE
  rec RECORD;
  v_parts TEXT[];
  v_prog  TEXT;
  v_year  TEXT;
BEGIN
  FOR rec IN
    SELECT id, code, program, academic_year
    FROM public.flwdsk_batches
    WHERE deleted_at IS NULL
      AND code IS NOT NULL
      AND TRIM(code) <> ''
  LOOP
    v_parts := REGEXP_SPLIT_TO_ARRAY(TRIM(rec.code), '\s*-\s*');

    -- Extract program from 2nd segment if missing (e.g. 'STC - UG - Batch 1' -> 'UG')
    v_prog := NULLIF(TRIM(COALESCE(rec.program, '')), '');
    IF v_prog IS NULL AND array_length(v_parts, 1) >= 3 THEN
      IF v_parts[2] !~ '^20\d\d-20\d\d$' AND v_parts[2] !~* '^Batch\s*\d+$' THEN
        v_prog := v_parts[2];
      END IF;
    END IF;

    -- Extract academic_year from code (e.g. '2026-2027') or default to '2026-2027'
    v_year := NULLIF(TRIM(COALESCE(rec.academic_year, '')), '');
    IF v_year IS NULL THEN
      v_year := (REGEXP_MATCH(rec.code, '(20\d\d-20\d\d)'))[1];
    END IF;
    IF v_year IS NULL THEN
      v_year := '2026-2027';
    END IF;

    IF (rec.program IS DISTINCT FROM v_prog AND v_prog IS NOT NULL)
       OR (rec.academic_year IS DISTINCT FROM v_year) THEN
      UPDATE public.flwdsk_batches
      SET
        program       = COALESCE(NULLIF(TRIM(program), ''), v_prog),
        academic_year = COALESCE(NULLIF(TRIM(academic_year), ''), v_year),
        updated_at    = now()
      WHERE id = rec.id;
    END IF;
  END LOOP;
END $$;

-- 3. Compute 5-part code & update ONLY unique, complete active batches
DO $$
DECLARE
  rec RECORD;
  v_cand TEXT;
  v_collides BOOLEAN;
BEGIN
  FOR rec IN
    SELECT
      b.id,
      b.legacy_code,
      b.code AS current_code,
      COALESCE(NULLIF(TRIM(col.code), ''), NULLIF(TRIM(b.college), '')) AS college_seg,
      NULLIF(TRIM(b.program), '') AS program_seg,
      NULLIF(TRIM(b.academic_year), '') AS year_seg,
      NULLIF(TRIM(b.batch_no), '') AS batch_seg,
      COALESCE(NULLIF(TRIM(crs.code), ''), NULLIF(TRIM(b.training_name), '')) AS course_seg
    FROM public.flwdsk_batches b
    LEFT JOIN public.flwdsk_colleges col ON col.id = b.college_id
    LEFT JOIN public.flwdsk_courses  crs ON crs.id = b.course_id
    WHERE b.deleted_at IS NULL
    ORDER BY b.created_at ASC
  LOOP
    IF rec.college_seg IS NULL OR rec.program_seg IS NULL OR rec.year_seg IS NULL OR rec.batch_seg IS NULL OR rec.course_seg IS NULL THEN
      INSERT INTO _code_std_report
      VALUES (rec.id, rec.legacy_code, rec.program_seg, rec.year_seg, rec.current_code, 'SKIPPED_INCOMPLETE');
      CONTINUE;
    END IF;

    v_cand := public.generate_standard_batch_code(
      rec.college_seg,
      rec.program_seg,
      rec.year_seg,
      rec.batch_seg,
      rec.course_seg
    );

    IF public.normalize_batch_code(rec.current_code) = v_cand THEN
      INSERT INTO _code_std_report
      VALUES (rec.id, rec.legacy_code, rec.program_seg, rec.year_seg, rec.current_code, 'ALREADY_STANDARD');
      CONTINUE;
    END IF;

    SELECT EXISTS (
      SELECT 1 FROM public.flwdsk_batches other
      WHERE other.id <> rec.id
        AND other.deleted_at IS NULL
        AND public.normalize_batch_code(other.code) = v_cand
    ) INTO v_collides;

    IF v_collides THEN
      INSERT INTO _code_std_report
      VALUES (rec.id, rec.legacy_code, rec.program_seg, rec.year_seg, v_cand, 'SKIPPED_COLLISION');
      CONTINUE;
    END IF;

    UPDATE public.flwdsk_batches
    SET code = v_cand, updated_at = now()
    WHERE id = rec.id;

    INSERT INTO _code_std_report
    VALUES (rec.id, rec.legacy_code, rec.program_seg, rec.year_seg, v_cand, 'UPDATED');
  END LOOP;
END $$;

-- 4. Return per-batch summary
SELECT action, COUNT(*) AS batch_count
FROM _code_std_report
GROUP BY action
ORDER BY action;

COMMIT;
