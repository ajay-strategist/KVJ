-- Ensure flwdsk_leave_records allows 'cancelled' status regardless of original constraint/enum name
ALTER TABLE public.flwdsk_leave_records DROP CONSTRAINT IF EXISTS leave_records_status_check;
ALTER TABLE public.flwdsk_leave_records DROP CONSTRAINT IF EXISTS flwdsk_leave_records_status_check;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'leave_status') THEN
    ALTER TYPE public.leave_status ADD VALUE IF NOT EXISTS 'cancelled';
  END IF;
END $$;

ALTER TABLE public.flwdsk_leave_records
  ADD CONSTRAINT flwdsk_leave_records_status_check
  CHECK (status::text IN ('pending', 'approved', 'rejected', 'cancelled'));
