"use client";

import { useState } from "react";
import { api } from "./api";

export function CallFocusButton({ notes, onRebuilt }: { notes: string; onRebuilt: (outline: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function rebuild() {
    setBusy(true);
    setMessage("");
    try {
      const result = await api<{ outline: string }>("/api/calls/rebuild", {
        method: "POST",
        body: JSON.stringify({ notes }),
      });
      onRebuilt(result.outline);
      setMessage("Your notes were rebuilt into a call outline. Check and edit it before the call.");
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <button type="button" className="secondary" onClick={rebuild} disabled={!notes.trim() || busy}>
        {busy ? "Rebuilding your prompt…" : "CallMate Rebuild"}
      </button>
      <span className={`small ${message.startsWith("Your notes") ? "muted" : message ? "error" : "muted"}`} style={{ marginLeft: 10 }} role="status">
        {message || "CallMate Rebuild expands your rough notes into an organized call outline. You can edit the result before starting the call."}
      </span>
    </div>
  );
}
