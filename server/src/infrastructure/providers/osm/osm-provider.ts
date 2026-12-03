import type { PlacesProvider } from "../../../application/ports/places-provider";
import { ProviderUnavailableError, QuotaExceededError } from "../../../domain/errors";
import type { NominatimClient } from "./nominatim-client";
import type { OverpassClient } from "./overpass-client";
import { mapNominatimPois, mapOverpassElements } from "./osm-mapper";
import { getRubroTags } from "./rubros";

/** Los clientes se inyectan para compartir el rate limiter con /api/geocode. */
export function createOsmProvider(options: {
  nominatim: NominatimClient;
  overpass: OverpassClient;
}): PlacesProvider {
  return {
    name: "osm",
    capabilities: { reviews: false, rating: false },
    warnings: [
      "OSM no dispone de reseñas ni rating.",
      "En OSM, 'sin web' significa 'sin web registrada': el negocio podría tener sitio web.",
    ],

    async search({ query, zone }) {
      const tagFilters = getRubroTags(query);
      // El geocode es obligatorio: si Nominatim no encuentra la zona, no hay búsqueda.
      const bbox = await options.nominatim.geocode(zone);

      try {
        const elements = await options.overpass.query(bbox, tagFilters);
        return { places: mapOverpassElements(elements.elements) };
      } catch (error) {
        // Overpass público se satura seguido. Como respaldo, el buscador de
        // Nominatim (mismo origen de datos OSM) devuelve los POIs por tag.
        if (!(error instanceof ProviderUnavailableError || error instanceof QuotaExceededError)) {
          throw error;
        }

        const pois = await options.nominatim.searchPois(tagFilters, zone);
        return {
          places: mapNominatimPois(pois),
          warnings: [
            "Overpass estaba saturado: se usó el buscador de Nominatim, que puede devolver menos resultados.",
          ],
          cacheable: false,
        };
      }
    },
  };
}
