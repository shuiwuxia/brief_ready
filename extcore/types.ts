// Shared by the Chrome extension and by the in-app practice pages. No framework, no extension APIs.
import type { AuditApiResponse } from "../app/api/audit/handler";
import type { ScopeApiResponse } from "../scope/handler";
import type { ScopeCheckResult, ScopeLock } from "../scope/types";

/** Where the panel is running. It never reads the page; the label is only used in the panel's wording. */
export interface Site {
  id: "gmail" | "whatsapp" | "practice-mail" | "practice-chat";
  /** "Gmail", "WhatsApp Web", "the practice mailbox" */
  label: string;
}

export interface PanelApi {
  audit(text: string): Promise<AuditApiResponse>;
  scopeCheck(lock: ScopeLock, message: string): Promise<ScopeApiResponse>;
}

export interface ThreadState {
  lock?: ScopeLock;
  checks: { at: number; message: string; result: ScopeCheckResult }[];
}

export interface PanelStore {
  get(key: string): Promise<ThreadState | null>;
  set(key: string, state: ThreadState): Promise<void>;
}
