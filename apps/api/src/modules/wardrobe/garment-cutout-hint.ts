/** An opt-in rendering hint attached only to a signed, owner-scoped photo. */
export function garmentCutoutHint(
  garment: { has_bg_cleanup?: boolean; mime_type?: string | null },
  includeCutout: boolean
): { cutout?: true } {
  return includeCutout &&
    garment.has_bg_cleanup &&
    (garment.mime_type === 'image/png' || garment.mime_type === 'image/webp')
    ? { cutout: true }
    : {}
}
