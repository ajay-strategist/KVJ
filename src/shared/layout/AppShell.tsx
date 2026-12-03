/**
 * KVJ Analytics — Application Shell v2 (Phase 2 Enterprise Upgrade)
 * Improvements:
 *  - Notification panel with category tabs, per-category badges, grouped view
 *  - Chat icon in TopBar with unread badge
 *  - User dropdown (role pill, settings, logout)
 *  - Improved breadcrumbs (clickable links)
 *  - Refined sidebar (sub-group labels, smooth collapse, better active state)
 *  - Mobile overlay improved
 */

import { createContext, useContext, useState, useRef, useEffect, useMemo, type ReactNode } from 'react';
import { Link, NavLink as RRNavLink, useLocation, useNavigate } from 'react-router-dom';
import { visibleNav, useNavPrefs } from '../navigation/navigation';
import { usePermissions } from '../permissions/react';
import { useAuth } from '../../modules/auth/AuthProvider';
import { supabase } from '../integration/supabase';
import { useTheme, THEME_LABELS } from '../theme/ThemeProvider';
import { getCelebrationYear } from '../theme/seasonal-themes';
import { useNotifications } from '../notifications/NotificationProvider';
import { useCommandPalette } from '../search/CommandPaletteProvider';
import { useDevice } from '../hooks/responsive';
import { Avatar, Badge } from '../ui/components';
import { appConfig } from '../../config/app-config';
import { IdleEmployeeAlertPopup } from '../notifications/IdleEmployeeAlertPopup';
import { TutorialModal } from '../../modules/tutorial/TutorialModal';
import { TutorialWalkthroughOverlay } from '../../modules/tutorial/TutorialWalkthroughOverlay';
import { SafeDemoModeBanner } from '../../modules/tutorial/SafeDemoModeBanner';
import { useTutorial } from '../../modules/tutorial/TutorialContext';

// ── Inline icons (no icon library import in shell for bundle performance) ──
const ICON_PATHS: Record<string, string> = {
  Home: 'M3 11l9-8 9 8M5 10v10h14V10',
  LayoutDashboard: 'M3 3h8v8H3zM13 3h8v5h-8zM13 12h8v9h-8zM3 14h8v7H3z',
  Users: 'M16 21v-2a4 4 0 0 0-8 0v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8',
  Clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
  CalendarDays: 'M5 4h14a1 1 0 0 1 1 1v15a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM4 9h16M8 3v4M16 3v4',
  CheckSquare: 'M9 11l3 3 8-8M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11',
  GraduationCap: 'M22 10L12 5 2 10l10 5 10-5zM6 12v5c0 1 3 2 6 2s6-1 6-2v-5',
  FolderKanban: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  Receipt: 'M5 2v20l2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1zM8 7h8M8 11h8',
  MessageSquare: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
  BarChart3: 'M3 3v18h18M8 17v-5M13 17V9M18 17v-8',
  Settings: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M19.07 4.93a10 10 0 0 1 0 14.14M4.93 4.93a10 10 0 0 0 0 14.14',
  BookOpen: 'M12 7v14M3 5h6a3 3 0 0 1 3 3v13a2.5 2.5 0 0 0-2.5-2.5H3zM21 5h-6a3 3 0 0 0-3 3v13a2.5 2.5 0 0 1 2.5-2.5H21z',
  Layers: 'M12 2 2 7l10 5 10-5zM2 17l10 5 10-5M2 12l10 5 10-5',
  Award: 'M12 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12M8.2 13.9 7 22l5-3 5 3-1.2-8.1',
  Briefcase: 'M3 7h18v13H3zM8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2',
  Trello: 'M3 3h18v18H3zM7 7h4v10H7zM13 7h6v6h-6z',
  Megaphone: 'M3 11v2a1 1 0 0 0 1 1h3l7 4V6l-7 4H4a1 1 0 0 0-1 1zM18 9a3 3 0 0 1 0 6',
  Gauge: 'M12 21a9 9 0 1 0-9-9M3 12h2M12 21a9 9 0 0 0 9-9h-2M12 12l4.5-4.5',
  ChevronLeft: 'M15 18l-6-6 6-6',
  ChevronRight: 'M9 18l6-6-6-6',
  ChevronDown: 'M6 9l6 6 6-6',
  ChevronUp: 'M18 15l-6-6-6 6',
  Menu: 'M3 6h18M3 12h18M3 18h18',
  Search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3',
  Bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0',
  Sun: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10M12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4',
  Moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z',
  LogOut: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
  Circle: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18',
  X: 'M18 6 6 18M6 6l12 12',
  Check: 'M20 6 9 17l-5-5',
  CheckCircle: 'M22 11.08V12a10 10 0 1 1-5.93-9.14M22 4 12 14.01l-3-3',
  AlertCircle: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 8v4M12 16h.01',
  Info: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16v-4M12 8h.01',
  User: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8',
  UserCheck: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M16 11l2 2 4-4',
  Star: 'M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z',
  LifeBuoy: 'M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm0 15a5 5 0 1 1 5-5 5 5 0 0 1-5 5zm7.07-9.93l-3.54 3.54M8.47 15.53l-3.54 3.54M4.93 8.07l3.54 3.54M15.53 15.53l3.54 3.54',
  HelpCircle: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3M12 17h.01',
};

function Icon({ name, size = 18 }: { name: string; size?: number }) {
  const d = ICON_PATHS[name] ?? ICON_PATHS.Circle;
  return (
    <svg
      width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
    >
      <path d={d} />
    </svg>
  );
}

/** Prevents double shell when pages nest inside each other */
const InsideShellContext = createContext(false);

export function AppShell({ children }: { children: ReactNode }) {
  const alreadyInsideShell = useContext(InsideShellContext);
  if (alreadyInsideShell) return <>{children}</>;
  return <AppShellFrame>{children}</AppShellFrame>;
}

// ── NOTIFICATION CATEGORIES ──────────────────────────────────────────────────
const NOTIF_CATEGORIES = [
  { key: 'all', label: 'All' },
  { key: 'attendance', label: 'Attendance' },
  { key: 'tasks', label: 'Tasks' },
  { key: 'approvals', label: 'Approvals' },
  { key: 'training', label: 'Training' },
  { key: 'expenses', label: 'Expenses' },
  { key: 'leave', label: 'Leave' },
  { key: 'chats', label: 'Chats' },
];

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

const sidebarIconBtnStyle: React.CSSProperties = {
  flex: 1,
  height: 34,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  borderRadius: 'var(--radius-sm)',
  border: '1px solid var(--border)',
  background: 'var(--bg-sunken)',
  color: 'var(--text-secondary)',
  cursor: 'pointer',
  transition: 'all 160ms',
};

// ── FRAME ────────────────────────────────────────────────────────────────────
function AppShellFrame({ children }: { children: ReactNode }) {
  const device = useDevice();
  const [collapsed, setCollapsed] = useState(false);
  const [collapseHovered, setCollapseHovered] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [userOpen, setUserOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifCategory, setNotifCategory] = useState('all');
  const [pendingApprovalsCount, setPendingApprovalsCount] = useState(0);

  const userRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const { can } = usePermissions();
  const { pushRecent } = useNavPrefs();
  const { user, logout } = useAuth();
  const { theme, toggle } = useTheme();
  const { items: notifItems, unreadCount, markRead, markAllRead, clearAllNotifications, dismissNotification } = useNotifications();
  const { setOpen: setCmdOpen } = useCommandPalette();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const celebrationYear = useMemo(() => getCelebrationYear(), []);

  let openTutorial = (_tabKey?: string) => { };
  try {
    const tut = useTutorial();
    openTutorial = tut.openTutorial;
  } catch {
    // fallback if outside provider
  }

  const items = visibleNav(can, user?.role);
  const isMobile = device === 'mobile';
  const isTablet = device === 'tablet';
  const width = isMobile ? 'min(300px, 85vw)' : collapsed ? 68 : 256;

  const currentNavItem = items.find((i) => pathname === i.path || (i.path !== '/app' && pathname.startsWith(i.path)));
  const currentNavTitle = currentNavItem ? currentNavItem.label : '';

  // Keep Approvals Queue badge count live for Supervisors / Admin / CEO / Manager
  useEffect(() => {
    if (!user?.id) {
      setPendingApprovalsCount(0);
      return;
    }
    let active = true;
    const fetchApprovalCount = async () => {
      try {
        const [{ data: tasksData }, { data: projectsData }] = await Promise.all([
          supabase
            .from('flwdsk_tasks')
            .select('id, project_id, supervisor_id, assignee_id, status, approval_status, deleted_at')
            .is('deleted_at', null)
            .or('approval_status.eq.pending_assignment_approval,approval_status.eq.pending_task_approval,status.eq.review,status.eq.in_review'),
          supabase
            .from('flwdsk_projects')
            .select('id, supervisor_id')
            .is('deleted_at', null),
        ]);

        if (!active) return;

        const projSupMap = new Map<string, string>();
        (projectsData || []).forEach((p: any) => {
          if (p.id && p.supervisor_id) projSupMap.set(p.id, p.supervisor_id);
        });

        const roleUpper = (user.role || '').toUpperCase();
        const isExec = roleUpper === 'ADMIN' || roleUpper === 'CEO' || roleUpper === 'MANAGER';

        const count = (tasksData || []).filter((t: any) => {
          if (!t || t.deleted_at) return false;
          const isSelfSupervised = Boolean(t.assignee_id && t.supervisor_id && t.assignee_id === t.supervisor_id);
          const isPendingTask = t.approval_status === 'pending_task_approval' || t.status === 'review' || t.status === 'in_review';
          const isPendingAssign = t.approval_status === 'pending_assignment_approval' && !isSelfSupervised;
          if (!isPendingTask && !isPendingAssign) return false;

          if (isExec) return true;
          const projSup = t.project_id ? projSupMap.get(t.project_id) : undefined;
          return t.supervisor_id === user.id || projSup === user.id;
        }).length;

        setPendingApprovalsCount(count);
      } catch {
        // ignore network failures on badge poll
      }
    };

    fetchApprovalCount();
    const onUpdated = () => { fetchApprovalCount(); };
    window.addEventListener('kvj-approvals-updated', onUpdated);
    return () => {
      active = false;
      window.removeEventListener('kvj-approvals-updated', onUpdated);
    };
  }, [user?.id, user?.role, pathname]);

  // On tablet-width screens the full 256px sidebar crowds the content area, so
  // collapse it to the icon rail automatically (desktop keeps the user's choice).
  useEffect(() => {
    if (isTablet) setCollapsed(true);
  }, [isTablet]);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (userRef.current && !userRef.current.contains(e.target as Node)) {
        setUserOpen(false);
      }
      const clickedInsideNotif =
        (notifRef.current && notifRef.current.contains(e.target as Node)) ||
        (popoverRef.current && popoverRef.current.contains(e.target as Node));
      if (!clickedInsideNotif) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  // Escape closes any open menu/overlay (keyboard accessibility).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setUserOpen(false);
        setNotifOpen(false);
        setMobileOpen(false);
      }
      // Toggle sidebar collapse with [ when not typing inside an input
      const targetTag = (e.target as HTMLElement)?.tagName;
      const isInput = ['INPUT', 'TEXTAREA', 'SELECT'].includes(targetTag) || (e.target as HTMLElement)?.isContentEditable;
      if (!isInput && (e.key === '[' || ((e.metaKey || e.ctrlKey) && e.key === '['))) {
        e.preventDefault();
        setCollapsed((c) => !c);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const filteredNotifs = notifCategory === 'all'
    ? notifItems
    : notifItems.filter((n) => (n as any).category?.toLowerCase() === notifCategory);

  return (
    <InsideShellContext.Provider value={true}>
      <div style={{ display: 'flex', minHeight: '100vh', background: 'var(--app-canvas, var(--bg-app))', color: 'var(--text-primary)', fontFamily: 'var(--font-ui)', position: 'relative', overflowX: 'hidden' }}>

        {/* ── Christmas Theme Festive Overlays ── */}
        {theme === 'christmas' && (
          <>
            {/* Top Hanging Pine Garland with Glowing Lights & Baubles */}
            <div
              aria-hidden="true"
              style={{
                position: 'fixed',
                top: 0,
                left: 0,
                right: 0,
                height: 32,
                pointerEvents: 'none',
                zIndex: 1190,
                backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 240 32' preserveAspectRatio='none'%3E%3Cpath d='M0,0 L240,0 L240,8 Q210,22 180,8 Q150,22 120,8 Q90,22 60,8 Q30,22 0,8 Z' fill='%2314532D'/%3E%3Cpath d='M0,0 L240,0 L240,5 Q210,16 180,6 Q150,16 120,6 Q90,16 60,6 Q30,16 0,5 Z' fill='%23166534'/%3E%3Ccircle cx='30' cy='15' r='3.5' fill='%23DC2626'/%3E%3Ccircle cx='60' cy='9' r='3' fill='%23FBBF24'/%3E%3Ccircle cx='90' cy='15' r='3.5' fill='%23DC2626'/%3E%3Ccircle cx='120' cy='9' r='3' fill='%23FBBF24'/%3E%3Ccircle cx='150' cy='15' r='3.5' fill='%23DC2626'/%3E%3Ccircle cx='180' cy='9' r='3' fill='%23FBBF24'/%3E%3Ccircle cx='210' cy='15' r='3.5' fill='%23DC2626'/%3E%3C/svg%3E")`,
                backgroundRepeat: 'repeat-x',
                backgroundSize: '240px 32px',
                filter: 'drop-shadow(0 3px 6px rgba(0,0,0,0.18))',
              }}
            />

            {/* Winter Sky Flying Santa with Reindeer & Glowing Moon */}
            <div
              aria-hidden="true"
              style={{
                position: 'fixed',
                top: 10,
                left: isMobile ? '38%' : 'calc(48% - 50px)',
                pointerEvents: 'none',
                zIndex: 2,
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                opacity: 0.88,
                filter: 'drop-shadow(0 2px 8px rgba(254, 240, 138, 0.45))',
              }}
            >
              <span style={{ fontSize: 26, lineHeight: 1, filter: 'drop-shadow(0 0 14px rgba(254, 240, 138, 0.8))' }}>🌕</span>
              <span style={{ fontSize: 18, letterSpacing: '2px', whiteSpace: 'nowrap', lineHeight: 1, filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.22))' }}>🦌🦌🦌 🛷🎅</span>
            </div>

            {/* Bottom-Right Snowman & Gifts Landscape */}
            <div
              aria-hidden="true"
              style={{
                position: 'fixed',
                bottom: isMobile ? 62 : 12,
                right: isMobile ? 8 : 24,
                pointerEvents: 'none',
                zIndex: 25,
                display: 'flex',
                alignItems: 'flex-end',
                gap: 6,
                filter: 'drop-shadow(0 6px 16px rgba(15,23,42,0.18))',
                transform: isMobile ? 'scale(0.8)' : 'scale(1)',
                transformOrigin: 'bottom right',
              }}
            >
              <span style={{ fontSize: 26, transform: 'translateY(-2px)' }}>🌲</span>
              <span style={{ fontSize: 32, transform: 'rotate(-6deg)' }}>🎁</span>
              <span style={{ fontSize: 28, transform: 'translateY(-2px)' }}>🎁</span>
              <span style={{ fontSize: 48, lineHeight: 1 }}>⛄</span>
            </div>

            {/* Bottom-Left Pine Greenery & Berries */}
            <div
              aria-hidden="true"
              style={{
                position: 'fixed',
                bottom: isMobile ? 62 : 8,
                left: isMobile ? 6 : 14,
                pointerEvents: 'none',
                zIndex: 25,
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                filter: 'drop-shadow(0 4px 10px rgba(15,23,42,0.14))',
                transform: isMobile ? 'scale(0.8)' : 'scale(1)',
                transformOrigin: 'bottom left',
              }}
            >
              <span style={{ fontSize: 28 }}>🌲</span>
              <span style={{ fontSize: 22 }}>🍒</span>
            </div>
          </>
        )}

        {/* ── Christmas Dark Theme Festive Overlays ── */}
        {theme === 'christmas-dark' && (
          <>
            {/* Top Hanging Pine Garland with Glowing Lights & Red Baubles */}
            <div
              aria-hidden="true"
              style={{
                position: 'fixed',
                top: 0,
                left: 0,
                right: 0,
                height: 32,
                pointerEvents: 'none',
                zIndex: 1190,
                backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 240 32' preserveAspectRatio='none'%3E%3Cpath d='M0,0 L240,0 L240,8 Q210,22 180,8 Q150,22 120,8 Q90,22 60,8 Q30,22 0,8 Z' fill='%2314532D'/%3E%3Cpath d='M0,0 L240,0 L240,5 Q210,16 180,6 Q150,16 120,6 Q90,16 60,6 Q30,16 0,5 Z' fill='%23166534'/%3E%3Ccircle cx='30' cy='15' r='3.5' fill='%23DC2626'/%3E%3Ccircle cx='60' cy='9' r='3' fill='%23FBBF24'/%3E%3Ccircle cx='90' cy='15' r='3.5' fill='%23DC2626'/%3E%3Ccircle cx='120' cy='9' r='3' fill='%23FBBF24'/%3E%3Ccircle cx='150' cy='15' r='3.5' fill='%23DC2626'/%3E%3Ccircle cx='180' cy='9' r='3' fill='%23FBBF24'/%3E%3Ccircle cx='210' cy='15' r='3.5' fill='%23DC2626'/%3E%3C/svg%3E")`,
                backgroundRepeat: 'repeat-x',
                backgroundSize: '240px 32px',
                filter: 'drop-shadow(0 3px 8px rgba(0,0,0,0.45))',
              }}
            />

            {/* Header Winter Sky Script Calligraphy "Merry Christmas" + Santa Hat on C + Cozy Glowing Cabin in Snowy Pines */}
            <div
              aria-hidden="true"
              style={{
                position: 'fixed',
                top: 8,
                left: isMobile ? '24%' : 'calc(45% - 90px)',
                right: 0,
                height: 48,
                pointerEvents: 'none',
                zIndex: 2,
                display: 'flex',
                alignItems: 'center',
                gap: 16,
                opacity: 0.95,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                {/* Script Calligraphy with Santa hat */}
                <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
                  <span
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      top: -11,
                      left: 62,
                      fontSize: 18,
                      transform: 'rotate(12deg)',
                      filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.4))',
                    }}
                  >
                    🎅
                  </span>
                  <span
                    style={{
                      fontFamily: '"Brush Script MT", "Caveat", "Dancing Script", cursive, serif',
                      fontStyle: 'italic',
                      fontSize: 26,
                      fontWeight: 800,
                      letterSpacing: '0.04em',
                      background: 'linear-gradient(135deg, #FFFBEB 0%, #FEE2E2 40%, #EF4444 80%, #B91C1C 100%)',
                      WebkitBackgroundClip: 'text',
                      WebkitTextFillColor: 'transparent',
                      filter: 'drop-shadow(0 2px 10px rgba(220,38,38,0.7)) drop-shadow(0 0 16px rgba(254,226,226,0.35))',
                      whiteSpace: 'nowrap',
                      lineHeight: 1.1,
                    }}
                  >
                    Merry Christmas
                  </span>
                </div>

                {/* Cozy Snow-Covered Cabin with warm glowing windows */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 4, filter: 'drop-shadow(0 2px 8px rgba(245, 158, 11, 0.45))' }}>
                  <span style={{ fontSize: 16 }}>🌲</span>
                  <span style={{ fontSize: 24, filter: 'drop-shadow(0 0 8px rgba(251, 191, 36, 0.8))' }}>🏡</span>
                  <span style={{ fontSize: 16 }}>🌲</span>
                </div>
              </div>
            </div>

            {/* Bottom Winter Snowbank Contour */}
            <div
              aria-hidden="true"
              style={{
                position: 'fixed',
                bottom: 0,
                left: 0,
                right: 0,
                height: 24,
                pointerEvents: 'none',
                zIndex: 20,
                backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 300 24' preserveAspectRatio='none'%3E%3Cpath d='M0,14 Q75,6 150,13 T300,10 L300,24 L0,24 Z' fill='%230F172A' opacity='0.8'/%3E%3Cpath d='M0,18 Q90,10 180,16 T300,14 L300,24 L0,24 Z' fill='%231E293B' opacity='0.5'/%3E%3C/svg%3E")`,
                backgroundRepeat: 'repeat-x',
                backgroundSize: '300px 24px',
              }}
            />

            {/* Bottom-Right Lit Christmas Tree, Vintage Lantern & Gifts */}
            <div
              aria-hidden="true"
              style={{
                position: 'fixed',
                bottom: isMobile ? 62 : 10,
                right: isMobile ? 8 : 26,
                pointerEvents: 'none',
                zIndex: 25,
                display: 'flex',
                alignItems: 'flex-end',
                gap: 8,
                filter: 'drop-shadow(0 6px 18px rgba(0,0,0,0.6))',
                transform: isMobile ? 'scale(0.8)' : 'scale(1)',
                transformOrigin: 'bottom right',
              }}
            >
              {/* Glowing Vintage Lantern */}
              <div style={{ display: 'flex', alignItems: 'center', filter: 'drop-shadow(0 0 16px rgba(245, 158, 11, 0.8))' }}>
                <span style={{ fontSize: 26 }}>🏮</span>
              </div>

              {/* Wrapped Red Ribbon Gift Box */}
              <span style={{ fontSize: 32, transform: 'rotate(-4deg)', filter: 'drop-shadow(0 4px 10px rgba(0,0,0,0.4))' }}>🎁</span>

              {/* Decorated Christmas Tree with Fairy Lights */}
              <span style={{ fontSize: 44, lineHeight: 1, filter: 'drop-shadow(0 0 14px rgba(34, 197, 94, 0.6)) drop-shadow(0 0 10px rgba(234, 179, 8, 0.7))' }}>🎄</span>
            </div>

            {/* Bottom-Left Pine Greenery & Berries */}
            <div
              aria-hidden="true"
              style={{
                position: 'fixed',
                bottom: isMobile ? 62 : 8,
                left: isMobile ? 6 : 14,
                pointerEvents: 'none',
                zIndex: 25,
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                filter: 'drop-shadow(0 4px 10px rgba(0,0,0,0.4))',
                transform: isMobile ? 'scale(0.8)' : 'scale(1)',
                transformOrigin: 'bottom left',
              }}
            >
              <span style={{ fontSize: 28 }}>🌲</span>
              <span style={{ fontSize: 22 }}>🍒</span>
            </div>
          </>
        )}

        {/* ── New Year Theme Festive Overlays ── */}
        {(theme === 'new-year' || theme === 'newyear') && (
          <>
            {/* Top Skyline Silhouette with Bursting Golden Fireworks */}
            <div
              aria-hidden="true"
              style={{
                position: 'fixed',
                top: 0,
                left: isMobile ? '20%' : 'calc(45% - 80px)',
                right: 0,
                height: 52,
                pointerEvents: 'none',
                zIndex: 2,
                display: 'flex',
                alignItems: 'center',
                gap: 14,
                opacity: 0.95,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 22, filter: 'drop-shadow(0 0 12px rgba(234, 179, 8, 0.7))' }}>🎆</span>
                <span style={{ fontSize: 18, filter: 'drop-shadow(0 0 8px rgba(245, 231, 200, 0.6))' }}>✨</span>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  <span style={{
                    fontFamily: 'serif',
                    fontStyle: 'italic',
                    fontSize: 20,
                    fontWeight: 800,
                    letterSpacing: '0.04em',
                    background: 'linear-gradient(135deg, #FDE68A 0%, #D6B56D 60%, #B8860B 100%)',
                    WebkitBackgroundClip: 'text',
                    WebkitTextFillColor: 'transparent',
                    filter: 'drop-shadow(0 2px 8px rgba(214, 181, 109, 0.45))',
                    whiteSpace: 'nowrap',
                    lineHeight: 1.1,
                  }}>
                    Happy New Year {celebrationYear}
                  </span>
                </div>
                <span style={{ fontSize: 18, filter: 'drop-shadow(0 0 8px rgba(245, 231, 200, 0.6))' }}>✨</span>
                <span style={{ fontSize: 22, filter: 'drop-shadow(0 0 12px rgba(234, 179, 8, 0.7))' }}>🎆</span>
              </div>
            </div>

            {/* Bottom Flowing Golden Ribbon Overlay */}
            <div
              aria-hidden="true"
              style={{
                position: 'fixed',
                bottom: 0,
                left: 0,
                right: 0,
                height: 28,
                pointerEvents: 'none',
                zIndex: 20,
                backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 400 28' preserveAspectRatio='none'%3E%3Cpath d='M0,18 Q100,2 200,16 T400,10 L400,28 L0,28 Z' fill='%23B88E3E' opacity='0.55'/%3E%3Cpath d='M0,22 Q120,6 240,20 T400,14 L400,28 L0,28 Z' fill='%23E5C378' opacity='0.75'/%3E%3Ccircle cx='80' cy='12' r='2' fill='%23FFFFFF' opacity='0.8'/%3E%3Ccircle cx='220' cy='8' r='2' fill='%23FFFFFF' opacity='0.8'/%3E%3Ccircle cx='340' cy='14' r='1.5' fill='%23FFFFFF' opacity='0.8'/%3E%3C/svg%3E")`,
                backgroundRepeat: 'repeat-x',
                backgroundSize: '400px 28px',
                filter: 'drop-shadow(0 -3px 8px rgba(214, 181, 109, 0.25))',
              }}
            />

            {/* Bottom-Right Golden Year & Luxury Gift Box Scene */}
            <div
              aria-hidden="true"
              style={{
                position: 'fixed',
                bottom: isMobile ? 62 : 12,
                right: isMobile ? 8 : 28,
                pointerEvents: 'none',
                zIndex: 25,
                display: 'flex',
                alignItems: 'flex-end',
                gap: 12,
                filter: 'drop-shadow(0 6px 18px rgba(0,0,0,0.5))',
                transform: isMobile ? 'scale(0.8)' : 'scale(1)',
                transformOrigin: 'bottom right',
              }}
            >
              {/* Dynamic 3D Metallic Gold Year Number */}
              <div style={{
                fontFamily: 'Georgia, serif',
                fontSize: 48,
                fontWeight: 900,
                letterSpacing: '-0.02em',
                lineHeight: 0.9,
                background: 'linear-gradient(135deg, #FFFBEB 0%, #FDE047 30%, #D4AF37 70%, #996515 100%)',
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
                filter: 'drop-shadow(0 4px 12px rgba(214, 181, 109, 0.55)) drop-shadow(0 2px 3px rgba(0,0,0,0.85))',
              }}>
                {celebrationYear}
              </div>

              {/* Luxury Black & Gold Gift Box and Champagne Ornaments */}
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6 }}>
                <span style={{ fontSize: 26, filter: 'drop-shadow(0 2px 6px rgba(214, 181, 109, 0.4))' }}>🟡</span>
                <span style={{ fontSize: 40, transform: 'rotate(-4deg)', filter: 'drop-shadow(0 4px 10px rgba(0,0,0,0.5))' }}>🎁</span>
              </div>
            </div>
          </>
        )}

        {/* ── Easter Theme Festive Overlays ── */}
        {theme === 'easter' && (
          <>
            {/* Top Cherry Blossom & Spring Flower Garland */}
            <div
              aria-hidden="true"
              style={{
                position: 'fixed',
                top: 0,
                left: 0,
                right: 0,
                height: 32,
                pointerEvents: 'none',
                zIndex: 1190,
                backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 240 32' preserveAspectRatio='none'%3E%3Cpath d='M0,0 L240,0 L240,6 Q210,18 180,6 Q150,18 120,6 Q90,18 60,6 Q30,18 0,6 Z' fill='%2386EFAC' opacity='0.7'/%3E%3Cpath d='M0,0 L240,0 L240,4 Q210,12 180,4 Q150,12 120,4 Q90,12 60,4 Q30,12 0,4 Z' fill='%2310B981' opacity='0.6'/%3E%3Ccircle cx='30' cy='12' r='4' fill='%23F472B6'/%3E%3Ccircle cx='30' cy='12' r='2' fill='%23FEF08A'/%3E%3Ccircle cx='90' cy='12' r='4' fill='%23C084FC'/%3E%3Ccircle cx='90' cy='12' r='2' fill='%23FEF08A'/%3E%3Ccircle cx='150' cy='12' r='4' fill='%23F472B6'/%3E%3Ccircle cx='150' cy='12' r='2' fill='%23FEF08A'/%3E%3Ccircle cx='210' cy='12' r='4' fill='%23C084FC'/%3E%3Ccircle cx='210' cy='12' r='2' fill='%23FEF08A'/%3E%3C/svg%3E")`,
                backgroundRepeat: 'repeat-x',
                backgroundSize: '240px 32px',
                filter: 'drop-shadow(0 2px 4px rgba(124, 58, 237, 0.12))',
              }}
            />

            {/* Header Sky Spring Lilies & Calligraphy "Happy Easter" */}
            <div
              aria-hidden="true"
              style={{
                position: 'fixed',
                top: 6,
                left: isMobile ? '25%' : 'calc(45% - 70px)',
                right: 0,
                height: 48,
                pointerEvents: 'none',
                zIndex: 2,
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                opacity: 0.95,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ fontSize: 22, filter: 'drop-shadow(0 2px 4px rgba(124, 58, 237, 0.2))' }}>🌸</span>
                <span style={{
                  fontFamily: 'serif',
                  fontStyle: 'italic',
                  fontSize: 23,
                  fontWeight: 800,
                  letterSpacing: '0.03em',
                  background: 'linear-gradient(135deg, #7C3AED 0%, #A855F7 60%, #C084FC 100%)',
                  WebkitBackgroundClip: 'text',
                  WebkitTextFillColor: 'transparent',
                  filter: 'drop-shadow(0 2px 6px rgba(124, 58, 237, 0.25))',
                  whiteSpace: 'nowrap',
                  lineHeight: 1.1,
                }}>
                  Happy Easter
                </span>
                <span style={{ fontSize: 20, filter: 'drop-shadow(0 2px 4px rgba(124, 58, 237, 0.2))' }}>🪻</span>
                <span style={{ fontSize: 16, transform: 'translateY(-6px)' }}>🦋</span>
              </div>
            </div>

            {/* Bottom Spring Meadow Rolling Hill with Wildflowers */}
            <div
              aria-hidden="true"
              style={{
                position: 'fixed',
                bottom: 0,
                left: 0,
                right: 0,
                height: 24,
                pointerEvents: 'none',
                zIndex: 20,
                backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 300 24' preserveAspectRatio='none'%3E%3Cpath d='M0,14 Q75,4 150,12 T300,8 L300,24 L0,24 Z' fill='%2386EFAC' opacity='0.7'/%3E%3Cpath d='M0,18 Q90,8 180,16 T300,12 L300,24 L0,24 Z' fill='%234ADE80' opacity='0.8'/%3E%3Ccircle cx='40' cy='14' r='2' fill='%23FFFFFF'/%3E%3Ccircle cx='110' cy='12' r='2' fill='%23FEF08A'/%3E%3Ccircle cx='190' cy='15' r='2' fill='%23FFFFFF'/%3E%3Ccircle cx='260' cy='13' r='2' fill='%23FEF08A'/%3E%3C/svg%3E")`,
                backgroundRepeat: 'repeat-x',
                backgroundSize: '300px 24px',
                filter: 'drop-shadow(0 -2px 6px rgba(34, 197, 94, 0.15))',
              }}
            />

            {/* Bottom-Right Cute Easter Bunny & Pastel Decorated Eggs Scene */}
            <div
              aria-hidden="true"
              style={{
                position: 'fixed',
                bottom: isMobile ? 60 : 8,
                right: isMobile ? 8 : 28,
                pointerEvents: 'none',
                zIndex: 25,
                display: 'flex',
                alignItems: 'flex-end',
                gap: 8,
                filter: 'drop-shadow(0 6px 14px rgba(124, 58, 237, 0.2))',
                transform: isMobile ? 'scale(0.85)' : 'scale(1)',
                transformOrigin: 'bottom right',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: 4, transform: 'translateY(-2px)' }}>
                <span style={{ fontSize: 30, transform: 'rotate(-8deg)' }}>🥚</span>
                <span style={{ fontSize: 26, transform: 'translateY(-2px)' }}>🪺</span>
              </div>
              <span style={{ fontSize: 50, lineHeight: 1 }}>🐰</span>
            </div>

            {/* Bottom-Left Spring Daisies */}
            <div
              aria-hidden="true"
              style={{
                position: 'fixed',
                bottom: isMobile ? 60 : 8,
                left: isMobile ? 6 : 14,
                pointerEvents: 'none',
                zIndex: 25,
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                filter: 'drop-shadow(0 2px 6px rgba(34, 197, 94, 0.2))',
                transform: isMobile ? 'scale(0.85)' : 'scale(1)',
                transformOrigin: 'bottom left',
              }}
            >
              <span style={{ fontSize: 24 }}>🌼</span>
              <span style={{ fontSize: 22 }}>🌸</span>
            </div>
          </>
        )}

        {/* ── Onam & Onam Dark Theme Festive Overlays ── */}
        {(theme === 'onam' || theme === 'onam-dark') && (
          <>
            {/* Top Palm & Banana Leaves Tropical Border */}
            <div
              aria-hidden="true"
              style={{
                position: 'fixed',
                top: 0,
                left: 0,
                right: 0,
                height: 32,
                pointerEvents: 'none',
                zIndex: 1190,
                backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 240 32' preserveAspectRatio='none'%3E%3Cpath d='M0,0 L240,0 L240,6 Q210,18 180,6 Q150,18 120,6 Q90,18 60,6 Q30,18 0,6 Z' fill='%2315803D' opacity='0.7'/%3E%3Cpath d='M0,0 L240,0 L240,4 Q210,12 180,4 Q150,12 120,4 Q90,12 60,4 Q30,12 0,4 Z' fill='%23166534' opacity='0.85'/%3E%3Ccircle cx='30' cy='12' r='4' fill='%23F59E0B'/%3E%3Ccircle cx='30' cy='12' r='2' fill='%23EF4444'/%3E%3Ccircle cx='90' cy='12' r='4' fill='%23F59E0B'/%3E%3Ccircle cx='90' cy='12' r='2' fill='%23EF4444'/%3E%3Ccircle cx='150' cy='12' r='4' fill='%23F59E0B'/%3E%3Ccircle cx='150' cy='12' r='2' fill='%23EF4444'/%3E%3Ccircle cx='210' cy='12' r='4' fill='%23F59E0B'/%3E%3Ccircle cx='210' cy='12' r='2' fill='%23EF4444'/%3E%3C/svg%3E")`,
                backgroundRepeat: 'repeat-x',
                backgroundSize: '240px 32px',
                filter: 'drop-shadow(0 2px 4px rgba(22, 101, 52, 0.2))',
              }}
            />

            {/* Header Sky: Vallamkali Snake Boat, Calligraphy "Happy Onam" & Royal Kasavu Muthukuda */}
            <div
              aria-hidden="true"
              style={{
                position: 'fixed',
                top: 6,
                left: isMobile ? '22%' : 'calc(45% - 100px)',
                right: 0,
                height: 48,
                pointerEvents: 'none',
                zIndex: 2,
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                opacity: 0.95,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                {/* Vallamkali Snake Boat */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 2, filter: 'drop-shadow(0 2px 6px rgba(0,0,0,0.3))' }}>
                  <span style={{ fontSize: 24, transform: 'scaleX(-1)' }}>🛶</span>
                  <span style={{ fontSize: 16 }}>🌴</span>
                </div>

                {/* Script Calligraphy "Happy Onam" */}
                <span
                  style={{
                    fontFamily: '"Brush Script MT", "Caveat", "Dancing Script", cursive, serif',
                    fontStyle: 'italic',
                    fontSize: 27,
                    fontWeight: 800,
                    letterSpacing: '0.03em',
                    background: theme === 'onam-dark'
                      ? 'linear-gradient(135deg, #FFFBEB 0%, #FDE047 30%, #D48806 70%, #B87333 100%)'
                      : 'linear-gradient(135deg, #14532D 0%, #166534 40%, #B8860B 80%, #926B08 100%)',
                    WebkitBackgroundClip: 'text',
                    WebkitTextFillColor: 'transparent',
                    filter: theme === 'onam-dark'
                      ? 'drop-shadow(0 2px 10px rgba(212, 136, 6, 0.7)) drop-shadow(0 0 16px rgba(254, 240, 138, 0.35))'
                      : 'drop-shadow(0 2px 6px rgba(184, 134, 11, 0.4))',
                    whiteSpace: 'nowrap',
                    lineHeight: 1.1,
                  }}
                >
                  Happy Onam
                </span>

                {/* Royal Kasavu Muthukuda & Marigold */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 2, filter: 'drop-shadow(0 2px 6px rgba(217, 119, 6, 0.4))' }}>
                  <span style={{ fontSize: 24 }}>⛱️</span>
                  <span style={{ fontSize: 18 }}>🌼</span>
                </div>
              </div>
            </div>

            {/* Bottom-Right Athapookalam & Glowing Nilavilakku (Traditional Brass Lamp) */}
            <div
              aria-hidden="true"
              style={{
                position: 'fixed',
                bottom: isMobile ? 60 : 4,
                right: isMobile ? 8 : 20,
                pointerEvents: 'none',
                zIndex: 25,
                display: 'flex',
                alignItems: 'flex-end',
                gap: 8,
                filter: 'drop-shadow(0 6px 18px rgba(0,0,0,0.35))',
                transform: isMobile ? 'scale(0.8)' : 'scale(1)',
                transformOrigin: 'bottom right',
              }}
            >
              {/* Concentric Floral Pookalam */}
              <div
                style={{
                  width: 90,
                  height: 48,
                  borderRadius: '50%',
                  background: 'radial-gradient(circle, #EF4444 0% 18%, #F59E0B 19% 36%, #FEF08A 37% 55%, #15803D 56% 75%, #D97706 76% 100%)',
                  boxShadow: '0 4px 12px rgba(217, 119, 6, 0.45)',
                  transform: 'rotateX(55deg)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  border: '2px solid rgba(255,255,255,0.7)',
                }}
              />

              {/* Glowing Nilavilakku (Brass Oil Lamp) */}
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', filter: 'drop-shadow(0 0 12px rgba(245, 158, 11, 0.75))' }}>
                <span style={{ fontSize: 40, lineHeight: 1 }}>🪔</span>
              </div>
            </div>

            {/* Bottom-Left Fresh Marigold Garlands */}
            <div
              aria-hidden="true"
              style={{
                position: 'fixed',
                bottom: isMobile ? 60 : 6,
                left: isMobile ? 6 : 14,
                pointerEvents: 'none',
                zIndex: 25,
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                filter: 'drop-shadow(0 2px 8px rgba(184, 134, 11, 0.3))',
                transform: isMobile ? 'scale(0.85)' : 'scale(1)',
                transformOrigin: 'bottom left',
              }}
            >
              <span style={{ fontSize: 24 }}>🌼</span>
              <span style={{ fontSize: 20 }}>🌺</span>
              <span style={{ fontSize: 24 }}>🌼</span>
              <span style={{ fontSize: 18 }}>🍃</span>
            </div>
          </>
        )}

        {/* ── Sidebar ── */}
        {(!isMobile || mobileOpen) && (
          <aside style={{
            width,
            flexShrink: 0,
            background: 'var(--bg-surface)',
            border: 'var(--glass-border, 1px solid var(--border))',
            borderRadius: isMobile ? 0 : 'var(--radius-xl)',
            backdropFilter: 'blur(var(--glass-blur, 24px))',
            WebkitBackdropFilter: 'blur(var(--glass-blur, 24px))',
            boxShadow: isMobile ? '0 0 24px rgba(0,0,0,0.3)' : 'var(--e2)',
            display: 'flex',
            flexDirection: 'column',
            position: isMobile ? 'fixed' : 'sticky',
            top: isMobile ? 0 : 16,
            left: 0,
            height: isMobile ? '100dvh' : 'calc(100vh - 32px)',
            margin: isMobile ? 0 : '16px 0 16px 16px',
            zIndex: 1200,
            transition: 'width 280ms cubic-bezier(0.16, 1, 0.3, 1), transform 280ms cubic-bezier(0.16, 1, 0.3, 1)',
            overflow: 'hidden',
          }}>

            {/* Logo & Product Branding */}
            <div style={{
              display: 'flex', alignItems: 'center', justifyContent: collapsed && !isMobile ? 'center' : 'flex-start',
              padding: collapsed && !isMobile ? '14px 8px' : '14px 16px',
              borderBottom: '1px solid var(--border)', flexShrink: 0, gap: 10, overflow: 'hidden'
            }}>
              {collapsed && !isMobile ? (
                <span style={{
                  display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                  background: '#FFFFFF', borderRadius: 10,
                  padding: '4px 6px',
                  boxShadow: '0 1px 3px rgba(0,0,0,0.12)', flexShrink: 0,
                  position: 'relative',
                }}>
                  {(theme === 'christmas' || theme === 'christmas-dark') && (
                    <span
                      aria-hidden="true"
                      style={{
                        position: 'absolute',
                        top: -10,
                        left: -8,
                        fontSize: 18,
                        transform: 'rotate(-20deg)',
                        pointerEvents: 'none',
                        filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.25))',
                        zIndex: 2,
                      }}
                    >
                      🎅
                    </span>
                  )}
                  <img
                    src="/teamz-icon.png"
                    alt={`${appConfig.app.productTitle} Icon`}
                    style={{
                      height: 26,
                      width: 26,
                      objectFit: 'contain',
                      display: 'block',
                    }}
                  />
                </span>
              ) : (
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
                  <span style={{
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                    background: '#FFFFFF', borderRadius: 10,
                    padding: '4px 8px',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.12)', flexShrink: 0,
                    position: 'relative',
                  }}>
                    {(theme === 'christmas' || theme === 'christmas-dark') && (
                      <span
                        aria-hidden="true"
                        style={{
                          position: 'absolute',
                          top: -11,
                          left: -8,
                          fontSize: 20,
                          transform: 'rotate(-20deg)',
                          pointerEvents: 'none',
                          filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.25))',
                          zIndex: 2,
                        }}
                      >
                        🎅
                      </span>
                    )}
                    <img
                      src="/teamz-icon.png"
                      alt={`${appConfig.app.productTitle} Icon`}
                      style={{
                        height: 26,
                        width: 26,
                        objectFit: 'contain',
                        display: 'block',
                      }}
                    />
                  </span>
                  <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
                      <span style={{ fontSize: 18, fontWeight: 900, letterSpacing: '-0.02em', color: 'var(--text-primary)', lineHeight: 1.1 }}>
                        {appConfig.app.productTitle}
                      </span>
                      <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)' }}>
                        {appConfig.app.byCompany}
                      </span>
                    </div>
                    <span style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--brand)', letterSpacing: '0.04em', marginTop: 2 }}>
                      {appConfig.app.tagline}
                    </span>
                  </div>
                </div>
              )}

              {/* Explicit Mobile Close Button */}
              {isMobile && (
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  aria-label="Close sidebar"
                  style={{
                    marginLeft: 'auto',
                    width: 32,
                    height: 32,
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border)',
                    background: 'var(--bg-sunken)',
                    color: 'var(--text-primary)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    fontSize: 14,
                    padding: 0,
                  }}
                >
                  ✕
                </button>
              )}
            </div>

            {/* Nav */}
            <nav style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', padding: '12px 8px' }}>
              {items.map((item) => (
                <SideNavLink
                  key={item.id}
                  to={item.path}
                  icon={item.icon}
                  label={
                    item.id === 'approvals' && pendingApprovalsCount > 0
                      ? `${item.label} (${pendingApprovalsCount})`
                      : item.label
                  }
                  badgeCount={item.id === 'approvals' ? pendingApprovalsCount : undefined}
                  collapsed={collapsed && !isMobile}
                  onNavigate={() => { pushRecent(item.id); setMobileOpen(false); }}
                />
              ))}
            </nav>

            {/* ── Left Sidebar Bottom Toolbar & User Profile ── */}
            <div style={{ padding: '8px 10px', borderTop: '1px solid var(--border)', flexShrink: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>

              {/* Toolbar Actions Row */}
              <div style={{
                display: 'grid',
                gridTemplateColumns: collapsed && !isMobile ? '1fr' : 'repeat(4, 1fr)',
                gap: 6,
                alignItems: 'center'
              }}>
                {/* Theme Toggle */}
                <button
                  type="button"
                  onClick={toggle}
                  aria-label={`Theme: ${THEME_LABELS[theme] || theme}`}
                  title={`Theme: ${THEME_LABELS[theme] || theme}`}
                  style={sidebarIconBtnStyle}
                >
                  {(theme === 'christmas' || theme === 'christmas-dark') ? <span style={{ fontSize: 14 }}>🎄</span>
                    : (theme === 'newyear' || theme === 'new-year') ? <span style={{ fontSize: 14 }}>🎆</span>
                      : theme === 'easter' ? <span style={{ fontSize: 14 }}>🐣</span>
                        : theme === 'onam' ? <span style={{ fontSize: 14 }}>🌼</span>
                          : <Icon name={theme === 'dark' ? 'Moon' : 'Sun'} size={15} />}
                </button>

                {/* Notifications Bell */}
                <div ref={notifRef} style={{ flex: 1, position: 'relative' }}>
                  <button
                    type="button"
                    onClick={() => setNotifOpen((o) => !o)}
                    aria-label={`Notifications (${unreadCount} unread)`}
                    title={`Notifications (${unreadCount} unread)`}
                    style={{ ...sidebarIconBtnStyle, width: '100%', position: 'relative' }}
                  >
                    <Icon name="Bell" size={15} />
                    {unreadCount > 0 && (
                      <span style={{
                        position: 'absolute', top: 2, right: 2,
                        minWidth: 14, height: 14, padding: '0 3px',
                        borderRadius: 999, background: 'var(--status-danger)',
                        color: '#fff', fontSize: 12, fontWeight: 800,
                        display: 'grid', placeItems: 'center', lineHeight: 1,
                      }}>
                        {unreadCount > 99 ? '99+' : unreadCount}
                      </span>
                    )}
                  </button>


                </div>

                {/* Chat Button */}
                <button
                  type="button"
                  onClick={() => navigate('/app/communication/chat')}
                  aria-label="Chat"
                  title="Chat"
                  style={sidebarIconBtnStyle}
                >
                  <Icon name="MessageSquare" size={15} />
                </button>

                {/* Search Button */}
                <button
                  type="button"
                  onClick={() => setCmdOpen(true)}
                  aria-label="Search (⌘K)"
                  title="Search (⌘K)"
                  style={sidebarIconBtnStyle}
                >
                  <Icon name="Search" size={15} />
                </button>

                {/* Tutorial / Help Center Button */}
                <button
                  type="button"
                  onClick={() => openTutorial()}
                  aria-label="Help Center & User Guide (?)"
                  title="Help Center & User Guide (Press ?)"
                  style={{
                    ...sidebarIconBtnStyle,
                    color: 'var(--brand, #4f46e5)',
                    background: 'rgba(79, 70, 229, 0.08)',
                    borderColor: 'rgba(79, 70, 229, 0.25)',
                    fontWeight: 700,
                  }}
                >
                  <Icon name="HelpCircle" size={15} />
                </button>
              </div>

              {/* User Profile Pill Button */}
              <div ref={userRef} style={{ position: 'relative' }}>
                <button
                  type="button"
                  onClick={() => setUserOpen((o) => !o)}
                  style={{
                    width: '100%',
                    display: 'flex', alignItems: 'center', gap: 10,
                    padding: '7px 9px',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border)',
                    background: 'var(--bg-sunken)',
                    cursor: 'pointer',
                    textAlign: 'left',
                    transition: 'background 160ms, border-color 160ms',
                  }}
                >
                  {user && <Avatar name={user.fullName} src={user.avatarUrl} size={30} />}
                  {(!collapsed || isMobile) && user && (
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1.2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {user.fullName}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>{user.role}</div>
                    </div>
                  )}
                  {(!collapsed || isMobile) && <Icon name="ChevronUp" size={13} />}
                </button>

                {/* Profile Dropdown Menu */}
                {userOpen && (
                  <div style={{
                    position: 'absolute', bottom: 'calc(100% + 8px)', left: 0,
                    width: 220,
                    background: 'var(--bg-panel)',
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius-lg)',
                    boxShadow: 'var(--e3)',
                    zIndex: 1250, overflow: 'hidden',
                    animation: 'kvjSlideInUp 180ms cubic-bezier(0.16,1,0.3,1)',
                  }}>
                    <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--border)', background: 'var(--bg-sunken)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        {user && <Avatar name={user.fullName} src={user.avatarUrl} size={34} />}
                        <div>
                          <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)' }}>{user?.fullName}</div>
                          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                            <span style={{ background: 'var(--brand-muted)', color: 'var(--brand)', padding: '1px 7px', borderRadius: 999, fontSize: 12, fontWeight: 700 }}>
                              {user?.role}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                    <div style={{ padding: 6 }}>
                      {[
                        { icon: 'User', label: 'My Profile', action: () => { navigate('/app/employees'); setUserOpen(false); } },
                        { icon: 'HelpCircle', label: 'Help & User Guide (?)', action: () => { openTutorial(); setUserOpen(false); } },
                        { icon: 'Settings', label: 'Settings', action: () => { navigate('/app/settings'); setUserOpen(false); } },
                      ].map((item) => (
                        <button
                          key={item.label}
                          type="button"
                          onClick={item.action}
                          style={{
                            width: '100%', display: 'flex', alignItems: 'center', gap: 10,
                            padding: '8px 10px', border: 'none', background: 'transparent',
                            borderRadius: 'var(--radius-sm)', color: 'var(--text-secondary)',
                            cursor: 'pointer', fontSize: 12.5, fontFamily: 'var(--font-ui)',
                          }}
                        >
                          <Icon name={item.icon} size={14} />
                          {item.label}
                        </button>
                      ))}
                      <div style={{ height: 1, background: 'var(--border)', margin: '4px 0' }} />
                      <button
                        type="button"
                        onClick={() => { logout(); setUserOpen(false); }}
                        style={{
                          width: '100%', display: 'flex', alignItems: 'center', gap: 10,
                          padding: '8px 10px', border: 'none', background: 'transparent',
                          borderRadius: 'var(--radius-sm)', color: 'var(--status-danger)',
                          cursor: 'pointer', fontSize: 12.5, fontFamily: 'var(--font-ui)',
                        }}
                      >
                        <Icon name="LogOut" size={14} />
                        Sign Out
                      </button>
                    </div>
                  </div>
                )}
              </div>

            </div>

            {/* Collapse toggle (desktop only) — Redesigned for high noticeability and clarity */}
            {!isMobile && (
              <button
                type="button"
                onClick={() => setCollapsed((c) => !c)}
                onMouseEnter={() => setCollapseHovered(true)}
                onMouseLeave={() => setCollapseHovered(false)}
                aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                aria-expanded={!collapsed}
                title={collapsed ? 'Expand sidebar ( [ )' : 'Collapse sidebar ( [ )'}
                style={{
                  margin: '0 10px 10px',
                  padding: collapsed ? '8px 0' : '8px 12px',
                  height: 38,
                  borderRadius: 'var(--radius-md)',
                  border: collapseHovered
                    ? '1px solid rgba(59, 130, 246, 0.45)'
                    : '1px solid var(--border)',
                  background: collapseHovered
                    ? 'linear-gradient(135deg, rgba(59,130,246,0.12), rgba(139,92,246,0.08))'
                    : 'var(--bg-sunken)',
                  color: collapseHovered ? 'var(--brand)' : 'var(--text-secondary)',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: collapsed ? 'center' : 'space-between',
                  gap: 8,
                  transition: 'all 180ms cubic-bezier(0.16, 1, 0.3, 1)',
                  boxShadow: collapseHovered ? '0 2px 10px rgba(59, 130, 246, 0.12)' : 'none',
                  flexShrink: 0,
                  fontSize: 12.5,
                  fontWeight: 600,
                  fontFamily: 'var(--font-ui)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                  <Icon name={collapsed ? 'ChevronRight' : 'ChevronLeft'} size={15} />
                  {!collapsed && <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>Collapse Sidebar</span>}
                </div>
              </button>
            )}
          </aside>
        )}

        {/* Notifications Popover (Rendered outside the aside sidebar to avoid contain blocks clipping) */}
        {notifOpen && (
          <div
            ref={popoverRef}
            style={{
              position: 'fixed',
              bottom: isMobile ? 64 : 110,
              left: isMobile ? 16 : (collapsed ? 74 : 262),
              width: isMobile ? 'calc(100vw - 32px)' : 340,
              maxWidth: 'calc(100vw - 32px)',
              maxHeight: 'min(460px, calc(100dvh - 130px))',
              background: 'var(--bg-panel)',
              border: '1px solid var(--border-strong, var(--border))',
              borderRadius: 'var(--radius-xl)',
              boxShadow: 'var(--e4)',
              backdropFilter: 'blur(var(--overlay-blur, 3px))',
              WebkitBackdropFilter: 'blur(var(--overlay-blur, 3px))',
              zIndex: 1250,
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              isolation: 'isolate',
              animation: 'kvjSlideInUp 180ms cubic-bezier(0.16,1,0.3,1)',
            }}
          >
            <div style={{ padding: '12px 14px 8px', borderBottom: '1px solid var(--border)', background: 'var(--bg-panel)', flexShrink: 0 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <span style={{ fontWeight: 700, fontSize: 13, color: 'var(--text-primary)' }}>Notifications</span>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={markAllRead}
                      style={{ background: 'none', border: 'none', color: 'var(--brand)', fontSize: 12, fontWeight: 600, cursor: 'pointer', padding: 0 }}
                    >
                      Mark all read
                    </button>
                  )}
                  {notifItems.length > 0 && (
                    <button
                      type="button"
                      onClick={clearAllNotifications}
                      style={{ background: 'none', border: 'none', color: 'var(--status-danger)', fontSize: 12, fontWeight: 600, cursor: 'pointer', padding: 0 }}
                    >
                      Clear all
                    </button>
                  )}
                </div>
              </div>
              <div style={{
                display: 'flex',
                gap: 4,
                overflowX: 'auto',
                paddingBottom: 4,
                paddingRight: 8,
                scrollbarWidth: 'none',
                msOverflowStyle: 'none',
                WebkitOverflowScrolling: 'touch',
              }}>
                {NOTIF_CATEGORIES.map((cat) => {
                  const cnt = cat.key === 'all'
                    ? notifItems.filter((n) => !n.read).length
                    : notifItems.filter((n) => !n.read && (n as any).category?.toLowerCase() === cat.key).length;
                  const isSelected = notifCategory === cat.key;
                  return (
                    <button
                      key={cat.key}
                      type="button"
                      onClick={() => setNotifCategory(cat.key)}
                      style={{
                        flexShrink: 0,
                        padding: '4px 10px',
                        borderRadius: 999,
                        fontSize: 12,
                        fontWeight: 600,
                        whiteSpace: 'nowrap',
                        border: isSelected ? '1px solid var(--brand)' : '1px solid var(--border)',
                        background: isSelected ? 'var(--brand-muted)' : 'var(--bg-sunken)',
                        color: isSelected ? 'var(--brand)' : 'var(--text-secondary)',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        gap: 5,
                        alignItems: 'center',
                        transition: 'all 140ms ease',
                      }}
                    >
                      {cat.label}
                      {cnt > 0 && (
                        <span style={{
                          background: 'var(--status-danger)',
                          color: '#fff',
                          borderRadius: 999,
                          fontSize: 12,
                          padding: '1px 5px',
                          fontWeight: 800,
                          lineHeight: 1,
                        }}>
                          {cnt}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
            <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4, padding: '8px', background: 'var(--bg-panel)' }}>
              {filteredNotifs.length === 0 ? (
                <div style={{
                  padding: '32px 16px',
                  textAlign: 'center',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  color: 'var(--text-muted)'
                }}>
                  <div style={{
                    width: 38,
                    height: 38,
                    borderRadius: 999,
                    background: 'var(--bg-sunken)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: 'var(--text-muted)'
                  }}>
                    <Icon name="Bell" size={18} />
                  </div>
                  <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)' }}>No notifications</span>
                  <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>You're all caught up!</span>
                </div>
              ) : (
                filteredNotifs.map((item) => (
                  <div
                    key={item.id}
                    onClick={() => markRead(item.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); markRead(item.id); } }}
                    aria-label={`Mark notification "${item.title}" as read`}
                    style={{
                      padding: '10px 12px',
                      borderRadius: 'var(--radius-md)',
                      background: item.read ? 'transparent' : 'var(--bg-hover)',
                      border: item.read ? '1px solid var(--border)' : '1px solid rgba(59,130,246,0.22)',
                      borderLeft: item.read ? '3px solid transparent' : '3px solid var(--brand)',
                      cursor: 'pointer',
                      transition: 'all 140ms ease',
                      position: 'relative',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 6 }}>
                      <span style={{ fontSize: 12, fontWeight: item.read ? 500 : 700, color: 'var(--text-primary)', lineHeight: 1.3 }}>
                        {item.title}
                      </span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                        <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                          {(item as any).createdAt ? timeAgo((item as any).createdAt) : ''}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            dismissNotification(item.id);
                          }}
                          aria-label="Dismiss notification"
                          title="Dismiss notification"
                          style={{
                            background: 'transparent',
                            border: 'none',
                            color: 'var(--text-muted)',
                            cursor: 'pointer',
                            fontSize: 13,
                            lineHeight: 1,
                            padding: '2px 4px',
                            borderRadius: 4,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                    {item.message && (
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2, paddingRight: 16 }}>
                        {item.message}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* Mobile overlay */}
        {isMobile && mobileOpen && (
          <div
            onClick={() => setMobileOpen(false)}
            style={{
              position: 'fixed', inset: 0,
              background: 'var(--bg-overlay)',
              backdropFilter: 'blur(var(--overlay-blur, 3px))',
              WebkitBackdropFilter: 'blur(var(--overlay-blur, 3px))',
              zIndex: 1180,
            }}
          />
        )}

        {/* ── Main content ── */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0, height: '100vh' }}>

          {/* Mobile Top App Bar */}
          {isMobile && (
            <header
              style={{
                position: 'sticky',
                top: 0,
                left: 0,
                right: 0,
                height: 52,
                padding: '0 12px',
                background: 'var(--bg-surface)',
                borderBottom: '1px solid var(--border)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                zIndex: 1000,
                boxShadow: '0 1px 4px rgba(0,0,0,0.05)',
                paddingTop: 'env(safe-area-inset-top, 0px)',
                flexShrink: 0,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                <button
                  type="button"
                  onClick={() => setMobileOpen(true)}
                  aria-label="Open menu"
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border)',
                    background: 'var(--bg-sunken)',
                    color: 'var(--text-primary)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    padding: 0,
                  }}
                >
                  <Icon name="Menu" size={18} />
                </button>
                <span style={{ fontSize: 15, fontWeight: 800, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {currentNavTitle || appConfig.app.productTitle || 'Teamz'}
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {/* Mobile Notification Button */}
                <button
                  type="button"
                  onClick={() => setNotifOpen((o) => !o)}
                  aria-label={`Notifications (${unreadCount} unread)`}
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border)',
                    background: 'var(--bg-sunken)',
                    color: 'var(--text-primary)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    position: 'relative',
                    padding: 0,
                  }}
                >
                  <Icon name="Bell" size={17} />
                  {unreadCount > 0 && (
                    <span style={{
                      position: 'absolute', top: 2, right: 2,
                      minWidth: 14, height: 14, padding: '0 3px',
                      borderRadius: 999, background: 'var(--status-danger)',
                      color: '#fff', fontSize: 10, fontWeight: 800,
                      display: 'grid', placeItems: 'center', lineHeight: 1,
                    }}>
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                  )}
                </button>

                {/* Mobile Profile Trigger */}
                <button
                  type="button"
                  onClick={() => setUserOpen((o) => !o)}
                  aria-label="User profile"
                  style={{
                    border: 'none',
                    background: 'transparent',
                    cursor: 'pointer',
                    padding: 0,
                    display: 'flex',
                  }}
                >
                  <Avatar name={user?.fullName || 'User'} src={user?.avatarUrl} size={32} />
                </button>
              </div>
            </header>
          )}

          <main style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            padding: isMobile ? '14px 12px calc(76px + env(safe-area-inset-bottom, 16px)) 12px' : '16px 20px 36px 20px',
            maxWidth: '100%',
            width: '100%',
            margin: 0,
            boxSizing: 'border-box',
            overflowY: 'auto',
            minHeight: 0,
          }}>
            {children}
          </main>

          {/* ── Mobile Bottom Navigation Bar (< 640px) ── */}
          {isMobile && (
            <nav
              aria-label="Mobile bottom navigation"
              style={{
                position: 'fixed',
                bottom: 0,
                left: 0,
                right: 0,
                height: 'calc(58px + env(safe-area-inset-bottom, 0px))',
                paddingBottom: 'env(safe-area-inset-bottom, 0px)',
                background: 'var(--bg-surface)',
                borderTop: '1px solid var(--border)',
                boxShadow: '0 -2px 10px rgba(0,0,0,0.06)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-around',
                zIndex: 1150,
                paddingLeft: 4,
                paddingRight: 4,
                boxSizing: 'border-box',
              }}
            >
              {(() => {
                const mobileNavItems = [
                  { to: '/app', label: 'My Day', icon: 'Home' },
                  { to: '/app/attendance/log', label: 'Clock In', icon: 'Clock' },
                  { to: '/app/project/tasks', label: 'Tasks', icon: 'FolderKanban' },
                  { to: '/app/finance/expenses', label: 'Expenses', icon: 'Receipt' },
                ];
                return (
                  <>
                    {mobileNavItems.map((item) => {
                      const active = pathname === item.to || (item.to !== '/app' && pathname.startsWith(item.to));
                      return (
                        <Link
                          key={item.to}
                          to={item.to}
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 3,
                            flex: 1,
                            height: '100%',
                            color: active ? 'var(--brand)' : 'var(--text-secondary)',
                            textDecoration: 'none',
                            fontSize: 11,
                            fontWeight: active ? 700 : 500,
                            transition: 'color 140ms ease',
                          }}
                        >
                          <Icon name={item.icon} size={18} />
                          <span>{item.label}</span>
                        </Link>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => setMobileOpen((prev) => !prev)}
                      aria-label="Toggle mobile menu"
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 3,
                        flex: 1,
                        height: '100%',
                        background: 'none',
                        border: 'none',
                        cursor: 'pointer',
                        color: mobileOpen ? 'var(--brand)' : 'var(--text-secondary)',
                        fontSize: 11,
                        fontWeight: mobileOpen ? 700 : 500,
                        padding: 0,
                      }}
                    >
                      <Icon name="Menu" size={18} />
                      <span>Menu</span>
                    </button>
                  </>
                );
              })()}
            </nav>
          )}
        </div>
      </div>
      <IdleEmployeeAlertPopup />
      <TutorialModal />
      <TutorialWalkthroughOverlay />
      <SafeDemoModeBanner />
    </InsideShellContext.Provider>
  );
}

// ── Sidebar Nav Link ─────────────────────────────────────────────────────────
function SideNavLink({
  to, icon, label, collapsed, badgeCount, onNavigate,
}: {
  to: string; icon: string; label: string; collapsed: boolean; badgeCount?: number; onNavigate: () => void;
}) {
  const { pathname } = useLocation();
  const { theme } = useTheme();
  const active = pathname === to || (to !== '/app' && pathname.startsWith(to) && !(to === '/app/employees' && pathname.startsWith('/app/employees/status')));
  const isChristmas = theme === 'christmas' || theme === 'christmas-dark';
  const isNewYear = theme === 'new-year' || theme === 'newyear';
  const isEaster = theme === 'easter';
  const isOnam = theme === 'onam' || theme === 'onam-dark';

  return (
    <Link
      to={to}
      onClick={onNavigate}
      title={collapsed ? label : undefined}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: collapsed ? 0 : 10,
        padding: collapsed ? '10px 0' : '9px 12px',
        justifyContent: collapsed ? 'center' : 'flex-start',
        borderRadius: 'var(--radius-md)',
        color: active
          ? (isChristmas || isEaster || isOnam ? '#FFFFFF' : isNewYear ? '#111827' : 'var(--brand)')
          : 'var(--text-secondary)',
        background: active
          ? (isChristmas
            ? 'linear-gradient(135deg, #DC2626 0%, #991B1B 100%)'
            : isNewYear
              ? 'linear-gradient(135deg, #E5C378 0%, #B88E3E 100%)'
              : isEaster
                ? 'linear-gradient(135deg, #A855F7 0%, #7C3AED 100%)'
                : isOnam
                  ? 'linear-gradient(135deg, #E5A823 0%, #D48806 100%)'
                  : 'linear-gradient(135deg, rgba(59,130,246,0.12), rgba(139,92,246,0.10))')
          : 'transparent',
        border: active
          ? (isChristmas
            ? '1px solid rgba(255,255,255,0.25)'
            : isNewYear
              ? '1px solid rgba(245, 231, 200, 0.4)'
              : isEaster
                ? '1px solid rgba(255, 255, 255, 0.35)'
                : isOnam
                  ? '1px solid rgba(255, 255, 255, 0.35)'
                  : '1px solid rgba(59,130,246,0.22)')
          : '1px solid transparent',
        boxShadow: active
          ? (isChristmas
            ? '0 4px 14px rgba(220, 38, 38, 0.35)'
            : isNewYear
              ? '0 4px 16px rgba(214, 181, 109, 0.35)'
              : isEaster
                ? '0 4px 14px rgba(124, 58, 237, 0.35)'
                : isOnam
                  ? '0 4px 14px rgba(212, 136, 6, 0.35)'
                  : '0 2px 10px rgba(59,130,246,0.10)')
          : 'none',
        textDecoration: 'none',
        fontSize: 13,
        fontWeight: active ? (isChristmas || isNewYear || isEaster || isOnam ? 800 : 600) : 500,
        marginBottom: 2,
        transition: 'all 160ms cubic-bezier(0.16, 1, 0.3, 1)',
        overflow: 'hidden',
        whiteSpace: 'nowrap',
      }}
    >
      <span style={{ position: 'relative', flexShrink: 0, display: 'inline-flex', color: active ? (isChristmas || isEaster || isOnam ? '#FFFFFF' : isNewYear ? '#111827' : undefined) : undefined }}>
        <Icon name={icon} size={17} />
        {collapsed && typeof badgeCount === 'number' && badgeCount > 0 && (
          <span
            style={{
              position: 'absolute',
              top: -5,
              right: -6,
              minWidth: 15,
              height: 15,
              borderRadius: 999,
              background: '#DC2626',
              color: '#fff',
              fontSize: 9.5,
              fontWeight: 800,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '0 3px',
              lineHeight: 1,
            }}
          >
            {badgeCount > 99 ? '99+' : badgeCount}
          </span>
        )}
      </span>
      {!collapsed && <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</span>}
    </Link>
  );
}
