import { TRIPS_PATH } from '@couture/api-client/contracts/http/trips'

export function isTripRequestPath(pathname: string): boolean {
  const path = pathname.toLowerCase()
  return path === TRIPS_PATH || path.startsWith(`${TRIPS_PATH}/`)
}

export function redactTripRequestPath(pathname: string): string {
  if (!isTripRequestPath(pathname)) return pathname
  const [tripId, resource] = pathname.slice(TRIPS_PATH.length + 1).split('/')
  if (!tripId) return TRIPS_PATH
  if (resource?.toLowerCase() === 'days') return `${TRIPS_PATH}/:tripId/days`
  return `${TRIPS_PATH}/:tripId`
}
