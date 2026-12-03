import { container, createToken } from '../../core/registry';
import { todayISO } from '../../shared/utils/date';
import { AppError, Err, Ok, type Result } from '../../core/result';
import type { Actor, UUID } from '../../core/types';
import {
  CLIENT_REPOSITORY_TOKEN,
  PROJECT_REPOSITORY_TOKEN,
  MILESTONE_REPOSITORY_TOKEN,
  RESOURCE_ALLOCATION_REPOSITORY_TOKEN,
  TASK_REPOSITORY_TOKEN,
  TIMESHEET_REPOSITORY_TOKEN,
  type Client, type Project, type Milestone, type ResourceAllocation,
  type Task, type TimesheetRecord
} from './project.repository';
import { ACTIVITY_ENGINE_TOKEN } from '../../core/engines/activity';
import { AUDIT_ENGINE_TOKEN } from '../../core/engines/audit';
import { APPROVAL_ENGINE_TOKEN } from '../../core/engines/approval';
import { NOTIFICATION_ENGINE_TOKEN } from '../../core/engines/notification';

export interface IProjectService {
  createClient(data: Partial<Client>, actor: Actor): Promise<Result<Client>>;
  createProject(data: Partial<Project>, actor: Actor): Promise<Result<Project>>;
  updateProject(projectId: UUID, patch: Partial<Project>, actor: Actor): Promise<Result<Project>>;
  deleteProject(projectId: UUID, actor: Actor): Promise<Result<void>>;
  addMilestone(projectId: UUID, title: string, dueDate: string, actor: Actor): Promise<Result<Milestone>>;
  allocateResource(projectId: UUID, employeeId: UUID, role: string, capacity: number, actor: Actor): Promise<Result<ResourceAllocation>>;
  createTask(data: Partial<Task>, actor: Actor): Promise<Result<Task>>;
  updateTask(taskId: UUID, patch: Partial<Task>, actor: Actor): Promise<Result<Task>>;
  deleteTask(taskId: UUID, actor: Actor): Promise<Result<void>>;
  submitTask(taskId: UUID, notes: string, actor: Actor): Promise<Result<Task>>;
  requestRework(taskId: UUID, notes: string, actor: Actor): Promise<Result<Task>>;
  approveTaskSubmission(taskId: UUID, actor: Actor): Promise<Result<Task>>;
  requestTaskAssignment(taskId: UUID, assigneeId: UUID, assignedByEmployeeId: UUID, actor: Actor): Promise<Result<Task>>;
  approveTaskAssignment(taskId: UUID, actor: Actor): Promise<Result<Task>>;
  logTimesheet(data: Partial<TimesheetRecord>, actor: Actor): Promise<Result<TimesheetRecord>>;
  approveTimesheet(timesheetId: UUID, actor: Actor): Promise<Result<TimesheetRecord>>;
  getSupervisorProjects(supervisorId: UUID): Promise<Result<Project[]>>;
}

export const PROJECT_SERVICE_TOKEN = createToken<IProjectService>('ProjectService');

export class ProjectService implements IProjectService {
  private get clientRepo() { return container.resolve(CLIENT_REPOSITORY_TOKEN); }
  private get projectRepo() { return container.resolve(PROJECT_REPOSITORY_TOKEN); }
  private get milestoneRepo() { return container.resolve(MILESTONE_REPOSITORY_TOKEN); }
  private get allocationRepo() { return container.resolve(RESOURCE_ALLOCATION_REPOSITORY_TOKEN); }
  private get taskRepo() { return container.resolve(TASK_REPOSITORY_TOKEN); }
  private get timesheetRepo() { return container.resolve(TIMESHEET_REPOSITORY_TOKEN); }

  private get activity() { return container.resolve(ACTIVITY_ENGINE_TOKEN); }
  private get audit() { return container.resolve(AUDIT_ENGINE_TOKEN); }
  private get approval() { return container.resolve(APPROVAL_ENGINE_TOKEN); }
  private get notification() { return container.resolve(NOTIFICATION_ENGINE_TOKEN); }

  async createClient(data: Partial<Client>, actor: Actor): Promise<Result<Client>> {
    try {
      const client = await this.clientRepo.create(data, actor);
      await this.activity.log('project', client.id, actor, 'create', `Created client record ${client.name}`);
      return Ok(client);
    } catch (e: any) {
      return Err(AppError.internal(e.message));
    }
  }

  async createProject(data: Partial<Project>, actor: Actor): Promise<Result<Project>> {
    try {
      const memberIds = data.memberIds;
      const { memberIds: _, ...rawDbData } = data as any;
      const dbData = { ...rawDbData };

      const clientName = typeof dbData.clientName === 'string' ? dbData.clientName.trim() : '';
      delete dbData.clientName;

      let resolvedClientId = dbData.clientId;
      if (!resolvedClientId && clientName && clientName.toLowerCase() !== 'independent') {
        // Look up existing client in repository (case-insensitive)
        const allClientsPage = await this.clientRepo.findMany({ pageSize: 1000 });
        const existing = (allClientsPage.data || []).find(
          (c) => c.name.trim().toLowerCase() === clientName.toLowerCase()
        );
        if (existing) {
          resolvedClientId = existing.id;
        } else {
          const newClient = await this.clientRepo.create({
            name: clientName,
            contactPerson: 'Primary Contact',
            email: '',
          }, actor);
          resolvedClientId = newClient.id;
        }
      } else if (clientName && clientName.toLowerCase() === 'independent') {
        resolvedClientId = null;
      }

      if (resolvedClientId !== undefined) {
        dbData.clientId = resolvedClientId;
      }

      const project = await this.projectRepo.create(dbData, actor);
      
      if (Array.isArray(memberIds)) {
        for (const empId of memberIds) {
          await this.allocationRepo.create({
            projectId: project.id,
            employeeId: empId,
            role: 'Team Member',
            capacityPercentage: 100,
            status: 'active',
            startDate: new Date().toISOString().slice(0, 10),
          }, actor);
        }
      }

      await this.activity.log('project', project.id, actor, 'create', `Created project code ${project.code} - ${project.title}`);
      await this.audit.log(actor, 'create', 'projects', project.id, { newValues: project });
      return Ok(project);
    } catch (e: any) {
      return Err(AppError.internal(e.message));
    }
  }

  async updateProject(projectId: UUID, patch: Partial<Project>, actor: Actor): Promise<Result<Project>> {
    try {
      const memberIds = patch.memberIds;
      const { memberIds: _, ...rawDbData } = patch as any;
      const dbData = { ...rawDbData };

      const clientName = typeof dbData.clientName === 'string' ? dbData.clientName.trim() : undefined;
      delete dbData.clientName;

      let resolvedClientId = dbData.clientId;
      if (resolvedClientId === undefined && clientName !== undefined) {
        if (!clientName || clientName.toLowerCase() === 'independent') {
          resolvedClientId = null;
        } else {
          const allClientsPage = await this.clientRepo.findMany({ pageSize: 1000 });
          const existing = (allClientsPage.data || []).find(
            (c) => c.name.trim().toLowerCase() === clientName.toLowerCase()
          );
          if (existing) {
            resolvedClientId = existing.id;
          } else {
            const newClient = await this.clientRepo.create({
              name: clientName,
              contactPerson: 'Primary Contact',
              email: '',
            }, actor);
            resolvedClientId = newClient.id;
          }
        }
      } else if (clientName && clientName.toLowerCase() === 'independent') {
        resolvedClientId = null;
      }

      if (resolvedClientId !== undefined) {
        dbData.clientId = resolvedClientId;
      }

      const project = await this.projectRepo.update(projectId, dbData, actor);

      if (Array.isArray(memberIds)) {
        // Fetch existing allocations
        const page = await this.allocationRepo.findMany({
          filters: [
            { field: 'projectId', op: 'eq', value: projectId }
          ],
          pageSize: 500
        });
        const existing = page.data || [];

        // Find allocations to delete (existing but not in new list)
        const toDelete = existing.filter(a => !memberIds.includes(a.employeeId));
        for (const a of toDelete) {
          await this.allocationRepo.softDelete(a.id, actor);
        }

        // Find employeeIds to add (new list but not existing)
        const existingEmpIds = existing.map(a => a.employeeId);
        const toAdd = memberIds.filter(empId => !existingEmpIds.includes(empId));
        for (const empId of toAdd) {
          await this.allocationRepo.create({
            projectId: projectId,
            employeeId: empId,
            role: 'Team Member',
            capacityPercentage: 100,
            status: 'active',
            startDate: new Date().toISOString().slice(0, 10),
          }, actor);
        }
      }

      await this.activity.log('project', project.id, actor, 'update', `Updated project code ${project.code} - ${project.title}`);
      await this.audit.log(actor, 'update', 'projects', project.id, { newValues: project });
      return Ok(project);
    } catch (e: any) {
      return Err(AppError.internal(e.message));
    }
  }

  /**
   * Soft-delete a project and cascade a soft-delete to its tasks. Nothing is
   * hard-deleted — the project and its tasks are hidden (deletedAt set) and
   * remain fully recoverable in the database. Restricted to ADMIN/CEO at the
   * UI layer; enforced defensively here too.
   */
  async deleteProject(projectId: UUID, actor: Actor): Promise<Result<void>> {
    try {
      const roleUpper = (actor.role || '').toUpperCase();
      if (roleUpper !== 'ADMIN' && roleUpper !== 'CEO') {
        return Err(AppError.forbidden('Only Admin or CEO can delete a project.'));
      }
      // Cascade: soft-delete the project's tasks first (recoverable).
      const projectTasks = await this.taskRepo.findByProject(projectId);
      for (const t of projectTasks) {
        if (!(t as any).deletedAt) {
          try { await this.taskRepo.softDelete(t.id, actor); } catch (_) { /* keep going */ }
        }
      }
      await this.projectRepo.softDelete(projectId, actor);
      await this.activity.log('project', projectId, actor, 'delete', `Deleted project (soft) and ${projectTasks.length} task(s)`);
      await this.audit.log(actor, 'delete', 'projects', projectId, {});
      return Ok(undefined as any);
    } catch (e: any) {
      return Err(AppError.internal(e.message));
    }
  }

  async addMilestone(projectId: UUID, title: string, dueDate: string, actor: Actor): Promise<Result<Milestone>> {
    try {
      const milestone = await this.milestoneRepo.create({ projectId, title, dueDate, status: 'pending' }, actor);
      await this.activity.log('project', projectId, actor, 'create', `Scheduled milestone: ${title}`);
      return Ok(milestone);
    } catch (e: any) {
      return Err(AppError.internal(e.message));
    }
  }

  async allocateResource(projectId: UUID, employeeId: UUID, role: string, capacity: number, actor: Actor): Promise<Result<ResourceAllocation>> {
    try {
      const allocation = await this.allocationRepo.create({
        projectId,
        employeeId,
        role,
        capacityPercentage: capacity,
        status: 'active',
        startDate: todayISO()
      }, actor);

      await this.activity.log('project', projectId, actor, 'assign', `Allocated resource to project: role ${role}`);
      
      await this.notification.send({
        recipientId: employeeId,
        title: 'Project Assignment',
        body: `You have been allocated to project ${projectId} as a ${role} (${capacity}% capacity).`,
        channels: ['in_app']
      });

      return Ok(allocation);
    } catch (e: any) {
      return Err(AppError.internal(e.message));
    }
  }

  async createTask(data: Partial<Task>, actor: Actor): Promise<Result<Task>> {
    try {
      const roleUpper = (actor.role || '').toUpperCase();
      const isAdminOrCeo = roleUpper === 'ADMIN' || roleUpper === 'CEO';
      const finalAssigneeId = data.assigneeId || actor.id;
      // Self-assigned: the assignee IS the actor (same id or no assignee specified)
      const isSelfAssigned = finalAssigneeId === actor.id;

      // Auto-resolve projectId to avoid NULL constraint violations in PostgreSQL.
      // Unspecified project tasks must go to "Office Task".
      let projectId = data.projectId;
      let proj: any = null;
      if (!projectId) {
        const prjPage = await this.projectRepo.findMany({ pageSize: 100 });
        const existingOffice = prjPage.data?.find((p: any) => p.title === 'Office Task');
        if (existingOffice) {
          projectId = existingOffice.id;
          proj = existingOffice;
        } else {
          const gen = await this.projectRepo.create(
            {
              title: 'Office Task',
              code: 'OFF-TASK',
              category: 'Office',
              type: 'Internal',
              status: 'execution',
              priority: 'medium',
            },
            actor
          );
          projectId = gen.id;
          proj = gen;
        }
      } else {
        try {
          proj = await this.projectRepo.findById(projectId);
        } catch (_) {}
      }

      const isOfficeTask = !proj || proj.title === 'Office Task' || proj.category === 'Office';

      // Automatically set supervisor to project supervisor if in a project, or specified supervisor, or actor
      const supervisorId = data.supervisorId || (proj && proj.supervisorId ? proj.supervisorId : actor.id);

      const isCreatorSupervisor =
        (supervisorId && actor.id === supervisorId) ||
        (proj && proj.supervisorId && actor.id === proj.supervisorId) ||
        roleUpper === 'ADMIN' ||
        roleUpper === 'CEO' ||
        roleUpper === 'MANAGER';

      // Task Approval Rules:
      // 1. CEO can assign task to anyone without approval.
      // 2. If assigning to another employee (!isSelfAssigned), Admin/CEO/Manager approval is required (for both Project & Office Tasks).
      // 3. If self-assigned (isSelfAssigned):
      //    - Office Task: No approval is required.
      //    - Project Task:
      //        * If creator is the supervisor / admin / CEO / manager: No approval is required!
      //        * Otherwise (regular employee): Project Supervisor / Admin / CEO / Manager approval is required.
      const isCeo = roleUpper === 'CEO';
      let needsAssignmentApproval = false;
      if (data.approvalStatus !== undefined) {
        needsAssignmentApproval = data.approvalStatus === 'pending_assignment_approval';
        // Safety override: if supervisor/admin/CEO is creating task for themselves, never require approval
        if (isSelfAssigned && isCreatorSupervisor) {
          needsAssignmentApproval = false;
        }
      } else {
        if (!isCeo) {
          if (!isSelfAssigned) {
            needsAssignmentApproval = true;
          } else if (!isOfficeTask && !isCreatorSupervisor) {
            needsAssignmentApproval = true;
          }
        }
      }

      let taskCode = data.code;
      if (!taskCode) {
        let prjPrefix = 'TSK';
        if (projectId && proj?.code) {
          prjPrefix = proj.code;
        }
        taskCode = `${prjPrefix}-T${Math.floor(100 + Math.random() * 900)}`;
      }

      const hours = data.proposedHours !== undefined && data.proposedHours !== null && (data.proposedHours as any) !== ''
        ? Number(data.proposedHours)
        : data.estimatedHours !== undefined && data.estimatedHours !== null && (data.estimatedHours as any) !== ''
        ? Number(data.estimatedHours)
        : undefined;

      const payload: Partial<Task> = {
        ...data,
        proposedHours: hours,
        estimatedHours: hours,
        code: taskCode,
        projectId,
        supervisorId,
        assigneeId: finalAssigneeId,
        // Respect an explicit null/value passed by caller; only override when approval is actually needed
        approvalStatus: needsAssignmentApproval ? 'pending_assignment_approval' : null,
        assignedByEmployeeId: actor.id,
      };

      const task = await this.taskRepo.create(payload, actor);
      if (needsAssignmentApproval) {
        await this.activity.log('project', task.projectId, actor, 'assign', `Task awaiting supervisor approval: ${task.title}`);
        if (supervisorId && supervisorId !== actor.id) {
          await this.notification.send({
            recipientId: supervisorId,
            title: 'Task Approval Required',
            body: `"${task.title}" was created and requires your approval before work begins.`,
            channels: ['in_app'],
          });
        }
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new Event('kvj-approvals-updated'));
        }
      } else if (task.assigneeId) {
        await this.activity.log('project', task.projectId, actor, 'assign', `Assigned task: ${task.title}`);
        await this.notification.send({
          recipientId: task.assigneeId,
          title: 'Task Assigned',
          body: `New task assigned: ${task.title}. Due date: ${task.dueDate ?? 'N/A'}`,
          channels: ['in_app']
        });
      }
      return Ok(task);
    } catch (e: any) {
      return Err(AppError.internal(e.message));
    }
  }

  async updateTask(taskId: UUID, patch: Partial<Task>, actor: Actor): Promise<Result<Task>> {
    try {
      const roleUpper = (actor.role || '').toUpperCase();
      const isAdminOrCeo = roleUpper === 'ADMIN' || roleUpper === 'CEO';
      const existing = await this.taskRepo.findById(taskId);

      if (patch.proposedHours !== undefined || patch.estimatedHours !== undefined) {
        const patchHours = patch.proposedHours !== undefined && patch.proposedHours !== null && (patch.proposedHours as any) !== ''
          ? Number(patch.proposedHours)
          : patch.estimatedHours !== undefined && patch.estimatedHours !== null && (patch.estimatedHours as any) !== ''
          ? Number(patch.estimatedHours)
          : undefined;
        patch = {
          ...patch,
          proposedHours: patchHours,
          estimatedHours: patchHours,
        };
      }

      if (existing && patch.assigneeId && patch.assigneeId !== existing.assigneeId) {
        // Self-re-assignment (actor assigns to themselves)
        const isSelfAssigned = patch.assigneeId === actor.id;
        const isCeo = roleUpper === 'CEO';
        // Only CEO can assign without approval. If non-CEO assigns to another employee, Admin/CEO/Manager approval is required.
        if (!isSelfAssigned && !isCeo) {
          patch = {
            ...patch,
            approvalStatus: 'pending_assignment_approval',
            assignedByEmployeeId: actor.id,
            supervisorId: patch.supervisorId || actor.id,
          } as Partial<Task>;
        } else {
          // For self-assignment or privileged roles, clear any stale pending approval
          if ((patch as any).approvalStatus === undefined) {
            patch = { ...patch, approvalStatus: null } as Partial<Task>;
          }
        }
      }

      const updated = await this.taskRepo.update(taskId, patch, actor);
      if (updated) {
        await this.activity.log('project', updated.projectId, actor, 'update', `Updated task: ${updated.title}`);
      }
      return Ok(updated);
    } catch (e: any) {
      return Err(AppError.internal(e.message));
    }
  }

  async deleteTask(taskId: UUID, actor: Actor): Promise<Result<void>> {
    try {
      await this.taskRepo.softDelete(taskId, actor);
      return Ok(undefined as any);
    } catch (e: any) {
      return Err(AppError.internal(e.message));
    }
  }

  async submitTask(taskId: UUID, notes: string, actor: Actor): Promise<Result<Task>> {
    try {
      const updated = await this.taskRepo.update(taskId, {
        status: 'in_review',
        approvalStatus: 'pending_task_approval',
        ...(notes ? { submissionNotes: notes } : {}),
        submittedAt: new Date().toISOString(),
        submittedBy: actor.id,
      } as any, actor);
      await this.activity.log('project', updated.projectId, actor, 'update', `Task submitted for approval: ${updated.title}`);
      if (updated.supervisorId && updated.supervisorId !== actor.id) {
        await this.notification.send({
          recipientId: updated.supervisorId,
          title: 'Task Submitted for Approval',
          body: `"${updated.title}" was submitted for your approval.`,
          channels: ['in_app'],
        });
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('kvj-approvals-updated'));
      }
      return Ok(updated);
    } catch (e: any) {
      return Err(AppError.internal(e.message));
    }
  }

  async requestRework(taskId: UUID, notes: string, actor: Actor): Promise<Result<Task>> {
    try {
      const existing = await this.taskRepo.findById(taskId);
      if (!existing) return Err(AppError.notFound('Task not found.'));

      const roleUpper = (actor.role || '').toUpperCase();
      const isAdminOrCeo = roleUpper === 'ADMIN' || roleUpper === 'CEO' || roleUpper === 'MANAGER';
      const proj = existing.projectId ? await this.projectRepo.findById(existing.projectId).catch(() => null) : null;
      const isSupervisor = Boolean(
        (proj && (proj.supervisorId === actor.id || (proj as any).supervisor_id === actor.id)) ||
        (existing.supervisorId && existing.supervisorId === actor.id && existing.supervisorId !== existing.assigneeId) ||
        ((existing as any).assignedByEmployeeId === actor.id && (existing as any).assignedByEmployeeId !== existing.assigneeId)
      );
      if (!isAdminOrCeo && !isSupervisor) {
        return Err(AppError.forbidden('Only the Project/Task Supervisor or Admin/CEO can request rework for this task.'));
      }

      const updated = await this.taskRepo.update(taskId, {
        status: 'rework',
        approvalStatus: 'rework',
        reworkNotes: notes,
        reworkRequestedAt: new Date().toISOString(),
      } as any, actor);
      if (existing.assigneeId) {
        await this.notification.send({
          recipientId: existing.assigneeId,
          title: 'Task Sent Back for Rework',
          body: `"${existing.title}" was returned for rework. Notes: ${notes}`,
          channels: ['in_app'],
        });
      }
      await this.activity.log('project', updated.projectId, actor, 'update', `Rework requested for task: ${updated.title}`);
      return Ok(updated);
    } catch (e: any) {
      return Err(AppError.internal(e.message));
    }
  }

  async approveTaskSubmission(taskId: UUID, actor: Actor): Promise<Result<Task>> {
    try {
      const existing = await this.taskRepo.findById(taskId);
      if (!existing) return Err(AppError.notFound('Task not found.'));

      const roleUpper = (actor.role || '').toUpperCase();
      const isAdminOrCeo = roleUpper === 'ADMIN' || roleUpper === 'CEO' || roleUpper === 'MANAGER';
      const proj = existing.projectId ? await this.projectRepo.findById(existing.projectId).catch(() => null) : null;
      const isSupervisor = Boolean(
        (proj && (proj.supervisorId === actor.id || (proj as any).supervisor_id === actor.id)) ||
        (existing.supervisorId && existing.supervisorId === actor.id && existing.supervisorId !== existing.assigneeId) ||
        ((existing as any).assignedByEmployeeId === actor.id && (existing as any).assignedByEmployeeId !== existing.assigneeId)
      );
      if (!isAdminOrCeo && !isSupervisor) {
        return Err(AppError.forbidden('Only the Project/Task Supervisor or Admin/CEO can approve this task submission.'));
      }

      const updated = await this.taskRepo.update(taskId, {
        status: 'done',
        approvalStatus: 'approved',
      } as any, actor);
      if (existing.assigneeId) {
        await this.notification.send({
          recipientId: existing.assigneeId,
          title: 'Task Approved ✅',
          body: `Your submission for "${existing.title}" has been approved.`,
          channels: ['in_app'],
        });
      }
      await this.activity.log('project', updated.projectId, actor, 'approve', `Task approved: ${updated.title}`);
      return Ok(updated);
    } catch (e: any) {
      return Err(AppError.internal(e.message));
    }
  }

  async requestTaskAssignment(taskId: UUID, assigneeId: UUID, assignedByEmployeeId: UUID, actor: Actor): Promise<Result<Task>> {
    try {
      const updated = await this.taskRepo.update(taskId, {
        assigneeId,
        approvalStatus: 'pending_assignment_approval',
        assignedByEmployeeId,
        submittedAt: new Date().toISOString(),
      } as any, actor);
      await this.activity.log('project', updated.projectId, actor, 'assign', `Assignment pending approval: ${updated.title}`);
      return Ok(updated);
    } catch (e: any) {
      return Err(AppError.internal(e.message));
    }
  }

  async approveTaskAssignment(taskId: UUID, actor: Actor): Promise<Result<Task>> {
    try {
      const existing = await this.taskRepo.findById(taskId);
      if (!existing) return Err(AppError.notFound('Task not found.'));

      const roleUpper = (actor.role || '').toUpperCase();
      const isAdminCeoOrManager = roleUpper === 'ADMIN' || roleUpper === 'CEO' || roleUpper === 'MANAGER';
      const proj = existing.projectId ? await this.projectRepo.findById(existing.projectId).catch(() => null) : null;

      const isPeerAssignment = Boolean(
        existing.assignedByEmployeeId &&
        existing.assigneeId &&
        existing.assignedByEmployeeId !== existing.assigneeId
      );

      // DISC-004 & PROJECT-Q1: Check supervisor authority via getSupervisorProjects
      const supProjectsRes = await this.getSupervisorProjects(actor.id);
      const supProjectIds = new Set(supProjectsRes.ok ? supProjectsRes.value.map((p) => p.id) : []);
      const isProjectSupervisor = Boolean(proj && supProjectIds.has(proj.id));

      let canApprove = false;
      if (isAdminCeoOrManager) {
        canApprove = true;
      } else if (isProjectSupervisor && actor.id !== existing.assigneeId) {
        // Supervisors are permitted to approve all tasks (including peer assignments) within their allocated projects
        canApprove = true;
      }

      if (!canApprove) {
        return Err(AppError.forbidden(
          isPeerAssignment
            ? 'Only an allocated Project Supervisor or Admin/CEO/Manager can approve task assignments for this project.'
            : 'Only an allocated Project Supervisor or Admin/CEO/Manager can approve this task.'
        ));
      }

      const updated = await this.taskRepo.update(taskId, {
        status: 'todo',
        approvalStatus: null,
      } as any, actor);
      if (existing.assigneeId) {
        await this.notification.send({
          recipientId: existing.assigneeId,
          title: 'New Task Assigned to You',
          body: `You have been assigned task: "${existing.title}". You can start working on it now.`,
          channels: ['in_app'],
        });
      }
      await this.activity.log('project', updated.projectId, actor, 'approve', `Assignment approved: ${updated.title}`);
      return Ok(updated);
    } catch (e: any) {
      return Err(AppError.internal(e.message));
    }
  }

  async logTimesheet(data: Partial<TimesheetRecord>, actor: Actor): Promise<Result<TimesheetRecord>> {
    try {
      const sheet = await this.timesheetRepo.create({
        ...data,
        status: 'submitted'
      }, actor);

      await this.activity.log('project', sheet.projectId, actor, 'create', `Timesheet submitted: ${sheet.hoursLogged} hours logged`);
      await this.audit.log(actor, 'create', 'timesheets', sheet.id, { newValues: sheet });
      return Ok(sheet);
    } catch (e: any) {
      return Err(AppError.internal(e.message));
    }
  }

  async approveTimesheet(timesheetId: UUID, actor: Actor): Promise<Result<TimesheetRecord>> {
    try {
      const sheet = await this.timesheetRepo.findById(timesheetId);
      if (!sheet) return Err(AppError.notFound('Timesheet not found.'));

      sheet.status = 'approved';
      sheet.approvedBy = actor.id;
      sheet.approvedAt = new Date().toISOString();

      const updated = await this.timesheetRepo.update(timesheetId, sheet, actor);
      await this.activity.log('project', sheet.projectId, actor, 'approve', `Timesheet approved for employee ${sheet.employeeId}`);
      return Ok(updated);
    } catch (e: any) {
      return Err(AppError.internal(e.message));
    }
  }

  /**
   * DISC-004 & PROJECT-Q1 Single Authoritative Implementation Owner
   * Scopes project supervisors strictly to projects where they are allocated as supervisor
   * on flwdsk_resource_allocations or designated on the project record.
   */
  async getSupervisorProjects(supervisorId: UUID): Promise<Result<Project[]>> {
    try {
      const allocations = await this.allocationRepo.findByEmployee(supervisorId);
      const supervisorAllocations = (allocations || []).filter(
        (a) => a.status === 'active' && a.role?.toLowerCase() === 'supervisor'
      );
      const projectIds = new Set(supervisorAllocations.map((a) => a.projectId));

      const allProjectsRes = await this.projectRepo.findMany({ pageSize: 1000 });
      const allProjects = Array.isArray(allProjectsRes?.data) ? allProjectsRes.data : [];
      for (const p of allProjects) {
        if (p.supervisorId === supervisorId || (p as any).supervisor_id === supervisorId) {
          projectIds.add(p.id);
        }
      }

      const matchedProjects = allProjects.filter((p) => projectIds.has(p.id));
      return Ok(matchedProjects);
    } catch (err: any) {
      return Err(AppError.internal(err.message));
    }
  }
}
