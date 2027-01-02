import { createClient } from "@/lib/supabase/client";
import { preserveLocalAccount, resetBackendData } from "@/lib/backendSync";
import { exitLiveDemo, isLiveDemo } from "@/lib/supabase/demo";
import { flushOutbox, outboxState } from "@/lib/offlineOutbox";
import { confirmAction } from "@/components/ConfirmDialog";

// Remove every Flowbase value cached in this browser (so the next person who logs in
// on the same computer never sees the previous person's data).
export function clearLocalData() {
  if (typeof window === "undefined") return;
  resetBackendData();
  try {
    Object.keys(window.localStorage)
      .filter((key) => key.startsWith("flowbase:") && !key.startsWith("flowbase:account-backup:"))
      .forEach((key) => window.localStorage.removeItem(key));
  } catch {}
}

// Call this from a "Log out" button.
export async function signOutAndClear() {
  // In the public live demo, "Log out" simply leaves the demo.
  if (isLiveDemo()) { exitLiveDemo("/"); return; }
  // Changes made offline that haven't reached the server yet would be lost by logging out.
  if (outboxState().pending) {
    await flushOutbox();
    if (outboxState().pending) {
      const ok = await confirmAction({
        title: "Log out and lose unsaved changes?",
        message: "Some changes you made offline haven't reached Flowbase yet. Connect to the internet and wait a moment to save them, or log out anyway and lose them.",
        confirmLabel: "Log out anyway", tone: "danger",
      });
      if (!ok) return;
    }
  }
  const supabase = createClient();
  const ownerId = window.localStorage.getItem("flowbase:cache-owner");
  if (ownerId) preserveLocalAccount(ownerId);
  resetBackendData();
  await supabase.auth.signOut();
  clearLocalData();
  try { await caches.delete("flowbase-pages-v1"); } catch {}   // pages kept for offline use belong to this person
  window.location.assign("/login");
}
