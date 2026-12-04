import { Link } from "react-router-dom";
import { cn } from "../../lib/utils";

interface AssessLyLogoProps {
  className?: string;
  size?: "sm" | "md";
  to?: string;
}

export function AssessLyLogo({ className, size = "md", to = "/" }: AssessLyLogoProps) {
  const iconSize = size === "sm" ? "h-6 w-6" : "h-7 w-7";
  const textSize = size === "sm" ? "text-base" : "text-xl";

  const content = (
    <span className={cn("inline-flex items-center gap-2.5 select-none", className)}>
      <svg
        viewBox="0 0 64 64"
        fill="none"
        className={cn(iconSize, "shrink-0 rounded-md")}
        aria-hidden="true"
      >
        <rect width="64" height="64" rx="14" fill="var(--color-primary)" />
        <path
          d="M18 46L30 16H34L46 46H40.5L37.6 38.2H26.4L23.5 46H18ZM28 33.8H36L32 22.8L28 33.8Z"
          fill="var(--color-primary-foreground)"
        />
        <circle
          cx="48"
          cy="18"
          r="5"
          fill="var(--color-forest)"
          stroke="var(--color-primary-foreground)"
          strokeWidth="2.5"
        />
      </svg>
      <span className={cn("font-display font-bold tracking-tight text-foreground", textSize)}>
        Assess<span className="text-primary">Ly</span>
      </span>
    </span>
  );

  if (!to) return content;
  return <Link to={to}>{content}</Link>;
}
