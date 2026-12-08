"use client";

import {useState} from "react";

export type NoticeValue = {kind: "ok" | "error"; text: string} | null;

// Resultado de una acción, anunciado por lectores de pantalla.
export function Notice({value, onDismiss}: {value: NoticeValue; onDismiss: () => void}) {
  if (!value) return <div aria-live="polite" className="sr-only" />;
  return (
    <div className={`notice notice-${value.kind}`} role={value.kind === "error" ? "alert" : "status"}>
      <span>{value.text}</span>
      <button type="button" className="link-button" onClick={onDismiss}>Cerrar aviso</button>
    </div>
  );
}

export function useNotice() {
  const [notice, setNotice] = useState<NoticeValue>(null);
  return {
    notice,
    ok: (text: string) => setNotice({kind: "ok", text}),
    fail: (text: string) => setNotice({kind: "error", text}),
    clear: () => setNotice(null),
  };
}
