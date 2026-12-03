import { ZoneNotFoundError } from "../../../domain/errors";
import { ensureSuccessfulResponse, type FetchFn } from "../../fetch";
import { createRateLimiter } from "./rate-limiter";

export interface BoundingBox {
  south: number;
  north: number;
  west: number;
  east: number;
}

export interface GeocodedPoint {
  lat: number;
  lng: number;
  label: string;
}

interface NominatimResult {
  boundingbox?: string[];
  lat?: string;
  lon?: string;
  display_name?: string;
}

/** Resultado del buscador de lugares de Nominatim (búsqueda por tag). */
export interface NominatimPoi {
  osm_type?: "node" | "way" | "relation";
  osm_id?: number;
  lat?: string;
  lon?: string;
  name?: string;
  display_name?: string;
  address?: Record<string, string | undefined>;
  extratags?: Record<string, string>;
}

export interface NominatimClient {
  geocode(zone: string): Promise<BoundingBox>;
  geocodePoint(address: string): Promise<GeocodedPoint>;
  /**
   * Respaldo cuando Overpass está saturado: busca lugares por tag dentro de una
   * zona. Hace una request por filtro (respetando 1 req/s) y deduplica.
   */
  searchPois(tagFilters: readonly string[][], zone: string): Promise<NominatimPoi[]>;
}

export function createNominatimClient(options: {
  userAgent: string;
  baseUrl?: string;
  /** Nominatim público: máximo 1 request por segundo. */
  minIntervalMs?: number;
  fetchFn?: FetchFn;
}): NominatimClient {
  const baseUrl = options.baseUrl ?? "https://nominatim.openstreetmap.org";
  const fetchFn = options.fetchFn ?? fetch;
  // Un único limitador por cliente: OSM y /api/geocode comparten el mismo cliente.
  const rateLimit = createRateLimiter(options.minIntervalMs ?? 1000);

  async function search(query: string): Promise<NominatimResult[]> {
    await rateLimit();

    const url = new URL("/search", baseUrl);
    url.searchParams.set("q", query);
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("limit", "1");

    const response = await fetchFn(url.toString(), {
      headers: { "User-Agent": options.userAgent },
    });
    ensureSuccessfulResponse(response, "osm");
    return (await response.json()) as NominatimResult[];
  }

  async function searchByTag(key: string, value: string, zone: string): Promise<NominatimPoi[]> {
    await rateLimit();

    const url = new URL("/search", baseUrl);
    url.searchParams.set("q", `[${key}=${value}] in ${zone}`);
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("limit", "50");
    url.searchParams.set("extratags", "1");
    url.searchParams.set("addressdetails", "1");

    const response = await fetchFn(url.toString(), {
      headers: { "User-Agent": options.userAgent },
    });
    ensureSuccessfulResponse(response, "osm");
    return (await response.json()) as NominatimPoi[];
  }

  return {
    async geocode(zone) {
      const box = (await search(zone))[0]?.boundingbox;
      if (!box || box.length !== 4) {
        throw new ZoneNotFoundError(zone);
      }

      const [south, north, west, east] = box.map(Number);
      if ([south, north, west, east].some((value) => !Number.isFinite(value))) {
        throw new ZoneNotFoundError(zone);
      }
      return { south, north, west, east };
    },

    async geocodePoint(address) {
      const first = (await search(address))[0];
      if (!first || first.lat === undefined || first.lon === undefined) {
        throw new ZoneNotFoundError(address);
      }

      const lat = Number(first.lat);
      const lng = Number(first.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        throw new ZoneNotFoundError(address);
      }
      return { lat, lng, label: first.display_name ?? address };
    },

    async searchPois(tagFilters, zone) {
      const found = new Map<string, NominatimPoi>();

      for (const filter of tagFilters) {
        const [key, value, ...extras] = filter;
        const results = await searchByTag(key, value, zone);

        for (const poi of results) {
          if (!matchesExtras(poi, extras)) continue;
          if (!poi.osm_type || poi.osm_id === undefined) continue;
          found.set(`${poi.osm_type}/${poi.osm_id}`, poi);
        }
      }

      return [...found.values()];
    },
  };
}

/** Aplica los selectores extra del diccionario (p. ej. sport=soccer|football). */
function matchesExtras(poi: NominatimPoi, extras: readonly string[]): boolean {
  return extras.every((token) => {
    const separator = token.indexOf("=");
    const key = separator === -1 ? token : token.slice(0, separator);
    const actual = poi.extratags?.[key];
    if (!actual) return false;
    if (separator === -1) return true;

    const allowed = token.slice(separator + 1).split("|");
    const actualValues = actual.split(";").map((value) => value.trim());
    return allowed.some((value) => actualValues.includes(value));
  });
}
