import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import PublicNavbar from "../layout/PublicNavbar";
import { AssessLyLogo } from "../common/AssessLyLogo";

interface AuthSplitShellProps {
  stepLabel: string;
  title: string;
  subtitle: string;
  panelHeadline: string;
  panelCopy: string;
  children: ReactNode;
}

export default function AuthSplitShell({
  stepLabel,
  title,
  subtitle,
  children,
}: AuthSplitShellProps) {
  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <PublicNavbar />

      <main className="relative flex-1 flex items-center justify-center p-3 sm:p-5 overflow-hidden">
        <div className="pointer-events-none absolute inset-0 bg-grid-overlay opacity-45 [mask-image:radial-gradient(ellipse_at_center,black_30%,transparent_75%)]" />

        <div className="relative w-full max-w-[420px] rounded-xl border border-border bg-card surface-elevated p-5 sm:p-6 space-y-4 animate-slide-up">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 hover:text-foreground transition-colors"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back to home
            </Link>
            <span className="font-mono-label text-[10px] uppercase tracking-[0.12em] text-primary">
              {stepLabel}
            </span>
          </div>

          <div className="space-y-1">
            <AssessLyLogo size="sm" />
            <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-foreground pt-1">
              {title}
            </h1>
            <p className="text-xs text-muted-foreground">{subtitle}</p>
          </div>

          {children}
        </div>
      </main>
    </div>
  );
}
