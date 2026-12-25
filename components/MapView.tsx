"use client";

import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { MapContainer, Marker, Polyline, Popup, TileLayer, useMap } from "react-leaflet";
import { useEffect } from "react";
import type { Place } from "@/lib/types";

function icon(color: string, label = "") {
  return L.divIcon({
    className: "",
    html: `<div class="pin" style="background:${color}">${label}</div>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
  });
}

const ICON = {
  event: icon("#e8590c"),
  spot: icon("#1c7ed6"),
  food: icon("#f08c00"),
  origin: icon("#2b8a3e", "起"),
};

function Fly({ center, line }: { center: [number, number]; line: [number, number][] }) {
  const map = useMap();
  const key = JSON.stringify(line);
  useEffect(() => {
    // 有行程時縮放到整條路線，否則飛到縣市中心
    if (line.length > 1) map.fitBounds(L.latLngBounds(line), { padding: [40, 40] });
    else map.flyTo(center, 13, { duration: 0.6 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [center, key, map]);
  return null;
}

export default function MapView(props: {
  center: [number, number];
  places: Place[];
  route: Place[];
  origin?: [number, number];
  onSelect: (p: Place) => void;
}) {
  const { center, places, route, origin, onSelect } = props;
  const order = new Map(route.map((p, i) => [p.id, i + 1]));
  const line: [number, number][] = [...(origin ? [origin] : []), ...route.map((p) => [p.lat, p.lon] as [number, number])];
  return (
    <MapContainer center={center} zoom={13} className="map">
      {/* 開發用 OSM 官方圖磚；正式上線請改用 OpenFreeMap 等允許大量使用的免費圖磚 */}
      <TileLayer
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
      />
      <Fly center={center} line={line} />
      {origin && <Marker position={origin} icon={ICON.origin} />}
      {places.map((p) => {
        const n = order.get(p.id);
        return (
          <Marker
            key={p.id}
            position={[p.lat, p.lon]}
            icon={n ? icon("#7048e8", String(n)) : ICON[p.kind]}
            zIndexOffset={n ? 1000 : 0}
            eventHandlers={{ click: () => onSelect(p) }}
          >
            <Popup>{p.name}</Popup>
          </Marker>
        );
      })}
      {line.length > 1 && <Polyline positions={line} pathOptions={{ color: "#7048e8", weight: 4, dashArray: "6 6" }} />}
    </MapContainer>
  );
}
