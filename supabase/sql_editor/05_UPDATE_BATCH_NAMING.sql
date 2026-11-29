-- =============================================================================
-- Flowdesk — Update Batch Naming to:
--   COLLEGE_CODE - PROGRAM - ACADEMIC_YEAR - BATCH_NO - COURSE_TITLE
-- Target: KVJ-Alpha (PostgreSQL 17.x) via Supabase SQL Editor
-- Preserves all data, UUIDs, and legacy_code; skips collisions safely.
-- =============================================================================

BEGIN;

CREATE TEMP TABLE _rename_report (
  batch_id UUID,
  old_code TEXT,
  new_code TEXT,
  status   TEXT
) ON COMMIT DROP;

DO $$
DECLARE
  rec RECORD;
  v_new TEXT;
  v_collides BOOLEAN;
BEGIN
  FOR rec IN
    SELECT
      b.id,
      b.code AS old_code,
      COALESCE(NULLIF(TRIM(col.code), ''), NULLIF(TRIM(b.college), '')) AS college_seg,
      NULLIF(TRIM(b.program), '') AS program_seg,
      NULLIF(TRIM(b.academic_year), '') AS year_seg,
      NULLIF(TRIM(b.batch_no), '') AS batch_seg,
      COALESCE(NULLIF(TRIM(crs.title), ''), NULLIF(TRIM(b.training_name), ''), NULLIF(TRIM(crs.code), '')) AS course_seg
    FROM public.flwdsk_batches b
    LEFT JOIN public.flwdsk_colleges col ON col.id = b.college_id
    LEFT JOIN public.flwdsk_courses  crs ON crs.id = b.course_id
    WHERE b.deleted_at IS NULL
    ORDER BY b.created_at ASC
  LOOP
    IF rec.college_seg IS NULL OR rec.program_seg IS NULL OR rec.year_seg IS NULL OR rec.batch_seg IS NULL OR rec.course_seg IS NULL THEN
      INSERT INTO _rename_report VALUES (rec.id, rec.old_code, rec.old_code, 'SKIPPED_INCOMPLETE');
      CONTINUE;
    END IF;

    v_new := CONCAT_WS(
      ' - ',
      REGEXP_REPLACE(rec.college_seg, '\s+', ' ', 'g'),
      REGEXP_REPLACE(rec.program_seg, '\s+', ' ', 'g'),
      REGEXP_REPLACE(rec.year_seg, '\s+', ' ', 'g'),
      REGEXP_REPLACE(rec.batch_seg, '\s+', ' ', 'g'),
      REGEXP_REPLACE(rec.course_seg, '\s+', ' ', 'g')
    );

    IF rec.old_code IS NOT DISTINCT FROM v_new THEN
      INSERT INTO _rename_report VALUES (rec.id, rec.old_code, v_new, 'UNCHANGED');
      CONTINUE;
    END IF;

    SELECT EXISTS (
      SELECT 1 FROM public.flwdsk_batches other
      WHERE other.id <> rec.id
        AND other.deleted_at IS NULL
        AND public.normalize_batch_code(other.code) = v_new
    ) INTO v_collides;

    IF v_collides THEN
      INSERT INTO _rename_report VALUES (rec.id, rec.old_code, v_new, 'SKIPPED_COLLISION');
      CONTINUE;
    END IF;

    UPDATE public.flwdsk_batches
    SET code = v_new, updated_at = now()
    WHERE id = rec.id;

    INSERT INTO _rename_report VALUES (rec.id, rec.old_code, v_new, 'UPDATED');
  END LOOP;
END $$;

SELECT status, COUNT(*) AS batch_count
FROM _rename_report
GROUP BY status
ORDER BY status;

COMMIT;
