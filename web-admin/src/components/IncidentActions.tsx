"use client";

import {useState} from "react";
import {ReasonDialog} from "./Dialog";
import {call, errorMessage} from "@/lib/data";
import {PENDING_STATES} from "@/lib/format";
import {canCloseIncidents} from "@/lib/permissions";
import {useSession} from "@/lib/session";

// ADR-016: el admin resuelve una alerta atendida y cancela una pendiente, siempre con motivo.
export function IncidentActions({incidentId, estado, onDone}: {incidentId: string; estado: string; onDone?: (text: string) => void}) {
  const {claims} = useSession();
  const [open, setOpen] = useState<"resolver" | "cancelar" | null>(null);
  if (!canCloseIncidents(claims)) return null;
  const canResolve = estado === "ACKNOWLEDGED";
  const canCancel = PENDING_STATES.includes(estado);
  if (!canResolve && !canCancel) return null;
  async function run(action: "resolver" | "cancelar", reason: string) {
    try {
      await call(action === "resolver" ? "resolverIncidenteV2" : "cancelarIncidenteV2", {incidentId, reason});
      onDone?.(action === "resolver" ? "Alerta resuelta." : "Alerta cancelada.");
    } catch (caught) {
      throw new Error(errorMessage(caught));
    }
  }
  return (
    <div className="row-actions">
      {canResolve ? <button type="button" className="button primary small" onClick={() => setOpen("resolver")}>Resolver</button> : null}
      {canCancel ? <button type="button" className="button secondary small" onClick={() => setOpen("cancelar")}>Cancelar alerta</button> : null}
      {open ? (
        <ReasonDialog
          title={open === "resolver" ? "Resolver alerta" : "Cancelar alerta"}
          description={open === "resolver" ? "Indica cómo se resolvió. Quedará en la auditoría del incidente." : "La alerta deja de estar activa y se avisa a los receptores."}
          hint="Con este texto se sabe qué tipo de situación fue. No escribas nombres de estudiantes."
          actionLabel={open === "resolver" ? "Resolver" : "Cancelar alerta"}
          danger={open === "cancelar"}
          onConfirm={(reason) => run(open, reason)}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </div>
  );
}
