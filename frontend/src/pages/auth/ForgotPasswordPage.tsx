import React, { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../lib/api";
import PublicNavbar from "../../components/layout/PublicNavbar";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { extractRetryAfterSeconds, formatCooldown, useCooldown, type ThrottleResponse } from "../../hooks/useCooldown";
import { AlertCircle, CheckCircle2, RefreshCw } from "lucide-react";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const [resentNotice, setResentNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const { secondsLeft, start: startCooldown } = useCooldown(0);

  const sendResetEmail = async (isResend = false) => {
    setError("");
    setResentNotice("");
    setLoading(true);
    try {
      const res = await api.post<ThrottleResponse>("/auth/forgot-password", { email });
      setSent(true);
      if (isResend) {
        setResentNotice("A new reset link has been sent if an account exists for that email.");
      }
      if (typeof res?.retryAfterSeconds === "number" && res.retryAfterSeconds > 0) {
        startCooldown(res.retryAfterSeconds);
      }
    } catch (err) {
      const wait = extractRetryAfterSeconds(err);
      if (wait) startCooldown(wait);
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await sendResetEmail(false);
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <PublicNavbar />
      <div className="flex-1 flex items-center justify-center p-4">
        <div className="w-full max-w-sm">
          <div className="mb-6 text-center">
            <h1 className="font-display text-3xl font-medium tracking-tight text-foreground">Forgot password</h1>
            <p className="mt-1.5 text-sm text-muted-foreground">We&apos;ll email you a reset link</p>
          </div>

          <div className="rounded-xl border border-border bg-card shadow-lg shadow-black/10 p-6">
          {sent ? (
            <div className="flex flex-col items-center gap-3 text-center">
              <CheckCircle2 className="h-8 w-8 text-success" />
              <p className="text-sm text-muted-foreground">
                If an account exists for <span className="font-medium text-foreground">{email}</span>, a reset link has been sent. Check your inbox.
              </p>
              {resentNotice && (
                <p className="text-xs text-success">{resentNotice}</p>
              )}
              {error && (
                <div className="flex w-full items-start gap-2 rounded-lg bg-destructive/10 border border-destructive/20 p-2.5 text-left text-xs text-destructive">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}
              <Button
                type="button"
                variant="secondary"
                className="w-full mt-1 gap-2"
                disabled={loading || secondsLeft > 0}
                onClick={() => void sendResetEmail(true)}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                {loading
                  ? "Resending…"
                  : secondsLeft > 0
                    ? `Resend reset email (${formatCooldown(secondsLeft)})`
                    : "Resend reset email"}
              </Button>
              <Button variant="outline" className="w-full" asChild>
                <Link to="/login">Back to login</Link>
              </Button>
              <button
                type="button"
                onClick={() => {
                  setSent(false);
                  setError("");
                  setResentNotice("");
                }}
                className="text-xs text-muted-foreground hover:text-foreground transition-colors"
              >
                Use a different email
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <div className="flex items-start gap-2.5 rounded-lg bg-destructive/10 border border-destructive/20 p-3 text-sm text-destructive">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  {error}
                </div>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="email">Email</Label>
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
              <Button type="submit" className="w-full mt-2" disabled={loading || secondsLeft > 0}>
                {loading
                  ? "Sending…"
                  : secondsLeft > 0
                    ? `Try again in ${formatCooldown(secondsLeft)}`
                    : "Send reset link"}
              </Button>
            </form>
          )}
        </div>

        <p className="mt-5 text-center text-sm text-muted-foreground">
          Remembered it?{" "}
          <Link to="/login" className="font-medium text-primary hover:text-primary/80 transition-colors">
            Sign in
          </Link>
        </p>
        </div>
      </div>
    </div>
  );
}
