import { useEffect, useState } from "react";
import { Clock } from "lucide-react";
import { cn, formatTime } from "../../lib/utils";

interface LiveCountdownProps {
  endsAt?: string | null;
  label?: string;
  className?: string;
  /** What to show when there is no server deadline (teacher-paced). */
  idleLabel?: string;
}

/**
 * Server-driven countdown for live questions. The deadline comes from the
 * server (endsAt) so it survives reconnects and matches auto-advance exactly.
 */
export default function LiveCountdown({
  endsAt,
  label = "Time left",
  className,
  idleLabel,
}: LiveCountdownProps) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!endsAt) return;
    const interval = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(interval);
  }, [endsAt]);

  if (!endsAt) {
    if (!idleLabel) return null;
    return (
      <div className={cn("flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5", className)}>
        <Clock className="h-4 w-4 text-muted-foreground" />
        <span className="text-sm text-muted-foreground">{idleLabel}</span>
      </div>
    );
  }

  const remaining = Math.max(0, Math.ceil((new Date(endsAt).getTime() - now) / 1000));
  const isCritical = remaining <= 5;
  const isLow = remaining <= 10;

  return (
    <div
      className={cn(
        "flex items-center gap-3 rounded-xl border px-4 py-2.5 transition-colors",
        isCritical
          ? "border-destructive/40 bg-destructive/10"
          : isLow
            ? "border-primary/30 bg-primary/5"
            : "border-border bg-card",
        className,
      )}
      role="timer"
      aria-live="off"
    >
      <Clock
        className={cn(
          "h-4 w-4 shrink-0",
          isCritical
            ? "text-destructive animate-pulse"
            : isLow
              ? "text-primary"
              : "text-muted-foreground",
        )}
      />
      <span className="text-xs font-display font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </span>
      <span
        className={cn(
          "ml-auto font-mono font-bold text-lg tabular-nums",
          isCritical ? "text-destructive" : isLow ? "text-primary" : "text-foreground",
        )}
      >
        {formatTime(remaining)}
      </span>
    </div>
  );
}
