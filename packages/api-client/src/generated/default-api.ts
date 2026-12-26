/* eslint-disable */
import { BaseAPI, type Configuration } from './runtime'
import {
  AccountApi,
  AlertsApi,
  AuthApi,
  ComfortApi,
  CommerceApi,
  CommunityApi,
  CommunitySyncApi,
  EventsApi,
  GuardianApi,
  HealthApi,
  LocationsApi,
  ModerationApi,
  PaletteAdvisorApi,
  PersonalizationApi,
  PlannerApi,
  PremiumThemeApi,
  PrivacyApi,
  RitualApi,
  ShareCardsApi,
  SubscriptionApi,
  TripsApi,
  UserApi,
  WardrobeApi,
  WeatherApi,
} from './apis'

type PublicApi<T> = Pick<T, keyof T>

function applyApiMixins(
  derivedCtor: typeof DefaultApi,
  baseCtors: Array<typeof BaseAPI>
) {
  for (const baseCtor of baseCtors) {
    for (const propertyName of Object.getOwnPropertyNames(baseCtor.prototype)) {
      if (propertyName === 'constructor') {
        continue
      }

      const descriptor = Object.getOwnPropertyDescriptor(baseCtor.prototype, propertyName)
      if (descriptor) {
        Object.defineProperty(derivedCtor.prototype, propertyName, descriptor)
      }
    }
  }
}

export interface DefaultApi
  extends PublicApi<AccountApi>,
    PublicApi<AlertsApi>,
    PublicApi<AuthApi>,
    PublicApi<ComfortApi>,
    PublicApi<CommerceApi>,
    PublicApi<CommunityApi>,
    PublicApi<CommunitySyncApi>,
    PublicApi<EventsApi>,
    PublicApi<GuardianApi>,
    PublicApi<HealthApi>,
    PublicApi<LocationsApi>,
    PublicApi<ModerationApi>,
    PublicApi<PaletteAdvisorApi>,
    PublicApi<PersonalizationApi>,
    PublicApi<PlannerApi>,
    PublicApi<PremiumThemeApi>,
    PublicApi<PrivacyApi>,
    PublicApi<RitualApi>,
    PublicApi<ShareCardsApi>,
    PublicApi<SubscriptionApi>,
    PublicApi<TripsApi>,
    PublicApi<UserApi>,
    PublicApi<WardrobeApi>,
    PublicApi<WeatherApi> {}

export class DefaultApi extends BaseAPI {
  constructor(configuration?: Configuration) {
    super(configuration)
  }
}

applyApiMixins(DefaultApi, [
  AccountApi,
  AlertsApi,
  AuthApi,
  ComfortApi,
  CommerceApi,
  CommunityApi,
  CommunitySyncApi,
  EventsApi,
  GuardianApi,
  HealthApi,
  LocationsApi,
  ModerationApi,
  PaletteAdvisorApi,
  PersonalizationApi,
  PlannerApi,
  PremiumThemeApi,
  PrivacyApi,
  RitualApi,
  ShareCardsApi,
  SubscriptionApi,
  TripsApi,
  UserApi,
  WardrobeApi,
  WeatherApi,
])
