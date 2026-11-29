import { container, createToken } from '../../core/registry';
import { AppError, Err, Ok, type Result } from '../../core/result';
import type { Actor, UUID } from '../../core/types';
import { EMPLOYEE_REPOSITORY_TOKEN, type Employee } from './employee.repository';

export interface IEmployeeService {
  getProfile(employeeId: UUID): Promise<Result<Employee>>;
  createEmployee(data: Partial<Employee>, actor: Actor): Promise<Result<Employee>>;
  updateProfile(employeeId: UUID, patch: Partial<Employee>, actor: Actor): Promise<Result<Employee>>;
  getHierarchy(employeeId: UUID): Promise<Result<{ manager?: Employee; directReports: Employee[] }>>;
  listEmployees(): Promise<Result<Employee[]>>;
  getEmployees?(): Promise<Result<Employee[]>>;
  deleteEmployee(employeeId: UUID, actor: Actor): Promise<Result<void>>;
}

export class EmployeeService implements IEmployeeService {
  private get repo() {
    return container.resolve(EMPLOYEE_REPOSITORY_TOKEN);
  }

  async getProfile(employeeId: UUID): Promise<Result<Employee>> {
    try {
      const emp = await this.repo.findById(employeeId);
      if (!emp) return Err(AppError.notFound('Employee profile not found.'));
      return Ok(emp);
    } catch (err: any) {
      return Err(err instanceof AppError ? err : AppError.internal(err?.message || 'Failed to get profile.'));
    }
  }

  async createEmployee(data: Partial<Employee>, actor: Actor): Promise<Result<Employee>> {
    try {
      const r = (actor?.role || '').toUpperCase();
      if (r !== 'ADMIN' && r !== 'CEO' && r !== 'MANAGER') {
        return Err(AppError.forbidden('Only Admin, CEO, or Manager can create employee profiles.'));
      }
      const emp = await this.repo.create(data, actor);
      return Ok(emp);
    } catch (err: any) {
      return Err(err instanceof AppError ? err : AppError.internal(err?.message || 'Failed to create employee.'));
    }
  }

  async updateProfile(employeeId: UUID, patch: Partial<Employee>, actor: Actor): Promise<Result<Employee>> {
    try {
      const r = (actor?.role || '').toUpperCase();
      const isMgmt = r === 'ADMIN' || r === 'CEO' || r === 'MANAGER';
      if (!isMgmt && actor?.id !== employeeId) {
        return Err(AppError.forbidden('You do not have permission to update another employee profile.'));
      }
      const existing = await this.repo.findById(employeeId);
      if (!existing) return Err(AppError.notFound('Employee profile not found.'));

      const updated = await this.repo.update(employeeId, patch, actor);
      return Ok(updated);
    } catch (err: any) {
      return Err(err instanceof AppError ? err : AppError.internal(err?.message || 'Failed to update employee profile.'));
    }
  }

  async getHierarchy(employeeId: UUID): Promise<Result<{ manager?: Employee; directReports: Employee[] }>> {
    try {
      const emp = await this.repo.findById(employeeId);
      if (!emp) return Err(AppError.notFound('Employee profile not found.'));

      let manager: Employee | undefined;
      if (emp.reportingManagerId) {
        const mgr = await this.repo.findById(emp.reportingManagerId);
        if (mgr) manager = mgr;
      }

      const directReports = await this.repo.findTeamMembers(employeeId);
      return Ok({ manager, directReports });
    } catch (err: any) {
      return Err(err instanceof AppError ? err : AppError.internal(err?.message || 'Failed to list employees.'));
    }
  }

  async listEmployees(): Promise<Result<Employee[]>> {
    try {
      const page = await this.repo.findMany({ pageSize: 1000 });
      return Ok(page.data);
    } catch (err: any) {
      return Err(err instanceof AppError ? err : AppError.internal(err?.message || 'Failed to list employees.'));
    }
  }

  async getEmployees(): Promise<Result<Employee[]>> {
    return this.listEmployees();
  }

  async deleteEmployee(employeeId: UUID, actor: Actor): Promise<Result<void>> {
    try {
      const r = (actor?.role || '').toUpperCase();
      if (r !== 'ADMIN' && r !== 'CEO' && r !== 'MANAGER') {
        return Err(AppError.forbidden('Only Admin, CEO, or Manager can archive employee profiles.'));
      }
      await this.repo.softDelete(employeeId, actor);
      return Ok(undefined);
    } catch (err: any) {
      return Err(AppError.internal(err?.message || 'Failed to delete employee.'));
    }
  }
}

export const EMPLOYEE_SERVICE_TOKEN = createToken<IEmployeeService>('EmployeeService');
