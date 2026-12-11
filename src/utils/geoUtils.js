/**
 * Calculate the distance between two GPS coordinates
 * using the Haversine formula.
 * Returns distance in metres.
 */
export function calculateDistanceMeters(
  latitude1,
  longitude1,
  latitude2,
  longitude2
) {
  const values = [
    latitude1,
    longitude1,
    latitude2,
    longitude2,
  ].map(Number)

  if (
    values.some(value => !Number.isFinite(value)) ||
    values[0] < -90 || values[0] > 90 ||
    values[2] < -90 || values[2] > 90 ||
    values[1] < -180 || values[1] > 180 ||
    values[3] < -180 || values[3] > 180
  ) {
    throw new Error('Invalid GPS coordinates.')
  }

  const [lat1, lon1, lat2, lon2] = values

  const toRadians = degrees => degrees * Math.PI / 180
  const earthRadiusMeters = 6371000

  const latitudeDifference = toRadians(lat2 - lat1)
  const longitudeDifference = toRadians(lon2 - lon1)

  const a =
    Math.sin(latitudeDifference / 2) ** 2 +
    Math.cos(toRadians(lat1)) *
    Math.cos(toRadians(lat2)) *
    Math.sin(longitudeDifference / 2) ** 2

  const centralAngle =
    2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))

  return earthRadiusMeters * centralAngle
}

/**
 * Check whether the official is within 150 metres.
 */
export function isWithinVerificationRadius(distanceMeters) {
  return Number.isFinite(distanceMeters) &&
    distanceMeters >= 0 &&
    distanceMeters <= 150
}