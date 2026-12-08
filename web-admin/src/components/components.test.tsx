import {render, screen} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {AsyncState} from "./AsyncState";
import {DeviceStateBadge, DispatchBadge, LevelBadge, StateBadge} from "./Badges";
import {ReasonDialog} from "./Dialog";

describe("insignias: el nivel y el estado siempre llevan texto", () => {
  it("hace visible el despacho vencido sin ocultar el estado de atención", () => {
    const {rerender} = render(<><StateBadge estado="ACKNOWLEDGED" /><DispatchBadge status="DESPACHO_VENCIDO" /></>);
    expect(screen.getByText("Atendida")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Despacho vencido");
    rerender(<DispatchBadge status="COMPLETED" />);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
  it("muestra número y nombre del nivel, y la escalada", () => {
    render(<LevelBadge nivel="2" efectivo="3" />);
    expect(screen.getByText(/Urgente/)).toHaveTextContent("Urgente (nivel 2), escalada a 3");
    expect(screen.getByText(/Urgente/)).toBeInTheDocument();
    expect(screen.getByText(/escalada a 3/)).toBeInTheDocument();
  });

  it("traduce el estado del incidente y del botón", () => {
    render(<><StateBadge estado="ACKNOWLEDGED" /><DeviceStateBadge estado="revisar" conectado={false} /></>);
    expect(screen.getByText("Atendida")).toBeInTheDocument();
    expect(screen.getByText(/En revisión, sin señal/)).toBeInTheDocument();
  });
});

describe("estados de carga, vacío y error", () => {
  it("anuncia la carga con role=status", () => {
    render(<AsyncState loading error={null}>contenido</AsyncState>);
    expect(screen.getByRole("status")).toHaveTextContent("Cargando");
    expect(screen.queryByText("contenido")).not.toBeInTheDocument();
  });

  it("anuncia el error con role=alert", () => {
    render(<AsyncState loading={false} error="Sin conexión">contenido</AsyncState>);
    expect(screen.getByRole("alert")).toHaveTextContent("Sin conexión");
  });

  it("muestra el vacío y luego el contenido", () => {
    const {rerender} = render(<AsyncState loading={false} error={null} empty emptyText="No hay alertas activas.">contenido</AsyncState>);
    expect(screen.getByText("No hay alertas activas.")).toBeInTheDocument();
    rerender(<AsyncState loading={false} error={null}>contenido</AsyncState>);
    expect(screen.getByText("contenido")).toBeInTheDocument();
  });
});

describe("diálogo de motivo (ADR-015 y ADR-016)", () => {
  it("exige un motivo antes de confirmar y luego lo entrega sin espacios", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();
    render(<ReasonDialog title="Resolver alerta" actionLabel="Resolver" onConfirm={onConfirm} onClose={onClose} />);
    expect(screen.getByRole("dialog", {name: "Resolver alerta"})).toBeInTheDocument();
    expect(screen.getByLabelText(/Motivo/)).toHaveFocus();
    await user.click(screen.getByRole("button", {name: "Resolver"}));
    expect(screen.getByRole("alert")).toHaveTextContent("al menos 3 caracteres");
    expect(onConfirm).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText(/Motivo/), "  Atendido en sala  ");
    await user.click(screen.getByRole("button", {name: "Resolver"}));
    expect(onConfirm).toHaveBeenCalledWith("Atendido en sala");
    expect(onClose).toHaveBeenCalled();
  });

  it("muestra el error del servidor y no se cierra", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<ReasonDialog title="Cancelar alerta" actionLabel="Cancelar alerta" onConfirm={() => Promise.reject(new Error("La alerta ya no puede cancelarse."))} onClose={onClose} />);
    await user.type(screen.getByLabelText(/Motivo/), "Prueba");
    await user.click(screen.getByRole("button", {name: "Cancelar alerta"}));
    expect(await screen.findByRole("alert")).toHaveTextContent("ya no puede cancelarse");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("Escape cierra el diálogo", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<ReasonDialog title="Revocar" actionLabel="Revocar" onConfirm={vi.fn()} onClose={onClose} />);
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalled();
  });
});
