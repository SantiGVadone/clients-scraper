import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { RouteResult } from "../types";

const fallbackColors = ["#2e5aac", "#d3543a", "#2f8f6b", "#7a4fb3"];

/** Leaflet imperativo: sin wrapper de React ni librerías extra. */
export function RouteMap({
  result,
  visitedIds,
}: {
  result: RouteResult;
  visitedIds: readonly string[];
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const lastResultRef = useRef<RouteResult | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;

    const map = L.map(containerRef.current, { scrollWheelZoom: false });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);

    mapRef.current = map;
    layerRef.current = L.layerGroup().addTo(map);

    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    const points: L.LatLng[] = [L.latLng(result.origin.lat, result.origin.lng)];
    const palette = [1, 2, 3, 4].map((number) => {
      const token = getComputedStyle(document.documentElement)
        .getPropertyValue(`--line-${number}`)
        .trim();
      return token || fallbackColors[number - 1];
    });
    const chunkForStop = (stopNumber: number): number => {
      const index = result.chunks.findIndex(
        (chunk) => stopNumber >= chunk.fromStop && stopNumber <= chunk.toStop,
      );
      return index === -1 ? 0 : index % 4;
    };

    L.marker(points[0], {
      icon: L.divIcon({
        className: "origin-marker",
        html: "O",
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      }),
    })
      .bindPopup("Salida")
      .addTo(layer);

    for (const stop of result.ordered) {
      const position = L.latLng(stop.coordinate.lat, stop.coordinate.lng);
      const chunk = chunkForStop(stop.stop);
      const visited = visitedIds.includes(stop.place.id);
      L.marker(position, {
        icon: L.divIcon({
          className: `stop-marker chunk-${chunk}${visited ? " is-visited" : ""}`,
          html: String(stop.stop),
          iconSize: [24, 24],
          iconAnchor: [12, 12],
        }),
      })
        .bindPopup(`${stop.stop}. ${stop.place.name}${visited ? " (recorrida)" : ""}`)
        .addTo(layer);
      points.push(position);
    }

    if (result.chunks.length > 0 && points.length > 1) {
      for (const [index, chunk] of result.chunks.entries()) {
        const segment = points.slice(chunk.fromStop - 1, chunk.toStop + 1);
        if (segment.length < 2) continue;
        L.polyline(segment, { color: palette[index % palette.length], weight: 4 }).addTo(layer);
      }
    } else if (points.length > 1) {
      L.polyline(points, { color: palette[0], weight: 4 }).addTo(layer);
    }

    if (result.destination) {
      const destination = L.latLng(result.destination.lat, result.destination.lng);
      L.marker(destination, {
        icon: L.divIcon({
          className: "destination-marker",
          html: "L",
          iconSize: [24, 24],
          iconAnchor: [12, 12],
        }),
      })
        .bindPopup("Llegada")
        .addTo(layer);
      const ink = getComputedStyle(document.documentElement).getPropertyValue("--ink").trim() || "#152033";
      L.polyline([points[points.length - 1], destination], {
        color: ink,
        weight: 4,
        dashArray: "6 6",
      }).addTo(layer);
      points.push(destination);
    }

    if (lastResultRef.current !== result) {
      if (points.length > 1) {
        map.fitBounds(L.latLngBounds(points), { padding: [30, 30], maxZoom: 15 });
      } else {
        map.setView(points[0], 15);
      }
      lastResultRef.current = result;
    }
    map.invalidateSize();
  }, [result, visitedIds]);

  return (
    <section className="map-panel" aria-labelledby="map-title">
      <h3 id="map-title">Mapa del recorrido</h3>
      <div
        ref={containerRef}
        className="route-map"
        role="img"
        aria-label="Mapa del recorrido con salida, paradas numeradas por tramo y llegada"
      />
    </section>
  );
}
