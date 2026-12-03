import { describe, expect, it } from "vitest";
import {
  ProviderUnavailableError,
  QuotaExceededError,
  ZoneNotFoundError,
} from "../../src/domain/errors";
import { createNominatimClient } from "../../src/infrastructure/providers/osm/nominatim-client";
import {
  buildOverpassQuery,
  createOverpassClient,
} from "../../src/infrastructure/providers/osm/overpass-client";
import { getRubroTags, normalizarRubro } from "../../src/infrastructure/providers/osm/rubros";
import type { FetchFn } from "../../src/infrastructure/fetch";

const bbox = { south: -34.7, west: -58.95, north: -34.6, east: -58.9 };

describe("rubros OSM", () => {
  it("normaliza tildes, mayúsculas y espacios", () => {
    expect(normalizarRubro("  Cancha de Fútbol ")).toBe("cancha de futbol");
    expect(getRubroTags("Cancha de Fútbol")).toEqual([
      ["leisure", "pitch", "sport=soccer|football"],
      ["leisure", "sports_centre", "sport=soccer|football"],
    ]);
  });

  it("incluye los rubros pedidos y falla con lista si no existe", () => {
    for (const rubro of ["dentista", "farmacia", "restaurante", "gimnasio"]) {
      expect(getRubroTags(rubro).length).toBeGreaterThan(0);
    }
    expect(() => getRubroTags("panadería")).not.toThrow();
    expect(() => getRubroTags("rubro inventado")).toThrow(/Rubros disponibles/);
  });
});

describe("buildOverpassQuery", () => {
  it("arma nwr con bbox y out center tags", () => {
    const query = buildOverpassQuery(bbox, getRubroTags("dentista"));
    expect(query).toContain('nwr["amenity"="dentist"](-34.7,-58.95,-34.6,-58.9);');
    expect(query).toContain('nwr["healthcare"="dentist"]');
    expect(query.endsWith("out center tags;")).toBe(true);
  });

  it("convierte valores alternativos en regex", () => {
    const query = buildOverpassQuery(bbox, getRubroTags("cancha de futbol"));
    expect(query).toContain('["sport"~"^(soccer|football)$"]');
  });
});

describe("createNominatimClient", () => {
  it("geocodifica con User-Agent sin pegarle a la red", async () => {
    let requestedUrl = "";
    let userAgent: string | undefined;
    const fetchFn: FetchFn = async (url, init) => {
      requestedUrl = url;
      userAgent = (init?.headers as Record<string, string>)["User-Agent"];
      return Response.json([{ boundingbox: ["-34.7", "-34.6", "-58.95", "-58.9"] }]);
    };

    const client = createNominatimClient({
      userAgent: "ClientsScraper/0.1 (test@example.com)",
      minIntervalMs: 0,
      fetchFn,
    });
    expect(await client.geocode("Merlo, Buenos Aires")).toEqual(bbox);
    expect(requestedUrl).toContain("q=Merlo%2C+Buenos+Aires");
    expect(userAgent).toBe("ClientsScraper/0.1 (test@example.com)");
  });

  it("geocodifica una dirección a punto con label", async () => {
    const fetchFn: FetchFn = async () =>
      Response.json([
        { lat: "-34.658", lon: "-58.925", display_name: "Merlo, Buenos Aires, Argentina" },
      ]);
    const client = createNominatimClient({
      userAgent: "test",
      minIntervalMs: 0,
      fetchFn,
    });

    expect(await client.geocodePoint("Merlo, Buenos Aires")).toEqual({
      lat: -34.658,
      lng: -58.925,
      label: "Merlo, Buenos Aires, Argentina",
    });
  });

  it("busca POIs por tag, deduplica y aplica selectores extra", async () => {
    const requested: string[] = [];
    const fetchFn: FetchFn = async (url) => {
      requested.push(url);
      if (url.includes("amenity%3Ddentist")) {
        return Response.json([
          { osm_type: "node", osm_id: 1, name: "Dental", lat: "-34.6", lon: "-58.9" },
          { osm_type: "node", osm_id: 2, name: "Otra", lat: "-34.6", lon: "-58.9" },
        ]);
      }
      if (url.includes("healthcare%3Ddentist")) {
        return Response.json([
          { osm_type: "node", osm_id: 2, name: "Otra repetida", lat: "-34.6", lon: "-58.9" },
        ]);
      }
      return Response.json([
        { osm_type: "node", osm_id: 3, name: "Cancha", extratags: { sport: "soccer;basketball" } },
        { osm_type: "node", osm_id: 4, name: "Tenis", extratags: { sport: "tennis" } },
        { osm_type: "node", osm_id: 5, name: "Sin deporte" },
      ]);
    };
    const client = createNominatimClient({ userAgent: "test", minIntervalMs: 0, fetchFn });

    const dentists = await client.searchPois(
      [
        ["amenity", "dentist"],
        ["healthcare", "dentist"],
      ],
      "Merlo, Buenos Aires",
    );
    expect(dentists.map((poi) => poi.osm_id)).toEqual([1, 2]);
    expect(requested[0]).toContain("q=%5Bamenity%3Ddentist%5D+in+Merlo%2C+Buenos+Aires");

    const pitches = await client.searchPois(
      [["leisure", "pitch", "sport=soccer|football"]],
      "Merlo, Buenos Aires",
    );
    expect(pitches.map((poi) => poi.osm_id)).toEqual([3]);
  });

  it("traduce zona no encontrada y 429 a errores de dominio", async () => {
    const empty: FetchFn = async () => Response.json([]);
    const limited: FetchFn = async () => new Response("", { status: 429 });

    await expect(
      createNominatimClient({ userAgent: "test", minIntervalMs: 0, fetchFn: empty }).geocode("x"),
    ).rejects.toBeInstanceOf(ZoneNotFoundError);
    await expect(
      createNominatimClient({ userAgent: "test", minIntervalMs: 0, fetchFn: limited }).geocode("x"),
    ).rejects.toBeInstanceOf(QuotaExceededError);
  });
});

describe("createOverpassClient", () => {
  it("envía la query por POST y devuelve los elementos", async () => {
    let body = "";
    const fetchFn: FetchFn = async (_url, init) => {
      body = String(init?.body ?? "");
      return Response.json({ elements: [{ type: "node", id: 1, tags: { name: "A" } }] });
    };

    const client = createOverpassClient({ fetchFn });
    const result = await client.query(bbox, getRubroTags("dentista"));
    expect(result.elements).toHaveLength(1);
    expect(decodeURIComponent(body.replace(/\+/g, " "))).toContain("out center tags");
  });

  it("pasa al siguiente endpoint cuando el primero está saturado", async () => {
    const requested: string[] = [];
    const fetchFn: FetchFn = async (url) => {
      requested.push(url);
      if (url.includes("saturado")) {
        return new Response("# 502 Gateway Timeout: at capacity", { status: 502 });
      }
      return Response.json({ elements: [{ type: "node", id: 1 }] });
    };

    const client = createOverpassClient({
      endpoints: ["https://saturado.test/api/interpreter", "https://espejo.test/api/interpreter"],
      retryDelayMs: 0,
      fetchFn,
    });

    const result = await client.query(bbox, getRubroTags("dentista"));
    expect(result.elements).toHaveLength(1);
    expect(requested).toEqual([
      "https://saturado.test/api/interpreter",
      "https://espejo.test/api/interpreter",
    ]);
  });

  it("explica que Overpass está saturado cuando fallan todos los endpoints", async () => {
    const fetchFn: FetchFn = async () =>
      new Response("# 502 Gateway Timeout: at capacity", { status: 502 });

    const client = createOverpassClient({
      endpoints: ["https://uno.test/api/interpreter", "https://dos.test/api/interpreter"],
      maxRounds: 1,
      retryDelayMs: 0,
      fetchFn,
    });

    const error = await client
      .query(bbox, getRubroTags("dentista"))
      .catch((cause: unknown) => cause);

    expect(error).toBeInstanceOf(ProviderUnavailableError);
    expect((error as ProviderUnavailableError).message).toContain("saturado");
  });
});
