import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { formatCurrency } from '../api';

/**
 * Computes subtle intermediate road-like curved waypoints between start and end
 * so the route polyline follows realistic corridor turns rather than a rigid chord.
 */
function buildRouteWaypoints(fromLat, fromLng, toLat, toLng) {
  const dLat = toLat - fromLat;
  const dLng = toLng - fromLng;
  const mid1Lat = fromLat + dLat * 0.35 + dLng * 0.08;
  const mid1Lng = fromLng + dLng * 0.35 - dLat * 0.08;
  const mid2Lat = fromLat + dLat * 0.72 - dLng * 0.05;
  const mid2Lng = fromLng + dLng * 0.72 + dLat * 0.05;
  return [
    [fromLat, fromLng],
    [mid1Lat, mid1Lng],
    [mid2Lat, mid2Lng],
    [toLat, toLng],
  ];
}

export default function LiveRadarMap({
  pickupLat = 12.9716,
  pickupLng = 77.5946,
  pickupLabel = 'Breakdown Site',
  mechanics = [],
  selectedMechanicId = null,
  activeMechanicLat = null,
  activeMechanicLng = null,
  activeMechanicLabel = 'Partner Unit',
  requestStatus = null,
  onSelectLocation = null,
  onSelectMechanic = null,
  heightClass = 'h-80',
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerGroupRef = useRef(null);
  const liveMechMarkerRef = useRef(null);
  const lastBadgeTextRef = useRef('');
  const routeLineRef = useRef(null);
  const lastStaticKeyRef = useRef('');
  const onSelectLocationRef = useRef(onSelectLocation);
  const onSelectMechanicRef = useRef(onSelectMechanic);

  onSelectLocationRef.current = onSelectLocation;
  onSelectMechanicRef.current = onSelectMechanic;

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return undefined;

    const map = L.map(containerRef.current, {
      center: [pickupLat, pickupLng],
      zoom: 14,
      zoomControl: true,
      attributionControl: true,
    });

    // Clean light street map (CartoDB Voyager) showing street names, junctions, & landmarks
    L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
      subdomains: 'abcd',
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap &copy; CARTO',
    }).addTo(map);

    const staticLayer = L.layerGroup().addTo(map);
    layerGroupRef.current = staticLayer;
    mapRef.current = map;
    requestAnimationFrame(() => map.invalidateSize());

    map.on('click', (e) => {
      if (onSelectLocationRef.current) {
        onSelectLocationRef.current(
          Number(e.latlng.lat.toFixed(4)),
          Number(e.latlng.lng.toFixed(4))
        );
      }
    });

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
      liveMechMarkerRef.current = null;
      lastBadgeTextRef.current = '';
      routeLineRef.current = null;
      lastStaticKeyRef.current = '';
    };
  }, []);

  const staticKey = `${pickupLat}|${pickupLng}|${pickupLabel}|${selectedMechanicId}|${mechanics
    .map((m) => `${m.id}:${m.lat}:${m.lng}:${m.distance_km}:${m.quote?.total || ''}`)
    .join(',')}`;

  // Update breakdown pin, nearby mechanics, and auto-fit bounds ONLY when coordinates/selection change
  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group || lastStaticKeyRef.current === staticKey) return;
    lastStaticKeyRef.current = staticKey;

    group.clearLayers();

    // 1. Breakdown SOS Marker with pulsing ring
    const sosIcon = L.divIcon({
      className: '',
      iconSize: [28, 28],
      iconAnchor: [14, 14],
      html: `
        <div style="position:relative;width:28px;height:28px;display:flex;align-items:center;justify-content:center;">
          <span style="position:absolute;inset:-6px;border-radius:9999px;background:rgba(234,88,12,0.25);animation:ping 1.8s cubic-bezier(0,0,0.2,1) infinite;"></span>
          <span style="width:18px;height:18px;border-radius:9999px;background:#ea580c;border:3px solid #ffffff;box-shadow:0 2px 8px rgba(0,0,0,0.35);"></span>
        </div>
      `,
    });

    const pickupMarker = L.marker([pickupLat, pickupLng], { icon: sosIcon, zIndexOffset: 500 }).addTo(group);
    pickupMarker.bindTooltip(
      `<div style="font-weight:700;font-size:11px;color:#9a3412;">📍 ${pickupLabel}</div>`,
      { permanent: true, direction: 'bottom', offset: [0, 12], opacity: 0.96 }
    );

    const boundsPoints = [[pickupLat, pickupLng]];

    // 2. Nearby Mechanics Pins (in discovery or admin fleet view)
    mechanics.forEach((m) => {
      if (m.lat === undefined || m.lng === undefined) return;
      boundsPoints.push([m.lat, m.lng]);
      const isSelected = m.id === selectedMechanicId;

      const mechIcon = L.divIcon({
        className: '',
        iconSize: [34, 34],
        iconAnchor: [17, 17],
        html: `
          <div style="width:34px;height:34px;border-radius:9999px;background:${isSelected ? '#059669' : '#0284c7'};border:3px solid #ffffff;box-shadow:0 3px 10px rgba(0,0,0,0.3);display:flex;align-items:center;justify-content:center;color:white;font-size:14px;cursor:pointer;">
            🔧
          </div>
        `,
      });

      const marker = L.marker([m.lat, m.lng], {
        icon: mechIcon,
        zIndexOffset: isSelected ? 400 : 200,
      }).addTo(group);

      const priceText = m.quote?.total ? ` · ${formatCurrency(m.quote.total)}` : '';
      marker.bindTooltip(
        `<div style="font-weight:600;font-size:11px;color:#0f172a;">${m.business_name.split(' ')[0]} · ${m.distance_km}km${priceText}</div>`,
        { permanent: true, direction: 'top', offset: [0, -14], opacity: 0.95 }
      );

      marker.on('click', (ev) => {
        L.DomEvent.stopPropagation(ev);
        if (onSelectMechanicRef.current) {
          onSelectMechanicRef.current(m);
        }
      });
    });

    if (activeMechanicLat !== null && activeMechanicLng !== null) {
      boundsPoints.push([activeMechanicLat, activeMechanicLng]);
    }

    // Fit map view nicely without overlapping labels
    if (boundsPoints.length > 1) {
      const bounds = L.latLngBounds(boundsPoints);
      map.fitBounds(bounds, { padding: [55, 55], maxZoom: 15, animate: false });
    } else {
      map.setView([pickupLat, pickupLng], 15, { animate: false });
    }
  }, [staticKey, pickupLat, pickupLng, pickupLabel, mechanics, selectedMechanicId]);

  // Smoothly animate live moving mechanic unit & route polyline without recreating map
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (activeMechanicLat === null || activeMechanicLng === null) {
      if (liveMechMarkerRef.current) {
        liveMechMarkerRef.current.remove();
        liveMechMarkerRef.current = null;
      }
      if (routeLineRef.current) {
        routeLineRef.current.remove();
        routeLineRef.current = null;
      }
      return;
    }

    const waypoints = buildRouteWaypoints(
      activeMechanicLat,
      activeMechanicLng,
      pickupLat,
      pickupLng
    );

    if (!routeLineRef.current) {
      routeLineRef.current = L.polyline(waypoints, {
        color: '#0284c7',
        weight: 4,
        opacity: 0.85,
        dashArray: '8, 8',
      }).addTo(map);
    } else {
      routeLineRef.current.setLatLngs(waypoints);
    }

    const statusBadge =
      requestStatus === 'arrived' || requestStatus === 'in_progress' || requestStatus === 'completed'
        ? 'On Site'
        : requestStatus === 'en_route'
          ? 'Moving Live'
          : 'Assigned';
    const nextTooltipHtml = `<div style="font-weight:700;font-size:11px;color:#0369a1;">🚛 ${activeMechanicLabel} (${statusBadge})</div>`;

    if (!liveMechMarkerRef.current) {
      const truckIcon = L.divIcon({
        className: 'roadpulse-smooth-marker',
        iconSize: [38, 38],
        iconAnchor: [19, 19],
        html: `
          <div style="width:38px;height:38px;border-radius:9999px;background:#0f172a;border:3px solid #38bdf8;box-shadow:0 4px 12px rgba(2,132,199,0.45);display:flex;align-items:center;justify-content:center;font-size:17px;">
            🚛
          </div>
        `,
      });
      liveMechMarkerRef.current = L.marker([activeMechanicLat, activeMechanicLng], {
        icon: truckIcon,
        zIndexOffset: 600,
      }).addTo(map);
      liveMechMarkerRef.current.bindTooltip(nextTooltipHtml, {
        permanent: true,
        direction: 'top',
        offset: [0, -18],
        opacity: 0.98,
      });
      lastBadgeTextRef.current = nextTooltipHtml;
      const bounds = L.latLngBounds([
        [pickupLat, pickupLng],
        [activeMechanicLat, activeMechanicLng],
      ]);
      map.fitBounds(bounds, { padding: [65, 65], maxZoom: 15, animate: false });
    } else {
      liveMechMarkerRef.current.setLatLng([activeMechanicLat, activeMechanicLng]);
      if (lastBadgeTextRef.current !== nextTooltipHtml) {
        liveMechMarkerRef.current.setTooltipContent(nextTooltipHtml);
        lastBadgeTextRef.current = nextTooltipHtml;
      }
    }
  }, [activeMechanicLat, activeMechanicLng, activeMechanicLabel, pickupLat, pickupLng, requestStatus]);

  return (
    <div className={`relative w-full ${heightClass} rounded-xl overflow-hidden border border-slate-200 shadow-inner roadpulse-map-canvas`}>
      <div ref={containerRef} className="w-full h-full z-0" />

      <div className="absolute bottom-2.5 left-2.5 z-[400] flex flex-wrap items-center gap-2 pointer-events-none">
        <div className="inline-flex items-center gap-3 px-2.5 py-1 rounded-lg bg-white/95 backdrop-blur border border-slate-200 shadow-sm text-[11px] font-medium text-slate-700">
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-orange-600" /> Breakdown
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-sky-600" /> Partner Unit
          </span>
          <span className="font-mono text-[10px] text-slate-500">
            {pickupLat.toFixed(4)}, {pickupLng.toFixed(4)}
          </span>
        </div>
        {onSelectLocation && (
          <span className="px-2.5 py-1 rounded-lg bg-slate-900/90 text-amber-300 text-[11px] font-semibold shadow">
            Click anywhere on street map to pin location
          </span>
        )}
      </div>
    </div>
  );
}
