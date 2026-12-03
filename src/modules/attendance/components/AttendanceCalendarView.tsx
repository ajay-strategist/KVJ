import { useState, useMemo, useEffect } from 'react';
import { Card, SectionHeader, Badge } from '../../../shared/ui/components';
import { useEmployee } from '../../employee/hooks/useEmployee';
import { supabase } from '../../../shared/integration/supabase';
import { todayISO } from '../../../shared/utils/date';

export interface SessionEntry {
  location: string;
  type: string;
  startTime: string;
  endTime: string;
  tasks: Array<{ title: string; duration: string }>;
}

export interface CalendarDayDetail {
  dateNum: number;
  dayName: string;
  fullDate: string;
  status: 'present' | 'absent' | 'leave' | 'holiday';
  sessions?: SessionEntry[]; // Grouped multiple training entries for a single day
  location?: string;
  startTime?: string;
  endTime?: string;
  tasks?: Array<{ title: string; duration: string }>;
  hoursWorked: string;
  expenses: string;
  breakMinutes?: number;
  halfDay?: boolean;
  halfDayShift?: string;
  leaveType?: string;
}

export interface AttendanceCalendarViewProps {
  days: CalendarDayDetail[];
  selectedEmployeeName: string;
  showTopSummaries?: boolean;
  showBottomSummaries?: boolean;
  showCalendarGrid?: boolean;
  totalExpenses?: number;
  periodLabel?: string;
}

function getCurrentFinancialYear(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth(); // 0-indexed: 3 = April
  const startYear = month >= 3 ? year : year - 1;
  const endYearSuffix = String(startYear + 1).slice(-2);
  return `FY ${startYear}-${endYearSuffix}`;
}

export function AttendanceCalendarView({
  days,
  selectedEmployeeName,
  showTopSummaries = true,
  showBottomSummaries = true,
  showCalendarGrid = true,
  totalExpenses: propTotalExpenses,
  periodLabel,
}: AttendanceCalendarViewProps) {
  const periodSuffix = periodLabel ? ` - ${periodLabel}` : '';
  const [selectedDay, setSelectedDay] = useState<CalendarDayDetail | null>(null);
  const [selectedFY, setSelectedFY] = useState(getCurrentFinancialYear());
  const [fyAttendance, setFyAttendance] = useState<any[]>([]);
  const [fyLeaves, setFyLeaves] = useState<any[]>([]);
  const [fyExpenses, setFyExpenses] = useState<number>(0);
  const [fyHolidays, setFyHolidays] = useState<string[]>([]);

  const { employees } = useEmployee();

  // Load actual attendance & expenses across the entire selected Financial Year
  useEffect(() => {
    let active = true;
    const loadFYData = async () => {
      try {
        const matchFY = selectedFY.match(/(\d{4})/);
        const startYr = matchFY ? parseInt(matchFY[1], 10) : 2026;
        const fromDate = `${startYr}-04-01`;
        const toDate = `${startYr + 1}-03-31`;

        const selectedEmp = (employees || []).find((e) => {
          const fullName = `${e.firstName || ''} ${e.lastName || ''}`.trim();
          return fullName === (selectedEmployeeName || '').trim() || e.id === selectedEmployeeName;
        });

        let attQuery = supabase
          .from('flwdsk_attendance_records')
          .select('*')
          .gte('work_date', fromDate)
          .lte('work_date', toDate)
          .is('deleted_at', null);

        if (selectedEmp?.id) {
          attQuery = attQuery.eq('employee_id', selectedEmp.id);
        }

        const { data: attData } = await attQuery;

        let leaveQuery = supabase
          .from('flwdsk_leave_records')
          .select('*')
          .gte('end_date', fromDate)
          .lte('start_date', toDate)
          .eq('status', 'approved')
          .is('deleted_at', null);

        if (selectedEmp?.id) {
          leaveQuery = leaveQuery.eq('employee_id', selectedEmp.id);
        }

        const { data: leaveData } = await leaveQuery;

        let expQuery = supabase
          .from('flwdsk_expense_claims')
          .select('*')
          .gte('created_at', fromDate)
          .lte('created_at', `${startYr + 1}-03-31T23:59:59.999Z`)
          .is('deleted_at', null);

        if (selectedEmp?.id) {
          expQuery = expQuery.eq('employee_id', selectedEmp.id);
        }

        const { data: expData } = await expQuery;

        const { data: holData } = await supabase
          .from('flwdsk_declared_holidays')
          .select('*')
          .is('deleted_at', null);

        if (active) {
          if (attData) setFyAttendance(attData);
          if (leaveData) setFyLeaves(leaveData);
          if (expData) {
            const sumExp = expData
              .filter((c: any) => c.status === 'approved')
              .reduce((acc: number, c: any) => acc + (Number(c.amount) || 0), 0);
            setFyExpenses(sumExp);
          }
          if (holData) {
            setFyHolidays(holData.map((h: any) => h.holiday_date || h.date).filter(Boolean));
          }
        }
      } catch (err) {
        console.warn('Could not load FY data:', err);
      }
    };
    loadFYData();
    return () => {
      active = false;
    };
  }, [selectedFY, selectedEmployeeName, employees]);

  const getStatusColor = (status: 'present' | 'absent' | 'leave' | 'holiday') => {
    switch (status) {
      case 'present':
        return { bg: 'var(--bg-surface)', border: 'var(--border)', text: 'var(--text-primary)' };
      case 'leave':
        return { bg: '#FEF9C3', border: '#FDE047', text: '#B45309' };
      case 'holiday':
        return { bg: '#FEE2E2', border: '#FCA5A5', text: '#DC2626' };
      case 'absent':
      default:
        return { bg: 'var(--bg-sunken)', border: 'var(--border)', text: 'var(--text-muted)' };
    }
  };

  const getDayCellStyle = (d: CalendarDayDetail) => {
    if (d.status === 'holiday') {
      return { bg: '#FEE2E2', border: '#FCA5A5', text: '#DC2626' };
    }
    if (d.status === 'leave') {
      return { bg: '#FEF9C3', border: '#FDE047', text: '#B45309' };
    }
    if (d.status !== 'present') {
      return { bg: 'var(--bg-sunken)', border: 'var(--border)', text: 'var(--text-muted)' };
    }

    const sessions = d.sessions || [];
    const locJoined = [d.location || '', ...sessions.map((s) => `${s.location || ''} ${s.type || ''}`)].join(' ').toLowerCase();
    const isOfficeMode = locJoined.includes('office') || locJoined.includes('kvj') || (!d.location && sessions.length === 0);
    const hasExplicitOffice =
      locJoined.includes('office') ||
      locJoined.includes('kvj') ||
      sessions.some((s) => (s.type || '').toLowerCase() === 'office');

    const totalWorkedMins = Math.round(parseHoursWorked(d.hoursWorked) * 60);
    const netMins = Math.max(0, totalWorkedMins - (d.breakMinutes || 0));

    const isShortDuration =
      isOfficeMode &&
      Boolean(d.startTime) &&
      ((d.halfDay && netMins < 210) || (!d.halfDay && netMins < 420));

    if (isShortDuration) {
      return { bg: '#E0F2FE', border: '#7DD3FC', text: '#0369A1' };
    }

    const startMins = parseTime(d.startTime);
    const endMins = parseTime(d.endTime);
    const isLateIn = startMins !== null && startMins >= 9 * 60 + 31;
    const isEarlyOut = endMins !== null && endMins <= 17 * 60 + 29;
    const isLateOrEarly = isOfficeMode && (isLateIn || isEarlyOut);

    if (isLateOrEarly) {
      return { bg: '#F3E8FF', border: '#D8B4FE', text: '#7E22CE' };
    }

    if (hasExplicitOffice) {
      return { bg: '#ECFDF5', border: '#6EE7B7', text: '#047857' };
    }

    return { bg: 'var(--bg-surface)', border: 'var(--border)', text: 'var(--text-primary)' };
  };

  const daysOfWeek = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  // Helper to parse time strings like "08:30 AM" or "08:30" robustly
  const parseTime = (timeStr?: string) => {
    if (!timeStr) return null;
    const match12 = timeStr.match(/(\d+):(\d+)\s*(AM|PM)/i);
    if (match12) {
      let [_, hrs, mins, amp] = match12;
      let h = parseInt(hrs, 10);
      const m = parseInt(mins, 10);
      if (amp.toUpperCase() === 'PM' && h < 12) h += 12;
      if (amp.toUpperCase() === 'AM' && h === 12) h = 0;
      return h * 60 + m;
    }
    const match24 = timeStr.match(/(\d+):(\d+)/);
    if (match24) {
      const h = parseInt(match24[1], 10);
      const m = parseInt(match24[2], 10);
      return h * 60 + m;
    }
    return null;
  };

  const isLate = (timeStr?: string, workType?: string) => {
    const isOffice = !workType || workType.toLowerCase() === 'office' || workType.toLowerCase() === 'work';
    if (!isOffice) return false;
    const mins = parseTime(timeStr);
    return mins !== null && mins >= (9 * 60 + 31); // Late ONLY if clock-in is 09:31 AM or later for Office
  };

  const isEarly = (timeStr?: string) => {
    const mins = parseTime(timeStr);
    return mins !== null && mins < 17 * 60; // Early if clock-out is before 05:00 PM
  };

  const parseHoursWorked = (hoursWorkedStr?: string): number => {
    if (!hoursWorkedStr) return 0;
    const match = hoursWorkedStr.match(/(\d+)h\s*(\d+)m/);
    if (match) {
      const h = parseInt(match[1], 10);
      const m = parseInt(match[2], 10);
      return h + m / 60;
    }
    const matchNum = parseFloat(hoursWorkedStr.replace(/[^\d.]/g, ''));
    return isNaN(matchNum) ? 0 : matchNum;
  };

  // KVJ Analytics-only day: every session must be Office or Remote (Work From Home)
  // If ANY session is Training/Marketing/Other, the whole day is excluded from KVJ office calculations
  const isKvjDay = (d: CalendarDayDetail): boolean => {
    const kvjTypes = ['Office', 'Remote', 'Work From Home'];
    if (d.sessions && d.sessions.length > 0) {
      return d.sessions.every((s) => kvjTypes.includes(s.type || ''));
    }
    // No session breakdown — fall back to top-level type
    const topType = (d as any).workType || 'Office';
    return kvjTypes.includes(topType);
  };

  // Monthly summary stats calculated dynamically
  const monthlyStats = useMemo(() => {
    // Days in Month = non-Sunday AND non-declared-holiday
    const workingDaysInMonth = days.filter(
      (d) => d.dayName !== 'Sun' && d.status !== 'holiday'
    ).length;
    // KVJ-only clocked-in days: employee was present AND all sessions are
    // Office / Remote / WFH with no split (training/marketing) sessions.
    // status='present' already implies non-Sunday + non-declared-holiday
    // because those days carry status='holiday' in the calendar builder.
    const kvjScheduledDays = days.filter(
      (d) => d.status === 'present' && isKvjDay(d)
    ).length;
    const daysToBeWorked = days.filter((d) => d.dayName !== 'Sun' && d.status !== 'holiday').length;
    const noOfLeaves = days.reduce((sum, d) => {
      if (d.status === 'leave') return sum + (d.halfDay ? 0.5 : 1);
      if (d.halfDay) return sum + 0.5;
      return sum;
    }, 0);
    const holidayWorked = days.filter((d) => d.status === 'present' && d.dayName === 'Sun').length;
    const workingDays = days.filter((d) => d.status === 'present').length;
    const lateReporting = days.filter((d) => d.status === 'present' && isLate(d.startTime, (d as any).workType)).length;
    const earlyLeaving = days.filter((d) => d.status === 'present' && isEarly(d.endTime)).length;

    const totalBreakMins = days.reduce((sum, d) => sum + (d.breakMinutes || 0), 0);
    const totalBreakHrs = Math.round((totalBreakMins / 60) * 10) / 10;

    const computedExpenses = days.reduce((sum, d) => {
      const amt = parseFloat(d.expenses.replace(/[^\d.]/g, '')) || 0;
      return sum + amt;
    }, 0);
    const totalExpenses = typeof propTotalExpenses === 'number' ? propTotalExpenses : computedExpenses;

    const totalHoursWorked = days.reduce((sum, d) => {
      if (d.status === 'present') {
        return sum + parseHoursWorked(d.hoursWorked);
      }
      return sum;
    }, 0);

    // Expected = KVJ-only schedulable days × 8 hrs (4 hrs on Half Day leave; excludes Training/Marketing days)
    const expectedOfficeHours = days.reduce((sum, d) => {
      if (d.status === 'present' && isKvjDay(d)) {
        return sum + (d.halfDay ? 4 : 8);
      }
      return sum;
    }, 0);

    // Helper to calculate gross office duration (Clock In to Clock Out / gross duration) for a day
    const getGrossDurationHrs = (d: CalendarDayDetail): number => {
      const startMins = parseTime(d.startTime);
      const endMins = parseTime(d.endTime);
      if (startMins !== null && endMins !== null && endMins > startMins) {
        return (endMins - startMins) / 60;
      }
      return parseHoursWorked(d.hoursWorked) + (d.breakMinutes || 0) / 60;
    };

    // Actual = gross office presence duration on days that were purely KVJ (Office/Remote) sessions
    const actualOfficeHours = Math.round(
      days
        .filter((d) => d.status === 'present' && isKvjDay(d))
        .reduce((sum, d) => sum + getGrossDurationHrs(d), 0) * 10
    ) / 10;

    return {
      workingDaysInMonth,
      daysToBeWorked,
      kvjScheduledDays,
      noOfLeaves,
      holidayWorked,
      workingDays,
      expectedOfficeHours,
      actualOfficeHours,
      lateReporting,
      earlyLeaving,
      totalBreakHrs,
      totalExpenses,
      totalHoursWorked: Math.round(totalHoursWorked * 10) / 10,
    };
  }, [days]);

  // Financial Year Accumulated Stats matching specs starting from April 1st
  const fyStats = useMemo(() => {
    const selectedEmp = (employees || []).find((e) => {
      const fullName = `${e.firstName || ''} ${e.lastName || ''}`.trim();
      return fullName === (selectedEmployeeName || '').trim() || e.id === selectedEmployeeName;
    }) || employees[0];
    const joinedDate = selectedEmp?.dateOfJoining || '—';

    // KVJ-only helper for FY raw DB records: all sessions must be Office or Remote
    const kvjSessionTypes = ['Office', 'Remote', 'Work From Home'];
    const isFyRecordKvjOnly = (r: any): boolean => {
      const sessions: any[] = r.sessions || r.work_sessions || [];
      if (sessions.length > 0) {
        return sessions.every((s: any) => kvjSessionTypes.includes(s.work_type || s.workType || 'Office'));
      }
      // No session breakdown — use top-level work_type
      return kvjSessionTypes.includes(r.work_type || 'Office');
    };

    // If we have actual FY attendance records, aggregate them accurately across the financial year
    if (fyAttendance.length > 0) {
      const workingDaysFY = fyAttendance.filter(
        (r) => r.status === 'present' || r.status === 'clocked_out' || r.status === 'on_break' || (r.total_working_minutes && r.total_working_minutes > 0)
      ).length;

      const lateReportingFY = fyAttendance.filter((r) => {
        if (r.late_minutes && r.late_minutes > 0) return true;
        if (r.first_clock_in) {
          const d = new Date(r.first_clock_in);
          const mins = d.getHours() * 60 + d.getMinutes();
          return mins >= (9 * 60 + 31);
        }
        return false;
      }).length;

      const earlyLeavingFY = fyAttendance.filter((r) => {
        if (r.early_departure_minutes && r.early_departure_minutes > 0) return true;
        if (r.last_clock_out) {
          const d = new Date(r.last_clock_out);
          const mins = d.getHours() * 60 + d.getMinutes();
          return mins < 17 * 60;
        }
        return false;
      }).length;

      const totalBreakMins = fyAttendance.reduce((sum, r) => sum + (Number(r.total_break_minutes) || 0), 0);
      const totalBreakHrsFY = Math.round((totalBreakMins / 60) * 10) / 10;

      const totalWorkingMins = fyAttendance.reduce((sum, r) => sum + (Number(r.total_working_minutes) || 0), 0);
      const totalHoursWorkedFY = Math.round((totalWorkingMins / 60) * 10) / 10;

      // holSet defined early so it can be reused for kvjDaysFY, actualOfficeHoursFY,
      // and holidayWorkedFY without re-allocating the Set.
      const holSet = new Set(fyHolidays);

      // KVJ-only clocked-in days: present, all sessions Office/Remote/WFH (no split),
      // Sundays and declared holidays excluded (those count as Holiday Worked instead).
      const kvjDaysFY = fyAttendance.filter(
        (r) =>
          (r.status === 'present' || r.status === 'clocked_out' ||
            (r.total_working_minutes && r.total_working_minutes > 0)) &&
          isFyRecordKvjOnly(r) &&
          new Date(r.work_date).getDay() !== 0 &&   // exclude Sundays
          !holSet.has(r.work_date)                  // exclude declared holidays
      ).length;

      // Expected = KVJ-only clocked-in days × 8 (training/holiday/Sunday days excluded)
      const expectedOfficeHoursFY = kvjDaysFY * 8;

      // Actual = gross presence duration (working + break minutes / clock in to clock out) on KVJ-only days (same Sunday/holiday exclusion)
      const actualOfficeHoursFY = Math.round(
        fyAttendance
          .filter(
            (r) =>
              isFyRecordKvjOnly(r) &&
              (Number(r.total_working_minutes) > 0 || (r.first_clock_in && r.last_clock_out)) &&
              new Date(r.work_date).getDay() !== 0 &&
              !holSet.has(r.work_date)
          )
          .reduce((sum, r) => {
            if (r.first_clock_in && r.last_clock_out) {
              const startTs = new Date(r.first_clock_in).getTime();
              const endTs = new Date(r.last_clock_out).getTime();
              if (!isNaN(startTs) && !isNaN(endTs) && endTs > startTs) {
                return sum + (endTs - startTs) / 60000;
              }
            }
            return sum + (Number(r.total_working_minutes) || 0) + (Number(r.total_break_minutes) || 0);
          }, 0) / 60 * 10
      ) / 10;

      const noOfLeavesFY = (fyLeaves || []).reduce((acc: number, l: any) => {
        if (!l.start_date || !l.end_date) return acc + 1;
        const s = new Date(l.start_date).getTime();
        const e = new Date(l.end_date).getTime();
        const diff = Math.max(1, Math.round((e - s) / 86400000) + 1);
        return acc + (l.half_day ? 0.5 * diff : diff);
      }, 0);

      const holidayWorkedFY = fyAttendance.filter(
        (r) => new Date(r.work_date).getDay() === 0 || holSet.has(r.work_date)
      ).length;

      return {
        joinedDate,
        workingDaysFY,
        noOfLeavesFY,
        holidayWorkedFY,
        expectedOfficeHoursFY,
        actualOfficeHoursFY,
        lateReportingFY,
        earlyLeavingFY,
        totalBreakHrsFY,
        totalExpensesFY: fyExpenses,
        totalHoursWorkedFY,
      };
    }

    // Fallback baseline if no DB records found yet
    const matchFY = selectedFY.match(/(\d{4})/);
    const startYr = matchFY ? parseInt(matchFY[1], 10) : 2026;
    const fyStart = `${startYr}-04-01`;
    const todayStr = todayISO();
    const effStart = joinedDate && joinedDate !== '—' && joinedDate > fyStart ? joinedDate : fyStart;
    const effEnd = todayStr < `${startYr + 1}-03-31` ? todayStr : `${startYr + 1}-03-31`;

    let daysCount = 0;
    if (effStart <= effEnd) {
      const cur = new Date(effStart);
      const endD = new Date(effEnd);
      while (cur <= endD) {
        if (cur.getDay() !== 0) daysCount++;
        cur.setDate(cur.getDate() + 1);
      }
    }

    return {
      joinedDate,
      workingDaysFY: daysCount || monthlyStats.workingDays,
      noOfLeavesFY: 0,
      holidayWorkedFY: 0,
      expectedOfficeHoursFY: (daysCount || monthlyStats.kvjScheduledDays) * 8,
      actualOfficeHoursFY: 0,
      lateReportingFY: 0,
      earlyLeavingFY: 0,
      totalBreakHrsFY: 0,
      totalExpensesFY: 0,
      totalHoursWorkedFY: 0,
    };
  }, [fyAttendance, fyLeaves, fyExpenses, fyHolidays, monthlyStats, employees, selectedEmployeeName, selectedFY]);

  const orgBreakdown = useMemo(() => {
    const orgMap: Record<string, { totalHrs: number; count: number }> = {};
    days.forEach((d) => {
      if (d.status === 'present') {
        const loc = d.location || 'Office';
        const hrs = parseHoursWorked(d.hoursWorked);
        if (!orgMap[loc]) orgMap[loc] = { totalHrs: 0, count: 0 };
        orgMap[loc].totalHrs += hrs;
        orgMap[loc].count += 1;
      }
    });
    return Object.entries(orgMap).map(([organization, data]) => ({
      organization,
      avgDuration: data.count > 0 ? Math.round((data.totalHrs / data.count) * 10) / 10 : 0,
    }));
  }, [days]);

  const classSupervisionSummary = useMemo(() => {
    const instMap: Record<string, { physicalCount: number; onlineCount: number; physicalDur: number; onlineDur: number }> = {};
    days.forEach((d) => {
      if (d.status === 'present') {
        const loc = d.location || 'Office';
        if (loc === 'Office') return;
        const hrs = parseHoursWorked(d.hoursWorked);
        if (!instMap[loc]) instMap[loc] = { physicalCount: 0, onlineCount: 0, physicalDur: 0, onlineDur: 0 };

        const isOnline = d.sessions?.some((s) => s.location.toLowerCase().includes('online')) || false;
        if (isOnline) {
          instMap[loc].onlineCount += 1;
          instMap[loc].onlineDur += hrs;
        } else {
          instMap[loc].physicalCount += 1;
          instMap[loc].physicalDur += hrs;
        }
      }
    });
    return Object.entries(instMap).map(([institution, data]) => ({
      institution,
      physicalClasses: data.physicalCount,
      onlineClasses: data.onlineCount,
      physicalClassDuration: data.physicalDur,
      onlineDuration: data.onlineDur,
      totalPhysicalDuration: data.physicalDur + data.onlineDur,
    }));
  }, [days]);


  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Top Section: Shared Monthly & Financial Year Summaries */}
      {showTopSummaries && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16 }}>
          {/* Monthly Summary */}
        <Card>
          <SectionHeader title={`Monthly Summary — ${selectedEmployeeName}${periodSuffix}`} />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, fontSize: 13 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 8px', background: 'var(--bg-sunken)', borderRadius: 'var(--radius-xs)' }}>
              <span style={{ color: 'var(--text-muted)' }}>Days in Month:</span> <strong>{monthlyStats.workingDaysInMonth}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 8px', background: 'var(--bg-sunken)', borderRadius: 'var(--radius-xs)' }}>
              <span style={{ color: 'var(--text-muted)' }}>Working Days:</span> <strong>{monthlyStats.workingDays}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 8px', background: 'rgba(245, 158, 11, 0.1)', borderRadius: 'var(--radius-xs)' }}>
              <span style={{ color: 'var(--status-warning)' }}>No. of Leaves:</span> <strong style={{ color: 'var(--status-warning)' }}>{monthlyStats.noOfLeaves}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 8px', background: 'var(--bg-sunken)', borderRadius: 'var(--radius-xs)' }}>
              <span style={{ color: 'var(--brand)' }}>Holiday Worked:</span> <strong style={{ color: 'var(--brand)' }}>{monthlyStats.holidayWorked}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 8px', background: 'var(--bg-sunken)', borderRadius: 'var(--radius-xs)' }}>
              <span style={{ color: 'var(--text-muted)' }}>Late / Early:</span> <strong>{monthlyStats.lateReporting} / {monthlyStats.earlyLeaving}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 8px', background: 'var(--bg-sunken)', borderRadius: 'var(--radius-xs)' }}>
              <span style={{ color: 'var(--text-muted)' }}>Total Break:</span> <strong>{monthlyStats.totalBreakHrs}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 8px', background: 'var(--bg-sunken)', borderRadius: 'var(--radius-xs)' }}>
              <span style={{ color: 'var(--text-muted)' }}>Total Hours Worked:</span> <strong>{monthlyStats.totalHoursWorked}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 8px', background: 'rgba(99, 102, 241, 0.08)', borderRadius: 'var(--radius-xs)' }}>
              <span style={{ color: 'var(--brand)', fontWeight: 600 }}>Expected Office Hours:</span> <strong style={{ color: 'var(--brand)' }}>{monthlyStats.expectedOfficeHours} hrs</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 8px', background: 'rgba(99, 102, 241, 0.05)', borderRadius: 'var(--radius-xs)', borderLeft: '3px solid var(--brand)' }}>
              <span style={{ color: 'var(--brand)', fontWeight: 600 }}>Actual Office Hours:</span> <strong style={{ color: 'var(--brand)' }}>{monthlyStats.actualOfficeHours} hrs</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 8px', background: 'rgba(34, 197, 94, 0.1)', borderRadius: 'var(--radius-xs)', borderLeft: '3px solid #22C55E' }}>
              <span style={{ fontWeight: 600 }}>Total Expenses:</span> <strong style={{ color: 'var(--status-success)', fontSize: 13 }}>₹ {monthlyStats.totalExpenses.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
            </div>
          </div>
        </Card>

        {/* Financial Year (FY) Summary */}
        <Card>
          <SectionHeader
            title="Financial Year (FY) Summary"
            action={
              <select
                className="kvj-select"
                value={selectedFY}
                onChange={(e) => setSelectedFY(e.target.value)}
                style={{ padding: '4px 8px', fontSize: 12, borderRadius: 'var(--radius-xs)', width: 175, maxWidth: '100%', flexShrink: 0 }}
              >
                <option value="FY 2026-27">FY 2026-27 (Apr–Mar)</option>
                <option value="FY 2025-26">FY 2025-26 (Apr–Mar)</option>
              </select>
            }
          />

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, fontSize: 13 }}>
            <div style={{ gridColumn: 'span 2', display: 'flex', justifyContent: 'space-between', padding: '6px 8px', background: 'var(--bg-sunken)', borderRadius: 'var(--radius-xs)' }}>
              <span style={{ color: 'var(--text-muted)' }}>Employee Joined Date:</span> <strong>📅 {fyStats.joinedDate}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 8px', background: 'var(--bg-sunken)', borderRadius: 'var(--radius-xs)' }}>
              <span style={{ color: 'var(--text-muted)' }}>FY Working Days:</span> <strong>{fyStats.workingDaysFY}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 8px', background: 'rgba(245, 158, 11, 0.1)', borderRadius: 'var(--radius-xs)' }}>
              <span style={{ color: 'var(--status-warning)' }}>FY Total Leaves:</span> <strong style={{ color: 'var(--status-warning)' }}>{fyStats.noOfLeavesFY}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 8px', background: 'var(--bg-sunken)', borderRadius: 'var(--radius-xs)' }}>
              <span style={{ color: 'var(--text-muted)' }}>FY Late / Early:</span> <strong>{fyStats.lateReportingFY} / {fyStats.earlyLeavingFY}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 8px', background: 'var(--bg-sunken)', borderRadius: 'var(--radius-xs)' }}>
              <span style={{ color: 'var(--text-muted)' }}>FY Total Break:</span> <strong>{fyStats.totalBreakHrsFY} hrs</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 8px', background: 'rgba(99, 102, 241, 0.08)', borderRadius: 'var(--radius-xs)' }}>
              <span style={{ color: 'var(--brand)', fontWeight: 600 }}>FY Expected Office Hours:</span> <strong style={{ color: 'var(--brand)' }}>{fyStats.expectedOfficeHoursFY} hrs</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 8px', background: 'rgba(99, 102, 241, 0.05)', borderRadius: 'var(--radius-xs)', borderLeft: '3px solid var(--brand)' }}>
              <span style={{ color: 'var(--brand)', fontWeight: 600 }}>FY Actual Office Hours:</span> <strong style={{ color: 'var(--brand)' }}>{fyStats.actualOfficeHoursFY} hrs</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 8px', background: 'var(--bg-sunken)', borderRadius: 'var(--radius-xs)' }}>
              <span style={{ color: 'var(--text-muted)' }}>FY Total Hours Worked:</span> <strong>{fyStats.totalHoursWorkedFY} hrs</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 8px', background: 'rgba(95, 211, 232, 0.12)', borderRadius: 'var(--radius-xs)', borderLeft: '3px solid var(--accent)' }}>
              <span style={{ fontWeight: 600 }}>FY Total Expenses:</span> <strong style={{ color: 'var(--accent)', fontSize: 13 }}>₹ {fyStats.totalExpensesFY.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
            </div>
          </div>
        </Card>
      </div>
      )}

      {/* Main Core Full-Width Calendar View Grid (Grouped Multiple Sessions) */}
      {showCalendarGrid && days.length > 0 && (
        <Card>
          <SectionHeader title={`Monthly Attendance Calendar Grid — ${selectedEmployeeName}`} />

          {/* Days of week header */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 8, marginBottom: 8, textAlign: 'center', fontWeight: 600, fontSize: 12, color: 'var(--text-muted)' }}>
            {daysOfWeek.map((d) => (
              <div key={d} style={{ padding: '4px 0' }}>{d}</div>
            ))}
          </div>

          {/* Calendar Days Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 8 }}>
            {days.map((d, i) => {
              const styles = getDayCellStyle(d);
              const startColIdx = daysOfWeek.indexOf(d.dayName);
              return (
                <div
                  key={i}
                  onClick={() => setSelectedDay(d)}
                  style={{
                    gridColumnStart: i === 0 && startColIdx !== -1 ? startColIdx + 1 : undefined,
                    background: styles.bg,
                    border: `1.5px solid ${styles.border}`,
                    borderRadius: 'var(--radius-sm)',
                    padding: 8,
                    minHeight: 115,
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    cursor: 'pointer',
                    transition: 'transform 0.15s ease, box-shadow 0.15s ease',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                      <span style={{ fontSize: 13, fontWeight: 700, color: styles.text }}>{d.dateNum}</span>
                      <span style={{ fontSize: 12, textTransform: 'uppercase', color: 'var(--text-muted)' }}>{d.dayName}</span>
                    </div>

                    {/* Grouped Multiple Sessions or Single Session */}
                    {d.sessions && d.sessions.length > 0 ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 2 }}>
                        {d.sessions.map((s, sIdx) => (
                          <div key={sIdx} style={{ fontSize: 12, lineHeight: 1.25, background: 'var(--bg-surface)', padding: '2px 4px', borderRadius: 'var(--radius-xs)', border: '1px solid var(--border)' }}>
                            <div style={{ fontWeight: 700, color: 'var(--brand)', whiteSpace: 'normal', wordBreak: 'break-word', overflowWrap: 'anywhere' }} title={s.location}>
                              📍 {s.location}
                            </div>
                            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                              🕒 {s.startTime} - {s.endTime}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <>
                        {d.location && (
                          <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--brand)', marginBottom: 2, whiteSpace: 'normal', wordBreak: 'break-word', overflowWrap: 'anywhere' }} title={d.location}>
                            📍 {d.location}
                          </div>
                        )}

                        {d.startTime && d.endTime && (
                          <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4 }}>
                            🕒 {d.startTime} - {d.endTime}
                          </div>
                        )}
                      </>
                    )}

                    {d.tasks && d.tasks.length > 0 && !d.sessions && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 2, marginTop: 2 }}>
                        {d.tasks.slice(0, 1).map((t, idx) => (
                          <div key={idx} style={{ fontSize: 12, color: 'var(--text-muted)', whiteSpace: 'normal', wordBreak: 'break-word', overflowWrap: 'anywhere' }}>
                            ✓ {t.title}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {d.hoursWorked && (
                    <div style={{ fontSize: 12, fontWeight: 700, color: styles.text, textAlign: 'right', marginTop: 4 }}>
                      ⏱ {d.hoursWorked}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* Selected Day Popout Details */}
      {selectedDay && (
        <Card style={{ borderLeft: `4px solid ${getDayCellStyle(selectedDay).border}` }}>
          <SectionHeader title={`Details: ${selectedDay.fullDate}`} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
            <div><strong>Status:</strong> <Badge tone={selectedDay.status === 'present' ? 'success' : selectedDay.status === 'holiday' ? 'danger' : 'warning'}>{selectedDay.status.toUpperCase()}</Badge></div>

            {selectedDay.sessions && selectedDay.sessions.length > 0 ? (
              <div>
                <strong>Grouped Training Sessions ({selectedDay.sessions.length}):</strong>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
                  {selectedDay.sessions.map((s, idx) => (
                    <div key={idx} style={{ padding: '6px 10px', background: 'var(--bg-sunken)', borderRadius: 'var(--radius-xs)', fontSize: 12 }}>
                      <div>📍 <strong>{s.location}</strong> ({s.type})</div>
                      <div>🕒 Time: {s.startTime} - {s.endTime}</div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <>
                <div><strong>Location:</strong> {selectedDay.location || 'N/A'}</div>
                <div><strong>Timeline:</strong> {selectedDay.startTime && selectedDay.endTime ? `${selectedDay.startTime} - ${selectedDay.endTime}` : 'N/A'}</div>
              </>
            )}

            <div><strong>Total Hours Worked:</strong> {selectedDay.hoursWorked || 'N/A'}</div>
          </div>
        </Card>
      )}

      {/* Bottom Section: Organization-wise Average Duration & Class Supervision Summary */}
      {showBottomSummaries && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
          {/* Organization vs Avg Duration */}
          <Card>
            <SectionHeader title={`Organization vs Avg Duration${periodSuffix}`} />
            <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border)', textAlign: 'left', color: 'var(--text-muted)' }}>
                  <th style={{ padding: '6px 0' }}>Organization</th>
                  <th style={{ textAlign: 'right' }}>Avg Duration (hr)</th>
                </tr>
              </thead>
              <tbody>
                {orgBreakdown.map((row) => (
                  <tr key={row.organization} style={{ borderBottom: '1px dashed var(--border)' }}>
                    <td style={{ padding: '6px 0' }}>{row.organization}</td>
                    <td style={{ textAlign: 'right', fontWeight: 600 }}>{row.avgDuration} hrs</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          {/* Class & Supervision Training Summary */}
          <Card>
            <SectionHeader title={`Class & Supervision Training Summary${periodSuffix}`} />
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse', textAlign: 'left' }}>
                <thead>
                  <tr style={{ background: 'var(--bg-sunken)', color: 'var(--text-primary)' }}>
                    <th style={{ padding: 6 }}>Institution</th>
                    <th style={{ padding: 6, textAlign: 'center' }}>Physical Classes</th>
                    <th style={{ padding: 6, textAlign: 'center' }}>Online Classes</th>
                    <th style={{ padding: 6, textAlign: 'center' }}>Duration</th>
                  </tr>
                </thead>
                <tbody>
                  {classSupervisionSummary.map((c) => (
                    <tr key={c.institution} style={{ borderBottom: '1px solid var(--border)' }}>
                      <td style={{ padding: 6, fontWeight: 600 }}>{c.institution}</td>
                      <td style={{ padding: 6, textAlign: 'center' }}>{c.physicalClasses}</td>
                      <td style={{ padding: 6, textAlign: 'center' }}>{c.onlineClasses}</td>
                      <td style={{ padding: 6, textAlign: 'center', fontWeight: 700, color: 'var(--brand)', whiteSpace: 'nowrap' }}>{c.totalPhysicalDuration.toFixed(1)} hrs</td>
                    </tr>
                  ))}
                </tbody>
                {classSupervisionSummary.length > 0 && (
                  <tfoot>
                    <tr style={{ background: 'var(--bg-sunken)', borderTop: '2px solid var(--border)', fontWeight: 800 }}>
                      <td style={{ padding: 6, color: 'var(--text-primary)' }}>Total</td>
                      <td style={{ padding: 6, textAlign: 'center', color: 'var(--text-primary)' }}>
                        {classSupervisionSummary.reduce((sum, c) => sum + c.physicalClasses, 0)}
                      </td>
                      <td style={{ padding: 6, textAlign: 'center', color: 'var(--text-primary)' }}>
                        {classSupervisionSummary.reduce((sum, c) => sum + c.onlineClasses, 0)}
                      </td>
                      <td style={{ padding: 6, textAlign: 'center', color: 'var(--brand)', whiteSpace: 'nowrap' }}>
                        {classSupervisionSummary.reduce((sum, c) => sum + c.totalPhysicalDuration, 0).toFixed(1)} hrs
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
