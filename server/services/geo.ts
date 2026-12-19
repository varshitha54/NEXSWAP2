export function haversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

/**
 * Round public coordinates to ~1.1km precision (2 decimal places) so exact
 * residential addresses are never exposed in public marketplace listings.
 */
export function roundApproxCoord(coord: number | null | undefined): number | null {
  if (coord === null || coord === undefined || !Number.isFinite(coord)) {
    return null;
  }
  return Math.round(coord * 100) / 100;
}
