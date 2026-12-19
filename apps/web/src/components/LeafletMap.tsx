"use client";

import { useEffect, useMemo, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { MapLocation } from "@testvibe/core";

export const DEFAULT_MAP_TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";

export function resolveMapTileUrl(raw = process.env.NEXT_PUBLIC_MAP_TILE_URL): string {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed) return DEFAULT_MAP_TILE_URL;
  if (trimmed.startsWith("https://") || trimmed.startsWith("http://") || (trimmed.startsWith("/") && !trimmed.startsWith("//"))) {
    return trimmed;
  }
  return DEFAULT_MAP_TILE_URL;
}

export interface MapFocusTarget {
  latitude: number;
  longitude: number;
  nonce: number;
}

interface LeafletMapProps {
  locations: MapLocation[];
  onMarkerClick: (group: MapLocation[]) => void;
  focusTarget?: MapFocusTarget | null;
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
    : false;
}

function markerStyle(loc: MapLocation): { color: string; borderRadius: string; symbol: string } {
  if (loc.type === "naissance") {
    return { color: "#1d4ed8", borderRadius: "9999px", symbol: "●" };
  }
  if (loc.type === "mariage" || loc.type === "pacs" || loc.type === "union libre" || (loc.source === "union" && loc.type === "libre")) {
    return { color: "#047857", borderRadius: "4px", symbol: "◆" };
  }
  if (loc.type === "résidence") {
    return { color: "#b45309", borderRadius: "9999px", symbol: "▲" };
  }
  if (loc.type === "décès") {
    return { color: "#334155", borderRadius: "3px", symbol: "■" };
  }
  return { color: "#6d28d9", borderRadius: "9999px", symbol: "•" };
}

function createSingleMarkerIcon(loc: MapLocation): L.DivIcon {
  const style = markerStyle(loc);
  const isUnion = loc.type === "mariage" || loc.type === "pacs" || loc.type === "union libre" || (loc.source === "union" && loc.type === "libre");
  const svgShape = isUnion
    ? `<rect x="4" y="4" width="16" height="16" rx="3" transform="rotate(45 12 12)" fill="${style.color}" stroke="#ffffff" stroke-width="2" />`
    : loc.type === "décès"
      ? `<rect x="4" y="4" width="16" height="16" rx="2" fill="${style.color}" stroke="#ffffff" stroke-width="2" />`
      : loc.type === "résidence"
        ? `<polygon points="12,3 21,20 3,20" fill="${style.color}" stroke="#ffffff" stroke-width="2" stroke-linejoin="round" />`
        : `<circle cx="12" cy="12" r="9" fill="${style.color}" stroke="#ffffff" stroke-width="2" />`;
  return L.divIcon({
    className: "",
    html: `<span aria-hidden="true" style="display:flex;width:28px;height:28px;align-items:center;justify-content:center;cursor:pointer;filter:drop-shadow(0 1px 2px rgba(15,23,42,0.35))"><svg viewBox="0 0 24 24" width="24" height="24">${svgShape}</svg></span>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

function createClusterMarkerIcon(count: number): L.DivIcon {
  return L.divIcon({
    className: "",
    html: `<div style="background:#0f172a;color:#ffffff;border-radius:9999px;width:32px;height:32px;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:700;border:2px solid #ffffff;box-shadow:0 2px 4px rgba(15,23,42,0.35);cursor:pointer">${count}</div>`,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
  });
}

export function createMarkerTooltip(personName: string, place: string): HTMLElement {
  const tooltip = document.createElement("span");
  tooltip.textContent = `${personName} — ${place}`;
  return tooltip;
}

export default function LeafletMap({ locations, onMarkerClick, focusTarget = null }: LeafletMapProps) {
  const mapRef = useRef<L.Map | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const onMarkerClickRef = useRef(onMarkerClick);

  useEffect(() => {
    onMarkerClickRef.current = onMarkerClick;
  }, [onMarkerClick]);

  const groups = useMemo(() => {
    const map = new Map<string, MapLocation[]>();
    for (const loc of locations) {
      const key = `${loc.latitude.toFixed(5)},${loc.longitude.toFixed(5)}`;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(loc);
    }
    return map;
  }, [locations]);

  const bounds = useMemo(
    () => locations.map((location) => [location.latitude, location.longitude] as [number, number]),
    [locations],
  );

  useEffect(() => {
    if (!containerRef.current) return;
    if (!mapRef.current) {
      const reducedMotion = prefersReducedMotion();
      mapRef.current = L.map(containerRef.current, {
        attributionControl: false,
        zoomAnimation: !reducedMotion,
        fadeAnimation: !reducedMotion,
        markerZoomAnimation: !reducedMotion,
      });
      L.tileLayer(resolveMapTileUrl(), {
        maxZoom: 19,
      }).addTo(mapRef.current);
    }

    const map = mapRef.current;
    const markers: L.Marker[] = [];

    for (const [key, group] of groups) {
      const [lat, lng] = key.split(",").map(Number);
      const isCluster = group.length > 1;
      const loc = group[0];

      const icon = isCluster
        ? createClusterMarkerIcon(group.length)
        : createSingleMarkerIcon(loc);

      const accessibleTitle = isCluster
        ? `${group.length} événements à ${loc.place}`
        : `${loc.personName} — ${loc.place}`;

      const marker = L.marker([lat, lng], {
        icon,
        title: accessibleTitle,
        alt: accessibleTitle,
      }).addTo(map);
      marker.bindTooltip(
        isCluster
          ? `${group.length} événements — ${loc.place}`
          : createMarkerTooltip(loc.personName, loc.place),
        { direction: "top", offset: [0, -16] },
      );
      marker.on("click", () => {
        onMarkerClickRef.current(group);
      });
      markers.push(marker);
    }

    const reducedMotion = prefersReducedMotion();
    if (bounds.length > 0) {
      const mapBounds = L.latLngBounds(bounds);
      if (mapBounds.isValid()) {
        map.fitBounds(mapBounds.pad(0.1), { animate: !reducedMotion });
      }
    } else {
      map.setView([48, 2], 4, { animate: false });
    }

    return () => {
      markers.forEach((m) => map.removeLayer(m));
    };
  }, [bounds, groups]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusTarget) return;
    const zoom = Math.max(map.getZoom() || 0, 11);
    const target: [number, number] = [focusTarget.latitude, focusTarget.longitude];
    if (prefersReducedMotion()) {
      map.setView(target, zoom, { animate: false });
    } else {
      map.flyTo(target, zoom, { duration: 0.5 });
    }
  }, [focusTarget]);

  useEffect(() => {
    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  return <div ref={containerRef} className="h-full w-full" />;
}
