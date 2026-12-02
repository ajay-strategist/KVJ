import { useState, useMemo } from 'react';
import { AppShell } from '../../../shared/layout/AppShell';
import { PageHeader } from '../../../shared/ui/components';
import { Tabs } from '../../../shared/ui/Tabs';
import { formatPeriodLabel } from '../../../shared/utils/date';
import { ProjectList } from './ProjectList';
import { TaskBoard } from './TaskBoard';
import { TaskWorklogView } from './TaskWorklogView';
import { ProjectCommonFilterHeader, type ProjectCommonFiltersState } from '../components/ProjectCommonFilterHeader';
import { useProject } from '../hooks/useProject';
import { useEmployee } from '../../employee/hooks/useEmployee';
import { useAuth } from '../../auth/AuthProvider';

export function ProjectsAndTasks() {
  const { user } = useAuth();
  const { employees } = useEmployee();
  const projectData = useProject();

  const userRole = (user?.role || 'EMPLOYEE').toUpperCase();
  const isMgmt = ['ADMIN', 'CEO', 'MANAGER'].includes(userRole);

  const [activeTab, setActiveTab] = useState<string>('projects');

  const initialFilters: ProjectCommonFiltersState = {
    searchQuery: '',
    selectedProjectId: 'all',
    selectedEmployeeId: isMgmt ? 'all' : (user?.id || ''),
    selectedSupervisorId: 'all',
    selectedMemberId: isMgmt ? 'all' : (user?.id || ''),
    selectedTaskName: 'all',
    selectedStatuses: ['Not Started', 'In Progress'],
    selectedClient: 'all',
    datePreset: 'all_time',
    fromDate: '',
    toDate: '',
  };

  const [commonFilters, setCommonFilters] = useState<ProjectCommonFiltersState>(initialFilters);

  const periodLabel = useMemo(
    () => formatPeriodLabel(commonFilters.datePreset, commonFilters.fromDate, commonFilters.toDate),
    [commonFilters.datePreset, commonFilters.fromDate, commonFilters.toDate]
  );

  const handleFilterChange = (updated: Partial<ProjectCommonFiltersState>) => {
    setCommonFilters((prev) => ({ ...prev, ...updated }));
  };

  const handleResetFilters = () => {
    setCommonFilters(initialFilters);
  };

  const handleTabChange = (tabId: string) => {
    setActiveTab(tabId);
    // Set appropriate default status selection per tab
    if (tabId === 'projects') {
      setCommonFilters((prev) => ({ ...prev, selectedStatuses: ['Not Started', 'In Progress'] }));
    } else {
      setCommonFilters((prev) => ({ ...prev, selectedStatuses: [] }));
    }
  };

  return (
    <AppShell>
      <div style={{ width: '100%' }}>
        <PageHeader 
          title={`Projects & Tasks${periodLabel ? ` — ${periodLabel}` : ''}`}
          subtitle="Manage projects, schedules, worklogs, and tasks"
        />
      </div>

      {/* Common Filter Header */}
      <ProjectCommonFilterHeader
        activeTab={activeTab}
        filters={commonFilters}
        onFilterChange={handleFilterChange}
        onResetFilters={handleResetFilters}
        projects={projectData?.projects || []}
        tasks={projectData?.tasks || []}
        clients={projectData?.clients || []}
      />

      <Tabs
        defaultTabId={activeTab}
        onChange={handleTabChange}
        items={[
          { 
            id: 'projects', 
            label: '🎴 Projects', 
            content: (
              <ProjectList
                projectData={projectData}
                selectedEmployeeId={commonFilters.selectedEmployeeId}
                commonFilters={commonFilters}
              />
            ) 
          },
          { 
            id: 'tasks', 
            label: '✅ Tasks', 
            content: (
              <TaskBoard
                projectData={projectData}
                selectedEmployeeId={commonFilters.selectedEmployeeId}
                commonFilters={commonFilters}
              />
            ) 
          },
          { 
            id: 'worklog', 
            label: '📋 Task Worklog', 
            content: (
              <TaskWorklogView
                projectData={projectData}
                selectedEmployeeId={commonFilters.selectedEmployeeId}
                commonFilters={commonFilters}
              />
            ) 
          },
        ]}
      />
    </AppShell>
  );
}

export default ProjectsAndTasks;
