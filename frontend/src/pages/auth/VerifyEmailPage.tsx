import React, { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../../lib/api";
import { useAuthStore } from "../../stores/authStore";
import PublicNavbar from "../../components/layout/PublicNavbar";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { extractRetryAfterSeconds, formatCooldown, useCooldown, type ThrottleResponse } from "../../hooks/useCooldown";
import { AlertCircle, CheckCircle2, Loader2, RefreshCw } from "lucide-react";

type Status = "verifying" | "success" | "error";

export default function VerifyEmailPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token");
  const [status, setStatus] = useState<Status>("verifying");
  const [message, setMessage] = useState("");
  const [resendEmail, setResendEmail] = useState("");
  const [resendLoading, setResendLoading] = useState(false);
  const [resendSuccess, setResendSuccess] = useState("");
  const [resendError, setResendError] = useState("");
  const { secondsLeft, start: startCooldown } = useCooldown(0);
  const initialize = useAuthStore((s) => s.initialize);
  const navigate = useNavigate();

  useEffect(() => {
    if (!token) {
      setStatus("error");
      setMessage("Verification link is missing its token.");
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        await api.post("/auth/verify-email", { token });
        if (cancelled) return;
        // Verification auto-logs in via cookie session - hydrate the store.
        await initialize();
        setStatus("success");
      } catch (err) {
        if (cancelled) return;
        setStatus("error");
        setMessage((err as Error).message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token, initialize]);

  const handleResend = async (e: React.FormEvent) => {
    e.preventDefault();
    setResendError("");
    setResendSuccess("");
    setResendLoading(true);
    try {
      const res = await api.post<ThrottleResponse>("/auth/resend-verification", { email: resendEmail });
      setResendSuccess("If that email needs verification, a new link has been sent.");
      if (typeof res?.retryAfterSeconds === "number" && res.retryAfterSeconds > 0) {
        startCooldown(res.retryAfterSeconds);
      }
    } catch (err) {
      const wait = extractRetryAfterSeconds(err);
      if (wait) startCooldown(wait);
      setResendError((err as Error).message);
    } finally {
      setResendLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <PublicNavbar />
      <div className="flex-1 flex items-center justify-center p-4">
        <div className="w-full max-w-sm">
          <div className="mb-6 text-center">
            <h1 className="font-display text-3xl font-medium tracking-tight text-foreground">Email verification</h1>
          </div>

          <div className="rounded-xl border border-border bg-card shadow-lg shadow-black/10 p-6 text-center">
          {status === "verifying" && (
            <div className="flex flex-col items-center gap-3 text-sm text-muted-foreground">
              <Loader2 className="h-6 w-6 animate-spin text-primary" />
              Verifying your email…
            </div>
          )}
          {status === "success" && (
            <div className="flex flex-col items-center gap-3">
              <CheckCircle2 className="h-8 w-8 text-success" />
              <p className="text-sm text-muted-foreground">Your email has been verified and you are now logged in.</p>
              <Button className="w-full mt-2" onClick={() => navigate("/")}>
                Continue
              </Button>
            </div>
          )}
          {status === "error" && (
            <div className="flex flex-col items-center gap-3">
              <AlertCircle className="h-8 w-8 text-destructive" />
              <p className="text-sm text-destructive">{message}</p>

              <form onSubmit={handleResend} className="w-full space-y-3 border-t border-border pt-4 mt-1 text-left">
                <div className="space-y-1.5">
                  <Label htmlFor="resend-email" className="text-xs text-muted-foreground">
                    Need a new verification link?
                  </Label>
                  <Input
                    id="resend-email"
                    type="email"
                    placeholder="you@example.com"
                    value={resendEmail}
                    onChange={(e) => setResendEmail(e.target.value)}
                    required
                    autoComplete="email"
                  />
                </div>
                {resendSuccess && (
                  <p className="text-xs text-success">{resendSuccess}</p>
                )}
                {resendError && (
                  <p className="text-xs text-destructive">{resendError}</p>
                )}
                <Button
                  type="submit"
                  variant="secondary"
                  className="w-full gap-2"
                  disabled={resendLoading || secondsLeft > 0}
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${resendLoading ? "animate-spin" : ""}`} />
                  {resendLoading
                    ? "Sending…"
                    : secondsLeft > 0
                      ? `Resend email (${formatCooldown(secondsLeft)})`
                      : "Resend verification email"}
                </Button>
              </form>

              <Button variant="outline" className="w-full" onClick={() => navigate("/login")}>
                Back to login
              </Button>
            </div>
          )}
        </div>

        <p className="mt-5 text-center text-sm text-muted-foreground">
          Already verified?{" "}
          <Link to="/login" className="font-medium text-primary hover:text-primary/80 transition-colors">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  </div>
  );
}
