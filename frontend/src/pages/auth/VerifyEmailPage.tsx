import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../../lib/api";
import { useAuthStore } from "../../stores/authStore";
import PublicNavbar from "../../components/layout/PublicNavbar";
import { Button } from "../../components/ui/button";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";

type Status = "verifying" | "success" | "error";

export default function VerifyEmailPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token");
  const [status, setStatus] = useState<Status>("verifying");
  const [message, setMessage] = useState("");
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
              <Button variant="outline" className="w-full mt-2" onClick={() => navigate("/login")}>
                Back to login
              </Button>
            </div>
          )}
        </div>

        <p className="mt-5 text-center text-sm text-muted-foreground">
          Didn&apos;t get the email?{" "}
          <Link to="/login" className="font-medium text-primary hover:text-primary/80 transition-colors">
            Try signing in
          </Link>
        </p>
      </div>
    </div>
  </div>
  );
}
