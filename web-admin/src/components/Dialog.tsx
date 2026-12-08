"use client";

import {useEffect, useId, useRef, useState, type FormEvent, type ReactNode} from "react";
import {reasonErrors} from "@/lib/validation";

type DialogProps = {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
};

// Diálogo modal accesible: foco inicial adentro, Escape cierra, el foco vuelve al origen
// y el fondo queda inerte mientras está abierto.
export function Dialog({title, onClose, children, footer}: DialogProps) {
  const titleId = useId();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const first = ref.current?.querySelector<HTMLElement>("input, textarea, select, button");
    first?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key === "Tab" && ref.current) {
        const items = [...ref.current.querySelectorAll<HTMLElement>("input, textarea, select, button, a[href]")].filter((item) => !item.hasAttribute("disabled"));
        if (!items.length) return;
        const [start, end] = [items[0], items[items.length - 1]];
        if (event.shiftKey && document.activeElement === start) {
          event.preventDefault();
          end.focus();
        } else if (!event.shiftKey && document.activeElement === end) {
          event.preventDefault();
          start.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      previous?.focus();
    };
  }, [onClose]);
  return (
    <div className="dialog-backdrop">
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} ref={ref}>
        <h2 id={titleId}>{title}</h2>
        {children}
        {footer ? <div className="dialog-actions">{footer}</div> : null}
      </div>
    </div>
  );
}

type ReasonProps = {
  title: string;
  description?: string;
  // Ayuda bajo el campo, por ejemplo pedir que no se escriban nombres.
  hint?: string;
  actionLabel: string;
  danger?: boolean;
  onConfirm: (reason: string) => Promise<void>;
  onClose: () => void;
};

// Resolver, cancelar, revocar o marcar revisado exigen un motivo (ADR-015 y ADR-016).
export function ReasonDialog({title, description, hint, actionLabel, danger = false, onConfirm, onClose}: ReasonProps) {
  const fieldId = useId();
  const errorId = useId();
  const hintId = useId();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    const problems = reasonErrors(reason);
    if (problems.length) {
      setError(problems[0]);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onConfirm(reason.trim());
      onClose();
    } catch (caught) {
      setError((caught as Error).message || "No se pudo completar la acción.");
      setBusy(false);
    }
  }
  return (
    <Dialog title={title} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        {description ? <p>{description}</p> : null}
        <label htmlFor={fieldId}>Motivo (obligatorio)</label>
        <textarea
          id={fieldId}
          value={reason}
          maxLength={240}
          rows={3}
          required
          aria-invalid={Boolean(error)}
          aria-describedby={[hint ? hintId : "", error ? errorId : ""].filter(Boolean).join(" ") || undefined}
          onChange={(event) => setReason(event.target.value)}
        />
        {hint ? <p id={hintId} className="hint">{hint}</p> : null}
        {error ? <p id={errorId} className="field-error" role="alert">{error}</p> : null}
        <div className="dialog-actions">
          <button type="button" className="button secondary" onClick={onClose} disabled={busy}>Volver</button>
          <button type="submit" className={`button ${danger ? "danger" : "primary"}`} disabled={busy}>
            {busy ? "Guardando…" : actionLabel}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
