import type {ReactNode} from "react";

type Props = {
  loading: boolean;
  error: string | null;
  empty?: boolean;
  emptyText?: string;
  loadingText?: string;
  children?: ReactNode;
};

// Cada pantalla muestra explícitamente carga, error y vacío (Bloque F).
export function AsyncState({loading, error, empty = false, emptyText = "No hay datos para mostrar.", loadingText = "Cargando…", children}: Props) {
  if (loading) {
    return (
      <p className="state state-loading" role="status" aria-live="polite">
        <span className="spinner" aria-hidden="true" />
        {loadingText}
      </p>
    );
  }
  if (error) {
    return (
      <p className="state state-error" role="alert">
        <strong>No se pudo cargar.</strong> {error}
      </p>
    );
  }
  if (empty) return <p className="state state-empty">{emptyText}</p>;
  return <>{children}</>;
}
