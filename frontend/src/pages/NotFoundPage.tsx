import { useNavigate } from "react-router-dom";
import { Button } from "../components/ui/button";
import PublicNavbar from "../components/layout/PublicNavbar";

export default function NotFoundPage() {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <PublicNavbar />
      <div className="flex-1 flex flex-col items-center justify-center gap-6 text-center px-4">
        <p className="font-display text-[7rem] font-medium leading-none text-border select-none">
          404
        </p>
        <div>
          <h1 className="font-display text-2xl font-medium">Page not found</h1>
          <p className="text-muted-foreground mt-2 max-w-sm text-sm">
            The page you&apos;re looking for doesn&apos;t exist or has been moved.
          </p>
        </div>
        <Button onClick={() => navigate("/")}>Go Home</Button>
      </div>
    </div>
  );
}
