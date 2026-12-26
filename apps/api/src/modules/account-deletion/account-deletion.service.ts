// Story 8.17 owner: a member's request to delete their account. The worker does the rest.
import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import { Prisma, PrismaClient, type AccountDeletionRequest } from '@prisma/client'
import { randomUUID } from 'node:crypto'
import {
  ACCOUNT_DELETION_CODE_REQUIRED,
  type AccountDeletionNoticeResponse,
  type AccountDeletionReceiptResponse,
  type AccountDeletionStatusResponse,
} from '../../contracts/http.js'
import { createBaseLogger } from '../../logger/pino.config.js'
import {
  AccessTokenIdentityService,
  type AccountDeletionIdentity,
} from '../auth/access-token-identity.service.js'
import { SUPABASE_AUTH_ADMIN, SupabaseAuthAdmin } from '../auth/supabase-auth-admin.js'
import { PremiumEntitlementService } from '../commerce/premium-entitlement.service.js'
import { CommunityService } from '../community/community.service.js'
import {
  DELETION_DEADLINE_MS,
  hasFreshDeletionCode,
  placeholderAddress,
  toDeletionStatus,
} from './account-deletion.policy.js'
import { removeAddressMentions } from './account-deletion-mentions.js'

type Member = Extract<AccountDeletionIdentity, { kind: 'member' }>

const referenceRefused = () =>
  new ConflictException('This reference cannot be used. Send a new one.')

function toReceipt(request: AccountDeletionRequest): AccountDeletionReceiptResponse {
  return { reference: request.reference, ...toDeletionStatus(request) }
}

@Injectable()
export class AccountDeletionService {
  private readonly logger = createBaseLogger().child({ feature: 'account-deletion' })

  constructor(
    @Inject(PrismaClient) private readonly prisma: PrismaClient,
    @Inject(AccessTokenIdentityService)
    private readonly identities: Pick<
      AccessTokenIdentityService,
      'resolveDeletionIdentity'
    >,
    @Inject(CommunityService)
    private readonly community: Pick<CommunityService, 'requestAccountContentErasure'>,
    @Inject(PremiumEntitlementService)
    private readonly entitlements: Pick<PremiumEntitlementService, 'getEntitlement'>,
    @Inject(SUPABASE_AUTH_ADMIN)
    private readonly authAdmin: Pick<SupabaseAuthAdmin, 'deleteUser'>
  ) {}

  /** AC4, AC5: which live subscription, if any, the member has to know about first. */
  async getNotice(token: string): Promise<AccountDeletionNoticeResponse> {
    const caller = await this.identities.resolveDeletionIdentity(token)
    if (caller.kind === 'open') return { subscription: { kind: 'none' } }
    const plan = await this.entitlements.getEntitlement(caller.userId)
    if (!plan || (plan.status !== 'active' && plan.status !== 'grace_period'))
      return { subscription: { kind: 'none' } }
    if (plan.store === 'stripe') return { subscription: { kind: 'web' } }
    if ((plan.store === 'app_store' || plan.store === 'play_store') && plan.willRenew)
      return { subscription: { kind: 'store', store: plan.store } }
    return { subscription: { kind: 'none' } }
  }

  /**
   * AC3, AC6: accepts the deletion. One transaction hides the community content, writes the
   * request and detaches the identity, so the account is either untouched or already out of
   * reach. A repeat answers with the first request, whatever reference it carries.
   */
  async requestDeletion(
    token: string,
    reference: string,
    now = new Date()
  ): Promise<AccountDeletionReceiptResponse> {
    const caller = await this.identities.resolveDeletionIdentity(token)
    if (caller.kind === 'open') return toReceipt(caller.request)
    if (!hasFreshDeletionCode(caller.codeEnteredAt, now))
      throw new ForbiddenException({
        statusCode: 403,
        code: ACCOUNT_DELETION_CODE_REQUIRED,
        message: 'Enter a new emailed code to delete this account.',
      })

    let request: AccountDeletionRequest | undefined
    await this.community.requestAccountContentErasure(caller.userId, undefined, {
      requestedAt: now,
      within: async (tx) => {
        request = await this.accept(tx, caller, reference, now)
      },
    })
    if (!request) throw new Error('Account deletion was not recorded')

    await this.deleteIdentityNow(request)
    this.logger.info({ requestId: request.id }, 'account_deletion_requested')
    return toReceipt(request)
  }

  /** AC14: the private link. An unknown reference learns nothing. */
  async getStatus(reference: string): Promise<AccountDeletionStatusResponse> {
    const request = await this.prisma.accountDeletionRequest.findUnique({
      where: { reference },
    })
    if (!request) throw new NotFoundException('No deletion has this reference.')
    return toDeletionStatus(request)
  }

  /** Runs inside the erasure transaction, which holds this member's locks and privacy guard. */
  private async accept(
    tx: Prisma.TransactionClient,
    { userId, authUserId }: Member,
    reference: string,
    now: Date
  ): Promise<AccountDeletionRequest> {
    const existing = await tx.accountDeletionRequest.findUnique({
      where: { user_id: userId },
    })
    if (existing) return existing
    const user = await tx.user.findUniqueOrThrow({
      where: { id: userId },
      select: { email: true },
    })
    // The lock signup takes, so an account for this address is created before or after, never during.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('user_email:' || ${user.email.toLowerCase()}))`

    const request = await this.createRequest(tx, {
      id: randomUUID(),
      reference,
      user_id: userId,
      auth_user_id: authUserId,
      next_attempt_at: now,
      requested_at: now,
      complete_by: new Date(now.getTime() + DELETION_DEADLINE_MS),
    })
    // A new verified identity claims an unbound row by address, so the address goes with the binding.
    await tx.user.update({
      where: { id: userId },
      data: { email: placeholderAddress(request.id), auth_user_id: null },
    })
    await tx.userProfile.updateMany({
      where: { user_id: userId },
      data: { display_name: null, birthdate: null },
    })
    await tx.pushToken.deleteMany({ where: { user_id: userId } })
    // Compared exactly: a case-insensitive Prisma filter is a LIKE, where `_` matches anything.
    await tx.$executeRaw`DELETE FROM "GuardianInvitation" WHERE lower(guardian_email) = lower(${user.email})`
    await removeAddressMentions(tx, userId, user.email)
    return request
  }

  /** AC6, C1: a reference that is already taken is refused without saying by whom. */
  private async createRequest(
    tx: Prisma.TransactionClient,
    data: Prisma.AccountDeletionRequestUncheckedCreateInput
  ) {
    try {
      return await tx.accountDeletionRequest.create({ data })
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        throw referenceRefused()
      throw error
    }
  }

  /**
   * AC7: signs every device out now. When Supabase is unavailable the request stands: the open
   * request already refuses this identity, and the worker's first step deletes it.
   */
  private async deleteIdentityNow(request: AccountDeletionRequest): Promise<void> {
    if (request.step !== 'identity' || !request.auth_user_id) return
    try {
      await this.authAdmin.deleteUser(request.auth_user_id)
      await this.prisma.accountDeletionRequest.updateMany({
        where: { id: request.id, step: 'identity' },
        data: { step: 'billing' },
      })
    } catch (error) {
      this.logger.warn(
        {
          requestId: request.id,
          errorClass: error instanceof Error ? error.constructor.name : typeof error,
        },
        'account_deletion_identity_deferred'
      )
    }
  }
}
