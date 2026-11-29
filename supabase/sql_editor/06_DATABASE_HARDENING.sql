-- =============================================================================
-- 06_DATABASE_HARDENING.sql
-- Safe, idempotent database hardening & performance migration for KVJ-Alpha:
--   1. Allow 'on_notice' in flwdsk_employees.status
--   2. Add missing FK constraints (pinned_message_id, reply_to, completed_by)
--   3. Protect historical tables from accidental hard-delete (CASCADE -> RESTRICT)
--   4. Convert unconditional UNIQUE constraints on soft-deletable keys to
--      partial unique indexes (WHERE deleted_at IS NULL)
--   5. Add missing B-tree indexes on high-traffic Foreign Keys & audit logs
-- =============================================================================

BEGIN;

-- 1. Allow 'on_notice' employee status
ALTER TABLE public.flwdsk_employees
  DROP CONSTRAINT IF EXISTS flwdsk_employees_status_check;
ALTER TABLE public.flwdsk_employees
  ADD CONSTRAINT flwdsk_employees_status_check
  CHECK (status IN ('active', 'on_notice', 'suspended', 'terminated'));

-- 2. Clean orphaned optional UUID refs & add missing FK constraints
UPDATE public.flwdsk_chat_channels c
SET pinned_message_id = NULL
WHERE c.pinned_message_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM public.flwdsk_chat_messages m WHERE m.id = c.pinned_message_id);

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_chat_channels_pinned_message_id') THEN
    ALTER TABLE public.flwdsk_chat_channels
      ADD CONSTRAINT fk_chat_channels_pinned_message_id
      FOREIGN KEY (pinned_message_id) REFERENCES public.flwdsk_chat_messages(id) ON DELETE SET NULL;
  END IF;
END $$;

UPDATE public.flwdsk_chat_messages m
SET reply_to = NULL
WHERE m.reply_to IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM public.flwdsk_chat_messages p WHERE p.id = m.reply_to);

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_chat_messages_reply_to') THEN
    ALTER TABLE public.flwdsk_chat_messages
      ADD CONSTRAINT fk_chat_messages_reply_to
      FOREIGN KEY (reply_to) REFERENCES public.flwdsk_chat_messages(id) ON DELETE SET NULL;
  END IF;
END $$;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'flwdsk_batch_checklist_items') THEN
    UPDATE public.flwdsk_batch_checklist_items ci
    SET completed_by = NULL
    WHERE ci.completed_by IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.flwdsk_employees e WHERE e.id = ci.completed_by);

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_batch_checklist_completed_by') THEN
      ALTER TABLE public.flwdsk_batch_checklist_items
        ADD CONSTRAINT fk_batch_checklist_completed_by
        FOREIGN KEY (completed_by) REFERENCES public.flwdsk_employees(id) ON DELETE SET NULL;
    END IF;
  END IF;
END $$;

-- 3. Protect historical/financial tables: switch ON DELETE CASCADE -> ON DELETE RESTRICT
DO $$
DECLARE
  rec RECORD;
  targets CONSTANT TEXT[][] := ARRAY[
    ARRAY['flwdsk_attendance_records', 'employee_id', 'flwdsk_employees'],
    ARRAY['flwdsk_leave_records', 'employee_id', 'flwdsk_employees'],
    ARRAY['flwdsk_expense_claims', 'employee_id', 'flwdsk_employees'],
    ARRAY['flwdsk_timesheets', 'employee_id', 'flwdsk_employees'],
    ARRAY['flwdsk_tasks', 'project_id', 'flwdsk_projects'],
    ARRAY['flwdsk_enrollments', 'batch_id', 'flwdsk_batches'],
    ARRAY['flwdsk_enrollments', 'student_id', 'flwdsk_student_records']
  ];
  t TEXT[];
  cname TEXT;
BEGIN
  FOREACH t SLICE 1 IN ARRAY targets LOOP
    FOR rec IN
      SELECT con.conname
      FROM pg_constraint con
      JOIN pg_class rel ON rel.oid = con.conrelid
      JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
      JOIN pg_attribute att ON att.attrelid = rel.oid AND att.attnum = ANY(con.conkey)
      WHERE nsp.nspname = 'public'
        AND rel.relname = t[1]
        AND att.attname = t[2]
        AND con.contype = 'f'
        AND con.confdeltype = 'c' -- CASCADE
    LOOP
      EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', t[1], rec.conname);
      cname := format('fk_%s_%s_restrict', t[1], t[2]);
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = cname) THEN
        EXECUTE format(
          'ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES public.%I(id) ON DELETE RESTRICT',
          t[1], cname, t[2], t[3]
        );
      END IF;
    END LOOP;
  END LOOP;
END $$;

-- 4. Allow reusing codes/emails after soft-delete (partial unique indexes)
ALTER TABLE public.flwdsk_colleges DROP CONSTRAINT IF EXISTS flwdsk_colleges_code_key;
ALTER TABLE public.flwdsk_courses DROP CONSTRAINT IF EXISTS flwdsk_courses_code_key;
ALTER TABLE public.flwdsk_projects DROP CONSTRAINT IF EXISTS flwdsk_projects_code_key;
ALTER TABLE public.flwdsk_clients DROP CONSTRAINT IF EXISTS flwdsk_clients_code_key;
ALTER TABLE public.flwdsk_employees DROP CONSTRAINT IF EXISTS flwdsk_employees_email_key;
ALTER TABLE public.flwdsk_employees DROP CONSTRAINT IF EXISTS flwdsk_employees_employee_id_key;

CREATE UNIQUE INDEX IF NOT EXISTS idx_flwdsk_colleges_code_active_unique
  ON public.flwdsk_colleges (UPPER(TRIM(code))) WHERE deleted_at IS NULL AND code IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_flwdsk_courses_code_active_unique
  ON public.flwdsk_courses (UPPER(TRIM(code))) WHERE deleted_at IS NULL AND code IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_flwdsk_projects_code_active_unique
  ON public.flwdsk_projects (UPPER(TRIM(code))) WHERE deleted_at IS NULL AND code IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_flwdsk_clients_code_active_unique
  ON public.flwdsk_clients (UPPER(TRIM(code))) WHERE deleted_at IS NULL AND code IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_flwdsk_employees_email_active_unique
  ON public.flwdsk_employees (LOWER(TRIM(email))) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_flwdsk_employees_emp_id_active_unique
  ON public.flwdsk_employees (UPPER(TRIM(employee_id))) WHERE deleted_at IS NULL AND employee_id IS NOT NULL;

-- 5. Add missing B-tree performance indexes on high-traffic FKs & audit logs
CREATE INDEX IF NOT EXISTS idx_work_sessions_attendance_record_id ON public.flwdsk_work_sessions(attendance_record_id);
CREATE INDEX IF NOT EXISTS idx_work_sessions_batch_id ON public.flwdsk_work_sessions(batch_id);
CREATE INDEX IF NOT EXISTS idx_break_records_work_session_id ON public.flwdsk_break_records(work_session_id);
CREATE INDEX IF NOT EXISTS idx_enrollments_batch_id ON public.flwdsk_enrollments(batch_id);
CREATE INDEX IF NOT EXISTS idx_tasks_project_id ON public.flwdsk_tasks(project_id);
CREATE INDEX IF NOT EXISTS idx_tasks_milestone_id ON public.flwdsk_tasks(milestone_id);
CREATE INDEX IF NOT EXISTS idx_batches_trainer_id ON public.flwdsk_batches(trainer_id);
CREATE INDEX IF NOT EXISTS idx_expense_claims_batch_id ON public.flwdsk_expense_claims(batch_id);
CREATE INDEX IF NOT EXISTS idx_expense_claims_employee_id ON public.flwdsk_expense_claims(employee_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_resource ON public.flwdsk_audit_logs(resource, resource_id);

COMMIT;
