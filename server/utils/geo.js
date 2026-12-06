/**
 * Geospatial and pricing utilities for Roadside Vehicle Assistance.
 */

const EARTH_RADIUS_KM = 6371;

export function toRadians(deg) {
  return (deg * Math.PI) / 180;
}

/**
 * Computes Haversine great-circle distance in kilometers between two coordinates.
 */
export function haversineDistanceKm(lat1, lng1, lat2, lng2) {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((EARTH_RADIUS_KM * c).toFixed(2));
}

/**
 * Estimates arrival time in minutes based on road factor and average urban/highway speed.
 */
export function estimateEtaMinutes(distanceKm, avgSpeedKmh = 32) {
  const roadDistance = distanceKm * 1.25;
  const minutes = Math.ceil((roadDistance / avgSpeedKmh) * 60) + 3;
  return Math.max(4, minutes);
}

/**
 * Computes transparent itemized price breakdown (Phase 1: pay on completion).
 */
export function calculatePriceQuote({ basePrice, perKmRate, distanceKm }) {
  const base = Number(basePrice) || 0;
  const distanceCharge = Math.round((Number(perKmRate) || 0) * Math.max(1, distanceKm));
  const platformFee = 49;
  const total = base + distanceCharge + platformFee;
  return {
    basePrice: base,
    distanceCharge,
    platformFee,
    total,
  };
}
