import type { Coordinate } from "../../domain/coordinates";
import type { RouteStop } from "../../domain/route";

export type RouteMode = "mobile" | "desktop";

/**
 * Google Maps URLs (docs vigentes, nov 2026): hasta 3 waypoints en navegadores
 * móviles y 9 en el resto; cada URL admite como máximo 2.048 caracteres.
 * El último punto del tramo va como `destination`, no como waypoint.
 */
export const CHUNK_SIZE: Record<RouteMode, number> = {
  mobile: 4,
  desktop: 10,
};

const MAX_URL_LENGTH = 2048;

export interface RouteLinksOptions {
  /** Llegada elegida por el usuario: se encadena como último punto del recorrido. */
  destination?: Coordinate;
  maxUrlLength?: number;
}

export interface RouteChunk {
  index: number;
  fromStop: number;
  toStop: number;
  label: string;
  url: string;
}

export interface RouteLinksResult {
  chunks: RouteChunk[];
  warnings: string[];
}

interface Target {
  coordinate: Coordinate;
  /** `undefined` para la llegada elegida por el usuario. */
  stop?: number;
}

/** Tramos encadenados: el origen del tramo k es el último punto del anterior. */
export function buildRouteLinks(
  origin: Coordinate,
  ordered: readonly RouteStop[],
  mode: RouteMode,
  options: RouteLinksOptions = {},
): RouteLinksResult {
  const size = CHUNK_SIZE[mode];
  const maxUrlLength = options.maxUrlLength ?? MAX_URL_LENGTH;
  const targets: Target[] = ordered.map((stop) => ({
    coordinate: stop.coordinate,
    stop: stop.stop,
  }));
  if (options.destination && ordered.length > 0) {
    targets.push({ coordinate: options.destination });
  }

  const chunks: RouteChunk[] = [];
  const warnings: string[] = [];

  for (let start = 0; start < targets.length; start += size) {
    const slice = targets.slice(start, start + size);
    const end = slice[slice.length - 1];
    const from = start === 0 ? origin : targets[start - 1].coordinate;

    const params = new URLSearchParams({
      api: "1",
      origin: `${from.lat},${from.lng}`,
      destination: `${end.coordinate.lat},${end.coordinate.lng}`,
      travelmode: "driving",
    });
    const waypoints = slice
      .slice(0, -1)
      .map((target) => `${target.coordinate.lat},${target.coordinate.lng}`)
      .join("|");
    if (waypoints) params.set("waypoints", waypoints);

    const stopsInChunk = slice.filter((target) => target.stop !== undefined);
    const firstStop = stopsInChunk[0]?.stop;
    const lastStop = stopsInChunk[stopsInChunk.length - 1]?.stop;
    const endsAtDestination = end.stop === undefined;
    const fromStop = firstStop ?? ordered[ordered.length - 1].stop;
    const toStop = lastStop ?? fromStop;
    const label =
      firstStop === undefined
        ? `Tramo ${chunks.length + 1}: de la parada ${fromStop} a la llegada`
        : endsAtDestination
          ? `Tramo ${chunks.length + 1}: paradas ${firstStop} a ${lastStop} y llegada`
          : `Tramo ${chunks.length + 1}: paradas ${firstStop} a ${lastStop}`;

    const url = `https://www.google.com/maps/dir/?${params.toString()}`;
    const index = chunks.length + 1;
    if (url.length > maxUrlLength) {
      warnings.push(
        `Tramo ${index}: la URL supera los ${maxUrlLength} caracteres permitidos por Google Maps.`,
      );
    }

    chunks.push({ index, fromStop, toStop, label, url });
  }

  return { chunks, warnings };
}
