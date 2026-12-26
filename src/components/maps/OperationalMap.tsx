import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import L from "leaflet";
import {
  Circle,
  MapContainer,
  Marker,
  Polyline,
  Popup,
  TileLayer,
  useMap,
  useMapEvents,
} from "react-leaflet";
import { useReducedMotion } from "framer-motion";
import { AlertTriangle, Loader2, RefreshCw } from "lucide-react";
import { cn } from "../../utils/cn";
import { round } from "../../utils/validation";

export const ISLAMABAD_CENTER: [number, number] = [33.6844, 73.0479];
export const OSM_TILE_URL = "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
export const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors';

export type MapPinVariant =
  | "pending"
  | "completed"
  | "incomplete"
  | "missed"
  | "delayed"
  | "high"
  | "medium"
  | "low"
  | "insufficient"
  | "point"
  | "truck"
  | "start"
  | "landfill";

const variantDotColor: Record<MapPinVariant, string> = {
  pending: "#f59e0b",
  completed: "#10b981",
  incomplete: "#3b82f6",
  missed: "#ef4444",
  delayed: "#f97316",
  high: "#ef4444",
  medium: "#f59e0b",
  low: "#0ea5e9",
  insufficient: "#94a3b8",
  point: "#0d9488",
  truck: "#34d3ae",
  start: "#ffffff",
  landfill: "#f59e0b",
};

export interface MapMarker {
  id: string;
  latitude: number;
  longitude: number;
  label: string;
  title?: string;
  sublabel?: string;
  variant?: MapPinVariant;
  color?: string;
  number?: number;
  selected?: boolean;
  kind?: "stop" | "truck" | "start" | "landfill" | "point";
  zIndexOffset?: number;
}

export interface MapPolyline {
  id?: string;
  points: [number, number][];
  color?: string;
  dashed?: boolean;
  weight?: number;
  opacity?: number;
}

export interface MapOverlayCircle {
  id: string;
  latitude: number;
  longitude: number;
  radiusM: number;
  color: string;
  fillOpacity?: number;
  strokeOpacity?: number;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildDivIcon(marker: MapMarker, selected: boolean): L.DivIcon {
  const variant = marker.variant ?? "point";
  const dotColor = marker.color ?? variantDotColor[variant];
  const classes = [
    "map-pin",
    `map-pin--${variant}`,
    marker.number !== undefined ? "map-pin--number" : "",
    selected ? "map-pin--selected" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const lead =
    marker.number !== undefined
      ? `<span class="map-pin-number">${marker.number}</span>`
      : `<span class="map-dot" style="background:${escapeHtml(dotColor)}"></span>`;
  const html = `<div class="map-pin-inner">${lead}<span>${escapeHtml(marker.label)}</span></div>`;
  return L.divIcon({
    className: classes,
    html,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
    popupAnchor: [0, -16],
  });
}

function MapViewport({
  points,
  fitKey,
  fitToMarkers,
}: {
  points: [number, number][];
  fitKey: string | number | undefined;
  fitToMarkers: boolean;
}) {
  const map = useMap();
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    const container = map.getContainer();
    map.invalidateSize();
    const timer = window.setTimeout(() => map.invalidateSize(), 120);
    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => map.invalidateSize());
      observer.observe(container);
    }
    return () => {
      window.clearTimeout(timer);
      observer?.disconnect();
    };
  }, [map]);

  useEffect(() => {
    if (!fitToMarkers || points.length === 0) return;
    const animate = !reducedMotion;
    if (points.length === 1) {
      map.setView(points[0], Math.max(map.getZoom(), 14), { animate });
      return;
    }
    const bounds = L.latLngBounds(points);
    map.fitBounds(bounds, { padding: [46, 46], maxZoom: 14, animate });
    // fitKey intentionally drives recentering when the route/task selection changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey, fitToMarkers, map, reducedMotion]);

  return null;
}

interface OperationalMapProps {
  markers: MapMarker[];
  polylines?: MapPolyline[];
  overlays?: MapOverlayCircle[];
  center?: [number, number];
  zoom?: number;
  height?: number | string;
  className?: string;
  onMarkerClick?: (markerId: string) => void;
  selectedMarkerId?: string | null;
  fitToMarkers?: boolean;
  fitKey?: string | number;
  emptyMessage?: ReactNode;
  loadingLabel?: string;
}

export function OperationalMap({
  markers,
  polylines = [],
  overlays = [],
  center = ISLAMABAD_CENTER,
  zoom = 11,
  height = 360,
  className,
  onMarkerClick,
  selectedMarkerId = null,
  fitToMarkers = true,
  fitKey,
  emptyMessage,
  loadingLabel = "Loading map tiles…",
}: OperationalMapProps) {
  const [tileState, setTileState] = useState<"loading" | "ready" | "error">("loading");
  const [retryKey, setRetryKey] = useState(0);
  const errorCount = useRef(0);

  const validMarkers = useMemo(
    () =>
      markers.filter(
        (m) => Number.isFinite(m.latitude) && Number.isFinite(m.longitude),
      ),
    [markers],
  );
  const points = useMemo<[number, number][]>(
    () => validMarkers.map((m) => [m.latitude, m.longitude]),
    [validMarkers],
  );

  useEffect(() => {
    if (tileState !== "loading") return;
    const timer = window.setTimeout(() => {
      setTileState((prev) => (prev === "loading" ? "error" : prev));
    }, 9000);
    return () => window.clearTimeout(timer);
  }, [tileState, retryKey]);

  const retryTiles = () => {
    errorCount.current = 0;
    setTileState("loading");
    setRetryKey((k) => k + 1);
  };

  return (
    <div
      className={cn("relative isolate overflow-hidden rounded-2xl border border-slate-200 bg-[#e7edf3]", className)}
      style={{ height }}
    >
      <MapContainer
        center={center}
        zoom={zoom}
        minZoom={10}
        maxZoom={18}
        scrollWheelZoom={false}
        zoomControl
        className={cn("h-full w-full", tileState === "error" && "map-tile-fallback")}
      >
        <TileLayer
          key={retryKey}
          url={OSM_TILE_URL}
          attribution={OSM_ATTRIBUTION}
          subdomains={["a", "b", "c"]}
          eventHandlers={{
            load: () => setTileState("ready"),
            tileerror: () => {
              errorCount.current += 1;
              if (errorCount.current >= 5) setTileState("error");
            },
          }}
        />
        <MapViewport points={points} fitKey={fitKey} fitToMarkers={fitToMarkers} />
        {overlays.map((circle) => (
          <Circle
            key={circle.id}
            center={[circle.latitude, circle.longitude]}
            radius={circle.radiusM}
            pathOptions={{
              color: circle.color,
              fillColor: circle.color,
              fillOpacity: circle.fillOpacity ?? 0.16,
              opacity: circle.strokeOpacity ?? 0.35,
              weight: 1,
            }}
            interactive={false}
          />
        ))}
        {polylines.map((line, index) => (
          <Polyline
            key={line.id ?? index}
            positions={line.points}
            pathOptions={{
              color: line.color ?? "#0f766e",
              weight: line.weight ?? 4,
              opacity: line.opacity ?? 0.85,
              dashArray: line.dashed ? "7 9" : undefined,
              lineCap: "round",
              lineJoin: "round",
            }}
            interactive={false}
          />
        ))}
        {validMarkers.map((marker) => {
          const selected = marker.selected ?? marker.id === selectedMarkerId;
          return (
            <Marker
              key={marker.id}
              position={[marker.latitude, marker.longitude]}
              icon={buildDivIcon(marker, selected)}
              title={marker.title ?? marker.label}
              zIndexOffset={marker.zIndexOffset ?? (selected ? 1000 : marker.kind === "truck" ? 600 : 0)}
              keyboard
              eventHandlers={{
                click: () => onMarkerClick?.(marker.id),
              }}
            >
              <Popup>
                <div className="min-w-[150px]">
                  <p className="text-[12px] font-bold text-ink-950">{marker.title ?? marker.label}</p>
                  {marker.sublabel ? <p className="mt-0.5 text-[11px] text-slate-500">{marker.sublabel}</p> : null}
                  {marker.selected || selectedMarkerId === marker.id ? (
                    <p className="mt-1 text-[10px] font-semibold uppercase tracking-wide text-brand-700">Selected</p>
                  ) : null}
                </div>
              </Popup>
            </Marker>
          );
        })}
      </MapContainer>

      {tileState === "loading" ? (
        <div className="pointer-events-none absolute left-1/2 top-3 z-[500] flex -translate-x-1/2 items-center gap-2 rounded-full border border-slate-200/80 bg-white/95 px-3 py-1.5 text-[11px] font-semibold text-slate-600 shadow-sm">
          <Loader2 size={13} className="animate-spin text-brand-600 motion-reduce:animate-none" aria-hidden="true" />
          {loadingLabel}
        </div>
      ) : null}

      {tileState === "error" ? (
        <div className="absolute left-1/2 top-3 z-[500] flex w-[min(92%,420px)] -translate-x-1/2 items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/95 px-3 py-2 text-[11px] leading-4 text-amber-900 shadow-sm">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="font-bold">Base map tiles unavailable</p>
            <p className="mt-0.5">Pins and route lines still work. Check your connection and try again.</p>
          </div>
          <button
            type="button"
            onClick={retryTiles}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-amber-300 bg-white px-2 py-1 text-[10px] font-bold text-amber-900 hover:bg-amber-100"
          >
            <RefreshCw size={11} aria-hidden="true" />
            Retry
          </button>
        </div>
      ) : null}

      {validMarkers.length === 0 && emptyMessage ? (
        <div className="pointer-events-none absolute inset-0 z-[450] flex items-center justify-center bg-white/70 p-6 backdrop-blur-[1px]">
          {emptyMessage}
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Location picker for forms                                           */
/* ------------------------------------------------------------------ */

export interface LatLngValue {
  latitude: number | null;
  longitude: number | null;
}

function PickerEvents({ onPick }: { onPick: (lat: number, lng: number) => void }) {
  useMapEvents({
    click(event) {
      onPick(round(event.latlng.lat, 6), round(event.latlng.lng, 6));
    },
  });
  return null;
}

function PickerRecenter({ value }: { value: LatLngValue }) {
  const map = useMap();
  useEffect(() => {
    if (value.latitude === null || value.longitude === null) return;
    const target = L.latLng(value.latitude, value.longitude);
    const current = map.getCenter();
    if (current.distanceTo(target) > 220) {
      map.setView(target, Math.max(map.getZoom(), 13), { animate: true });
    }
    // Recenter only when coordinates change from an external source.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value.latitude, value.longitude, map]);
  return null;
}

const pickerPinIcon = L.divIcon({
  className: "map-pin map-pin--point map-pin--selected",
  html: '<div class="map-pin-inner" style="padding:6px"><span class="map-dot" style="width:10px;height:10px;background:#34d3ae"></span></div>',
  iconSize: [0, 0],
  iconAnchor: [0, 0],
});

interface LocationPickerProps {
  value: LatLngValue;
  onChange: (value: LatLngValue) => void;
  height?: number | string;
  className?: string;
}

export function LocationPicker({ value, onChange, height = 190, className }: LocationPickerProps) {
  const hasValue = value.latitude !== null && value.longitude !== null;
  const center: [number, number] = hasValue ? [value.latitude as number, value.longitude as number] : ISLAMABAD_CENTER;
  const [tileIssue, setTileIssue] = useState(false);

  return (
    <div
      className={cn("relative isolate overflow-hidden rounded-xl border border-slate-200 bg-[#e7edf3]", className)}
      style={{ height }}
    >
      <MapContainer
        center={center}
        zoom={hasValue ? 14 : 11}
        minZoom={10}
        maxZoom={18}
        scrollWheelZoom={false}
        className="h-full w-full"
      >
        <TileLayer
          url={OSM_TILE_URL}
          attribution={OSM_ATTRIBUTION}
          subdomains={["a", "b", "c"]}
          eventHandlers={{ tileerror: () => setTileIssue(true) }}
        />
        <PickerEvents onPick={(latitude, longitude) => onChange({ latitude, longitude })} />
        <PickerRecenter value={value} />
        {hasValue ? (
          <Marker
            position={[value.latitude as number, value.longitude as number]}
            draggable
            icon={pickerPinIcon}
            title="Demo location pin — drag to move or click the map"
            eventHandlers={{
              dragend: (event) => {
                const latlng = (event.target as L.Marker).getLatLng();
                onChange({ latitude: round(latlng.lat, 6), longitude: round(latlng.lng, 6) });
              },
            }}
          />
        ) : null}
      </MapContainer>
      <span className="pointer-events-none absolute bottom-5 left-2 z-[500] rounded-md bg-white/90 px-2 py-1 text-[10px] font-semibold text-slate-600 shadow-sm">
        {hasValue ? "Demo pin — click map or drag pin" : "Click the map to place a demo pin"}
      </span>
      {tileIssue ? (
        <span className="pointer-events-none absolute right-2 top-2 z-[500] rounded-md border border-amber-200 bg-amber-50/95 px-2 py-1 text-[10px] font-semibold text-amber-800 shadow-sm">
          Base map tiles unavailable — click to place pin
        </span>
      ) : null}
    </div>
  );
}
