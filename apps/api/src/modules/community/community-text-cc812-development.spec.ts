import { describe, expect, it } from 'vitest'
import { DefaultCommunityModerationEngine } from './community-moderation.engine.js'
import { loadCommunityScreeningPolicy } from './community-screening-policy.js'
import { CommunityTextScreener } from './community-text-screener.js'

const textScreener = new CommunityTextScreener({
  policy: loadCommunityScreeningPolicy().policy.text,
})
const imageEngineVersion = 'cc812-development-image-stub'
const engine = new DefaultCommunityModerationEngine(
  {
    engineVersion: imageEngineVersion,
    screen: () =>
      Promise.resolve({
        passed: true,
        reasons: [],
        engineVersion: imageEngineVersion,
      }),
  },
  textScreener
)

const moderate = (caption: string, locale: string) =>
  engine.moderatePost({ caption, locale, imageBuffer: Buffer.alloc(0) })

// These captions were written independently for development and exercised on the base policy.
const cleanCaptions = [
  ['es-419', 'Pinto el tacón con una esponja.'],
  ['fr-FR', 'Mon cabas bourré de rubans tient debout.'],
  ['it-IT', 'Un fermaglio di corno tiene fermo lo scialle.'],
  ['pt-BR', 'Uma pulseira de platina maciça fecha com um pino.'],
  ['pt-PT', 'Uma pulseira de platina maciça fecha com um pino.'],
] as const

describe('CC-8.12 development captions at the publication moderation boundary', () => {
  it.each(cleanCaptions)(
    '%s clears %j in its native context',
    async (locale, caption) => {
      const result = await moderate(caption, locale)
      expect(result.text).toMatchObject({ disposition: 'pass', reasons: ['text_clean'] })
      expect(result.outcome).toBe('passed')
    }
  )

  it.each(cleanCaptions)(
    '%s keeps the collision held outside its language',
    async (_, caption) => {
      expect((await moderate(caption, 'en-US')).outcome).toBe('flagged')
    }
  )

  it.each([
    ['es-419', 'Meu pinto el tacón.'],
    ['es-419', 'Pinto. El tacón está aquí.'],
    ['es-419', 'P1nto el tacón.'],
    ['fr-FR', 'Il est bourré de rubans.'],
    ['fr-FR', 'Bourré. De rubans.'],
    ['fr-FR', 'B0urré de rubans.'],
    ['it-IT', 'Corno. Un fermaglio tiene lo scialle.'],
    ['it-IT', 'Il fermaglio di c0rno.'],
    ['pt-BR', 'Ela é platina maciça.'],
    ['pt-BR', 'Platina. Maciça.'],
    ['pt-BR', 'Platina maciza.'],
  ])('%s still withholds %j', async (locale, caption) => {
    expect((await moderate(caption, locale)).outcome).toBe('flagged')
  })
})
