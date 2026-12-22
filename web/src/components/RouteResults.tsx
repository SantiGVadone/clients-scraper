import { useState } from "react";
import { buildWazeUrl, buildWazeStopLinks } from "../route-links";
import type { RouteResult } from "../types";

interface Props {
  result: RouteResult;
  destinationLabel?: string;
  visitedIds: readonly string[];
  selectedWithoutLocation: string[];
  onToggleVisited: (id: string) => void;
  onRemoveStop: (id: string) => void;
  onToggleWithoutLocation: (id: string) => void;
  planning: boolean;
}

type NavigationApp = "waze" | "google";

const formatKm = (km: number): string => `${km.toFixed(2).replace(".", ",")} km`;

export function RouteResults({
  result,
  destinationLabel,
  visitedIds,
  selectedWithoutLocation,
  onToggleVisited,
  onRemoveStop,
  onToggleWithoutLocation,
  planning,
}: Props) {
  const [navigationApp, setNavigationApp] = useState<NavigationApp>("waze");
  const wazeLinks = [
    ...buildWazeStopLinks(result.ordered),
    ...(result.destination
      ? [
          {
            stop: result.ordered.length + 1,
            label: destinationLabel ?? "Llegada",
            url: buildWazeUrl(result.destination),
          },
        ]
      : []),
  ];

  const chunkForStop = (stopNumber: number): number => {
    const index = result.chunks.findIndex(
      (chunk) => stopNumber >= chunk.fromStop && stopNumber <= chunk.toStop,
    );
    return index === -1 ? 0 : index % 4;
  };

  return (
    <section className="route-results" aria-labelledby="route-title">
      <header className="route-summary">
        <div>
          <p className="eyebrow">Recorrido listo</p>
          <h2 id="route-title">Tu ruta de visitas</h2>
        </div>
        <p className="distance">{formatKm(result.totalDistanceKm)}</p>
      </header>
      <p className="hint">
        Distancias en línea recta (aproximadas): no son distancias por calles ni tiempos de viaje.
        Tocá una parada para marcarla como recorrida o sacala con la cruz.
      </p>

      {result.ordered.length > 0 ? (
        <div className="journey-wrap">
          <svg
            className="scroll-line"
            viewBox="0 0 2 100"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path d="M1 0 L1 100" pathLength="100" vectorEffect="non-scaling-stroke" />
          </svg>
          <ol className="journey">
            <li className="station station--origin">
              <span className="station-dot" aria-hidden="true">
                O
              </span>
              <div className="station-info">
                <strong>Salida</strong>
                <span className="muted">
                  {result.origin.lat.toFixed(5)}, {result.origin.lng.toFixed(5)}
                </span>
              </div>
            </li>
            {result.ordered.map((stop) => {
              const visited = visitedIds.includes(stop.place.id);
              return (
                <li
                  className={`station chunk-${chunkForStop(stop.stop)}${visited ? " is-visited" : ""}`}
                  key={stop.place.id}
                >
                  <label className="station-check">
                    <input
                      type="checkbox"
                      checked={visited}
                      onChange={() => onToggleVisited(stop.place.id)}
                      aria-label={`${visited ? "Desmarcar" : "Marcar"} ${stop.place.name} como recorrida`}
                    />
                    <span className="station-dot" aria-hidden="true">
                      {stop.stop}
                    </span>
                  </label>
                  <div className="station-info">
                    <strong>{stop.place.name}</strong>
                    {stop.place.address && (
                      <span className="station-address">{stop.place.address}</span>
                    )}
                    <span className="muted">
                      {stop.stop === 1 ? "Desde la salida" : "Desde la parada anterior"}:{" "}
                      {formatKm(stop.distanceFromPreviousKm)}
                    </span>
                    {visited && <span className="visited-tag">Recorrida</span>}
                  </div>
                  <button
                    type="button"
                    className="station-remove"
                    onClick={() => onRemoveStop(stop.place.id)}
                    disabled={planning}
                    aria-label={`Sacar ${stop.place.name} del recorrido`}
                    title="Sacar del recorrido"
                  >
                    ×
                  </button>
                </li>
              );
            })}
            {result.destination && (
              <li className="station station--destination">
                <span className="station-dot" aria-hidden="true">
                  L
                </span>
                <div className="station-info">
                  <strong>Llegada</strong>
                  {destinationLabel ? (
                    <span className="station-address">{destinationLabel}</span>
                  ) : (
                    <span className="muted">
                      {result.destination.lat.toFixed(5)}, {result.destination.lng.toFixed(5)}
                    </span>
                  )}
                  {result.distanceToDestinationKm !== undefined && (
                    <span className="muted">
                      {result.ordered.length > 0 ? "Desde la última parada" : "Desde la salida"}:{" "}
                      {formatKm(result.distanceToDestinationKm)}
                    </span>
                  )}
                </div>
              </li>
            )}
          </ol>
        </div>
      ) : (
        <p className="hint">Ningún lugar con coordenadas para ordenar.</p>
      )}

      {result.warnings.length > 0 && (
        <div className="warnings">
          <strong>Tené en cuenta</strong>
          <ul>
            {result.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </div>
      )}

      {result.withoutLocation.length > 0 && (
        <section className="apart-stops" aria-labelledby="apart-title">
          <h3 id="apart-title">Visitar aparte</h3>
          <p className="hint">Sin coordenadas: quedan fuera de la ruta y podés tildarlos para anotarlos.</p>
          <ul className="apart-list">
            {result.withoutLocation.map((place) => {
              const label = place.address ? `${place.name} — ${place.address}` : place.name;
              return (
                <li key={place.id}>
                  <label className="inline">
                    <input
                      type="checkbox"
                      checked={selectedWithoutLocation.includes(place.id)}
                      onChange={() => onToggleWithoutLocation(place.id)}
                    />
                    {label}
                  </label>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {result.ordered.length > 0 && (
        <section className="chunk-section" aria-labelledby="chunks-title">
          <h3 id="chunks-title">Llevate el recorrido</h3>
          <div className="nav-switch" role="group" aria-label="Elegí la app de navegación">
            <button
              type="button"
              aria-pressed={navigationApp === "waze"}
              onClick={() => setNavigationApp("waze")}
            >
              Waze
            </button>
            <button
              type="button"
              aria-pressed={navigationApp === "google"}
              onClick={() => setNavigationApp("google")}
            >
              Google Maps
            </button>
          </div>

          {navigationApp === "waze" ? (
            <>
              <p className="hint">
                Waze navega a una parada por vez. Abrí la primera, y al llegar tocá la siguiente.
                {result.destination && " El último enlace te lleva a la llegada elegida."}
              </p>
              <div className="waze-links">
                {wazeLinks.map((link) => {
                  const isDestination =
                    result.destination !== undefined && link.stop === wazeLinks.length;
                  return (
                    <a
                      key={link.stop}
                      className={`chunk-link nav-stop-link ${isDestination ? "is-destination" : `chunk-${chunkForStop(link.stop)}`}`}
                      href={link.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <span>{isDestination ? "Llegada" : `Parada ${link.stop}`}</span>
                      <strong>{link.label}</strong>
                    </a>
                  );
                })}
              </div>
            </>
          ) : (
            <>
              <p className="hint">
                Cada tramo sale de la última parada del anterior. En celular van hasta 4 paradas
                por enlace; en computadora, hasta 10.
                {result.destination && " El recorrido termina en la llegada elegida."}
              </p>
              <div className="chunk-links">
                {result.chunks.map((chunk, index) => (
                  <a
                    key={chunk.index}
                    className={`chunk-link chunk-${index % 4}`}
                    href={chunk.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {chunk.label}
                  </a>
                ))}
              </div>
            </>
          )}
        </section>
      )}
    </section>
  );
}
