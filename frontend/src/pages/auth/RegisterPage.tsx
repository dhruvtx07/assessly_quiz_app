import React, { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../../lib/api";
import { useAuthStore } from "../../stores/authStore";
import AuthSplitShell from "../../components/auth/AuthSplitShell";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { extractRetryAfterSeconds, formatCooldown, useCooldown, type ThrottleResponse } from "../../hooks/useCooldown";
import { AlertCircle, GraduationCap, BookOpen, MailCheck, RefreshCw } from "lucide-react";
import { cn } from "../../lib/utils";
import type { Role } from "../../types";

export default function RegisterPage() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>("STUDENT");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [registered, setRegistered] = useState(false);
  const [resendLoading, setResendLoading] = useState(false);
  const [resendNotice, setResendNotice] = useState("");
  const [resendError, setResendError] = useState("");
  const { secondsLeft, start: startCooldown } = useCooldown(0);
  const register = useAuthStore((s) => s.register);
  const [searchParams] = useSearchParams();

  const redirectParam = searchParams.get("redirect");
  const redirectTo =
    redirectParam && redirectParam.startsWith("/") && !redirectParam.startsWith("//")
      ? redirectParam
      : "/";
  const loginLink = redirectParam
    ? `/login?redirect=${encodeURIComponent(redirectTo)}`
    : "/login";
  const googleUrl =
    import.meta.env.VITE_GOOGLE_REDIRECT ||
    `${import.meta.env.VITE_API_URL ?? "/api/v1"}/oauth/google`;
  const googleSignInUrl = (role: Role) =>
    `${googleUrl}${googleUrl.includes("?") ? "&" : "?"}role=${role}`;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await register(email, password, name, role);
      setRegistered(true);
      startCooldown(60);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleResendVerification = async () => {
    setResendError("");
    setResendNotice("");
    setResendLoading(true);
    try {
      const res = await api.post<ThrottleResponse>("/auth/resend-verification", { email });
      setResendNotice("Verification email sent. Check your inbox.");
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

  if (registered) {
    return (
      <AuthSplitShell
        stepLabel="02 / Verify Email"
        title="Check your inbox."
        subtitle={`We sent a verification link to ${email}.`}
        panelHeadline="One last step before you begin."
        panelCopy="Verify your email address to activate your AssessLy account, then sign in to your workspace."
      >
        <div className="rounded-xl border border-border bg-background/60 p-6 text-center space-y-3">
          <MailCheck className="mx-auto h-10 w-10 text-primary" />
          <p className="text-sm text-muted-foreground">
            Click the verification link in your email, then return here to sign in.
          </p>
          {resendNotice && <p className="text-xs text-success">{resendNotice}</p>}
          {resendError && <p className="text-xs text-destructive">{resendError}</p>}
          <Button
            type="button"
            variant="secondary"
            className="w-full gap-2"
            disabled={resendLoading || secondsLeft > 0}
            onClick={() => void handleResendVerification()}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${resendLoading ? "animate-spin" : ""}`} />
            {resendLoading
              ? "Resending…"
              : secondsLeft > 0
                ? `Resend verification email (${formatCooldown(secondsLeft)})`
                : "Resend verification email"}
          </Button>
          <Link to={loginLink} className="block pt-1">
            <Button className="w-full">Go to sign in</Button>
          </Link>
        </div>
      </AuthSplitShell>
    );
  }

  return (
    <AuthSplitShell
      stepLabel="02 / Create Account"
      title="Create your account."
      subtitle="Join AssessLy as a student or teacher."
      panelHeadline="Built for classrooms and technical exams."
      panelCopy="Create sectioned tests, monitor live waiting rooms, or practice with AI study Q&A."
    >
      <form onSubmit={handleSubmit} className="space-y-3">
        {error && (
          <div className="flex items-start gap-2.5 rounded-lg bg-destructive/10 border border-destructive/20 p-3 text-sm text-destructive">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <ul className="list-none space-y-0.5">
              {error.split("\n").map((msg, i) => (
                <li key={i}>{msg}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="name" className="font-mono-label text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
            Full Name
          </Label>
          <Input
            id="name"
            placeholder="Jane Smith"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            autoComplete="name"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="email" className="font-mono-label text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
            Email
          </Label>
          <Input
            id="email"
            type="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="email"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="password" className="font-mono-label text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
            Password
          </Label>
          <Input
            id="password"
            type="password"
            placeholder="At least 10 characters"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            minLength={10}
            required
            autoComplete="new-password"
          />
        </div>

        <div className="space-y-1.5">
          <Label className="font-mono-label text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
            I am a
          </Label>
          <div className="grid grid-cols-2 gap-2">
            {[
              { value: "STUDENT", label: "Student", Icon: GraduationCap },
              { value: "TEACHER", label: "Teacher", Icon: BookOpen },
            ].map(({ value, label, Icon }) => (
              <button
                key={value}
                type="button"
                onClick={() => setRole(value)}
                className={cn(
                  "flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors",
                  role === value
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground"
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>

        <Button type="submit" className="w-full" disabled={loading}>
          {loading ? "Creating account…" : "Create account"}
        </Button>

        <div className="flex items-center gap-3 py-1">
          <div className="h-px flex-1 bg-border" />
          <span className="font-mono-label text-[10px] uppercase tracking-[0.12em] text-muted-foreground">Or continue with</span>
          <div className="h-px flex-1 bg-border" />
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {(["STUDENT", "TEACHER"] as Role[]).map((value) => (
            <Button key={value} asChild type="button" variant="outline" className="w-full gap-2" disabled={loading}>
              <a href={googleSignInUrl(value)}>
                <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" aria-hidden="true">
                  <path fill="#4285F4" d="M23.745 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-8.97z" />
                  <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z" />
                  <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z" />
                  <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z" />
                </svg>
                Continue as {value === "TEACHER" ? "Teacher" : "Student"}
              </a>
            </Button>
          ))}
        </div>
      </form>

      <p className="text-center text-xs text-muted-foreground pt-2">
        Already have an account?{" "}
        <Link to={loginLink} className="font-medium text-primary hover:underline">
          Sign in
        </Link>
      </p>
    </AuthSplitShell>
  );
}
