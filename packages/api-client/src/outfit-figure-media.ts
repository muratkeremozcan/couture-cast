import { OUTFIT_FIGURE_MEDIA_HEADER } from './contracts/http/wardrobe'

/** Ask for the cutout hint while keeping the existing request headers and abort signal. */
export function outfitFigureMediaRequest(signal?: AbortSignal) {
  return ({ init }: { init: RequestInit }): Promise<RequestInit> => {
    const headers = new Headers(init.headers)
    headers.set(OUTFIT_FIGURE_MEDIA_HEADER, '1')
    return Promise.resolve({ headers, signal })
  }
}
