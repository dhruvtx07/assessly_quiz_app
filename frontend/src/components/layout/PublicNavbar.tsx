import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Menu, X } from "lucide-react";
import { AssessLyLogo } from "../common/AssessLyLogo";
import ThemeToggle from "../common/ThemeToggle";
import { Button } from "../ui/button";

interface PublicNavbarProps {
  showSectionLinks?: boolean;
}

const SECTION_LINKS = [
  { id: "whats-inside", label: "Features" },
  { id: "how-it-works", label: "Workflow" },
  { id: "sample", label: "Analytics" },
];

export default function PublicNavbar({ showSectionLinks = true }: PublicNavbarProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleSectionClick = (sectionId: string) => {
    setMobileOpen(false);
    const scrollToEl = () => {
      const el = document.getElementById(sectionId);
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    };

    if (location.pathname !== "/") {
      navigate("/");
      setTimeout(scrollToEl, 100);
    } else {
      scrollToEl();
    }
  };

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur-sm">
      <div className="mx-auto max-w-6xl px-4 sm:px-8 h-14 flex items-center justify-between gap-4">
        <div className="flex items-center gap-8 min-w-0">
          <AssessLyLogo />

          {showSectionLinks && (
            <nav className="hidden md:flex items-center gap-1">
              {SECTION_LINKS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSectionClick(item.id)}
                  className="rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-accent transition-colors cursor-pointer whitespace-nowrap"
                >
                  {item.label}
                </button>
              ))}
            </nav>
          )}
        </div>

        <div className="hidden sm:flex items-center gap-2.5 shrink-0">
          <ThemeToggle />
          <Link to="/login">
            <Button variant="ghost" size="sm">
              Sign in
            </Button>
          </Link>
          <Link to="/register">
            <Button size="sm">Create account</Button>
          </Link>
        </div>

        <div className="flex sm:hidden items-center gap-2 shrink-0">
          <ThemeToggle />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Toggle menu"
            onClick={() => setMobileOpen((v) => !v)}
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </Button>
        </div>
      </div>

      {mobileOpen && (
        <div className="sm:hidden border-t border-border bg-card px-4 py-3 space-y-2 animate-fade-in">
          {showSectionLinks && (
            <div className="flex flex-col gap-1 pb-2 border-b border-border">
              {SECTION_LINKS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSectionClick(item.id)}
                  className="rounded-md px-3 py-2 text-left text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
                >
                  {item.label}
                </button>
              ))}
            </div>
          )}
          <div className="flex items-center gap-2 pt-1">
            <Link to="/login" className="flex-1" onClick={() => setMobileOpen(false)}>
              <Button variant="outline" size="sm" className="w-full">
                Sign in
              </Button>
            </Link>
            <Link to="/register" className="flex-1" onClick={() => setMobileOpen(false)}>
              <Button size="sm" className="w-full">
                Create account
              </Button>
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}
