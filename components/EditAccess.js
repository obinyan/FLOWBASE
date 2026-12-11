"use client";

import { useEffect, useState } from "react";
import { getAccess, requestEditAccess } from "@/lib/backendSync";
import { confirmAction } from "@/components/ConfirmDialog";

/**
 * Who may change or delete records in the current workspace.
 *   owner / admin       -> everything
 *   member              -> add records; edit/delete only when an admin allows it
 *   viewer              -> read only
 */
export function useAccess() {
  const [access, setAccess] = useState(() => (typeof window !== "undefined" && window.__flowbaseAccess) || getAccess());
  useEffect(() => {
    const update = (event) => setAccess(event.detail || getAccess());
    setAccess(window.__flowbaseAccess || getAccess());
    window.addEventListener("flowbase:access-updated", update);
    return () => window.removeEventListener("flowbase:access-updated", update);
  }, []);
  const role = access.role || "owner";
  return {
    role,
    canEdit: Boolean(access.canEdit),
    canAdd: role !== "viewer",
    isAdmin: role === "owner" || role === "admin",
    isViewer: role === "viewer",
  };
}

/** Explain that editing is locked and offer to ask an admin. Returns a status message. */
export async function askForEditAccess(what = "this record") {
  const ok = await confirmAction({
    title: "You need edit access",
    message: `Only workspace admins can change or delete ${what}. Send the admins a request so they can give you edit access?`,
    confirmLabel: "Ask admin",
    tone: "neutral",
  });
  if (!ok) return "";
  try {
    const sent = await requestEditAccess(`They want to change ${what}.`);
    return sent === 0 ? "You already asked recently. An admin will see your request in their notifications." : "Request sent. An admin will see it in their notifications.";
  } catch (error) {
    return error.message || "The request could not be sent.";
  }
}
