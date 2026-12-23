/**
 * KVJ Analytics — Task Dashboard & Approval Workflow (Phase 2 Enterprise Upgrade)
 *
 * Workflow Pipeline per Spec Section 8:
 *  Pending Approval → Approved (To Do) → Accepted → In Progress → Under Review → Completed
 *
 * Rules:
 *  - When an Employee assigns a task, status defaults to 'Pending Approval'.
 *  - Managers/CEO/Admin see a Pending Approval queue with Approve & Reject actions.
 *  - Assigned employees receive a notification and see an "Accept Task" button.
 *  - Workflow status pipeline strip rendered on every task card.
 */

import { useMemo, useState, useEffect, useCallback } from 'react';
import { PageHeader, Card, Button, Badge, WorkflowStrip } from '../../../shared/ui/components';
import Drawer from '../../../shared/ui/Drawer';
import Modal from '../../../shared/ui/Modal';
import { Form, TextField, SelectField, TextAreaField, DatePickerField } from '../../../shared/forms/form';
import { useNotifications } from '../../../shared/notifications/NotificationProvider';
import { useDialog } from '../../../shared/feedback/DialogProvider';
import { useAuth } from '../../auth/AuthProvider';
import { usePermissions } from '../../../shared/permissions/react';
import { todayISO, addDaysISO, formatDisplayDate, toLocalISODate } from '../../../shared/utils/date';
import { exportToExcel } from '../../../shared/utils/exportToExcel';
import { ChecklistMultiSelect } from '../../../shared/ui/ChecklistMultiSelect';
import { useDevice } from '../../../shared/hooks/responsive';

import { useProject } from '../hooks/useProject';
import { useTaskSessions, saveSessionNote, getSessionNotesMap } from '../hooks/useTaskSessions';
import { useEmployee } from '../../employee/hooks/useEmployee';
import type { UUID } from '../../../core/types';
import { taskTimerStore } from '../../../shared/utils/taskTimerStore';
import { formatHoursMinutes } from '../../../shared/utils/taskDuration';
import { TaskFormModal } from '../forms/TaskFormModal';
import { TaskWorklogUpdatesDrawer } from '../components/TaskWorklogUpdatesDrawer';
import { supabase } from '../../../shared/integration/supabase';

export type TaskStatus = 'Pending Approval' | 'To Do' | 'In Progress' | 'Under Review' | 'Completed';

export interface TaskItem {
  id: string;
  name: string;
  category: 'Office Task' | 'Project Task';
  projectName?: string;
  supervisor: string;
  supervisorId?: string;
  assignee: string;
  dueDate: string;
  startDate?: string;
  endDate?: string;
  description?: string;
  proposedHours?: number;
  status: TaskStatus;
  totalHoursWorked: number;
  approvedBy?: string;
  approvedAt?: string;
  acceptedAt?: string;
  approvalStatus?: string | null;
  reworkNotes?: string;
  assigneeId?: string;
  assignedByEmployeeId?: string;
  latestUpdate?: string;
  worklogUpdatesCount?: number;
  dailyTimeEntries: Array<{
    id: string;
    date: string;
    loggedByRole: 'Assignee' | 'Supervisor';
    loggedByName: string;
    durationHrs: number;
    description: string;
    status: 'Pending Review' | 'Approved';
  }>;
}

export function TaskBoard({
  projectData,
  selectedEmployeeId,
  commonFilters,
}: {
  projectData?: any;
  selectedEmployeeId?: string;
  commonFilters?: any;
}) {
  const { user } = useAuth();
  const device = useDevice();
  const isMobile = device === 'mobile';
  const { toast } = useNotifications();
  const { prompt } = useDialog();
  const { can } = usePermissions();
  const isSupervisorRole = can('task', 'approve');
  // Assignment/creation approval is the CEO's decision (Admin included as the
  // system superuser). Managers can still review finished work below, but they
  // cannot approve who a task is assigned to.
  const canApproveAssignment = ['CEO', 'ADMIN'].includes((user?.role || '').toUpperCase());

  const [categoryFilter, setCategoryFilter] = useState<'all' | 'Office Task' | 'Project Task'>('all');
  const [statusFilters, setStatusFilters] = useState<string[]>([]);
  const [dateWindowFilter, setDateWindowFilter] = useState<'next_3_days' | 'today' | 'all'>('all');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const [searchQuery, setSearchQuery] = useState('');
  const [showCompleted, setShowCompleted] = useState<boolean>(false);

  const [createTaskOpen, setCreateTaskOpen] = useState(false);
  const [timeEntryOpen, setTimeEntryOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);
  const [editTaskOpen, setEditTaskOpen] = useState(false);
  const [selectedTask, setSelectedTask] = useState<TaskItem | null>(null);

  const todayStr = useMemo(() => todayISO(), []);

  const [tasksList, setTasksList] = useState<TaskItem[]>([]);

  const localProjectData = useProject();
  const { startSession, pauseSession, completeSession, listSessions } = useTaskSessions();
  const [taskSessions, setTaskSessions] = useState<any[]>([]);
  const [selectedTaskForUpdates, setSelectedTaskForUpdates] = useState<any | null>(null);

  useEffect(() => {
    let active = true;
    listSessions().then((data) => {
      if (active) setTaskSessions(data);
    }).catch(() => {});
    return () => { active = false; };
  }, [listSessions]);

  const actualProjectData = projectData || localProjectData;
  const projects = actualProjectData?.projects || [];
  const tasks = actualProjectData?.tasks || [];
  const allocations = actualProjectData?.allocations || [];
  const timesheets = actualProjectData?.timesheets || [];
  const {
    createTask,
    updateTask,
    deleteTask,
    submitTask,
    requestRework,
    approveTaskSubmission,
    requestTaskAssignment,
    approveTaskAssignment,
    logTimesheet,
    approveTimesheet,
    refresh,
  } = actualProjectData || {};

  const activeProjects = useMemo(() => {
    return (projects || []).filter((p: any) => 
      p.status !== 'Completed' && 
      p.status !== 'completed' && 
      p.status !== 'Closed' && 
      p.status !== 'closed'
    );
  }, [projects]);

  /**
   * Evaluates if the current user has approval authority for a task:
   * 1. If pending_assignment_approval:
   *    - Peer assignment (assignedByEmployeeId !== assigneeId): Only Admin / CEO / Manager can approve.
   *    - Self-assigned Project task: Project Supervisor OR Admin / CEO / Manager can approve.
   * 2. If review / task completion:
   *    - Admin / CEO / Manager, Project Supervisor, or Task Supervisor can evaluate and approve.
   */
  const canUserApproveTask = useCallback((taskItem: any) => {
    if (!taskItem) return false;
    const roleUpper = (user?.role || '').toUpperCase();
    const isAdminCeoOrManager = roleUpper === 'ADMIN' || roleUpper === 'CEO' || roleUpper === 'MANAGER';

    // 1. Assignment approval
    if (taskItem.approvalStatus === 'pending_assignment_approval') {
      const isPeerAssignment = Boolean(
        taskItem.assignedByEmployeeId &&
        taskItem.assigneeId &&
        taskItem.assignedByEmployeeId !== taskItem.assigneeId
      );

      // Rule: If an employee assigned a task to another employee, ONLY Admin / CEO / Manager can approve.
      // (Project Supervisor cannot approve peer assignments).
      if (isPeerAssignment) {
        return isAdminCeoOrManager;
      }

      // Self-assigned task in a project: Project Supervisor OR Admin / CEO / Manager can approve
      if (isAdminCeoOrManager) return true;

      const safeProjects = Array.isArray(projects) ? projects : [];
      const proj = safeProjects.find((p: any) => p.id === taskItem.projectId);
      const projSupId = (proj as any)?.supervisorId || (proj as any)?.supervisor_id;
      if (projSupId && projSupId === user?.id && user?.id !== taskItem.assigneeId) {
        return true;
      }

      return false;
    }

    // 2. Task completion / review approval
    if (isAdminCeoOrManager) return true;

    // Check Project Supervisor
    const safeProjects = Array.isArray(projects) ? projects : [];
    const proj = safeProjects.find((p: any) => p.id === taskItem.projectId);
    const projSupId = (proj as any)?.supervisorId || (proj as any)?.supervisor_id;
    if (projSupId && projSupId === user?.id && user?.id !== taskItem.assigneeId) {
      return true;
    }

    // Check Task Supervisor (only if not assignee themselves)
    if (taskItem.supervisorId && taskItem.supervisorId === user?.id && taskItem.supervisorId !== taskItem.assigneeId) {
      return true;
    }

    return false;
  }, [user?.id, user?.role, projects]);

  // Active timers tracking synced with taskTimerStore
  const [timers, setTimers] = useState<Record<string, { startTime: number; elapsedMs: number; isRunning: boolean }>>(() => {
    return taskTimerStore.getTimers();
  });

  useEffect(() => {
    const unsubscribe = taskTimerStore.subscribe((updated) => {
      setTimers(updated);
    });
    return unsubscribe;
  }, []);

  const [tick, setTick] = useState(0);
  useEffect(() => {
    // Refresh running-task durations once a minute, not every second, so the
    // whole Task Board doesn't redraw 60× a minute. Minute precision is enough.
    const interval = setInterval(() => setTick(t => t + 1), 60000);
    return () => clearInterval(interval);
  }, []);

  const getTaskDurationString = (taskId: string, t?: any) => {
    const timer = timers[taskId];
    const targetTask = t || (tasks || []).find((item: any) => item.id === taskId);
    const dbHours = Number((targetTask as any)?.actualHours || (targetTask as any)?.hoursWorked || 0);
    const dbSecs = Math.round(dbHours * 3600);

    let timerSecs = 0;
    if (timer) {
      let totalMs = timer.elapsedMs;
      if (timer.isRunning) {
        totalMs += Math.max(0, Date.now() - timer.startTime);
      }
      timerSecs = Math.floor(totalMs / 1000);
    }
    const finalSecs = Math.max(timerSecs, dbSecs);
    return formatHoursMinutes(finalSecs);
  };

  const getTaskDurationHours = (taskId: string, t?: any) => {
    const timer = timers[taskId];
    const targetTask = t || (tasks || []).find((item: any) => item.id === taskId);
    const dbHours = Number((targetTask as any)?.actualHours || (targetTask as any)?.hoursWorked || 0);

    let timerMs = 0;
    if (timer) {
      timerMs = timer.elapsedMs;
      if (timer.isRunning) {
        timerMs += Math.max(0, Date.now() - timer.startTime);
      }
    }
    const timerHours = timerMs / 3600000;
    return Math.round(Math.max(timerHours, dbHours) * 10) / 10;
  };
  const { employees = [] } = useEmployee() || {};

  const mappedTasks = useMemo(() => {
    return tasks.map((t: any) => {
      const project = projects.find((p: any) => p.id === t.projectId);
      const assignee = employees.find((e) => e.id === t.assigneeId);
      
      const pSupervisorId = project ? ((project as any).supervisorId || (project as any).supervisor_id) : null;
      const tSupervisorId = (t.supervisorId && t.supervisorId !== t.assigneeId)
        ? t.supervisorId
        : ((t as any).assignedByEmployeeId && (t as any).assignedByEmployeeId !== t.assigneeId)
          ? (t as any).assignedByEmployeeId
          : null;
      const supervisorId = pSupervisorId || tSupervisorId;
      const supervisorEmp = supervisorId ? employees.find((e) => e.id === supervisorId) : null;
      const supervisorName = supervisorEmp ? `${supervisorEmp.firstName} ${supervisorEmp.lastName}` : (t.supervisorName || '');

      const sessionMins = (taskSessions || [])
        .filter((s: any) => s.taskId === t.id || s.task_id === t.id)
        .reduce((sum: number, s: any) => sum + (Number(s.durationMinutes || s.duration_minutes) || 0), 0);
      const sessionHrs = sessionMins > 0 ? Math.round((sessionMins / 60) * 10) / 10 : 0;
      const tTimesheets = timesheets.filter((ts: any) => ts.taskId === t.id);
      const timesheetHours = tTimesheets.reduce((sum: number, ts: any) => sum + ts.hoursLogged, 0);
      const totalHoursWorked = sessionHrs > 0 ? sessionHrs : (t.actualHours && t.actualHours > timesheetHours ? t.actualHours : timesheetHours);

      const dailyTimeEntries = tTimesheets.map((ts: any) => {
        const emp = employees.find((e) => e.id === ts.employeeId);
        const name = emp ? `${emp.firstName} ${emp.lastName}` : 'Team Member';
        const des = emp?.designation ? emp.designation.toLowerCase() : '';
        const isSuper = des.includes('manager') || des.includes('ceo') || des.includes('lead');
        return {
          id: ts.id,
          date: ts.workDate,
          loggedByRole: isSuper ? ('Supervisor' as const) : ('Assignee' as const),
          loggedByName: name,
          durationHrs: ts.hoursLogged,
          description: ts.notes || 'Daily work progress entry',
          status: ts.status === 'approved' ? ('Approved' as const) : ('Pending Review' as const),
        };
      });

      let status: TaskStatus = 'To Do';
      const isSelfAssignedBySupervisor = Boolean(t.assigneeId && t.supervisorId && t.assigneeId === t.supervisorId);
      if ((t as any).approvalStatus === 'pending_assignment_approval' && !isSelfAssignedBySupervisor) {
        status = 'Pending Approval';
      } else if (t.status === 'done' || t.status === 'completed') {
        status = 'Completed';
      } else if (t.status === 'review' || (t as any).approvalStatus === 'pending_task_approval') {
        status = 'Under Review';
      } else if (t.status === 'in_progress' || timers[t.id]?.isRunning) {
        status = 'In Progress';
      } else if ((t as any).approvalStatus === 'rework') {
        status = 'To Do';
      }

      const taskSessionsForTask = (taskSessions || []).filter(
        (s: any) => s.taskId === t.id || s.task_id === t.id
      );
      taskSessionsForTask.sort((a: any, b: any) => {
        const tA = new Date(a.startTime || a.start_time || 0).getTime();
        const tB = new Date(b.startTime || b.start_time || 0).getTime();
        return tB - tA;
      });
      const sessionNotesMap = getSessionNotesMap();
      const withNote = taskSessionsForTask.find((s: any) => {
        const n = (s.notes && s.notes.trim()) || sessionNotesMap[s.id] || (s as any).description || '';
        return Boolean(n);
      });
      const latestUpdate = withNote ? ((withNote.notes && withNote.notes.trim()) || sessionNotesMap[withNote.id] || (withNote as any).description || '') : '';
      const worklogUpdatesCount = taskSessionsForTask.filter((s: any) => {
        const n = (s.notes && s.notes.trim()) || sessionNotesMap[s.id] || (s as any).description || '';
        return Boolean(n);
      }).length;

      return {
        id: t.id,
        name: t.title || 'Untitled Task',
        // A task with no linked project is an Office Task; otherwise a Project Task.
        category: (t.projectId && project ? 'Project Task' : 'Office Task') as 'Office Task' | 'Project Task',
        projectName: project ? project.title : 'Office Task',
        supervisor: supervisorName,
        supervisorId,
        assignee: assignee ? `${assignee.firstName} ${assignee.lastName}` : 'Unassigned',
        assigneeId: t.assigneeId,
        assignedByEmployeeId: t.assignedByEmployeeId,
        dueDate: t.dueDate || todayStr,
        startDate: t.startDate || t.dueDate || todayStr,
        endDate: t.endDate || (t.status === 'done' || t.status === 'completed' ? t.dueDate : undefined),
        description: t.description || '',
        proposedHours: Number(t.proposedHours || t.estimatedHours || 0),
        status,
        totalHoursWorked,
        dailyTimeEntries,
        approvalStatus: t.approvalStatus,
        reworkNotes: t.reworkNotes,
        latestUpdate,
        worklogUpdatesCount,
      };
    });
  }, [tasks, projects, employees, allocations, timesheets, taskSessions, todayStr]);

  useEffect(() => {
    setTasksList(mappedTasks);
    // Synchronize global timer store with accurate session/database hours for loaded tasks
    (tasks || []).forEach((t: any) => {
      const sMins = (taskSessions || [])
        .filter((s: any) => s.taskId === t.id || s.task_id === t.id)
        .reduce((sum: number, s: any) => sum + (Number(s.durationMinutes || s.duration_minutes) || 0), 0);
      const effectiveHours = sMins > 0 ? sMins / 60 : (t.actualHours || 0);
      taskTimerStore.syncTaskTime(t.id, effectiveHours);
    });
  }, [mappedTasks, tasks, taskSessions]);

  const userRole = (user?.role || 'EMPLOYEE').toUpperCase();
  const isManagement = ['ADMIN', 'CEO', 'MANAGER'].includes(userRole);
  const [selectedAssignee, setSelectedAssignee] = useState<string>(isManagement ? 'all' : (user?.fullName || 'me'));
  const [viewMode, setViewMode] = useState<'card' | 'table'>('card');

  const windowEnd = useMemo(() => addDaysISO(3), []);

  const pendingApprovalTasks = useMemo(
    () => tasksList.filter((t) => t.status === 'Pending Approval'),
    [tasksList]
  );

  const sortedTasks = useMemo(() => {
    const effectiveSearch = (commonFilters?.searchQuery || searchQuery).trim().toLowerCase();
    const myName = (user?.fullName || '').toLowerCase();

    const filtered = tasksList.filter((t: any) => {
      if (t.status === 'Pending Approval') return false;

      // Project filter
      if (commonFilters?.selectedProjectId && commonFilters.selectedProjectId !== 'all') {
        const rawTask = tasks.find((raw: any) => raw.id === t.id);
        if (!rawTask || rawTask.projectId !== commonFilters.selectedProjectId) return false;
      }

      // Client filter
      if (commonFilters?.selectedClient && commonFilters.selectedClient !== 'all') {
        const rawTask = tasks.find((raw: any) => raw.id === t.id);
        const proj = projects.find((p: any) => p.id === rawTask?.projectId);
        const pClient = proj?.client || (proj?.clientId ? (actualProjectData?.clients || []).find((c: any) => c.id === proj.clientId)?.name : 'Independent') || 'Independent';
        if (pClient !== commonFilters.selectedClient) return false;
      }

      // User-level filtering: Supervisors and assignees
      const supId = commonFilters?.selectedSupervisorId && commonFilters.selectedSupervisorId !== 'all'
        ? commonFilters.selectedSupervisorId
        : undefined;

      const memId = commonFilters?.selectedMemberId && commonFilters.selectedMemberId !== 'all'
        ? commonFilters.selectedMemberId
        : undefined;

      const fallbackEmpId = (!supId && !memId && commonFilters?.selectedEmployeeId && commonFilters.selectedEmployeeId !== 'all')
        ? commonFilters.selectedEmployeeId
        : (!supId && !memId && selectedEmployeeId && selectedEmployeeId !== 'all' ? selectedEmployeeId : undefined);

      if (supId) {
        const isSup = t.supervisorId === supId || t.assignedByEmployeeId === supId;
        if (!isSup) return false;
      }

      if (memId) {
        const isMem = t.assigneeId === memId;
        if (!isMem) return false;
      }

      if (fallbackEmpId) {
        const isTarget = t.assigneeId === fallbackEmpId || t.supervisorId === fallbackEmpId || t.assignedByEmployeeId === fallbackEmpId;
        if (!isTarget) return false;
      } else if (!isManagement && !supId && !memId) {
        const isMyTask =
          t.assigneeId === user?.id ||
          t.assigneeId === user?.email ||
          t.supervisorId === user?.id ||
          t.assignedByEmployeeId === user?.id ||
          (t.assignee && t.assignee.toLowerCase() === myName) ||
          (t.supervisor && t.supervisor.toLowerCase().includes(myName)) ||
          t.approvedBy?.toLowerCase() === myName;
        if (!isMyTask) return false;
      } else if (selectedAssignee !== 'all' && !supId && !memId) {
        const target = selectedAssignee.toLowerCase();
        const matchesTarget =
          t.assignee.toLowerCase() === target ||
          t.supervisor.toLowerCase() === target;
        if (!matchesTarget) return false;
      }

      if (categoryFilter !== 'all' && t.category !== categoryFilter) return false;

      const effectiveStatuses = commonFilters?.selectedStatuses ?? statusFilters;

      if (effectiveStatuses && effectiveStatuses.length > 0) {
        if (effectiveStatuses.includes('__none__')) return false;
        if (!effectiveStatuses.includes('all') && !effectiveStatuses.includes(t.status)) return false;
      }

      if (commonFilters?.selectedTaskName && commonFilters.selectedTaskName !== 'all') {
        const target = commonFilters.selectedTaskName.toLowerCase();
        if ((t.name || t.title || '').toLowerCase() !== target) return false;
      }

      // Date Filtering (Custom Date Range or Quick Window)
      if (commonFilters?.fromDate || commonFilters?.toDate) {
        const from = commonFilters.fromDate || '1970-01-01';
        const to = commonFilters.toDate || '2099-12-31';
        const inDueRange = t.dueDate && t.dueDate >= from && t.dueDate <= to;
        const inStartRange = t.startDate && t.startDate >= from && t.startDate <= to;
        const inEntriesRange = Array.isArray(t.dailyTimeEntries) && t.dailyTimeEntries.some((e: any) => e.date >= from && e.date <= to);
        if (!inDueRange && !inStartRange && !inEntriesRange) return false;
      } else if (commonFilters?.selectedDate) {
        const d = commonFilters.selectedDate;
        const matchesDueDate = t.dueDate === d || t.startDate === d;
        const matchesEntries = Array.isArray(t.dailyTimeEntries) && t.dailyTimeEntries.some((e: any) => e.date === d);
        if (!matchesDueDate && !matchesEntries) return false;
      } else if (dateWindowFilter === 'today') {
        if (t.dueDate !== todayStr) return false;
        if (t.status === 'Completed' || t.status === 'Under Review') return false;
      } else if (dateWindowFilter === 'next_3_days') {
        if (t.dueDate < todayStr || t.dueDate > windowEnd) return false;
      }

      // UIUX-REQ-016: Active focus view hides Completed & Under Review tasks by default unless toggled
      if (!showCompleted && (t.status === 'Completed' || t.status === 'Under Review')) {
        return false;
      }

      if (effectiveSearch) {
        const matchesName = t.name.toLowerCase().includes(effectiveSearch);
        const matchesAssignee = t.assignee.toLowerCase().includes(effectiveSearch);
        const matchesProj = (t.projectName || '').toLowerCase().includes(effectiveSearch);
        if (!matchesName && !matchesAssignee && !matchesProj) return false;
      }
      return true;
    });

    return filtered.sort((a, b) =>
      sortOrder === 'asc' ? a.dueDate.localeCompare(b.dueDate) : b.dueDate.localeCompare(a.dueDate)
    );
  }, [tasksList, isManagement, selectedAssignee, user, categoryFilter, statusFilters, dateWindowFilter, sortOrder, searchQuery, commonFilters, tasks, projects, selectedEmployeeId, todayStr, windowEnd, showCompleted]);

  const handleCreateTask = async (values: Record<string, unknown>) => {
    const categoryVal = (values.category as string) || 'Office Task';
    const isOfficeTask = categoryVal === 'Office Task';

    const assignee = employees.find((e) => e.id === values.assignee || e.id === values.assigneeId);
    const supervisor = employees.find((e) => e.id === values.supervisor || e.id === values.supervisorId);

    if (isOfficeTask && (!supervisor && !values.supervisor)) {
      toast({
        variant: 'error',
        title: 'Validation Error',
        message: 'Supervisor Name is mandatory for Office Tasks.',
      });
      return;
    }

    const proj = isOfficeTask ? null : projects.find((p: any) => p.id === categoryVal);
    const finalSupervisorId = supervisor ? supervisor.id : (proj?.supervisorId || user?.id);

    const isSelfAssigned = assignee?.id === user?.id || (!assignee && !values.assignee);
    const roleUpper = (user?.role || '').toUpperCase();
    const isCeo = roleUpper === 'CEO';

    const isCreatorSupervisor =
      (finalSupervisorId && user?.id && finalSupervisorId === user.id) ||
      (proj && (proj.supervisorId === user?.id || (proj as any).supervisor_id === user?.id)) ||
      roleUpper === 'ADMIN' ||
      roleUpper === 'CEO' ||
      roleUpper === 'MANAGER';

    // Task Approval Rules:
    // 1. CEO can create/assign any task without approval.
    // 2. If assigning to another employee (!isSelfAssigned) -> Admin/CEO/Manager approval is required.
    // 3. If self-assigned (isSelfAssigned):
    //    - In Office Task: No approval is required.
    //    - In Project Task:
    //        * If creator is the supervisor / admin / CEO / manager: No approval is required!
    //        * Otherwise (regular employee): Project Supervisor / Admin / CEO / Manager approval is required.
    const needsApproval = !isSelfAssigned
      ? !isCeo
      : (!isOfficeTask && !isCreatorSupervisor);

    const approvalStatus: 'pending_assignment_approval' | null =
      needsApproval ? 'pending_assignment_approval' : null;

    const res = await createTask({
      projectId: proj?.id || null,
      assigneeId: assignee?.id || user?.id,
      supervisorId: finalSupervisorId,
      title: values.name as string,
      status: 'todo',
      dueDate: (values.dueDate as string) || todayStr,
      startDate: (values.startDate as string) || (values.dueDate as string) || todayStr,
      description: (values.description as string) || '',
      proposedHours: values.proposedHours ? Number(values.proposedHours) : undefined,
      estimatedHours: values.proposedHours ? Number(values.proposedHours) : undefined,
      priority: 'medium',
      approvalStatus,
      assignedByEmployeeId: user?.id,
    } as any);

    if (res.ok) {
      const statusLabel = approvalStatus ? 'Pending Approval' : 'To Do';
      const newTaskItem: TaskItem = {
        id: res.value.id,
        name: res.value.title,
        category: proj ? 'Project Task' : 'Office Task',
        projectName: proj ? proj.title : 'Office Task',
        supervisor: supervisor ? `${supervisor.firstName} ${supervisor.lastName}` : (user?.fullName || ''),
        supervisorId: finalSupervisorId,
        assignee: assignee ? `${assignee.firstName} ${assignee.lastName}` : (values.assignee as string) || user?.fullName || 'Unassigned',
        assigneeId: assignee?.id || user?.id,
        assignedByEmployeeId: user?.id,
        dueDate: res.value.dueDate || todayStr,
        startDate: res.value.startDate || res.value.dueDate || todayStr,
        description: res.value.description || '',
        proposedHours: Number(values.proposedHours || res.value.proposedHours || 0),
        status: statusLabel as any,
        totalHoursWorked: 0,
        dailyTimeEntries: [],
        approvalStatus,
      };
      setTasksList((prev) => [newTaskItem, ...prev]);
      toast({ 
        variant: approvalStatus ? 'warning' : 'success', 
        title: approvalStatus ? 'Assignment Pending Approval' : 'Task Created', 
        message: approvalStatus
          ? !isSelfAssigned
            ? `Assignment sent for Admin / CEO / Manager approval.`
            : `Project task sent for Project Supervisor / Admin / CEO / Manager approval.`
          : `Task "${values.name}" created successfully.`
      });
      setCreateTaskOpen(false);
    } else {
      toast({ variant: 'error', title: 'Creation Failed', message: res.error });
    }
  };

  const handleApproveTask = async (id: string) => {
    setTasksList((prev) =>
      prev.map((x) => (x.id === id ? { ...x, status: 'To Do', approvalStatus: null } : x))
    );
    try {
      const res = await approveTaskAssignment(id as any);
      if (res.ok) {
        toast({ variant: 'success', title: 'Assignment Approved', message: 'Task is now active in assignee\'s To Do queue.' });
        window.dispatchEvent(new Event('kvj-approvals-updated'));
      } else {
        toast({ variant: 'error', title: 'Approval Failed', message: res.error });
      }
    } catch (e: any) {
      toast({ variant: 'error', title: 'Approval Failed', message: e.message });
    }
  };

  const handleRejectTask = async (id: string) => {
    setTasksList((prev) => prev.filter((x) => x.id !== id));
    try {
      await deleteTask(id as any);
      toast({ variant: 'warning', title: 'Task Rejected', message: 'Task assignment request was rejected and removed.' });
      window.dispatchEvent(new Event('kvj-approvals-updated'));
    } catch (e: any) {
      toast({ variant: 'error', title: 'Rejection Failed', message: e.message });
    }
  };

  const [startingTaskId, setStartingTaskId] = useState<string | null>(null);
  const [pendingSwitchTask, setPendingSwitchTask] = useState<TaskItem | null>(null);
  const [pauseModalOpen, setPauseModalOpen] = useState(false);
  const [pauseTargetTaskId, setPauseTargetTaskId] = useState<string | null>(null);
  const [pauseWorkNote, setPauseWorkNote] = useState('');

  const performStartTask = async (task: TaskItem) => {
    if (user?.id) {
      try {
        const { data: breakAtt } = await supabase
          .from('flwdsk_attendance_records')
          .select('id, status')
          .eq('employee_id', user.id)
          .eq('status', 'on_break')
          .is('deleted_at', null)
          .limit(1);
        if (breakAtt && breakAtt.length > 0) {
          toast({
            variant: 'warning',
            title: 'Currently On Break',
            message: 'You are currently on break. Please resume your work session before starting a task.',
          });
          return;
        }
      } catch {
        // ignore check errors
      }
    }
    setStartingTaskId(task.id);
    try {
      const updatedAssignee = (task.assignee && task.assignee !== 'Unassigned') ? task.assignee : (user?.fullName || 'Assigned User');

      setTasksList((prev) =>
        prev.map((x) => {
          if (x.id === task.id) {
            return { ...x, status: 'In Progress', assignee: updatedAssignee };
          }
          return x;
        })
      );

      const raw = (tasks || []).find((t: any) => t.id === task.id);
      const initialSec = Math.round(Number((task as any).hoursWorked || raw?.actualHours || 0) * 3600);
      taskTimerStore.startTask(task.id, initialSec * 1000);
      try {
        await updateTask(task.id as UUID, { status: 'in_progress', approvalStatus: null });
        
        const pObj = raw?.projectId ? (projects || []).find((p: any) => p.id === raw.projectId) : null;
        const pSupId = pObj ? ((pObj as any).supervisorId || (pObj as any).supervisor_id) : null;
        const tSupId = (raw?.supervisorId && raw.supervisorId !== raw.assigneeId)
          ? raw.supervisorId
          : ((raw as any)?.assignedByEmployeeId && (raw as any).assignedByEmployeeId !== raw?.assigneeId)
            ? (raw as any).assignedByEmployeeId
            : null;
        await startSession({
          taskId: task.id as UUID,
          projectId: raw?.projectId,
          workTitle: task.name,
          supervisorId: pSupId || tSupId,
        });
      } catch (e) {
        console.warn('Update task error:', e);
      }
      toast({ variant: 'success', title: 'Task Started', message: `Task "${task.name}" is now In Progress.` });
    } finally {
      setStartingTaskId(null);
    }
  };

  const handleStartTask = async (task: TaskItem) => {
    if (startingTaskId) return;
    // If already in progress and timer is actively running, ignore duplicate clicks
    if (task.status === 'In Progress' && timers[task.id]?.isRunning) return;

    // Check if another task is currently In Progress
    const previouslyActive = tasksList.find((x) => x.status === 'In Progress' && x.id !== task.id);
    if (previouslyActive) {
      setPendingSwitchTask(task);
      setPauseTargetTaskId(previouslyActive.id);
      setPauseWorkNote('');
      setPauseModalOpen(true);
      return;
    }

    await performStartTask(task);
  };

  const handlePauseTask = (taskId: string) => {
    setPendingSwitchTask(null);
    setPauseTargetTaskId(taskId);
    setPauseWorkNote('');
    setPauseModalOpen(true);
  };

  const handleConfirmPause = async () => {
    if (!pauseTargetTaskId) return;
    const note = pauseWorkNote.trim();
    if (!note) {
      toast({ variant: 'error', title: 'Work Update Required', message: 'Please enter a work progress update before pausing.' });
      return;
    }
    const taskId = pauseTargetTaskId;

    taskTimerStore.pauseTask(taskId);
    const timer = taskTimerStore.getTimer(taskId);
    const secondsToday = timer ? Math.floor(timer.elapsedMs / 1000) : 0;

    setTasksList((prev) =>
      prev.map((x) => (x.id === taskId ? { ...x, status: 'To Do' } : x))
    );

    try {
      const raw = localStorage.getItem('kvj_task_timer_state_v1');
      const states = raw ? JSON.parse(raw) : {};
      states[taskId] = {
        ...(states[taskId] || {}),
        active: false,
        secondsToday,
        lastStartTime: undefined,
        date: toLocalISODate(new Date()),
      };
      localStorage.setItem('kvj_task_timer_state_v1', JSON.stringify(states));
    } catch {}

    try {
      const currentTask = tasks.find((x: any) => x.id === taskId);
      const nextActualHours = Math.max(
        Number((currentTask as any)?.actualHours || 0),
        Number((secondsToday / 3600).toFixed(2))
      );
      await updateTask(taskId as UUID, { status: 'todo', actualHours: nextActualHours });
      await pauseSession(taskId as UUID, note);
      if (user?.id) {
        await supabase
          .from('flwdsk_task_work_sessions')
          .update({
            status: 'paused',
            end_time: new Date().toISOString(),
            notes: note,
          })
          .eq('employee_id', user.id)
          .eq('task_id', taskId)
          .is('end_time', null);
      }
    } catch (e) {
      console.warn('Pause task error:', e);
    }

    const nextTask = pendingSwitchTask;
    setPauseModalOpen(false);
    setPauseTargetTaskId(null);
    setPauseWorkNote('');
    setPendingSwitchTask(null);

    if (nextTask) {
      toast({ variant: 'info', title: 'Task Paused & Switched', message: 'Previous task progress saved. Starting next task...' });
      await performStartTask(nextTask);
    } else {
      toast({ variant: 'info', title: 'Task Paused', message: 'Work progress saved and timer paused.' });
    }
  };

  const handleSubmitTaskForApproval = async (task: TaskItem) => {
    // Pause and reset timer if running via shared store
    taskTimerStore.pauseTask(task.id);
    const timer = taskTimerStore.getTimer(task.id);
    const secondsToday = timer ? Math.floor(timer.elapsedMs / 1000) : 0;
    taskTimerStore.resetTask(task.id);

    try {
      const raw = localStorage.getItem('kvj_task_timer_state_v1');
      const states = raw ? JSON.parse(raw) : {};
      states[task.id] = {
        ...(states[task.id] || {}),
        active: false,
        underReview: true,
        secondsToday,
      };
      delete states[task.id].lastStartTime;
      localStorage.setItem('kvj_task_timer_state_v1', JSON.stringify(states));
    } catch {}

    // Save final actualHours to the DB and complete the work session
    try {
      await updateTask(task.id as UUID, { actualHours: secondsToday / 3600, status: 'review' });
      await completeSession(task.id as UUID);
    } catch (e) {
      console.warn('Failed to update task hours on submission:', e);
    }

    try {
      if (user) {
        await supabase
          .from('flwdsk_task_work_sessions')
          .update({
            status: 'completed',
            end_time: new Date().toISOString(),
          })
          .eq('employee_id', user.id)
          .eq('task_id', task.id)
          .is('end_time', null);
      }
    } catch (_) {}

    setTasksList((prev) =>
      prev.map((x) => (x.id === task.id ? { ...x, status: 'Under Review' } : x))
    );
    const res = await submitTask(task.id as UUID, 'Submitted for review');
    if (res.ok) {
      toast({ variant: 'success', title: 'Task Submitted', message: `Task "${task.name}" submitted and requires CEO/Admin/Manager approval to complete the task (Review and Approve).` });
    } else {
      toast({ variant: 'error', title: 'Submission Failed', message: res.error });
      setTasksList((prev) =>
        prev.map((x) => (x.id === task.id ? { ...x, status: task.status } : x)) // Revert on failure
      );
    }
  };

  const handleApproveTaskSubmission = async (task: TaskItem) => {
    setTasksList((prev) => prev.map((x) => (x.id === task.id ? { ...x, status: 'Completed' } : x)));
    const res = await approveTaskSubmission(task.id as UUID);
    if (res.ok) {
      toast({ variant: 'success', title: 'Task Approved', message: `Task "${task.name}" is now Completed.` });
    } else {
      toast({ variant: 'error', title: 'Approval Failed', message: res.error });
    }
  };

  const handleRequestRework = async (task: TaskItem, notes: string) => {
    setTasksList((prev) => prev.map((x) => (x.id === task.id ? { ...x, status: 'In Progress', approvalStatus: 'rework', reworkNotes: notes } : x)));
    const res = await requestRework(task.id as UUID, notes);
    if (res.ok) {
      toast({ variant: 'warning', title: 'Rework Requested', message: `Task "${task.name}" sent back for rework.` });
    } else {
      toast({ variant: 'error', title: 'Rework Failed', message: res.error });
    }
  };

  const handleAssignToMe = async (task: TaskItem) => {
    const myName = user?.fullName || 'Admin User';
    setTasksList((prev) =>
      prev.map((x) => (x.id === task.id ? { ...x, assignee: myName } : x))
    );
    try {
      await updateTask(task.id, { assigneeId: user?.id });
    } catch (e) {
      console.warn('Update task error:', e);
    }
    toast({ variant: 'success', title: 'Task Assigned', message: `Assigned task "${task.name}" to ${myName}.` });
  };

  const handleMarkComplete = async (task: TaskItem) => {
    const isApprover = ['ADMIN', 'CEO', 'MANAGER'].includes(user?.role || '');
    
    // Pause timer and get final hours
    taskTimerStore.pauseTask(task.id);
    const timer = taskTimerStore.getTimer(task.id);
    const secondsToday = timer ? Math.floor(timer.elapsedMs / 1000) : 0;

    if (isApprover) {
      setTasksList((prev) =>
        prev.map((x) => (x.id === task.id ? { ...x, status: 'Completed' } : x))
      );
      // Clean up timer and local storage state
      taskTimerStore.resetTask(task.id);
      try {
        const raw = localStorage.getItem('kvj_task_timer_state_v1');
        const states = raw ? JSON.parse(raw) : {};
        states[task.id] = {
          ...(states[task.id] || {}),
          active: false,
          underReview: false,
          secondsToday,
        };
        delete states[task.id].lastStartTime;
        localStorage.setItem('kvj_task_timer_state_v1', JSON.stringify(states));
      } catch {}

      try {
        await updateTask(task.id as UUID, { status: 'done', approvalStatus: 'approved', actualHours: secondsToday / 3600 });
        await completeSession(task.id as UUID);
      } catch (e) {
        console.warn('Update task error:', e);
      }
      toast({ variant: 'success', title: 'Task Completed', message: `Task "${task.name}" marked complete.` });
    } else {
      taskTimerStore.resetTask(task.id);
      try {
        const raw = localStorage.getItem('kvj_task_timer_state_v1');
        const states = raw ? JSON.parse(raw) : {};
        states[task.id] = {
          ...(states[task.id] || {}),
          active: false,
          underReview: true,
          secondsToday,
        };
        delete states[task.id].lastStartTime;
        localStorage.setItem('kvj_task_timer_state_v1', JSON.stringify(states));
      } catch {}

      try {
        await updateTask(task.id as UUID, { actualHours: secondsToday / 3600, status: 'review' });
        await completeSession(task.id as UUID);
      } catch (e) {
        console.warn('Failed to update task hours on completion request:', e);
      }

      try {
        if (user) {
          await supabase
            .from('flwdsk_task_work_sessions')
            .update({
              status: 'completed',
              end_time: new Date().toISOString(),
            })
            .eq('employee_id', user.id)
            .eq('task_id', task.id)
            .is('end_time', null);
        }
      } catch (_) {}

      setTasksList((prev) =>
        prev.map((x) => (x.id === task.id ? { ...x, status: 'Under Review' } : x))
      );
      const res = await submitTask(task.id as UUID, 'Submitted for completion approval');
      if (res.ok) {
        toast({
          variant: 'success',
          title: 'Submitted for Review',
          message: `Task "${task.name}" submitted and requires CEO/Admin/Manager approval to complete the task (Review and Approve).`,
        });
      } else {
        toast({ variant: 'error', title: 'Submission Failed', message: res.error });
        setTasksList((prev) =>
          prev.map((x) => (x.id === task.id ? { ...x, status: task.status } : x))
        );
      }
    }
  };

  const handleReopenTask = async (task: TaskItem) => {
    setTasksList((prev) =>
      prev.map((x) => (x.id === task.id ? { ...x, status: 'In Progress' } : x))
    );
    try {
      await updateTask(task.id, { status: 'in_progress' });
    } catch (e) {
      console.warn('Update task error:', e);
    }
    toast({ variant: 'info', title: 'Task Reopened', message: `Task "${task.name}" moved back to In Progress.` });
  };

  const handleLogDailyTime = async (values: Record<string, unknown>) => {
    if (!selectedTask) return;
    const duration = Number(values.durationHrs) || 1.0;

    const repoTask = tasks.find((t: any) => t.id === selectedTask.id);
    if (!repoTask) return;

    const res = await logTimesheet({
      projectId: repoTask.projectId,
      taskId: repoTask.id,
      employeeId: user?.id,
      workDate: (values.date as string) || todayStr,
      hoursLogged: duration,
      notes: (values.description as string) || 'Daily work progress entry',
      status: 'submitted',
    });

    if (res.ok) {
      toast({ variant: 'success', title: 'Time Entry Logged', message: 'Time entry submitted for review.' });
      // Reset timer via shared store on success
      taskTimerStore.resetTask(selectedTask.id);
      setTimeEntryOpen(false);
    } else {
      toast({ variant: 'error', title: 'Logging Failed', message: res.error });
    }
  };

  const handleUpdateTaskSubmit = async (values: Record<string, unknown>) => {
    if (!editingTask) return;
    const updatedName = (values.name as string) || editingTask.name;
    const categoryVal = (values.category as string) || 'Office Task';
    const isOfficeTask = categoryVal === 'Office Task';

    // Assignee/Supervisor selects carry employee ids as their value.
    const updatedAssigneeId = (values.assignee as string) ?? editingTask.assigneeId ?? '';
    const updatedSupervisorId = (values.supervisor as string) ?? editingTask.supervisorId ?? '';
    const updatedDueDate = (values.dueDate as string) || editingTask.dueDate;
    const updatedProposedHours = values.proposedHours !== undefined && values.proposedHours !== '' ? Number(values.proposedHours) : editingTask.proposedHours;
    const updatedStatus = (values.status as TaskStatus) || editingTask.status;

    const assigneeEmp = employees.find((e) => e.id === updatedAssigneeId);
    const supervisorEmp = employees.find((e) => e.id === updatedSupervisorId);

    if (isOfficeTask && (!supervisorEmp && !updatedSupervisorId)) {
      toast({
        variant: 'error',
        title: 'Validation Error',
        message: 'Supervisor Name is mandatory for Office Tasks.',
      });
      return;
    }

    const proj = isOfficeTask ? null : projects.find((p: any) => p.id === categoryVal);
    const updatedCategory = proj ? 'Project Task' : 'Office Task';
    const updatedProjectName = proj ? proj.title : 'Office Task';
    const updatedProjectId = proj ? proj.id : null;

    const updatedAssignee = assigneeEmp ? `${assigneeEmp.firstName} ${assigneeEmp.lastName}` : editingTask.assignee;
    const updatedSupervisor = supervisorEmp ? `${supervisorEmp.firstName} ${supervisorEmp.lastName}` : editingTask.supervisor;

    setTasksList((prev) =>
      prev.map((t) =>
        t.id === editingTask.id
          ? {
              ...t,
              name: updatedName,
              category: updatedCategory as any,
              projectName: updatedProjectName,
              assignee: updatedAssignee,
              assigneeId: assigneeEmp ? assigneeEmp.id : t.assigneeId,
              supervisor: updatedSupervisor,
              supervisorId: supervisorEmp ? supervisorEmp.id : t.supervisorId,
              dueDate: updatedDueDate,
              startDate: (values.startDate as string) || (values.dueDate as string) || todayStr,
              description: (values.description as string) || '',
              proposedHours: updatedProposedHours,
              status: updatedStatus,
            }
          : t
      )
    );

    const dbStatusMap: Record<string, 'todo' | 'in_progress' | 'review' | 'done'> = {
      'Pending Approval': 'todo',
      'To Do': 'todo',
      'In Progress': 'in_progress',
      'Under Review': 'review',
      'Completed': 'done',
    };

    try {
      const res = await updateTask(editingTask.id, {
        title: updatedName,
        projectId: updatedProjectId || null,
        dueDate: updatedDueDate,
        startDate: (values.startDate as string) || (values.dueDate as string) || todayStr,
        description: (values.description as string) || '',
        proposedHours: updatedProposedHours,
        estimatedHours: updatedProposedHours,
        assigneeId: assigneeEmp ? assigneeEmp.id : undefined,
        supervisorId: supervisorEmp ? supervisorEmp.id : undefined,
        status: dbStatusMap[updatedStatus] || 'todo',
      });

      if (res.ok) {
        // Re-fetch from DB to ensure consistent state (prevents tasks disappearing
        // if a DB-side approval recalculation changes the record)
        await refresh();
      }
    } catch (e) {
      console.warn('DB task update warning:', e);
    }

    toast({ variant: 'success', title: 'Task Updated', message: `Task "${updatedName}" updated successfully.` });
    setEditTaskOpen(false);
    setEditingTask(null);
  };

  const dueTodayCount = sortedTasks.filter((t) => t.dueDate === todayStr && t.status !== 'Pending Approval' && t.status !== 'Completed' && t.status !== 'Under Review').length;
  const totalHoursSum = sortedTasks.reduce((acc, t) => acc + Math.max(getTaskDurationHours(t.id), t.totalHoursWorked), 0);
  const totalProposedHoursSum = sortedTasks.reduce((acc, t) => acc + (t.proposedHours || 0), 0);

  const getWorkflowStep = (status: TaskStatus, approvalStatus?: string | null) => {
    if (approvalStatus === 'pending_assignment_approval') return 'Pending Approval';
    if (approvalStatus === 'pending_task_approval') return 'Under Review';
    switch (status) {
      case 'Pending Approval': return 'Pending Approval';
      case 'To Do': return 'Approved (To Do)';
      case 'In Progress': return 'In Progress';
      case 'Under Review': return 'Under Review';
      case 'Completed': return 'Completed';
    }
  };

  const handleExportTasksToExcel = () => {
    const headers = [
      'Project Name',
      'Supervisor',
      'Task Name',
      'Assignee',
      'Start Date',
      'End Date',
      'Due Date',
      'Proposed hours',
      'Total hours',
      'Current Status',
    ];

    const rows = sortedTasks.map((t) => [
      t.projectName || t.category || 'Office Task',
      t.supervisor || '—',
      t.name,
      t.assignee || 'Unassigned',
      formatDisplayDate(t.startDate),
      formatDisplayDate(t.endDate || (t.status === 'Completed' ? t.dueDate : '—')),
      formatDisplayDate(t.dueDate),
      t.proposedHours ? `${t.proposedHours}` : '—',
      `${Math.max(getTaskDurationHours(t.id), t.totalHoursWorked).toFixed(1)}`,
      t.status,
    ]);

    exportToExcel(`Tasks_Board_${todayISO()}`, headers, rows);
    toast({ variant: 'success', title: 'Export Complete', message: 'Tasks exported to Excel successfully.' });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Consolidated Single-Row Command Ribbon */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          {/* Prominent View Mode Segmented Control */}
          <div style={{ display: 'inline-flex', background: 'var(--bg-sunken, #f1f5f9)', border: '1px solid var(--border, #cbd5e1)', borderRadius: 10, padding: 3, gap: 3, boxShadow: '0 2px 6px rgba(0,0,0,0.06)' }}>
            <button
              type="button"
              onClick={() => setViewMode('card')}
              style={{
                padding: '7px 16px',
                fontSize: 12.5,
                fontWeight: 700,
                borderRadius: 8,
                border: 'none',
                background: viewMode === 'card' ? 'linear-gradient(135deg, #4f46e5 0%, #6366f1 100%)' : 'transparent',
                color: viewMode === 'card' ? '#ffffff' : 'var(--text-secondary, #475569)',
                boxShadow: viewMode === 'card' ? '0 2px 8px rgba(79, 70, 229, 0.4)' : 'none',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                transition: 'all 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
              }}
            >
              <span>🎴</span>
              <span>Card View</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              style={{
                padding: '7px 16px',
                fontSize: 12.5,
                fontWeight: 700,
                borderRadius: 8,
                border: 'none',
                background: viewMode === 'table' ? 'linear-gradient(135deg, #4f46e5 0%, #6366f1 100%)' : 'transparent',
                color: viewMode === 'table' ? '#ffffff' : 'var(--text-secondary, #475569)',
                boxShadow: viewMode === 'table' ? '0 2px 8px rgba(79, 70, 229, 0.4)' : 'none',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                transition: 'all 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
              }}
            >
              <span>📊</span>
              <span>Table View</span>
            </button>
          </div>

          <Button
            variant="outline"
            onClick={handleExportTasksToExcel}
            style={{
              padding: '7px 14px',
              fontSize: 12,
              fontWeight: 600,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              background: 'var(--bg-surface)',
              border: '1px solid var(--border)',
            }}
          >
            📗 Export to Excel
          </Button>

          <select
            value={sortOrder}
            onChange={(e) => setSortOrder(e.target.value as any)}
            style={{
              padding: '7px 12px',
              fontSize: 12,
              fontWeight: 600,
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border)',
              background: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              cursor: 'pointer',
            }}
          >
            <option value="asc">DueDate: Ascending ⬆</option>
            <option value="desc">DueDate: Descending ⬇</option>
          </select>
        </div>

        <div>
          <Button onClick={() => setCreateTaskOpen(true)} style={{ justifyContent: 'center' }}>➕ Create Task</Button>
        </div>
      </div>

      {/* ── Pending Task Assignment Approvals Banner (CEO/Admin only) ── */}
      {canApproveAssignment && pendingApprovalTasks.length > 0 && (
        <Card style={{ borderLeft: '4px solid var(--status-warning)', background: 'var(--status-warning-bg)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 16 }}>⚡</span>
              <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>
                Pending Task Creation Approvals ({pendingApprovalTasks.length})
              </span>
            </div>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Approval required before work begins</span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {pendingApprovalTasks.map((pt) => (
              <div
                key={pt.id}
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                  padding: '10px 14px', background: 'var(--bg-surface)',
                  borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)',
                  gap: 12, flexWrap: 'wrap',
                }}
              >
                <div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>{pt.name}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                    Assigned to: <strong>{pt.assignee}</strong> · Category: {pt.category} · Due: {pt.dueDate}{pt.proposedHours ? ` · Proposed: ${pt.proposedHours}` : ''}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <Button size="xs" variant="success" onClick={() => handleApproveTask(pt.id)}>Approve Task</Button>
                  <Button size="xs" variant="danger" onClick={() => handleRejectTask(pt.id)}>Reject</Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Task List Table View */}
      {(() => {
        const formatTableDate = (isoStr?: string) => {
          if (!isoStr) return '—';
          try {
            const d = new Date(isoStr.slice(0, 10));
            if (isNaN(d.getTime())) return '—';
            const day = String(d.getDate()).padStart(2, '0');
            const month = String(d.getMonth() + 1).padStart(2, '0');
            const year = d.getFullYear();
            return `${day}-${month}-${year}`;
          } catch {
            return '—';
          }
        };

        if (isMobile || viewMode === 'card') {
          if (sortedTasks.length === 0) {
            return (
              <Card style={{ padding: '32px 16px', textAlign: 'center', color: 'var(--text-muted)' }}>
                No tasks found in the selected filter window.
              </Card>
            );
          }

          return (
            <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(3, minmax(0, 1fr))', gap: 16 }}>
              {sortedTasks.map((t) => {
                const isAssignee =
                  t.assigneeId === user?.id ||
                  t.assigneeId === user?.email ||
                  (t.assignee && user?.fullName && t.assignee.toLowerCase() === user.fullName.toLowerCase());
                const isPendingAssignment = t.approvalStatus === 'pending_assignment_approval';
                const isDueToday = t.dueDate === todayStr;

                return (
                  <div
                    key={t.id}
                    className="kvj-mobile-card"
                    style={{
                      borderLeft: isDueToday ? '4px solid var(--status-danger)' : undefined,
                      padding: 14,
                    }}
                  >
                    {/* Top Row: Project & Status Badge */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                      <div style={{ minWidth: 0 }}>
                        <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--brand)', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {t.projectName || 'General Project'}
                        </span>
                        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          {t.category}
                        </span>
                      </div>
                      <Badge
                        tone={
                          t.status === 'Completed' ? 'success' :
                          t.status === 'Under Review' ? 'info' :
                          t.status === 'In Progress' ? 'progress' :
                          'neutral'
                        }
                      >
                        {t.status}
                      </Badge>
                    </div>

                    {/* Task Title */}
                    <div>
                      <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1.3 }}>
                        {t.name}
                      </div>
                      {t.approvalStatus === 'rework' && t.reworkNotes && (
                        <div style={{ marginTop: 6, padding: '6px 10px', background: '#fee2e2', border: '1px solid #fca5a5', borderRadius: 6, color: '#991b1b', fontSize: 12 }}>
                          <strong>🔄 Rework Required:</strong> {t.reworkNotes}
                        </div>
                      )}
                      {t.latestUpdate && (
                        <div
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedTaskForUpdates(t);
                          }}
                          style={{
                            marginTop: 6,
                            padding: '6px 10px',
                            background: 'rgba(59, 130, 246, 0.08)',
                            border: '1px solid rgba(59, 130, 246, 0.25)',
                            borderRadius: 6,
                            color: 'var(--text-primary)',
                            fontSize: 12,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 6,
                          }}
                          title="Click to view worklog updates collected from Task Work Log"
                        >
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            <strong>📝 Update:</strong> {t.latestUpdate}
                          </span>
                          <span style={{ fontSize: 11, color: 'var(--brand)', textDecoration: 'underline', flexShrink: 0 }}>
                            View ({t.worklogUpdatesCount || 1}) →
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Active Timer Display */}
                    {t.status === 'In Progress' && (
                      <div
                        style={{
                          padding: '6px 10px',
                          borderRadius: 'var(--radius-sm)',
                          background: timers[t.id]?.isRunning ? 'var(--status-success-bg, #ecfdf5)' : 'var(--bg-sunken)',
                          border: `1px solid ${timers[t.id]?.isRunning ? 'var(--status-success, #10b981)' : 'var(--border)'}`,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          fontSize: 12,
                          fontWeight: 600,
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: timers[t.id]?.isRunning ? 'var(--status-success)' : 'var(--text-muted)' }}>
                          <span>⏱️ {timers[t.id]?.isRunning ? 'Timer Running' : 'Timer Paused'}</span>
                        </div>
                        <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 800, fontSize: 13 }}>
                          {getTaskDurationString(t.id)}
                        </span>
                      </div>
                    )}

                    {/* Details: Assignee, Supervisor, Due Date, Hours */}
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px 10px', fontSize: 12, padding: '8px 0', borderTop: '1px solid var(--border)', borderBottom: '1px solid var(--border)' }}>
                      <div>
                        <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: 11 }}>Assignee</span>
                        <strong style={{ color: 'var(--text-primary)' }}>{t.assignee || 'Unassigned'}</strong>
                      </div>
                      <div>
                        <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: 11 }}>Supervisor</span>
                        <span style={{ color: 'var(--text-secondary)' }}>{t.supervisor || '—'}</span>
                      </div>
                      <div>
                        <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: 11 }}>Due Date</span>
                        <span style={{ fontWeight: isDueToday ? 800 : 600, color: isDueToday ? 'var(--status-danger)' : 'var(--text-primary)' }}>
                          {formatTableDate(t.dueDate)} {isDueToday && '📌'}
                        </span>
                      </div>
                      <div>
                        <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: 11 }}>Hours (Worked / Prop)</span>
                        <strong style={{ color: 'var(--brand)', fontVariantNumeric: 'tabular-nums' }}>
                          ⏱ {Math.max(getTaskDurationHours(t.id), t.totalHoursWorked).toFixed(1)}h
                        </strong>
                        <span style={{ color: 'var(--text-muted)', fontSize: 11 }}> / {t.proposedHours || 0}h</span>
                      </div>
                    </div>

                    {/* Action Buttons */}
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', paddingTop: 2 }}>
                      {/* Assignment approval for Project Supervisor / Management */}
                      {t.approvalStatus === 'pending_assignment_approval' && canUserApproveTask(t) && (
                        <>
                          <Button size="sm" variant="success" onClick={() => handleApproveTask(t.id)}>
                            Approve Assignment
                          </Button>
                          <Button size="sm" variant="danger" onClick={() => handleRejectTask(t.id)}>
                            Reject
                          </Button>
                        </>
                      )}

                      {/* Assignee options */}
                      {isAssignee && !isPendingAssignment && (
                        <>
                          {(t.status === 'To Do' || t.approvalStatus === 'rework') && (
                            <Button size="sm" variant="success" disabled={startingTaskId === t.id} onClick={() => handleStartTask(t)}>
                              {startingTaskId === t.id ? '⏳ Starting…' : '▶️ Start'}
                            </Button>
                          )}
                          {t.status === 'In Progress' && timers[t.id]?.isRunning && (
                            <Button size="sm" variant="secondary" onClick={() => handlePauseTask(t.id)}>
                              ⏸️ Pause
                            </Button>
                          )}
                          {t.status === 'In Progress' && !timers[t.id]?.isRunning && (
                            <Button size="sm" variant="success" disabled={startingTaskId === t.id} onClick={() => handleStartTask(t)}>
                              {startingTaskId === t.id ? '⏳ Resuming…' : '▶️ Resume'}
                            </Button>
                          )}
                          {t.status === 'In Progress' && (
                            <Button size="sm" onClick={() => { setSelectedTask(t); setTimeEntryOpen(true); }}>
                              Log Time
                            </Button>
                          )}
                          {t.status === 'In Progress' && (
                            <Button size="sm" variant="primary" onClick={() => handleSubmitTaskForApproval(t)}>
                              Submit
                            </Button>
                          )}
                        </>
                      )}

                      {/* Supervisor/Manager actions for review */}
                      {t.status === 'Under Review' && (
                        <>
                          <Button size="sm" variant="secondary" onClick={() => setSelectedTaskForUpdates(t)}>
                            📋 Updates {t.worklogUpdatesCount ? `(${t.worklogUpdatesCount})` : ''}
                          </Button>
                          {canUserApproveTask(t) ? (
                            <>
                              <Button size="sm" variant="success" onClick={() => handleApproveTaskSubmission(t)}>
                                Approve
                              </Button>
                              <Button size="sm" variant="danger" onClick={async () => {
                                const { ok, reason } = await prompt({
                                  title: 'Request rework',
                                  message: 'Enter the reason this task needs rework:',
                                  variant: 'confirm',
                                });
                                if (ok && reason && reason.trim()) handleRequestRework(t, reason.trim());
                              }}>
                                Rework
                              </Button>
                            </>
                          ) : (
                            <span style={{ fontSize: 12, color: 'var(--text-muted)', fontStyle: 'italic', alignSelf: 'center' }}>
                              Supervisor Approval Required
                            </span>
                          )}
                        </>
                      )}

                      {/* Reopen action */}
                      {t.status === 'Completed' && (
                        <Button size="sm" variant="secondary" onClick={() => handleReopenTask(t)}>
                          Reopen
                        </Button>
                      )}

                      {/* Edit task (restricted to Top Management only) */}
                      {isManagement && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setEditingTask(t);
                            setEditTaskOpen(true);
                          }}
                        >
                          Edit
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          );
        }

        return (
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            <div style={{ overflowX: 'auto' }}>
              <table className="kvj-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ background: 'var(--bg-table-header, var(--bg-panel, #FFFFFF))', borderBottom: '1px solid var(--border)', textAlign: 'left', color: 'var(--text-muted)', fontSize: 12, textTransform: 'uppercase' }}>
                    <th style={{ padding: '12px 16px', fontWeight: 700, background: 'var(--bg-table-header, var(--bg-panel, #FFFFFF))' }}>Project</th>
                    <th style={{ padding: '12px 16px', fontWeight: 700, background: 'var(--bg-table-header, var(--bg-panel, #FFFFFF))' }}>Task Title</th>
                    <th style={{ padding: '12px 16px', fontWeight: 700, background: 'var(--bg-table-header, var(--bg-panel, #FFFFFF))' }}>Supervisor</th>
                    <th style={{ padding: '12px 16px', fontWeight: 700, background: 'var(--bg-table-header, var(--bg-panel, #FFFFFF))' }}>Assignee</th>
                    <th style={{ padding: '12px 16px', fontWeight: 700, background: 'var(--bg-table-header, var(--bg-panel, #FFFFFF))' }}>Start Date</th>
                    <th style={{ padding: '12px 16px', fontWeight: 700, background: 'var(--bg-table-header, var(--bg-panel, #FFFFFF))' }}>Due Date</th>
                    <th style={{ padding: '12px 16px', fontWeight: 700, textAlign: 'right', background: 'var(--bg-table-header, var(--bg-panel, #FFFFFF))' }}>Logged vs Est (Hrs)</th>
                    <th style={{ padding: '12px 16px', fontWeight: 700, background: 'var(--bg-table-header, var(--bg-panel, #FFFFFF))' }}>Status</th>
                    <th style={{ padding: '12px 16px', fontWeight: 700, textAlign: 'center', background: 'var(--bg-table-header, var(--bg-panel, #FFFFFF))' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedTasks.length === 0 ? (
                    <tr>
                      <td colSpan={9} style={{ padding: '32px 16px', textAlign: 'center', color: 'var(--text-muted)' }}>
                        No tasks found in the selected filter window.
                      </td>
                    </tr>
                  ) : (
                    sortedTasks.map((t) => {
                      const isAssignee =
                        t.assigneeId === user?.id ||
                        t.assigneeId === user?.email ||
                        (t.assignee && user?.fullName && t.assignee.toLowerCase() === user.fullName.toLowerCase());
                      const isPendingAssignment = t.approvalStatus === 'pending_assignment_approval';

                      return (
                        <tr key={t.id} style={{ borderBottom: '1px solid var(--border)', background: 'var(--bg-surface)' }}>
                          <td style={{ padding: '12px 16px', fontWeight: 600 }}>{t.projectName}</td>
                          <td style={{ padding: '12px 16px' }}>
                            <div>
                              <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{t.name}</div>
                              {t.approvalStatus === 'rework' && t.reworkNotes && (
                                <div style={{ marginTop: 4, padding: '4px 8px', background: '#fee2e2', border: '1px solid #fca5a5', borderRadius: 6, color: '#991b1b', fontSize: 11 }}>
                                  <strong>🔄 Rework:</strong> {t.reworkNotes}
                                </div>
                              )}
                              {/* Active Timer Display */}
                              {t.status === 'In Progress' && (
                                <div style={{ marginTop: 4, fontSize: 11, color: timers[t.id]?.isRunning ? 'var(--status-success)' : 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 4, fontWeight: 600 }}>
                                  <span>⏱️ Timer:</span>
                                  <span style={{ fontVariantNumeric: 'tabular-nums', background: 'var(--bg-sunken)', padding: '1px 4px', borderRadius: 3 }}>{getTaskDurationString(t.id)}</span>
                                  {timers[t.id]?.isRunning ? <span>● Running</span> : <span>Paused</span>}
                                </div>
                              )}
                              {t.latestUpdate && (
                                <div
                                  onClick={() => setSelectedTaskForUpdates(t)}
                                  style={{
                                    marginTop: 4,
                                    fontSize: 11,
                                    color: 'var(--brand)',
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 4,
                                    background: 'rgba(59, 130, 246, 0.08)',
                                    padding: '2px 6px',
                                    borderRadius: 4,
                                    maxWidth: 240,
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    whiteSpace: 'nowrap',
                                  }}
                                  title={`Click to view all worklog updates: ${t.latestUpdate}`}
                                >
                                  <span>📝 {t.latestUpdate}</span>
                                </div>
                              )}
                            </div>
                          </td>
                          <td style={{ padding: '12px 16px' }}>{t.supervisor || '—'}</td>
                          <td style={{ padding: '12px 16px' }}>{t.assignee || 'Unassigned'}</td>
                          <td style={{ padding: '12px 16px' }}>{formatTableDate((t as any).startDate || t.startDate)}</td>
                          <td style={{ padding: '12px 16px' }}>{formatTableDate(t.dueDate)}</td>
                          <td style={{ padding: '12px 16px', textAlign: 'right', fontWeight: 700, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                            ⏱ {Math.max(getTaskDurationHours(t.id), t.totalHoursWorked).toFixed(1)} / {t.proposedHours ? Number(t.proposedHours).toFixed(1) : '—'}
                          </td>
                          <td style={{ padding: '12px 16px' }}>
                            {canUserApproveTask(t) ? (
                              <select
                                className="kvj-select"
                                value={t.status}
                                onChange={(e) => {
                                  const nextStatus = e.target.value as TaskItem['status'];
                                  const statusMap: Record<string, string> = {
                                    'To Do': 'todo',
                                    'In Progress': 'in_progress',
                                    'Under Review': 'review',
                                    Completed: 'done',
                                  };
                                  updateTask?.(t.id as UUID, {
                                    status: (statusMap[nextStatus] || 'todo') as any,
                                    ...(nextStatus === 'Completed' ? { approvalStatus: 'approved' } : {}),
                                  });
                                }}
                                style={{ padding: '4px 8px', fontSize: 12, fontWeight: 600, borderRadius: 6 }}
                              >
                                <option value="To Do">To Do</option>
                                <option value="In Progress">In Progress</option>
                                <option value="Under Review">Under Review</option>
                                <option value="Completed">Completed</option>
                              </select>
                            ) : (
                              <Badge tone={
                                t.status === 'Completed' ? 'success' :
                                t.status === 'Under Review' ? 'info' :
                                t.status === 'In Progress' ? 'progress' :
                                'neutral'
                              }>
                                {t.status}
                              </Badge>
                            )}
                          </td>
                          <td style={{ padding: '12px 16px' }}>
                            <div style={{ display: 'flex', gap: 6, justifyContent: 'center', flexWrap: 'wrap' }}>
                              {/* Assignment approval for Project Supervisor / Management */}
                              {t.approvalStatus === 'pending_assignment_approval' && canUserApproveTask(t) && (
                                <>
                                  <Button size="xs" variant="success" onClick={() => handleApproveTask(t.id)}>
                                    Approve
                                  </Button>
                                  <Button size="xs" variant="danger" onClick={() => handleRejectTask(t.id)}>
                                    Reject
                                  </Button>
                                </>
                              )}

                              {/* Assignee options */}
                              {isAssignee && !isPendingAssignment && (
                                <>
                                  {(t.status === 'To Do' || t.approvalStatus === 'rework') && (
                                    <Button size="xs" variant="success" disabled={startingTaskId === t.id} onClick={() => handleStartTask(t)}>
                                      {startingTaskId === t.id ? '⏳ Starting…' : '▶️ Start'}
                                    </Button>
                                  )}
                                  {t.status === 'In Progress' && timers[t.id]?.isRunning && (
                                    <Button size="xs" variant="secondary" onClick={() => handlePauseTask(t.id)}>
                                      ⏸️ Pause
                                    </Button>
                                  )}
                                  {t.status === 'In Progress' && !timers[t.id]?.isRunning && (
                                    <Button size="xs" variant="success" disabled={startingTaskId === t.id} onClick={() => handleStartTask(t)}>
                                      {startingTaskId === t.id ? '⏳ Resuming…' : '▶️ Resume'}
                                    </Button>
                                  )}
                                  {t.status === 'In Progress' && (
                                    <Button size="xs" onClick={() => { setSelectedTask(t); setTimeEntryOpen(true); }}>
                                      Log Time
                                    </Button>
                                  )}
                                  {t.status === 'In Progress' && (
                                    <Button size="xs" variant="primary" onClick={() => handleSubmitTaskForApproval(t)}>
                                      Submit
                                    </Button>
                                  )}
                                </>
                              )}

                              {/* Supervisor/Manager actions for review */}
                              {t.status === 'Under Review' && (
                                <>
                                  <Button size="xs" variant="secondary" onClick={() => setSelectedTaskForUpdates(t)}>
                                    📋 Updates
                                  </Button>
                                  {canUserApproveTask(t) ? (
                                    <>
                                      <Button size="xs" variant="success" onClick={() => handleApproveTaskSubmission(t)}>
                                        Approve
                                      </Button>
                                      <Button size="xs" variant="danger" onClick={async () => {
                                        const { ok, reason } = await prompt({
                                          title: 'Request rework',
                                          message: 'Enter the reason this task needs rework:',
                                          variant: 'confirm',
                                        });
                                        if (ok && reason && reason.trim()) handleRequestRework(t, reason.trim());
                                      }}>
                                        Rework
                                      </Button>
                                    </>
                                  ) : (
                                    <span style={{ fontSize: 11, color: 'var(--text-muted)', fontStyle: 'italic', alignSelf: 'center' }}>
                                      Supervisor Approval Required
                                    </span>
                                  )}
                                </>
                              )}

                              {/* Reopen action */}
                              {t.status === 'Completed' && (
                                <Button size="xs" variant="secondary" onClick={() => handleReopenTask(t)}>
                                  Reopen
                                </Button>
                              )}

                              {/* Edit task (restricted to Top Management only) */}
                              {isManagement && (
                                <Button
                                  size="xs"
                                  variant="secondary"
                                  onClick={() => {
                                    setEditingTask(t);
                                    setEditTaskOpen(true);
                                  }}
                                >
                                  Edit
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        );
      })()}

      {/* Create Task Modal */}
      <TaskFormModal open={createTaskOpen} onClose={() => setCreateTaskOpen(false)} onSuccess={() => refresh?.()} />

      {/* Log Time Modal */}
      <Modal open={timeEntryOpen} onClose={() => setTimeEntryOpen(false)} title={`Log Time: ${selectedTask?.name ?? ''}`} size="sm">
        <Form initial={{ date: todayStr, durationHrs: '1.0' }} onSubmit={handleLogDailyTime}>
          <DatePickerField name="date" label="Entry Date" />
          <TextField name="durationHrs" label="Duration (Hours)" placeholder="e.g. 2.5" />
          <TextField name="description" label="Work Progress Description" placeholder="Described completed work..." />
          <div style={{ marginTop: 24, display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <Button variant="secondary" type="button" onClick={() => setTimeEntryOpen(false)}>Cancel</Button>
            <Button type="submit">Log Time Entry</Button>
          </div>
        </Form>
      </Modal>

      {/* Edit Task Modal */}
      <Modal open={editTaskOpen} onClose={() => { setEditTaskOpen(false); setEditingTask(null); }} title={`Edit Task: ${editingTask?.name ?? ''}`} size="lg">
        {editingTask && (() => {
          const rawTask = tasks.find((t: any) => t.id === editingTask.id);
          return (
            <Form
              initial={{
                name: editingTask.name,
                category: rawTask?.projectId || 'Office Task',
                assignee: editingTask.assigneeId || '',
                supervisor: editingTask.supervisorId || '',
                dueDate: editingTask.dueDate || todayStr,
                startDate: (editingTask as any).startDate || editingTask.dueDate || todayStr,
                proposedHours: editingTask.proposedHours || '',
                description: editingTask.description || '',
                status: editingTask.status,
              }}
              onSubmit={handleUpdateTaskSubmit}
            >
              <TextField name="name" label="Task Title *" placeholder="Task title..." />
              <SelectField
                name="category"
                label="Category (Office Task or Project) *"
                options={[
                  { value: 'Office Task', label: 'Office Task' },
                  ...activeProjects.map((p: any) => ({ value: p.id, label: `Project: ${p.title}` }))
                ]}
              />
              <SelectField
                name="assignee"
                label="Assignee Name"
                options={[{ value: '', label: 'Unassigned' }, ...(employees.length > 0 ? employees.map((e) => ({ value: e.id, label: `${e.firstName} ${e.lastName}` })) : (editingTask.assigneeId ? [{ value: editingTask.assigneeId, label: editingTask.assignee }] : []))]}
              />
              <SelectField
                name="supervisor"
                label="Supervisor Name"
                options={[{ value: '', label: 'None' }, ...(employees.length > 0 ? employees.map((e) => ({ value: e.id, label: `${e.firstName} ${e.lastName}` })) : (editingTask.supervisorId ? [{ value: editingTask.supervisorId, label: editingTask.supervisor }] : []))]}
              />
              <DatePickerField name="startDate" label="Start Date" />
              <DatePickerField name="dueDate" label="Due Date" />
              <TextField name="proposedHours" label="Proposed Time (Hours)" placeholder="e.g. 8 (or 4.5)" type="number" />
              <TextAreaField name="description" label="Task Description (Optional)" placeholder="Describe task details..." />
              <SelectField
                name="status"
                label="Task Status *"
                options={[
                  { value: 'Pending Approval', label: 'Pending Approval' },
                  { value: 'To Do', label: 'Approved (To Do)' },
                  { value: 'In Progress', label: 'In Progress' },
                  { value: 'Under Review', label: 'Under Review' },
                  { value: 'Completed', label: 'Completed' },
                ]}
              />
              <div style={{ marginTop: 24, display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <Button variant="secondary" type="button" onClick={() => { setEditTaskOpen(false); setEditingTask(null); }}>Cancel</Button>
                <Button type="submit">Save Task Changes</Button>
              </div>
            </Form>
          );
        })()}
      </Modal>

      {/* Pause / Switch Task Work Progress Modal */}
      <Modal
        open={pauseModalOpen}
        onClose={() => {
          setPauseModalOpen(false);
          setPendingSwitchTask(null);
        }}
        title={pendingSwitchTask ? 'Switch Task — Save Progress (Mandatory)' : 'Update Work Progress (Mandatory)'}
        size="md"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ background: 'var(--bg-sunken)', padding: '12px 14px', borderRadius: 10, border: '1px solid var(--border)', fontSize: 12.5, color: 'var(--text-secondary)' }}>
            <strong>📌 Management Note:</strong> {pendingSwitchTask
              ? `Please describe what you completed before switching to "${pendingSwitchTask.name}". This note will be recorded in the Task Worklog.`
              : 'Please describe what work was done during this session. This note will be recorded in the Task Worklog under the Update column for CEO/Manager review.'}
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 6, color: 'var(--text-primary)' }}>
              Work Progress Summary *
            </label>
            <textarea
              value={pauseWorkNote}
              onChange={(e) => setPauseWorkNote(e.target.value)}
              placeholder="Describe the work completed before pausing (e.g. Reviewed API specs, fixed UI styling...)"
              rows={4}
              style={{
                width: '100%',
                padding: 10,
                borderRadius: 8,
                border: '1px solid var(--border)',
                background: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                fontSize: 13,
                fontFamily: 'inherit',
                outline: 'none',
              }}
            />
          </div>

          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 12 }}>
            <Button
              variant="ghost"
              type="button"
              onClick={() => {
                setPauseModalOpen(false);
                setPendingSwitchTask(null);
              }}
            >
              Cancel
            </Button>
            <Button
              onClick={handleConfirmPause}
              disabled={!pauseWorkNote.trim()}
            >
              {pendingSwitchTask ? '⏸ Save Progress & Start Next Task' : '⏸ Save Progress & Pause Timer'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Task Worklog Updates Drawer */}
      {selectedTaskForUpdates && (
        <TaskWorklogUpdatesDrawer
          open={!!selectedTaskForUpdates}
          onClose={() => setSelectedTaskForUpdates(null)}
          task={selectedTaskForUpdates}
          projectName={selectedTaskForUpdates.projectName}
          assigneeName={selectedTaskForUpdates.assignee}
          supervisorName={selectedTaskForUpdates.supervisor}
          workSessions={taskSessions}
          canApprove={canUserApproveTask(selectedTaskForUpdates)}
          onApprove={async (t) => {
            await handleApproveTaskSubmission(t);
            setSelectedTaskForUpdates(null);
          }}
          onRequestRework={async (t, reason) => {
            await handleRequestRework(t, reason);
            setSelectedTaskForUpdates(null);
          }}
        />
      )}
    </div>
  );
}

export default TaskBoard;
