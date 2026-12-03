import { ProviderUnavailableError, QuotaExceededError } from "../../../domain/errors";
import type { FetchFn } from "../../fetch";
import type { BoundingBox } from "./nominatim-client";

export interface OverpassElement {
  type: "node" | "way" | "relation";
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

export interface OverpassResponse {
  elements: OverpassElement[];
}

export interface OverpassClient {
  query(bbox: BoundingBox, tagFilters: readonly string[][]): Promise<OverpassResponse>;
}

/**
 * Instancias públicas de Overpass. La principal se satura seguido (devuelve
 * 502 "at capacity"), así que se prueban espejos antes de rendirse.
 */
export const DEFAULT_OVERPASS_ENDPOINTS: readonly string[] = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];

/** Estados transitorios: vale la pena reintentar contra otro endpoint. */
const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);

/** Cuánto se evita un endpoint que acaba de fallar. */
const ENDPOINT_COOLDOWN_MS = 60_000;

class OverpassAttemptError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
    readonly rateLimited = false,
    readonly timedOut = false,
  ) {
    super(message);
    this.name = "OverpassAttemptError";
  }
}

/** Convierte ["leisure", "pitch", "sport=soccer|football"] en clauses de Overpass. */
export function buildOverpassQuery(bbox: BoundingBox, tagFilters: readonly string[][]): string {
  const area = `${bbox.south},${bbox.west},${bbox.north},${bbox.east}`;
  const clauses = tagFilters.map((filter) => {
    const [key, value, ...extras] = filter;
    const selectors = [`["${key}"="${value}"]`, ...extras.map(toExtraSelector)];
    return `  nwr${selectors.join("")}(${area});`;
  });

  return `[out:json][timeout:25];\n(\n${clauses.join("\n")}\n);\nout center tags;`;
}

function toExtraSelector(token: string): string {
  const separator = token.indexOf("=");
  if (separator === -1) return `["${token}"]`;

  const key = token.slice(0, separator);
  const values = token.slice(separator + 1).split("|");
  if (values.length === 1) return `["${key}"="${values[0]}"]`;
  return `["${key}"~"^(${values.join("|")})$"]`;
}

export function createOverpassClient(options: {
  /** Endpoint único (compatibilidad). */
  endpoint?: string;
  /** Lista de endpoints a probar en orden; por defecto, las instancias públicas. */
  endpoints?: readonly string[];
  userAgent?: string;
  fetchFn?: FetchFn;
  /** Tiempo máximo por intento antes de pasar al siguiente endpoint. */
  timeoutMs?: number;
  /** Cuántas vueltas completas se dan a la lista de endpoints. */
  maxRounds?: number;
  /** Espera base entre vueltas (se duplica en cada vuelta). */
  retryDelayMs?: number;
}): OverpassClient {
  const endpoints =
    options.endpoints ??
    (options.endpoint ? [options.endpoint] : DEFAULT_OVERPASS_ENDPOINTS);
  const fetchFn = options.fetchFn ?? fetch;
  const timeoutMs = options.timeoutMs ?? 12_000;
  // Una sola vuelta: si ningún endpoint responde rápido, el provider usa
  // Nominatim como respaldo en lugar de hacer esperar al usuario.
  const maxRounds = options.maxRounds ?? 1;
  const retryDelayMs = options.retryDelayMs ?? 1_000;

  /** Evita volver a pegarle enseguida a un endpoint que acaba de fallar. */
  const cooldowns = new Map<string, number>();

  async function queryOnce(
    endpoint: string,
    bbox: BoundingBox,
    tagFilters: readonly string[][],
  ): Promise<OverpassResponse> {
    const body = new URLSearchParams({ data: buildOverpassQuery(bbox, tagFilters) });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetchFn(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
          ...(options.userAgent ? { "User-Agent": options.userAgent } : {}),
        },
        body: body.toString(),
        signal: controller.signal,
      });

      if (!response.ok) {
        const detail = await response.text().catch(() => "");
        const summary = detail.replace(/\s+/g, " ").trim().slice(0, 160);
        throw new OverpassAttemptError(
          `HTTP ${response.status} desde ${endpoint}${summary ? `: ${summary}` : ""}`,
          RETRYABLE_STATUSES.has(response.status),
          response.status === 429,
        );
      }

      const payload = (await response.json()) as Partial<OverpassResponse>;
      if (!Array.isArray(payload.elements)) {
        throw new OverpassAttemptError(
          `Respuesta de ${endpoint} sin elementos`,
          true,
        );
      }
      return { elements: payload.elements };
    } catch (error) {
      if (error instanceof OverpassAttemptError) throw error;
      const reason = error instanceof Error ? error.message : String(error);
      const timedOut = error instanceof Error && error.name === "AbortError";
      throw new OverpassAttemptError(
        `No se pudo consultar ${endpoint}: ${reason}`,
        true,
        false,
        timedOut,
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async function query(
    bbox: BoundingBox,
    tagFilters: readonly string[][],
  ): Promise<OverpassResponse> {
    let lastError: unknown;
    let sawRateLimit = false;
    let stopRetrying = false;

    for (let round = 0; round < maxRounds; round += 1) {
      const now = Date.now();
      const candidates = endpoints.filter((endpoint) => (cooldowns.get(endpoint) ?? 0) <= now);

      // Todos los endpoints fallaron hace poco: no se insiste para no castigar
      // a los servidores públicos. El provider usará el respaldo.
      if (candidates.length === 0) {
        throw new ProviderUnavailableError("osm", {
          cause: new Error("Todos los endpoints de Overpass están en espera por fallas recientes"),
          hint: "El servicio de Overpass está saturado; probá de nuevo en unos segundos.",
        });
      }

      for (const endpoint of candidates) {
        try {
          return await queryOnce(endpoint, bbox, tagFilters);
        } catch (error) {
          lastError = error;
          const attempt = error instanceof OverpassAttemptError ? error : undefined;
          sawRateLimit ||= attempt?.rateLimited ?? false;
          cooldowns.set(endpoint, Date.now() + ENDPOINT_COOLDOWN_MS);
          // Un timeout indica un servicio lento: no conviene encadenar más
          // esperas, el provider tiene un respaldo más rápido.
          if (attempt?.timedOut || (attempt && !attempt.retryable)) {
            stopRetrying = true;
            break;
          }
        }
      }

      if (stopRetrying || round === maxRounds - 1) break;
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs * 2 ** round));
    }

    if (sawRateLimit) {
      throw new QuotaExceededError("osm");
    }

    const detail = lastError instanceof Error ? lastError.message : String(lastError);
    throw new ProviderUnavailableError("osm", {
      cause: new Error(detail),
      hint: "El servicio de Overpass está saturado; probá de nuevo en unos segundos.",
    });
  }

  return { query };
}
