import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useAuthStore } from "../../stores/authStore";
import PublicNavbar from "../../components/layout/PublicNavbar";
import { AssessLyLogo } from "../../components/common/AssessLyLogo";
import { Button } from "../../components/ui/button";
import { AlertCircle, Loader2 } from "lucide-react";

/**
 * Landing page for the backend's Google OAuth redirect:
 *   success - session cookie is set, hydrate the store and go home
 *   error   - show the message and let the user retry
 */
export default function OAuthCallbackPage() {
  const [searchParams] = useSearchParams();
  const status = searchParams.get("status");
  const message = searchParams.get("message");
  const [ready, setReady] = useState(false);
  const initialize = useAuthStore((s) => s.initialize);
  const user = useAuthStore((s) => s.user);
  const navigate = useNavigate();

  useEffect(() => {
    if (status !== "success") {
      setReady(true);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        await initialize();
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [status, initialize]);

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <PublicNavbar />
      <div className="flex-1 flex items-center justify-center p-4">
        <div className="w-full max-w-sm">
          <div className="mb-6 text-center space-y-3">
            <div className="flex justify-center">
              <AssessLyLogo to="/" />
            </div>
            <h1 className="font-display text-2xl font-medium tracking-tight text-foreground">Google sign-in</h1>
          </div>

          <div className="rounded-xl border border-border bg-card shadow-lg shadow-black/10 p-6 text-center">
          {status === "success" && !ready && (
            <div className="flex flex-col items-center gap-3 text-sm text-muted-foreground">
              <Loader2 className="h-6 w-6 animate-spin text-primary" />
              Signing you in…
            </div>
          )}
          {status === "success" && ready && user && (
            <div className="flex flex-col items-center gap-3">
              <p className="text-sm text-muted-foreground">You are now signed in with Google.</p>
              <div className="w-full rounded-lg border border-primary/25 bg-primary/5 px-3 py-2.5 text-left text-xs leading-relaxed text-muted-foreground">
                Your account is set up as a <strong className="text-foreground">{user.role === "TEACHER" ? "Teacher" : "Student"}</strong>.
                {" Google account roles cannot be switched after the account is created."}
              </div>
              <Button className="w-full mt-2" onClick={() => navigate("/")}>
                Continue
              </Button>
            </div>
          )}
          {(status !== "success" || (ready && !user)) && (
            <div className="flex flex-col items-center gap-3">
              <AlertCircle className="h-8 w-8 text-destructive" />
              <p className="text-sm text-destructive">
                {status === "success"
                  ? "Google sign-in completed, but your session could not be verified. Please try again."
                  : message || "Google sign-in failed. Please try again."}
              </p>
              <Button variant="outline" className="w-full mt-2" asChild>
                <Link to="/login">Back to login</Link>
              </Button>
            </div>
          )}
          </div>
        </div>
      </div>
    </div>
  );
}
