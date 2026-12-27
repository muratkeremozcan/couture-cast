// Story 8.17 owner: how often one address may read deletion states (C1).
import { createHash } from 'node:crypto'
import {
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  type OnModuleDestroy,
} from '@nestjs/common'
import Redis from 'ioredis'
import { getRedisConfig, redisOptionsFromConfig } from '../../config/redis.js'

export const ACCOUNT_DELETION_REDIS = Symbol('ACCOUNT_DELETION_REDIS')
export const STATUS_READS_PER_MINUTE = 30
const WINDOW_SECONDS = 60

const COUNT_READ_SCRIPT = `local reads = redis.call('INCR', KEYS[1])
if reads == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return reads`

/** The one command this limiter sends, so a test double needs no cast. */
export interface StatusLimiterRedis {
  eval(script: string, keyCount: 1, key: string, windowSeconds: number): Promise<unknown>
}

export function createStatusLimiterRedis(): Redis {
  const config = getRedisConfig()
  const client = new Redis(config.url, {
    ...redisOptionsFromConfig(config),
    maxRetriesPerRequest: 1,
    enableOfflineQueue: true,
    connectTimeout: 1000,
    commandTimeout: 500,
    lazyConnect: true,
  })
  client.on('error', () => undefined)
  return client
}

@Injectable()
export class AccountDeletionStatusLimiter implements OnModuleDestroy {
  constructor(
    @Inject(ACCOUNT_DELETION_REDIS)
    private readonly redis: StatusLimiterRedis & Partial<Pick<Redis, 'disconnect'>>
  ) {}

  /**
   * Refuses the reads past the limit in the current minute. When Redis is unavailable the read
   * goes ahead: a reference has 122 random bits, so the limit saves work and guards no secret.
   * Only a hash of the address is stored, for one minute.
   */
  async countRead(address: string | undefined): Promise<void> {
    const key = createHash('sha256')
      .update(address ?? 'unknown')
      .digest('base64url')
    let reads: unknown
    try {
      reads = await this.redis.eval(
        COUNT_READ_SCRIPT,
        1,
        `account-deletion-status:${key}`,
        WINDOW_SECONDS
      )
    } catch {
      return
    }
    if (Number(reads) > STATUS_READS_PER_MINUTE)
      throw new HttpException(
        {
          statusCode: 429,
          error: 'Too Many Requests',
          message: 'Too many reads. Try again in a minute.',
        },
        HttpStatus.TOO_MANY_REQUESTS
      )
  }

  onModuleDestroy() {
    this.redis.disconnect?.()
  }
}
