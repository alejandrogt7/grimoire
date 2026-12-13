"use client";

import React, { useMemo, useRef, useState } from "react";
import { Compass, MapPin, Maximize2, Navigation, ZoomIn, ZoomOut } from "lucide-react";
import { LocationRecord } from "@/types/game";

interface WorldMapCanvasProps {
  locations: LocationRecord[];
  hiddenCount: number;
  currentLocation: string;
  onTravelTo: (locationName: string) => void;
}

function deterministicHash(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 31 + str.charCodeAt(i)) & 0xffff;
  }
  return hash;
}

/**
 * Clusters cities by region on a large 1200x720 cartographic plane so even
 * 43+ city "Realistic" continents remain cleanly readable with Zoom & Pan.
 */
function layoutRegionNodes(
  locations: LocationRecord[]
): Map<string, { x: number; y: number; region: string }> {
  const out = new Map<string, { x: number; y: number; region: string }>();
  if (locations.length === 0) return out;
  if (locations.length === 1) {
    out.set(locations[0].id, {
      x: 600,
      y: 360,
      region: locations[0].region || "Región Inicial",
    });
    return out;
  }

  const byRegion = new Map<string, LocationRecord[]>();
  for (const loc of locations) {
    const reg = loc.region?.trim() || "Tierras Conocidas";
    if (!byRegion.has(reg)) byRegion.set(reg, []);
    byRegion.get(reg)!.push(loc);
  }

  const regionEntries = Array.from(byRegion.entries());
  const regCount = regionEntries.length;

  regionEntries.forEach(([region, locs], rIdx) => {
    const regAngle = (rIdx / Math.max(1, regCount)) * Math.PI * 2 - Math.PI / 2;
    const regRadiusX = regCount === 1 ? 0 : 330;
    const regRadiusY = regCount === 1 ? 0 : 195;
    const centerX = 600 + Math.cos(regAngle) * regRadiusX;
    const centerY = 360 + Math.sin(regAngle) * regRadiusY;

    const localRadiusX = regCount === 1 ? 360 : Math.min(180, 75 + locs.length * 14);
    const localRadiusY = regCount === 1 ? 210 : Math.min(125, 55 + locs.length * 10);

    locs.forEach((loc, idx) => {
      if (locs.length === 1) {
        out.set(loc.id, { x: Math.round(centerX), y: Math.round(centerY), region });
        return;
      }
      const angle = (idx / locs.length) * Math.PI * 2 - Math.PI / 2;
      const h = deterministicHash(loc.name);
      const jitterX = (h % 28) - 14;
      const jitterY = ((h >> 4) % 24) - 12;
      out.set(loc.id, {
        x: Math.round(centerX + Math.cos(angle) * localRadiusX + jitterX),
        y: Math.round(centerY + Math.sin(angle) * localRadiusY + jitterY),
        region,
      });
    });
  });

  return out;
}

export function WorldMapCanvas({
  locations,
  hiddenCount,
  currentLocation,
  onTravelTo,
}: WorldMapCanvasProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);

  const nodes = useMemo(() => {
    const layout = layoutRegionNodes(locations);
    return locations.map((loc) => ({
      loc,
      pos: layout.get(loc.id) || { x: 600, y: 360, region: loc.region || "" },
      isCurrent: loc.name.toLowerCase() === currentLocation.toLowerCase(),
    }));
  }, [locations, currentLocation]);

  const regionCenters = useMemo(() => {
    const acc = new Map<string, { sumX: number; sumY: number; count: number }>();
    for (const n of nodes) {
      const reg = n.pos.region || "Tierras Conocidas";
      const cur = acc.get(reg) || { sumX: 0, sumY: 0, count: 0 };
      cur.sumX += n.pos.x;
      cur.sumY += n.pos.y;
      cur.count += 1;
      acc.set(reg, cur);
    }
    return Array.from(acc.entries()).map(([name, v]) => ({
      name,
      x: Math.round(v.sumX / v.count),
      y: Math.round(v.sumY / v.count),
    }));
  }, [nodes]);

  const edges = useMemo(() => {
    const out: Array<{ from: { x: number; y: number }; to: { x: number; y: number }; key: string }> = [];
    const seen = new Set<string>();
    for (const a of nodes) {
      for (const targetName of a.loc.connectedTo || []) {
        const b = nodes.find(
          (n) =>
            n.loc.name.toLowerCase() === targetName.toLowerCase() ||
            n.loc.name.toLowerCase().includes(targetName.toLowerCase()) ||
            targetName.toLowerCase().includes(n.loc.name.toLowerCase())
        );
        if (!b || b.loc.id === a.loc.id) continue;
        const pairKey = [a.loc.id, b.loc.id].sort().join("--");
        if (seen.has(pairKey)) continue;
        seen.add(pairKey);
        out.push({ from: a.pos, to: b.pos, key: pairKey });
      }
    }
    return out;
  }, [nodes]);

  const selectedNode =
    nodes.find((n) => n.loc.id === selectedId) ||
    nodes.find((n) => n.isCurrent) ||
    nodes[0] ||
    null;

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.18 : -0.18;
    setZoom((z) => Math.max(0.65, Math.min(3.2, Number((z + delta).toFixed(2)))));
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    setDragging(true);
    dragStartRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!dragging || !dragStartRef.current) return;
    const dx = (e.clientX - dragStartRef.current.x) / zoom;
    const dy = (e.clientY - dragStartRef.current.y) / zoom;
    setPan({
      x: Math.max(-520, Math.min(520, dragStartRef.current.panX + dx)),
      y: Math.max(-340, Math.min(340, dragStartRef.current.panY + dy)),
    });
  };

  const handleMouseUp = () => {
    setDragging(false);
    dragStartRef.current = null;
  };

  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const viewW = 1200 / zoom;
  const viewH = 720 / zoom;
  const viewX = 600 - viewW / 2 - pan.x;
  const viewY = 360 - viewH / 2 - pan.y;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-300">
            <Compass className="h-4 w-4" /> Mapa de Regiones Descubiertas
          </div>
          <p className="text-[11px] text-stone-400">
            Arrastra para explorar y usa la rueda o botones para hacer zoom. Solo muestra lugares ya descubiertos.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {hiddenCount > 0 && (
            <span className="rounded-full border border-amber-500/30 bg-black/45 px-3 py-1 text-[11px] text-stone-300">
              🌫️ {hiddenCount} bajo niebla
            </span>
          )}
          <div className="flex items-center gap-1 rounded-xl border border-amber-500/25 bg-black/50 p-1">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.65, Number((z - 0.25).toFixed(2))))}
              title="Alejar"
              className="rounded-lg p-1 text-stone-300 hover:bg-white/10 hover:text-amber-200 cursor-pointer"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="px-1 font-mono text-[10px] text-amber-200">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(3.2, Number((z + 0.25).toFixed(2))))}
              title="Acercar"
              className="rounded-lg p-1 text-stone-300 hover:bg-white/10 hover:text-amber-200 cursor-pointer"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={resetView}
              title="Centrar mapa"
              className="rounded-lg p-1 text-stone-300 hover:bg-white/10 hover:text-amber-200 cursor-pointer"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Interactive Zoomable & Pannable Cartographic SVG Map */}
      <div
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        className={`relative overflow-hidden rounded-2xl border border-amber-500/30 bg-[radial-gradient(ellipse_at_center,_rgba(54,40,24,0.55),_rgba(11,9,14,0.96)_78%)] ${
          dragging ? "cursor-grabbing" : "cursor-grab"
        }`}
      >
        <svg viewBox={`${viewX} ${viewY} ${viewW} ${viewH}`} className="h-80 w-full select-none">
          {/* Cartographic compass rings */}
          <circle cx="600" cy="360" r="340" fill="none" stroke="rgba(230,190,114,0.08)" strokeDasharray="6 8" />
          <circle cx="600" cy="360" r="190" fill="none" stroke="rgba(230,190,114,0.06)" />
          <line x1="60" y1="360" x2="1140" y2="360" stroke="rgba(230,190,114,0.05)" />
          <line x1="600" y1="30" x2="600" y2="690" stroke="rgba(230,190,114,0.05)" />

          {/* Subtle Region Watermarks */}
          {regionCenters.length > 1 &&
            regionCenters.map((rc) => (
              <text
                key={rc.name}
                x={rc.x}
                y={rc.y - 6}
                textAnchor="middle"
                fill="rgba(230, 190, 114, 0.16)"
                fontSize="20"
                fontWeight="700"
                style={{ fontFamily: "Georgia, serif", letterSpacing: "0.14em" }}
              >
                {rc.name.toUpperCase()}
              </text>
            ))}

          {/* Trade roads between discovered settlements */}
          {edges.map((e) => (
            <line
              key={e.key}
              x1={e.from.x}
              y1={e.from.y}
              x2={e.to.x}
              y2={e.to.y}
              stroke="rgba(230, 190, 114, 0.42)"
              strokeWidth="2.4"
              strokeDasharray="7 7"
            />
          ))}

          {/* City Nodes */}
          {nodes.map(({ loc, pos, isCurrent }) => {
            const isSel = selectedNode?.loc.id === loc.id;
            const ringColor =
              loc.dangerLevel === "deadly" || loc.dangerLevel === "high"
                ? "#fb7185"
                : loc.dangerLevel === "medium"
                  ? "#fbbf24"
                  : "#34d399";
            const shortLabel =
              loc.name.length > 24 ? `${loc.name.slice(0, 23)}…` : loc.name;

            return (
              <g
                key={loc.id}
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedId(loc.id);
                }}
                className="cursor-pointer"
              >
                {isCurrent && (
                  <circle
                    cx={pos.x}
                    cy={pos.y}
                    r="26"
                    fill="rgba(244, 212, 140, 0.16)"
                    stroke="#f4d48c"
                    strokeWidth="1.6"
                  />
                )}
                <circle
                  cx={pos.x}
                  cy={pos.y}
                  r={isSel ? 15 : 12}
                  fill="#18131d"
                  stroke={isCurrent ? "#fde047" : ringColor}
                  strokeWidth={isSel ? 3.2 : 2.2}
                />
                <circle
                  cx={pos.x}
                  cy={pos.y}
                  r="4.5"
                  fill={isCurrent ? "#fde047" : ringColor}
                />
                <text
                  x={pos.x}
                  y={pos.y + 30}
                  textAnchor="middle"
                  fill={isCurrent ? "#fef08a" : "#e7e5e4"}
                  fontSize="13"
                  fontWeight={isCurrent || isSel ? "700" : "500"}
                  style={{ fontFamily: "Georgia, serif" }}
                >
                  {shortLabel}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Selected Node Inspector & Travel CTA */}
      {selectedNode && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/25 bg-black/40 p-4 text-xs">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <MapPin className="h-4 w-4 text-[#e6be72]" />
              <span className="font-display text-base font-bold text-[#f4d48c]">
                {selectedNode.loc.name}
              </span>
              {selectedNode.loc.region && (
                <span className="rounded-md border border-amber-400/20 bg-white/[0.04] px-2 py-0.5 text-[10px] text-stone-300">
                  {selectedNode.loc.region}
                </span>
              )}
              {selectedNode.isCurrent && (
                <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                  Estás aquí
                </span>
              )}
            </div>
            <p className="text-stone-300">
              {selectedNode.loc.populationSize} · Peligro: {selectedNode.loc.dangerLevel}
              {selectedNode.loc.governor ? ` · Autoridad: ${selectedNode.loc.governor}` : ""}
            </p>
            {selectedNode.loc.description && (
              <p className="text-[11px] text-stone-400">{selectedNode.loc.description}</p>
            )}
          </div>
          {!selectedNode.isCurrent && (
            <button
              type="button"
              onClick={() => onTravelTo(selectedNode.loc.name)}
              className="brass-button inline-flex shrink-0 items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold cursor-pointer"
            >
              <Navigation className="h-3.5 w-3.5" /> Emprender viaje
            </button>
          )}
        </div>
      )}
    </div>
  );
}
