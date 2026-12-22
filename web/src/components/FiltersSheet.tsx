import { useEffect, useRef, useState } from "react";
import type { FormState } from "../form";
import type { ProviderCapabilities } from "../types";
import { FiltersPanel } from "./FiltersPanel";

interface Props {
  open: boolean;
  form: FormState;
  capabilities: ProviderCapabilities;
  resultCount?: number;
  onApply: (draft: FormState) => void;
  onClose: () => void;
}

export function FiltersSheet({
  open,
  form,
  capabilities,
  resultCount,
  onApply,
  onClose,
}: Props) {
  const [draft, setDraft] = useState<FormState>(form);
  const sheetRef = useRef<HTMLElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  // Al abrir, se parte siempre de los filtros guardados: cancelar no deja rastro.
  useEffect(() => {
    if (open) {
      setDraft(form);
      closeButtonRef.current?.focus();
    }
  }, [open, form]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        onClose();
        return;
      }
      if (event.key !== "Tab" || !sheetRef.current) return;
      const focusables = sheetRef.current.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), select:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])',
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const update = <K extends keyof FormState>(key: K, value: FormState[K]): void => {
    setDraft((previous) => ({ ...previous, [key]: value }));
  };

  return (
    <div className={`sheet-layer${open ? " is-open" : ""}`} aria-hidden={!open} inert={!open}>
      <div className="sheet-backdrop" onClick={onClose} aria-hidden="true" />
      <section
        ref={sheetRef}
        className="filters-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="filters-sheet-title"
      >
        <header className="sheet-header">
          <div>
            <h2 id="filters-sheet-title">Filtros</h2>
            <p className="hint" aria-live="polite">
              {resultCount === undefined ? "Buscá para ver negocios" : `${resultCount} negocios`}
            </p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            className="button button--quiet button--compact sheet-close"
            onClick={onClose}
            aria-label="Cerrar filtros"
          >
            ×
          </button>
        </header>

        <FiltersPanel
          form={draft}
          capabilities={capabilities}
          onChange={update}
        />

        <footer className="sheet-actions">
          <button type="button" className="button button--quiet" onClick={onClose}>
            Cancelar
          </button>
          <button type="button" onClick={() => onApply(draft)}>
            Aceptar
          </button>
        </footer>
      </section>
    </div>
  );
}
