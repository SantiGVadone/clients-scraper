import type { Coordinate, RouteStop } from "./types";

/**
 * Waze Deep Links solo aceptan un destino por URL (no hay waypoints), así que
 * el recorrido se navega parada por parada.
 * Docs: https://developers.google.com/waze/deeplinks
 */
export function buildWazeUrl(coordinate: Coordinate): string {
  const params = new URLSearchParams({
    ll: `${coordinate.lat},${coordinate.lng}`,
    navigate: "yes",
  });
  return `https://waze.com/ul?${params.toString()}`;
}

export interface WazeStopLink {
  stop: number;
  label: string;
  url: string;
}

/** Un enlace de Waze por cada parada, en el orden del recorrido. */
export function buildWazeStopLinks(stops: readonly RouteStop[]): WazeStopLink[] {
  return stops.map((stop) => ({
    stop: stop.stop,
    label: stop.place.name,
    url: buildWazeUrl(stop.coordinate),
  }));
}
