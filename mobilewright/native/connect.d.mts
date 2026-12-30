import type { Device, Screen } from '@mobilewright/core'
import type { MobilecliDriver } from '@mobilewright/driver-mobilecli'
import type { DeviceType, MobilewrightDriver, Platform } from '@mobilewright/protocol'

export declare const DEFAULT_APP_LABEL: string
export declare const DEFAULT_BUNDLE_ID: string
export declare const DEFAULT_METRO_URL: string

export interface DevClientUrlOptions {
  disableMenuAutoLaunch?: boolean
}

export declare function devClientUrl(
  metroUrl?: string,
  options?: DevClientUrlOptions
): string

export interface NativeDriverOptions {
  url?: string
  appLabel?: string
  onDialog?: (title: string) => void
}

export declare class NativeDriver extends MobilecliDriver {
  readonly appLabel: string
  readonly onDialog?: (title: string) => void
  constructor(options?: NativeDriverOptions)
}

export declare function resolveAndroidAvdName(serial: string, adb?: string): string

export declare function resolveDriverUrl(options: {
  deviceId: string
  serial?: string
  port?: number
  url?: string
}): string

export interface ConnectNativeDeviceOptions {
  platform: Platform
  deviceId: string
  serial?: string
  deviceType?: DeviceType
  bundleId?: string
  adb?: string
  port?: number
  url?: string
  appLabel?: string
  timeout?: number
  actionTimeout?: number
  expectTimeout?: number
  appLaunchTimeout?: number
  animations?: 'on' | 'off'
  onDialog?: (title: string) => void
  driver?: MobilewrightDriver
  connect?: (params: Record<string, unknown>) => Promise<Device>
  resolveAvdName?: (serial: string, adb?: string) => string
}

export interface NativeDeviceSession {
  readonly device: Device
  readonly screen: Screen
  readonly driver: MobilewrightDriver
  readonly platform: Platform
  readonly deviceId: string
  readonly serial?: string
  readonly bundleId: string
  readonly answeredDialogs: string[]
  openDevClient(link?: string, options?: DevClientUrlOptions): Promise<string>
  close(): Promise<void>
}

export declare function connectNativeDevice(
  options: ConnectNativeDeviceOptions
): Promise<NativeDeviceSession>

export declare function withNativeDevice<T>(
  options: ConnectNativeDeviceOptions,
  work: (session: NativeDeviceSession) => Promise<T>
): Promise<T>
