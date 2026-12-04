import {
  ToastProvider,
  ToastViewport,
  Toast,
  ToastTitle,
  ToastDescription,
  ToastClose,
} from "./toast";
import { toast, useToastStore } from "@/hooks/useToast";
import { CheckCircle2, AlertCircle, Info } from "lucide-react";

export function Toaster() {
  const toasts = useToastStore();

  return (
    <ToastProvider>
      {toasts.map(({ id, title, description, variant, duration }) => (
        <Toast
          key={id}
          variant={variant}
          duration={duration ?? 4000}
          onOpenChange={(open) => {
            if (!open) {
              toast.dismiss(id);
            }
          }}
        >
          <div className="flex items-start gap-2.5 w-full">
            {variant === "success" && (
              <CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5 text-success" />
            )}
            {variant === "error" && (
              <AlertCircle className="h-5 w-5 shrink-0 mt-0.5 text-destructive" />
            )}
            {(!variant || variant === "default") && (
              <Info className="h-5 w-5 shrink-0 mt-0.5 text-primary" />
            )}
            <div className="flex-1 min-w-0">
              <ToastTitle className="break-words">{title}</ToastTitle>
              {description && <ToastDescription className="break-words">{description}</ToastDescription>}
            </div>
          </div>
          <ToastClose />
        </Toast>
      ))}
      <ToastViewport />
    </ToastProvider>
  );
}
