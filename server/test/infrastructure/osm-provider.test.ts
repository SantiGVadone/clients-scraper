import { describe, expect, it, vi } from "vitest";
import { ProviderUnavailableError } from "../../src/domain/errors";
import type { NominatimClient, NominatimPoi } from "../../src/infrastructure/providers/osm/nominatim-client";
import { createOsmProvider } from "../../src/infrastructure/providers/osm/osm-provider";
import type { OverpassClient } from "../../src/infrastructure/providers/osm/overpass-client";

const bbox = { south: -34.7, west: -58.95, north: -34.6, east: -58.9 };

function makeNominatim(pois: NominatimPoi[] = []): {
  client: NominatimClient;
  searchPois: ReturnType<typeof vi.fn>;
} {
  const searchPois = vi.fn(async () => pois);
  return {
    client: {
      geocode: vi.fn(async () => bbox),
      geocodePoint: vi.fn(),
      searchPois,
    },
    searchPois,
  };
}

describe("OsmProvider", () => {
  it("usa Overpass cuando responde", async () => {
    const { client: nominatim } = makeNominatim();
    const overpass: OverpassClient = {
      query: vi.fn(async () => ({
        elements: [
          { type: "node" as const, id: 1, lat: -34.65, lon: -58.92, tags: { name: "Dental" } },
        ],
      })),
    };
    const provider = createOsmProvider({ nominatim, overpass });

    const result = await provider.search({ query: "dentista", zone: "Merlo, Buenos Aires" });

    expect(result.places).toHaveLength(1);
    expect(result.places[0]).toMatchObject({ id: "osm:node/1", name: "Dental" });
    expect(result.cacheable).toBeUndefined();
    expect(result.warnings).toBeUndefined();
  });

  it("cae a Nominatim si Overpass está saturado", async () => {
    const { client: nominatim, searchPois } = makeNominatim([
      {
        osm_type: "node",
        osm_id: 2,
        lat: "-34.65",
        lon: "-58.92",
        name: "Dental Dos",
        address: { road: "San Martín", house_number: "123" },
        extratags: { phone: "+54 11 5555 5555" },
      },
    ]);
    const overpass: OverpassClient = {
      query: vi.fn(async () => {
        throw new ProviderUnavailableError("osm");
      }),
    };
    const provider = createOsmProvider({ nominatim, overpass });

    const result = await provider.search({ query: "dentista", zone: "Merlo, Buenos Aires" });

    expect(result.places).toHaveLength(1);
    expect(result.places[0]).toMatchObject({
      id: "osm:node/2",
      name: "Dental Dos",
      address: "San Martín 123",
      phone: "+54 11 5555 5555",
    });
    expect(result.warnings?.join(" ")).toContain("Nominatim");
    expect(result.cacheable).toBe(false);
    expect(searchPois).toHaveBeenCalledWith(
      [["amenity", "dentist"], ["healthcare", "dentist"]],
      "Merlo, Buenos Aires",
    );
  });

  it("no cae a Nominatim si la zona no existe", async () => {
    const { client: nominatim, searchPois } = makeNominatim();
    nominatim.geocode = vi.fn(async () => {
      throw new Error("zona inexistente");
    });
    const overpass: OverpassClient = { query: vi.fn() };
    const provider = createOsmProvider({ nominatim, overpass });

    await expect(
      provider.search({ query: "dentista", zone: "Narnia" }),
    ).rejects.toThrow("zona inexistente");
    expect(searchPois).not.toHaveBeenCalled();
  });
});
