import type { Place } from "../types";

interface Props {
  places: readonly Place[];
  disabled: boolean;
  onRestore: (id: string) => void;
}

export function RemovedStops({ places, disabled, onRestore }: Props) {
  if (places.length === 0) return null;

  return (
    <section className="removed-stops" aria-labelledby="removed-title">
      <h3 id="removed-title">Sacadas del recorrido</h3>
      <p className="hint">No se borran: podés volver a ponerlas cuando quieras.</p>
      <ul className="removed-list">
        {places.map((place) => (
          <li key={place.id}>
            <span className="removed-name">{place.name}</span>
            <button
              type="button"
              className="button button--quiet button--compact"
              onClick={() => onRestore(place.id)}
              disabled={disabled}
            >
              Volver a poner
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
