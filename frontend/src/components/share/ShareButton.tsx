import { useState } from "react";
import { api } from "../../lib/api";
import { Button } from "../ui/button";
import { Share2, Check, Loader2 } from "lucide-react";
import { toast } from "../../hooks/useToast";
import type { ComponentProps } from "react";
import type { ShareKind, ShareLink } from "../../types";

interface ShareButtonProps {
  kind: ShareKind;
  id: string;
  label?: string;
  iconOnly?: boolean;
  className?: string;
  variant?: ComponentProps<typeof Button>["variant"];
  size?: ComponentProps<typeof Button>["size"];
  disabled?: boolean;
  title?: string;
  /** Called with the absolute URL after the link is minted/copied. */
  onShared?: (url: string) => void;
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to the legacy path */
  }

  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const copied = document.execCommand("copy");
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}

export default function ShareButton({
  kind,
  id,
  label = "Share",
  iconOnly = false,
  className,
  variant = "outline",
  size,
  disabled = false,
  title,
  onShared,
}: ShareButtonProps) {
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleShare = async () => {
    if (loading) return;
    setLoading(true);
    try {
      const link = await api.post<ShareLink>("/share", { kind, id });
      const url = `${window.location.origin}${link.path}`;
      const ok = await copyText(url);
      onShared?.(url);

      if (ok) {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2200);
        toast.success("Share link copied", "Anyone with the link can open it.");
      } else {
        toast.show({
          title: "Share link ready",
          description: url,
          duration: 0,
        });
      }
    } catch (err) {
      toast.error("Could not create a share link", (err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Button
      type="button"
      variant={variant}
      size={size ?? (iconOnly ? "icon" : "sm")}
      className={className}
      onClick={handleShare}
      disabled={disabled || loading}
      aria-label={title ?? label}
      aria-label={title ?? label}
    >
      {loading ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : copied ? (
        <Check className="h-4 w-4 text-success" />
      ) : (
        <Share2 className="h-4 w-4" />
      )}
      {!iconOnly && (copied ? "Copied!" : label)}
    </Button>
  );
}
