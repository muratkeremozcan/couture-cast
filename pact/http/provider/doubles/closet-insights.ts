import type { WardrobeClosetInsightsService } from '../../../../apps/api/src/modules/wardrobe/wardrobe-closet-insights.service.js'

export const closetInsightsDouble = {
  read: (_actor, _timeZone, acceptLanguage) => {
    const german = acceptLanguage === 'de-DE'
    return Promise.resolve({
      data: {
        activeGarmentCount: 2,
        wornGarmentCount: 1,
        usagePercent: 50,
        mostWorn: [
          { garmentId: 'insights-top', label: german ? 'Oberteil' : 'Top', wearCount: 3 },
        ],
        notWorn: [{ garmentId: 'insights-shoes', label: german ? 'Schuhe' : 'Shoes' }],
      },
    })
  },
} satisfies Pick<WardrobeClosetInsightsService, 'read'>
