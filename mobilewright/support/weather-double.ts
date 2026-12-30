import type {
  locationCaptureWeatherDoubleCause,
  useMyLocationWeatherDoubleCause,
} from '../../scripts/lib/mobile-e2e-flow-state.mjs'
import { expect } from '@playwright/test'
import type { NativeApiRequest } from './api-request'
import { hostPorts } from './ports.mjs'

type Counts = Parameters<typeof locationCaptureWeatherDoubleCause>[0]['before']
type Requests = Parameters<typeof locationCaptureWeatherDoubleCause>[0]['requests'] &
  Parameters<typeof useMyLocationWeatherDoubleCause>[0]['requests']

/** What the run's stand-in for the weather provider was asked. */
export function weatherDouble(apiRequest: NativeApiRequest) {
  const read = async <T>(path: string) => {
    const { status, body } = await apiRequest<T>({
      method: 'GET',
      path,
      baseUrl: `http://127.0.0.1:${hostPorts(process.env.MW_TARGET ?? '').weather}`,
    })
    expect(status, `answer of the weather double to ${path}`).toBe(200)
    return body
  }
  return {
    counts: () => read<Counts>('/__double/stats'),
    requests: () => read<Requests>('/__double/requests'),
  }
}
