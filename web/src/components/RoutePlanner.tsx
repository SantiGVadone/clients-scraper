import type { GeocodedPlace, RouteMode } from "../types";

interface Props {
  address: string;
  origin: GeocodedPlace | null;
  destinationAddress: string;
  destination: GeocodedPlace | null;
  mode: RouteMode;
  geocoding: boolean;
  destinationGeocoding: boolean;
  planning: boolean;
  canPlan: boolean;
  onAddressChange: (value: string) => void;
  onGeocode: () => void;
  onDestinationAddressChange: (value: string) => void;
  onGeocodeDestination: () => void;
  onClearDestination: () => void;
  onModeChange: (value: RouteMode) => void;
  onPlan: () => void;
}

export function RoutePlanner({
  address,
  origin,
  destinationAddress,
  destination,
  mode,
  geocoding,
  destinationGeocoding,
  planning,
  canPlan,
  onAddressChange,
  onGeocode,
  onDestinationAddressChange,
  onGeocodeDestination,
  onClearDestination,
  onModeChange,
  onPlan,
}: Props) {
  return (
    <section className="route-setup" aria-labelledby="origin-title">
      <p className="eyebrow">Paso 3</p>
      <h2 id="origin-title">Definí salida y llegada</h2>
      <p className="hint">
        Elegí desde dónde salís. Si querés terminar en una zona o dirección puntual, cargala abajo;
        si no, el recorrido corta en la última parada.
      </p>

      <form
        className="route-origin"
        onSubmit={(event) => {
          event.preventDefault();
          onGeocode();
        }}
      >
        <label>
          Dirección de salida
          <input
            value={address}
            placeholder="Ej. Av. Libertador 1234, Merlo"
            onChange={(event) => onAddressChange(event.target.value)}
          />
        </label>
        <button type="submit" disabled={geocoding || !address.trim()}>
          {geocoding ? "Ubicando…" : "Usar dirección"}
        </button>
      </form>

      {geocoding && (
        <p className="hint" role="status">
          Buscando la dirección de salida…
        </p>
      )}

      {origin && (
        <p className="origin-confirmed" role="status">
          Origen confirmado: {origin.label}. Ya podés armar el recorrido.
        </p>
      )}

      <form
        className="route-destination"
        onSubmit={(event) => {
          event.preventDefault();
          onGeocodeDestination();
        }}
      >
        <label>
          ¿Dónde terminás? <span className="muted">(opcional)</span>
          <input
            value={destinationAddress}
            placeholder="Ej. Ituzaingó, Buenos Aires"
            onChange={(event) => onDestinationAddressChange(event.target.value)}
          />
        </label>
        <button type="submit" disabled={destinationGeocoding || !destinationAddress.trim()}>
          {destinationGeocoding ? "Ubicando…" : "Usar llegada"}
        </button>
      </form>

      {destinationGeocoding && (
        <p className="hint" role="status">
          Buscando el lugar de llegada…
        </p>
      )}

      {destination && (
        <div className="destination-confirmed" role="status">
          <p className="origin-confirmed">Llegada confirmada: {destination.label}.</p>
          <button type="button" className="button button--quiet button--compact" onClick={onClearDestination}>
            Quitar llegada
          </button>
        </div>
      )}

      <div className="route-actions">
        <label className="route-mode">
          Preparar enlaces para
          <select
            value={mode}
            onChange={(event) => onModeChange(event.target.value as RouteMode)}
          >
            <option value="mobile">Google Maps en celular (4 paradas por tramo)</option>
            <option value="desktop">Google Maps en computadora (10 paradas por tramo)</option>
          </select>
        </label>
        <button type="button" onClick={onPlan} disabled={!origin || !canPlan || planning}>
          {planning ? "Calculando…" : "Armar recorrido"}
        </button>
      </div>
    </section>
  );
}
