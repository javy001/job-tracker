import React from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { Dialog as DialogPrimitive } from 'radix-ui';
import {
  BellRing,
  BookOpen,
  BriefcaseBusiness,
  CalendarDays,
  ChartGantt,
  Ellipsis,
  LogOut,
  Menu,
  Moon,
  PanelLeft,
  Plus,
  Sun,
  Workflow,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { useTheme } from '@/lib/theme';
import { authClient } from '@/lib/auth';
import { CompanySearchContext } from '../hooks/useApplications';
import { AddApplicationModal } from './AddApplicationModal';
import { CompanySearch } from './CompanySearch';
import { useSettings } from '../hooks/useSettings';

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
}

const navItems: NavItem[] = [
  { to: '/calendar', label: 'Calendar', icon: CalendarDays },
  { to: '/applications', label: 'Applications', icon: BriefcaseBusiness },
  { to: '/follow-ups', label: 'Follow-ups', icon: BellRing },
  { to: '/timeline', label: 'Timeline', icon: ChartGantt },
  { to: '/pipeline', label: 'Pipeline flow', icon: Workflow },
];

const COLLAPSED_KEY = 'sidebar-collapsed';

const loadCollapsed = () => {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === 'true';
  } catch {
    return false;
  }
};

interface SidebarProps {
  collapsed: boolean;
  // Phone drawer: called after picking a destination so the drawer closes
  onNavigate?: () => void;
}

function SidebarNav({ collapsed, onNavigate }: SidebarProps) {
  return (
    <nav className="flex flex-col gap-0.5 p-2" aria-label="Sections">
      {navItems.map(({ to, label, icon: Icon }) => {
        const link = (
          <NavLink
            to={to}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                'flex h-10 items-center gap-3 rounded-md px-2.5 text-[14px] font-medium text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 md:h-8 md:text-[13px]',
                isActive && 'bg-accent text-foreground',
                collapsed && 'justify-center px-0',
              )
            }
          >
            <Icon className="size-4 shrink-0" />
            {collapsed ? <span className="sr-only">{label}</span> : label}
          </NavLink>
        );
        if (!collapsed) return <React.Fragment key={to}>{link}</React.Fragment>;
        return (
          <Tooltip key={to}>
            <TooltipTrigger asChild>{link}</TooltipTrigger>
            <TooltipContent side="right">{label}</TooltipContent>
          </Tooltip>
        );
      })}
    </nav>
  );
}

// Flashcards, theme, and sign out, tucked behind a "…" button at the bottom of the sidebar
function SidebarMenu({ collapsed, onNavigate }: SidebarProps) {
  const navigate = useNavigate();
  const { theme, toggleTheme } = useTheme();

  return (
    <div className="mt-auto border-t p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label="More options"
            className={cn(
              'flex h-10 w-full items-center gap-3 rounded-md px-2.5 text-[14px] font-medium text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 data-[state=open]:bg-accent md:h-8 md:text-[13px]',
              collapsed && 'justify-center px-0',
            )}
          >
            <Ellipsis className="size-4 shrink-0" />
            {!collapsed && 'More'}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side={collapsed ? 'right' : 'top'} align="start" className="w-52">
          <DropdownMenuItem
            onSelect={() => {
              onNavigate?.();
              navigate('/flashcards');
            }}
          >
            <BookOpen />
            Study flashcards
          </DropdownMenuItem>
          <DropdownMenuItem
            // Keep the menu open so the change is visible
            onSelect={(e) => {
              e.preventDefault();
              toggleTheme();
            }}
          >
            {theme === 'dark' ? <Sun /> : <Moon />}
            {theme === 'dark' ? 'Light theme' : 'Dark theme'}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => authClient.signOut()}>
            <LogOut />
            Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

export function AppLayout() {
  // Loads the zone saved interview times are in, used to show them in this device's zone
  useSettings();
  const [search, setSearch] = React.useState('');
  const [showAdd, setShowAdd] = React.useState(false);
  const [collapsed, setCollapsed] = React.useState(loadCollapsed);
  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const { pathname } = useLocation();

  // Each section starts at the top, like switching screens in a native app
  React.useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  const toggleCollapsed = () => {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem(COLLAPSED_KEY, String(next));
    } catch {
      // storage unavailable; the toggle still works for this session
    }
  };

  // The drawer only exists on phones; if the window grows past the breakpoint, drop it
  React.useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const onChange = () => mq.matches && setDrawerOpen(false);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return (
    <CompanySearchContext.Provider value={search}>
      <div className="flex min-h-svh">
        {/* Desktop: collapsible rail */}
        <aside
          className={cn(
            'sticky top-0 hidden h-svh shrink-0 flex-col border-r bg-sidebar transition-[width] duration-200 md:flex',
            collapsed ? 'w-[52px]' : 'w-56',
          )}
        >
          <div className={cn('flex h-12 items-center border-b px-2', collapsed && 'justify-center')}>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                  aria-expanded={!collapsed}
                  onClick={toggleCollapsed}
                  className={cn(!collapsed && 'ml-0.5')}
                >
                  <PanelLeft />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="right">
                {collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              </TooltipContent>
            </Tooltip>
          </div>
          <SidebarNav collapsed={collapsed} />
          <SidebarMenu collapsed={collapsed} />
        </aside>

        {/* Phones: slide-in drawer */}
        <DialogPrimitive.Root open={drawerOpen} onOpenChange={setDrawerOpen}>
          <DialogPrimitive.Portal>
            <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 md:hidden" />
            <DialogPrimitive.Content
              aria-describedby={undefined}
              className="fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col border-r bg-sidebar pt-[env(safe-area-inset-top)] shadow-lg outline-none duration-200 data-[state=closed]:animate-out data-[state=closed]:slide-out-to-left data-[state=open]:animate-in data-[state=open]:slide-in-from-left md:hidden"
            >
              <div className="flex h-12 items-center border-b px-3">
                <DialogPrimitive.Title className="text-sm font-semibold">
                  Job Tracker
                </DialogPrimitive.Title>
              </div>
              <SidebarNav collapsed={false} onNavigate={() => setDrawerOpen(false)} />
              <SidebarMenu collapsed={false} onNavigate={() => setDrawerOpen(false)} />
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>
        </DialogPrimitive.Root>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-10 border-b bg-background/90 pt-[env(safe-area-inset-top)] backdrop-blur">
            <div className="flex h-12 items-center gap-2 px-4">
              <Button
                variant="ghost"
                size="icon-lg"
                aria-label="Open navigation"
                className="-ml-2 md:hidden"
                onClick={() => setDrawerOpen(true)}
              >
                <Menu className="size-5" />
              </Button>
              <CompanySearch value={search} onChange={setSearch} />
              <Button
                aria-label="Add application"
                className="ml-auto"
                onClick={() => setShowAdd(true)}
              >
                <Plus />
                <span className="hidden sm:inline">Add application</span>
              </Button>
            </div>
          </header>
          <main className="mx-auto flex w-full max-w-[1400px] flex-col gap-4 px-4 py-4">
            <Outlet />
          </main>
        </div>
      </div>
      <AddApplicationModal open={showAdd} onClose={() => setShowAdd(false)} />
    </CompanySearchContext.Provider>
  );
}
