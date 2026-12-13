"use client";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { Status } from "../stage3/types";
import { STATUS } from "../lib/labels";

// ---------------------------------------------------------------------------
// Icons (inline SVG, no extra dependency)
// ---------------------------------------------------------------------------
const PATHS = {
  check: "M5 12l5 5L20 7",
  question: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.6 9.3a2.5 2.5 0 1 1 3.4 2.3c-.6.3-1 .8-1 1.5v.4M12 16.6h.01",
  minus: "M6 12h12",
  alert: "M12 9v4M12 17h.01M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z",
  copy: "M9 9h10v10H9zM5 15H4V4h11v1",
  mail: "M3 6h18v12H3zM3 7l9 6 9-6",
  download: "M12 4v11M7 10l5 5 5-5M5 20h14",
  plus: "M12 5v14M5 12h14",
  x: "M6 6l12 12M18 6L6 18",
  chevron: "M6 9l6 6 6-6",
  edit: "M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4",
  eye: "M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  lock: "M6 11h12v9H6zM8 11V8a4 4 0 1 1 8 0v3",
  shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3zM9 12l2 2 4-4",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  menu: "M5 12h.01M12 12h.01M19 12h.01",
  clock: "M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z",
  message: "M4 5h16v11H8l-4 4V5z",
  sparkles: "M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8L12 3zM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15z",
  doc: "M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6",
  list: "M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01",
  arrowLeft: "M19 12H5M11 6l-6 6 6 6",
  info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 8h.01",
} as const;
export type IconName = keyof typeof PATHS;

export function Icon({ name, className = "h-4 w-4" }: { name: IconName; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"
      strokeLinejoin="round" className={className} aria-hidden="true" focusable="false">
      <path d={PATHS[name]} />
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Buttons
// ---------------------------------------------------------------------------
type Variant = "primary" | "dark" | "secondary" | "ghost" | "danger";
const VARIANT: Record<Variant, string> = {
  primary: "bg-accent text-white hover:bg-accent-hover disabled:bg-accent/50",
  dark: "bg-ink text-white hover:bg-ink/85",
  secondary: "bg-white text-ink border border-line-strong hover:bg-bubble",
  ghost: "text-soft hover:bg-bubble hover:text-ink",
  danger: "text-must hover:bg-rose-50",
};

export function Button({
  children, onClick, variant = "secondary", icon, size = "md", type = "button", disabled, title, className = "", ariaLabel,
}: {
  children?: ReactNode; onClick?: () => void; variant?: Variant; icon?: IconName; size?: "sm" | "md";
  type?: "button" | "submit"; disabled?: boolean; title?: string; className?: string; ariaLabel?: string;
}) {
  const sizing = size === "sm" ? "h-8 px-2.5 text-[13px] gap-1.5" : "h-10 px-4 text-sm gap-2";
  return (
    <button type={type} onClick={onClick} disabled={disabled} title={title} aria-label={ariaLabel}
      className={`inline-flex items-center justify-center rounded-xl font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed ${sizing} ${VARIANT[variant]} ${className}`}>
      {icon && <Icon name={icon} className={size === "sm" ? "h-3.5 w-3.5" : "h-4 w-4"} />}
      {children}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Status badge: colour + icon + word, so it works without colour too
// ---------------------------------------------------------------------------
export const STATUS_STYLE: Record<Status, { cls: string; icon: IconName }> = {
  confirmed: { cls: "bg-ok-bg text-ok-fg border-ok-line", icon: "check" },
  unclear: { cls: "bg-ask-bg text-ask-fg border-ask-line", icon: "question" },
  missing: { cls: "bg-gap-bg text-gap-fg border-gap-line border-dashed", icon: "minus" },
};

export function StatusBadge({ status, byUser = false }: { status: Status; byUser?: boolean }) {
  const s = STATUS_STYLE[status];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${s.cls}`}>
      <Icon name={s.icon} className="h-3 w-3" />
      {byUser ? "Confirmed by you" : STATUS[status].label}
    </span>
  );
}

export function Tag({ children, tone = "slate" }: { children: ReactNode; tone?: "slate" | "red" | "amber" | "sky" }) {
  const cls = {
    slate: "bg-bubble text-soft",
    red: "bg-rose-50 text-must",
    amber: "bg-ask-bg text-ask-fg",
    sky: "bg-accent-soft text-accent",
  }[tone];
  return <span className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-medium ${cls}`}>{children}</span>;
}

// ---------------------------------------------------------------------------
// Clipboard, download, toast
// ---------------------------------------------------------------------------
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
}

export function downloadText(fileName: string, text: string, mime = "text/markdown"): void {
  const url = URL.createObjectURL(new Blob([text], { type: `${mime};charset=utf-8` }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function useToast(): { toast: string | null; show: (message: string) => void } {
  const [toast, setToast] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback((message: string) => {
    setToast(message);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), 3200);
  }, []);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return { toast, show };
}

export function Toast({ message }: { message: string | null }) {
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-4">
      {message && (
        <div className="pointer-events-auto max-w-xl rounded-xl bg-ink px-4 py-2.5 text-sm text-white shadow-lg">{message}</div>
      )}
    </div>
  );
}

/** Close a popover when the user clicks elsewhere or presses Escape. */
export function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) close(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open, close]);
  return ref;
}
