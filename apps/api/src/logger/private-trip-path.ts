import { TRIPS_PATH } from '@couture/api-client/contracts/http'

export function isTripRequestPath(pathname: string): boolean {
  const path = pathname.toLowerCase()
  return path === TRIPS_PATH || path.startsWith(`${TRIPS_PATH}/`)
}

export function redactTripRequestPath(pathname: string): string {
  if (!isTripRequestPath(pathname)) return pathname
  const [tripId, resource] = pathname.slice(TRIPS_PATH.length + 1).split('/')
  if (!tripId) return TRIPS_PATH
  const segment = resource?.toLowerCase()
  if (segment === 'days' || segment === 'packing')
    return `${TRIPS_PATH}/:tripId/${segment}`
  return `${TRIPS_PATH}/:tripId`
}
