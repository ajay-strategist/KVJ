import { container, createToken } from '../../core/registry';
import { todayISO, localDateTimeToUtcIso, calculateMergedBreakMinutes } from '../../shared/utils/date';
import { AppError, Err, Ok, type Result } from '../../core/result';
import type { Actor, GeoPoint, UUID, DateRange } from '../../core/types';
import { eventBus } from '../../core/event-bus';
import { supabase } from '../../shared/integration/supabase';
import { toCamelCaseObject } from '../../shared/integration/supabase-repository';
import { resolveBatchId } from '../training/utils/batch-formatter';
import {
  ATTENDANCE_REPOSITORY_TOKEN,
  type AttendanceRecord,
  type WorkSession,
  type BreakRecord,
  type WorkSessionType,
} from './attendance.repository';

export interface IAttendanceService {
  getRecordForToday(employeeId: UUID): Promise<Result<AttendanceRecord | null>>;
  getHistory(employeeId: UUID, range: DateRange): Promise<Result<AttendanceRecord[]>>;
  clockIn(employeeId: UUID, workType: WorkSessionType, geo?: GeoPoint, batchId?: UUID): Promise<Result<AttendanceRecord>>;
  clockOut(employeeId: UUID, geo?: GeoPoint): Promise<Result<AttendanceRecord>>;
  startBreak(employeeId: UUID, reason?: string): Promise<Result<AttendanceRecord>>;
  endBreak(employeeId: UUID): Promise<Result<AttendanceRecord>>;
  listPendingCorrections(): Promise<Result<any[]>>;
  requestCorrection(recordId: UUID, field: string, proposed: string, reason: string, actor: Actor): Promise<Result<void>>;
  approveCorrection(correctionId: UUID, actor: Actor, notes?: string): Promise<Result<void>>;
  rejectCorrection(correctionId: UUID, actor: Actor, notes?: string): Promise<Result<void>>;
  forceClockOutSession(recordId: UUID, clockOutTime?: string, notes?: string, actor?: Actor): Promise<Result<void>>;
}

export const ATTENDANCE_SERVICE_TOKEN = createToken<IAttendanceService>('AttendanceService');

const todayStr = () => todayISO();
const nowIso = () => new Date().toISOString();

export class AttendanceService implements IAttendanceService {
  private get repo() {
    return container.resolve(ATTENDANCE_REPOSITORY_TOKEN);
  }

  private uuid(): UUID {
    return (globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)) as UUID;
  }

  private corrections = new Map<string, any>();

  async getRecordForToday(employeeId: UUID): Promise<Result<AttendanceRecord | null>> {
    try {
      const record = await this.repo.findActiveRecord(employeeId, todayStr());
      return Ok(record);
    } catch (e) {
      console.error('Failed to get today attendance record:', e);
      return Err(AppError.internal((e as any)?.message));
    }
  }

  async getHistory(employeeId: UUID, range: DateRange): Promise<Result<AttendanceRecord[]>> {
    try {
      const records = await this.repo.findHistory(employeeId, range);
      return Ok(records);
    } catch (e) {
      console.error('Failed to get attendance history:', e);
      return Err(AppError.internal((e as any)?.message));
    }
  }

  async clockIn(employeeId: UUID, workType: WorkSessionType, geo?: GeoPoint, batchId?: UUID): Promise<Result<AttendanceRecord>> {
    try {
      const ts = nowIso();
      const date = todayStr();
      const existing = await this.repo.findActiveRecord(employeeId, date);

      if (!existing) {
        const newRecord: AttendanceRecord = {
          id: this.uuid(),
          employeeId,
          workDate: date,
          status: 'present',
          firstClockIn: ts,
          totalWorkingMinutes: 0,
          totalBreakMinutes: 0,
          sessions: [
            {
              id: this.uuid(),
              clockIn: ts,
              workType,
              ...(batchId ? { batchId } : {}),
              clockInGeo: geo,
            },
          ],
          breaks: [],
          createdAt: ts,
          updatedAt: ts,
          createdBy: employeeId,
          updatedBy: employeeId,
          deletedAt: null,
          deletedBy: null,
        };

        const saved = await this.repo.create(newRecord, { id: employeeId, role: 'Employee' });
        eventBus.emit('attendance.clockIn' as any, { employeeId, time: ts } as any);
        return Ok(saved);
      }

      const hasOpenSession = existing.sessions?.some((s) => !s.clockOut);
      if (hasOpenSession) {
        return Err(AppError.businessRule('Already clocked in. Please clock out of current session first.'));
      }

      const session: WorkSession = {
        id: this.uuid(),
        clockIn: ts,
        workType,
        ...(batchId ? { batchId } : {}),
        clockInGeo: geo,
      };

      const updatedSessions = [...(existing.sessions ?? []), session];
      const patch: Partial<AttendanceRecord> = {
        status: 'present',
        firstClockIn: existing.firstClockIn || ts,
        sessions: updatedSessions,
        updatedAt: ts,
        updatedBy: employeeId,
      };

      const saved = await this.repo.update(existing.id, patch, { id: employeeId, role: 'Employee' });
      eventBus.emit('attendance.clockIn' as any, { employeeId, time: ts } as any);
      return Ok(saved);
    } catch (e) {
      console.error('Failed to clock in:', e);
      return Err(AppError.internal((e as any)?.message));
    }
  }

  async clockOut(employeeId: UUID, geo?: GeoPoint): Promise<Result<AttendanceRecord>> {
    try {
      const ts = nowIso();
      const record = await this.repo.findActiveRecord(employeeId, todayStr());

      if (!record || record.status === 'clocked_out') {
        return Err(AppError.businessRule('No active session to clock out from.'));
      }

      let totalWorkingMs = 0;
      let openSessionFound = false;
      const updatedSessions = (record.sessions ?? []).map((s) => {
        if (!s.clockOut) {
          openSessionFound = true;
          const finished: WorkSession = { ...s, clockOut: ts, clockOutGeo: geo };
          totalWorkingMs += Math.max(0, new Date(ts).getTime() - new Date(s.clockIn).getTime());
          return finished;
        } else {
          totalWorkingMs += Math.max(0, new Date(s.clockOut).getTime() - new Date(s.clockIn).getTime());
          return s;
        }
      });

      // Close ALL open breaks (never leave orphaned breaks open)
      const updatedBreaks = (record.breaks ?? []).map((b) =>
        !b.endTime ? { ...b, endTime: ts } : b
      );

      // Defensive guarantee: if marked present/on_break but sessions array had no unclosed session,
      // synthesize and close the session using firstClockIn so shift duration is never lost
      if (!openSessionFound) {
        const fallbackClockIn = record.firstClockIn || record.createdAt || ts;
        const dur = Math.max(0, new Date(ts).getTime() - new Date(fallbackClockIn).getTime());
        totalWorkingMs += dur;
        updatedSessions.push({
          id: this.uuid(),
          clockIn: fallbackClockIn,
          clockOut: ts,
          workType: 'Office',
          clockOutGeo: geo,
        });
      }

      const grossWorkingMins = Math.max(0, Math.floor(totalWorkingMs / 60000));
      const totalBreakMins = calculateMergedBreakMinutes(updatedBreaks, { maxGrossMinutes: grossWorkingMins });
      const totalWorkingMins = Math.max(0, grossWorkingMins - totalBreakMins);

      const patch: Partial<AttendanceRecord> = {
        status: 'clocked_out',
        lastClockOut: ts,
        totalWorkingMinutes: totalWorkingMins,
        totalBreakMinutes: totalBreakMins,
        sessions: updatedSessions,
        breaks: updatedBreaks,
        updatedAt: ts,
        updatedBy: employeeId,
      };

      const saved = await this.repo.update(record.id, patch, { id: employeeId, role: 'Employee' });
      eventBus.emit('attendance.clockOut' as any, { employeeId, time: ts } as any);
      return Ok(saved);
    } catch (e) {
      console.error('Failed to clock out:', e);
      return Err(AppError.internal((e as any)?.message));
    }
  }

  async startBreak(employeeId: UUID, reason?: string): Promise<Result<AttendanceRecord>> {
    try {
      const ts = nowIso();
      const record = await this.repo.findActiveRecord(employeeId, todayStr());

      if (!record || record.status !== 'present') {
        return Err(AppError.businessRule('Must be actively clocked in to start a break.'));
      }

      // Concurrency guard: Check if break is already open or was started within last 4 seconds
      const hasOpenBreak = (record.breaks ?? []).some((b) => !b.endTime);
      const lastBreak = record.breaks && record.breaks.length > 0 ? record.breaks[record.breaks.length - 1] : null;
      const lastBreakStartMs = lastBreak ? new Date(lastBreak.startTime).getTime() : 0;
      const nowMs = new Date(ts).getTime();

      if (hasOpenBreak || (lastBreak && nowMs - lastBreakStartMs < 4000)) {
        console.warn('startBreak: duplicate break request ignored for employee', employeeId);
        return Ok(record);
      }

      let activeSession = record.sessions?.find((s) => !s.clockOut);
      let updatedSessions = record.sessions ?? [];
      if (!activeSession) {
        activeSession = {
          id: this.uuid(),
          clockIn: record.firstClockIn || ts,
          workType: 'Office',
        };
        updatedSessions = [...updatedSessions, activeSession];
      }

      const breakRec: BreakRecord = {
        id: this.uuid(),
        workSessionId: activeSession.id,
        startTime: ts,
        reason,
      };

      const patch: Partial<AttendanceRecord> = {
        status: 'on_break',
        sessions: updatedSessions,
        breaks: [...(record.breaks ?? []), breakRec],
        updatedAt: ts,
        updatedBy: employeeId,
      };

      const saved = await this.repo.update(record.id, patch, { id: employeeId, role: 'Employee' });
      return Ok(saved);
    } catch (e) {
      console.error('Failed to start break:', e);
      return Err(AppError.internal((e as any)?.message));
    }
  }

  async endBreak(employeeId: UUID): Promise<Result<AttendanceRecord>> {
    try {
      const ts = nowIso();
      const record = await this.repo.findActiveRecord(employeeId, todayStr());

      if (!record || record.status !== 'on_break') {
        return Err(AppError.businessRule('Not currently on break.'));
      }

      const hasOpenBreak = (record.breaks ?? []).some((b) => !b.endTime);
      let updatedBreaks = record.breaks ?? [];

      if (hasOpenBreak) {
        // Close ALL open breaks so no orphaned breaks linger in the background
        updatedBreaks = (record.breaks ?? []).map((b) =>
          !b.endTime ? { ...b, endTime: ts } : b
        );
      } else {
        // Self-healing: If status is 'on_break' but open break record is missing in array
        console.warn('endBreak: No open break record found for employee', employeeId, '- creating fallback break record.');
        const breakStart = record.updatedAt || ts;
        const activeSession = record.sessions?.find((s) => !s.clockOut) || record.sessions?.[record.sessions.length - 1];
        const healedBreak: BreakRecord = {
          id: this.uuid(),
          workSessionId: activeSession?.id || this.uuid(),
          startTime: breakStart,
          endTime: ts,
          reason: 'Official Break',
        };
        updatedBreaks = [...(record.breaks ?? []), healedBreak];
      }

      // Recompute total break minutes using merged intervals
      const totalBreakMins = calculateMergedBreakMinutes(updatedBreaks);

      const patch: Partial<AttendanceRecord> = {
        status: 'present',
        totalBreakMinutes: totalBreakMins,
        breaks: updatedBreaks,
        updatedAt: ts,
        updatedBy: employeeId,
      };

      const saved = await this.repo.update(record.id, patch, { id: employeeId, role: 'Employee' });
      return Ok(saved);
    } catch (e) {
      console.error('Failed to end break:', e);
      return Err(AppError.internal((e as any)?.message));
    }
  }


  async listPendingCorrections(): Promise<Result<any[]>> {
    try {
      const { data, error } = await supabase
        .from('flwdsk_attendance_corrections')
        .select('*')
        .eq('status', 'pending')
        .is('deleted_at', null)
        .order('created_at', { ascending: false });

      if (error) {
        const all = [...this.corrections.values()].filter((c) => c.status === 'pending');
        return Ok(all);
      }

      const rows = (data ?? []).map((row) => toCamelCaseObject(row));
      return Ok(rows);
    } catch (e) {
      return Err(AppError.internal((e as any)?.message));
    }
  }

  async requestCorrection(recordId: UUID, field: string, proposed: string, reason: string, actor: Actor): Promise<Result<void>> {
    try {
      const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const isUuid = typeof recordId === 'string' && UUID_RE.test(recordId);

      const record = isUuid ? await this.repo.findById(recordId) : null;
      const originalVal = record
        ? field === 'firstClockIn'
          ? record.firstClockIn || 'None'
          : record.lastClockOut || 'None'
        : 'None';

      const correctionId = this.uuid();
      const isCeo = actor?.role?.toUpperCase() === 'CEO';

      const payload: Record<string, any> = {
        id: correctionId,
        attendance_record_id: (isUuid && record) ? recordId : null,
        requested_by: actor.id,
        requested_date: todayStr(),
        field_to_correct: field,
        original_value: originalVal,
        proposed_value: proposed,
        reason,
        status: isCeo ? 'approved' : 'pending',
      };

      if (isCeo) {
        payload.approver_id = actor.id;
        payload.approved_at = nowIso();
      }

      const { error } = await supabase
        .from('flwdsk_attendance_corrections')
        .insert(payload);

      if (error) {
        console.error('Supabase attendance_corrections insert error:', error.message);
        return Err(AppError.internal(`Failed to submit attendance request: ${error.message}`));
      }

      if (isCeo) {
        // Automatically approve and apply the attendance record immediately!
        await this.approveCorrection(correctionId, actor, 'Auto-approved for CEO');
      }

      return Ok(undefined);
    } catch (e: any) {
      return Err(AppError.internal(e?.message || 'Failed to submit correction'));
    }
  }

  async approveCorrection(correctionId: UUID, actor: Actor, notes?: string): Promise<Result<void>> {
    try {
      const { data: corrData } = await supabase
        .from('flwdsk_attendance_corrections')
        .select('*')
        .eq('id', correctionId)
        .maybeSingle();

      const corr = corrData ? toCamelCaseObject(corrData) : this.corrections.get(correctionId);
      if (!corr) return Err(AppError.notFound('Correction request not found.'));

      const parseTimeStr = (dateStr: string, tStr: string): string | undefined => {
        if (!tStr) return undefined;
        const t = tStr.trim();
        if (t.includes('T') && (t.includes('Z') || t.includes('+') || t.includes('-'))) return t;

        const matchTime = t.match(/^(\d{1,2})(?::(\d{1,2}))?(?::(\d{1,2}))?\s*(AM|PM)?$/i);
        if (!matchTime) return undefined;

        let hours = parseInt(matchTime[1], 10);
        const minutes = matchTime[2] ? parseInt(matchTime[2], 10) : 0;
        const seconds = matchTime[3] ? parseInt(matchTime[3], 10) : 0;
        const ampm = matchTime[4]?.toUpperCase();

        if (ampm) {
          if (ampm === 'PM' && hours < 12) hours += 12;
          if (ampm === 'AM' && hours === 12) hours = 0;
        }

        let y: number, m: number, d: number;
        if (!dateStr) {
          const now = new Date();
          y = now.getFullYear();
          m = now.getMonth() + 1;
          d = now.getDate();
        } else {
          const matchYMD = dateStr.trim().match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
          const matchDMY = dateStr.trim().match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
          if (matchYMD) {
            y = parseInt(matchYMD[1], 10);
            m = parseInt(matchYMD[2], 10);
            d = parseInt(matchYMD[3], 10);
          } else if (matchDMY) {
            d = parseInt(matchDMY[1], 10);
            m = parseInt(matchDMY[2], 10);
            y = parseInt(matchDMY[3], 10);
          } else {
            const parsed = new Date(dateStr);
            if (isNaN(parsed.getTime())) return undefined;
            y = parsed.getFullYear();
            m = parsed.getMonth() + 1;
            d = parsed.getDate();
          }
        }

        try {
          const localDate = new Date(y, m - 1, d, hours, minutes, seconds);
          if (isNaN(localDate.getTime())) return undefined;
          return localDate.toISOString();
        } catch {
          return undefined;
        }
      };

      // Determine workDate, firstClockIn, lastClockOut, and parsedSessions
      let workDate = corr.requestedDate || todayStr();
      if (corr.fieldToCorrect === 'attendance_claim' && corr.proposedValue) {
        const claimMatch = corr.proposedValue.match(/^([\d-]+)\s*\((.+)\)$/s);
        if (claimMatch) {
          workDate = claimMatch[1].trim();
        }
      }

      let firstClockIn: string | undefined = undefined;
      let lastClockOut: string | undefined = undefined;
      let parsedSessions: WorkSession[] = [];
      let totalCalculatedMinutes = 0;

      let record: AttendanceRecord | null = null;
      if (corr.attendanceRecordId && corr.attendanceRecordId.length === 36) {
        try {
          const candidateById = await this.repo.findById(corr.attendanceRecordId);
          // Only bind if the record strictly belongs to the claimed workDate
          if (candidateById && candidateById.workDate === workDate) {
            record = candidateById;
          }
        } catch {}
      }

      if (!record && workDate) {
        const candidate = await this.repo.findActiveRecord(corr.requestedBy, workDate);
        if (candidate && candidate.workDate === workDate) {
          record = candidate;
        }
      }

      if (corr.fieldToCorrect === 'firstClockIn') {
        firstClockIn = parseTimeStr(workDate, corr.proposedValue);
        const endIso = record?.lastClockOut;
        if (firstClockIn && endIso) {
          const sMs = new Date(firstClockIn).getTime();
          const eMs = new Date(endIso).getTime();
          if (eMs > sMs) totalCalculatedMinutes = Math.round((eMs - sMs) / 60000);
        }
      } else if (corr.fieldToCorrect === 'lastClockOut') {
        lastClockOut = parseTimeStr(workDate, corr.proposedValue);
        const startIso = record?.firstClockIn;
        if (lastClockOut && startIso) {
          const sMs = new Date(startIso).getTime();
          const eMs = new Date(lastClockOut).getTime();
          if (eMs > sMs) totalCalculatedMinutes = Math.round((eMs - sMs) / 60000);
        }
      } else if (corr.fieldToCorrect === 'attendance_claim') {
        const claimMatch = corr.proposedValue.match(/^([\d-]+)\s*\((.+)\)$/s);
        if (claimMatch) {
          workDate = claimMatch[1].trim();
          const content = claimMatch[2].trim();

          // Try parsing split sessions (e.g., "08:35 AM - 10:35 AM [Training: MIM...], 11:00 AM - 02:30 PM [Office...]")
          const sessionSegments = content.split(/;|\n|,(?=\s*\d{1,2}:\d{2})/);

          for (const seg of sessionSegments) {
            const trimmed = seg.trim();
            if (!trimmed) continue;

            const timeMatch = trimmed.match(/(\d{1,2}:\d{2}\s*(?:AM|PM)?)\s*-\s*(\d{1,2}:\d{2}\s*(?:AM|PM)?)(?:\s*\[([^\]]+)\])?/i);
            if (timeMatch) {
              const startIso = parseTimeStr(workDate, timeMatch[1]);
              const endIso = parseTimeStr(workDate, timeMatch[2]);
              const metaNote = timeMatch[3] || corr.reason || 'Approved Session';

              let segWorkType: WorkSessionType = 'Office';
              const metaLower = metaNote.toLowerCase();
              if (metaLower.includes('training')) segWorkType = 'Training';
              else if (metaLower.includes('marketing')) segWorkType = 'Marketing';
              else if (metaLower.includes('remote') || metaLower.includes('work from home')) segWorkType = 'Work From Home';

              if (startIso && endIso) {
                const sMs = new Date(startIso).getTime();
                const eMs = new Date(endIso).getTime();
                const durMins = (!isNaN(sMs) && !isNaN(eMs) && eMs > sMs) ? Math.round((eMs - sMs) / (1000 * 60)) : 0;
                totalCalculatedMinutes += durMins;

                if (!firstClockIn || new Date(startIso) < new Date(firstClockIn)) {
                  firstClockIn = startIso;
                }
                if (!lastClockOut || new Date(endIso) > new Date(lastClockOut)) {
                  lastClockOut = endIso;
                }

                parsedSessions.push({
                  id: this.uuid(),
                  workType: segWorkType,
                  clockIn: startIso,
                  clockOut: endIso,
                  notes: metaNote,
                });
              }
            }
          }

          // Fallback if regex split failed but basic single time range exists
          if (parsedSessions.length === 0) {
            const times = content.split(/\s*-\s*/);
            if (times.length === 2) {
              firstClockIn = parseTimeStr(workDate, times[0]);
              lastClockOut = parseTimeStr(workDate, times[1]);
              if (firstClockIn && lastClockOut) {
                const sMs = new Date(firstClockIn).getTime();
                const eMs = new Date(lastClockOut).getTime();
                if (!isNaN(sMs) && !isNaN(eMs) && eMs > sMs) {
                  totalCalculatedMinutes = Math.round((eMs - sMs) / (1000 * 60));
                }
              }
            }
          }
        }
      }

      // Default single workType fallback
      let workType: WorkSessionType = 'Office';
      const reasonStr = corr.reason || '';
      const classMatch = reasonStr.match(/Classification:\s*([^,\n.]+)/i);
      if (classMatch) {
        const raw = classMatch[1].trim().toLowerCase();
        if (raw.includes('training')) workType = 'Training';
        else if (raw.includes('marketing')) workType = 'Marketing';
        else if (raw.includes('supervision')) workType = 'Supervision' as any;
        else if (raw.includes('travel')) workType = 'Travel' as any;
        else if (raw.includes('remote')) workType = 'Work From Home';
        else workType = 'Office';
      } else if (reasonStr.toLowerCase().includes('training')) {
        workType = 'Training';
      }

      if (parsedSessions.length === 0 && !record) {
        parsedSessions.push({
          id: this.uuid(),
          workType,
          clockIn: firstClockIn || workDate || nowIso(),
          clockOut: lastClockOut,
          notes: corr.reason || 'Approved Claim',
        });
      }

      // Resolve batch_id UUID for any Training sessions from flwdsk_batches
      if (parsedSessions.some((s) => s.workType === 'Training' && !s.batchId)) {
        try {
          const { data: batchRows } = await supabase
            .from('flwdsk_batches')
            .select('id, code, batch_no, training_name')
            .is('deleted_at', null);
          if (batchRows && batchRows.length > 0) {
            const normalizedBatches = batchRows.map((b: any) => ({
              id: b.id,
              code: b.code,
              batchNo: b.batch_no,
              trainingName: b.training_name,
            }));
            parsedSessions.forEach((s) => {
              if (s.workType === 'Training' && !s.batchId) {
                const resolved = resolveBatchId(normalizedBatches, s.notes) || resolveBatchId(normalizedBatches, corr.proposedValue);
                if (resolved) s.batchId = resolved;
              }
            });
          }
        } catch (batchErr) {
          console.warn('Could not resolve batchId for approved training session:', batchErr);
        }
      }

      const calculatedMins = totalCalculatedMinutes > 0 ? totalCalculatedMinutes : 480;

      if (!record) {
        // CREATE NEW ATTENDANCE RECORD
        const newRecord: AttendanceRecord = {
          id: this.uuid(),
          employeeId: corr.requestedBy,
          workDate: workDate || todayStr(),
          status: 'clocked_out',
          firstClockIn: firstClockIn || parsedSessions[0]?.clockIn,
          lastClockOut: lastClockOut || parsedSessions[parsedSessions.length - 1]?.clockOut,
          totalWorkingMinutes: calculatedMins,
          totalBreakMinutes: 0,
          sessions: parsedSessions,
          breaks: [],
          createdAt: nowIso(),
          updatedAt: nowIso(),
          createdBy: actor.id,
          updatedBy: actor.id,
          deletedAt: null,
          deletedBy: null,
        };
        await this.repo.create(newRecord, actor);
      } else {
        // UPDATE EXISTING ATTENDANCE RECORD
        const patch: Partial<AttendanceRecord> = {
          status: 'clocked_out',
          workDate: workDate || record.workDate,
          totalWorkingMinutes: totalCalculatedMinutes > 0 ? totalCalculatedMinutes : record.totalWorkingMinutes || calculatedMins,
          updatedAt: nowIso(),
          updatedBy: actor.id,
        };

        if (firstClockIn) patch.firstClockIn = firstClockIn;
        if (lastClockOut) patch.lastClockOut = lastClockOut;

        if (parsedSessions.length > 0) {
          patch.sessions = parsedSessions;
        } else if (record.sessions && record.sessions.length > 0) {
          if (lastClockOut) {
            patch.sessions = record.sessions.map((s, idx) =>
              idx === record.sessions!.length - 1 ? { ...s, clockOut: lastClockOut } : s
            );
          } else if (firstClockIn) {
            patch.sessions = record.sessions.map((s, idx) =>
              idx === 0 ? { ...s, clockIn: firstClockIn } : s
            );
          }
        }
        await this.repo.update(record.id, patch, actor);
      }

      await supabase
        .from('flwdsk_attendance_corrections')
        .update({
          status: 'approved',
          approver_id: actor.id,
          approver_notes: notes || null,
          approved_at: nowIso(),
          updated_at: nowIso(),
        })
        .eq('id', correctionId);

      this.corrections.delete(correctionId);

      return Ok(undefined);
    } catch (e) {
      console.error('Failed to approve attendance correction:', e);
      return Err(AppError.internal((e as any)?.message));
    }
  }

  async rejectCorrection(correctionId: UUID, actor: Actor, notes?: string): Promise<Result<void>> {
    try {
      await supabase
        .from('flwdsk_attendance_corrections')
        .update({
          status: 'rejected',
          approver_id: actor.id,
          approver_notes: notes || null,
          updated_at: nowIso(),
        })
        .eq('id', correctionId);

      this.corrections.delete(correctionId);
      return Ok(undefined);
    } catch (e) {
      console.error('Failed to reject attendance correction:', e);
      return Err(AppError.internal((e as any)?.message));
    }
  }

  async forceClockOutSession(recordId: UUID, clockOutTime?: string, notes?: string, actor?: Actor): Promise<Result<void>> {
    try {
      const record = await this.repo.findById(recordId);
      if (!record) return Err(AppError.notFound('Attendance record not found.'));

      const workDate = record.workDate || todayStr();
      const outTs = localDateTimeToUtcIso(workDate, clockOutTime || '17:30');

      const updatedSessions = (record.sessions || []).map((s) => {
        if (!s.clockOut) {
          return { ...s, clockOut: outTs, notes: notes ? `${s.notes || ''} [Force Closed: ${notes}]` : s.notes };
        }
        return s;
      });

      const updatedBreaks = (record.breaks || []).map((b) => {
        if (!b.endTime) {
          return { ...b, endTime: outTs };
        }
        return b;
      });

      const totalBreakMins = calculateMergedBreakMinutes(updatedBreaks);

      let totalMins = 0;
      if (updatedSessions.length > 0) {
        for (const s of updatedSessions) {
          if (s.clockIn && s.clockOut) {
            const inMs = new Date(s.clockIn).getTime();
            const outMs = new Date(s.clockOut).getTime();
            if (!isNaN(inMs) && !isNaN(outMs) && outMs > inMs) {
              totalMins += Math.round((outMs - inMs) / 60000);
            }
          }
        }
        totalMins = Math.max(0, totalMins - totalBreakMins);
      } else if (record.firstClockIn) {
        const startMs = new Date(record.firstClockIn).getTime();
        const endMs = new Date(outTs).getTime();
        if (!isNaN(startMs) && !isNaN(endMs) && endMs > startMs) {
          const grossMins = Math.round((endMs - startMs) / 60000);
          totalMins = Math.max(0, grossMins - totalBreakMins);
        }
      }

      const patch: Partial<AttendanceRecord> = {
        status: 'clocked_out',
        lastClockOut: outTs,
        totalWorkingMinutes: totalMins > 0 ? totalMins : 480,
        totalBreakMinutes: totalBreakMins,
        sessions: updatedSessions,
        breaks: updatedBreaks,
        updatedAt: nowIso(),
        updatedBy: actor?.id || record.employeeId,
      };

      await this.repo.update(record.id, patch, actor || { id: record.employeeId, role: 'Admin' });
      return Ok(undefined);
    } catch (e) {
      console.error('Failed to force clock out session:', e);
      return Err(AppError.internal((e as any)?.message));
    }
  }
}
