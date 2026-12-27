import type { UploadAttemptSession } from './contracts/http'
import { reportMemberDenial } from './member-denial'
import { withRequestDeadline } from './request-deadline'

export type CaptureTicket = { session: UploadAttemptSession; abort: AbortController }

/** A refused capture request, with the server's status and code. */
export class CaptureRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null = null
  ) {
    super(`Capture request failed (${status})`)
  }
}

/** Sends one private capture request as the account that opened the ticket. */
export function createCaptureRequest(
  baseUrl: () => string,
  bearer: (session: UploadAttemptSession) => string | null | Promise<string | null>
) {
  return async (ticket: CaptureTicket, path: string, body?: FormData | string) => {
    const token = await bearer(ticket.session)
    if (!token) throw new CaptureRequestError(401)
    return withRequestDeadline(28_000, [ticket.abort.signal], async (signal) => {
      if (signal.aborted) throw new Error('Capture request cancelled')
      const response = await fetch(`${baseUrl()}${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          ...(typeof body === 'string' && { 'Content-Type': 'application/json' }),
        },
        body,
        signal,
      })
      reportMemberDenial(response.status, `Bearer ${token}`)
      const payload: unknown = await response.json().catch(() => null)
      if (!response.ok) {
        const value = payload as { code?: unknown; message?: unknown } | null
        const code = value?.code ?? value?.message
        throw new CaptureRequestError(
          response.status,
          typeof code === 'string' ? code : null
        )
      }
      return { token, payload }
    })
  }
}
