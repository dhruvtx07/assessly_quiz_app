import ThemeToggle from "../common/ThemeToggle";
import { AssessLyLogo } from "../common/AssessLyLogo";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuthStore } from "../../stores/authStore";
import { useSocketStore } from "../../stores/socketStore";
import { submitActiveAttempt } from "../../lib/activeAttempt";
import { Button } from "../ui/button";
import {
  LayoutDashboard,
  BookOpen,
  History,
  PlusCircle,
  BarChart3,
  Radio,
  LogOut,
  Menu,
  X,
  Sparkles,
} from "lucide-react";
import { useState, type ReactNode, type ComponentType } from "react";
import { cn } from "../../lib/utils";
import { aiFrontendConfig } from "../../config/ai";

interface NavLink {
  to: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
}

const studentLinks: NavLink[] = [
  { to: "/student", label: "Dashboard", icon: LayoutDashboard },
  { to: "/student/quizzes", label: "Quizzes", icon: BookOpen },
  { to: "/student/history", label: "History", icon: History },
  { to: "/student/live", label: "Live Quiz", icon: Radio },
  ...(aiFrontendConfig.showStudyQA ? [{ to: "/ai/resources", label: "AI Study Q&A", icon: Sparkles }] : []),
];

const teacherLinks: NavLink[] = [
  { to: "/teacher", label: "Dashboard", icon: LayoutDashboard },
  { to: "/teacher/quizzes", label: "My Quizzes", icon: BookOpen },
  { to: "/teacher/create", label: "Create Quiz", icon: PlusCircle },
  { to: "/teacher/analytics", label: "Analytics", icon: BarChart3 },
  { to: "/teacher/live", label: "Live Session", icon: Radio },
  ...(aiFrontendConfig.showStudyQA ? [{ to: "/ai/resources", label: "AI Study Q&A", icon: Sparkles }] : []),
];

interface LayoutProps {
  children: ReactNode;
}

export default function Layout({ children }: LayoutProps) {
  const { user, logout } = useAuthStore();
  const liveSession = useSocketStore((state) => state.session);
  const leaveLiveSession = useSocketStore((state) => state.leaveLiveSession);
  const navigate = useNavigate();
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const links = user?.role === "TEACHER" ? teacherLinks : studentLinks;
  const currentLabel =
    links.find((l) => l.to === location.pathname)?.label ?? "AssessLy";
  const roleColor = user?.role === "TEACHER" ? "text-primary" : "text-sky-400";

  const handleLogout = async () => {
    if (user?.role === "STUDENT" && liveSession) {
      await leaveLiveSession();
    } else if (user?.role === "STUDENT") {
      await submitActiveAttempt();
    }
    await logout();
    navigate("/login");
  };

  const initials = user?.name
    ?.split(" ")
    .slice(0, 2)
    .map((n) => n[0])
    .join("")
    .toUpperCase() ?? "?";

  return (
    <div className="flex h-screen bg-background overflow-hidden">
      {/* Sidebar */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 w-64 flex-col bg-card border-r border-border flex",
          "transition-transform duration-300 ease-out",
          "lg:relative lg:translate-x-0",
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        )}
      >
        {/* Logo */}
        <div className="flex items-center justify-between px-5 py-5 border-b border-border">
          <AssessLyLogo />
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden h-7 w-7"
            onClick={() => setSidebarOpen(false)}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        {/* Nav */}
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-0.5">
          {links.map((link) => {
            const Icon = link.icon;
            const isActive = location.pathname === link.to;
            return (
              <Link
                key={link.to}
                to={link.to}
                onClick={() => setSidebarOpen(false)}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-all duration-150",
                  isActive
                    ? "bg-primary/15 text-primary border border-primary/20"
                    : "text-muted-foreground hover:text-foreground hover:bg-accent"
                )}
              >
                <Icon className={cn("h-4 w-4 shrink-0", isActive && "text-primary")} />
                {link.label}
                {isActive && (
                  <span className="ml-auto h-1.5 w-1.5 rounded-full bg-primary" />
                )}
              </Link>
            );
          })}
        </nav>

        {/* User */}
        <div className="border-t border-border p-3">
          <div className="flex items-center gap-3 rounded-lg px-3 py-2.5 mb-1">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/20 text-primary font-display font-bold text-xs">
              {initials}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-foreground">{user?.name}</p>
              <p className={cn("text-xs font-display font-semibold uppercase tracking-wider", roleColor)}>
                {user?.role}
              </p>
            </div>
          </div>
          <Button
            variant="ghost"
            className="w-full justify-start gap-2 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
            onClick={handleLogout}
          >
            <LogOut className="h-4 w-4" />
            Sign Out
          </Button>
        </div>
      </aside>

      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Main */}
      <div className="flex flex-1 flex-col overflow-hidden min-w-0">
        {/* Topbar */}
        <header className="flex items-center justify-between gap-3 border-b border-border bg-card/60 backdrop-blur px-4 py-3 lg:px-6">
          <div className="flex items-center gap-3">
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden"
              onClick={() => setSidebarOpen(true)}
            >
              <Menu className="h-5 w-5" />
            </Button>
            <span className="font-mono-label text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
              {currentLabel}
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden sm:inline-flex items-center rounded border border-border bg-background px-2 py-0.5 font-mono-label text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
              {user?.role}
            </span>
            <ThemeToggle />
          </div>
        </header>

        <main className="flex-1 overflow-y-auto overflow-x-hidden p-4 lg:p-6 animate-fade-in">
          {children}
        </main>
      </div>
    </div>
  );
}

