// Story 3.4 Task 1 step 1 owner: activate WatchConnectivity session and transfer payloads in apps/mobile/targets/widgets/WidgetSharedModule.swift
import Foundation
import React
import UIKit
import WatchConnectivity
import WidgetKit

@objc(WidgetSharedModule)
class WidgetSharedModule: NSObject, WCSessionDelegate {
  private let appGroup = "group.com.couturecast.app"
  private let payloadKey = "widgetPayload"
  private let pendingWatchPayload = PendingWatchPayload()

  override init() {
    super.init()
    if WCSession.isSupported() {
      let session = WCSession.default
      session.delegate = self
      session.activate()
    }
  }

  @objc
  static func requiresMainQueueSetup() -> Bool {
    true
  }

  @objc(setWidgetData:resolver:rejecter:)
  func setWidgetData(
    _ payload: String,
    resolver resolve: RCTPromiseResolveBlock,
    rejecter reject: RCTPromiseRejectBlock
  ) {
    guard let sharedDefaults = UserDefaults(suiteName: appGroup) else {
      reject(
        "widget_storage_unavailable",
        "The widget App Group store is unavailable.",
        nil
      )
      return
    }

    guard WatchPayloadProjection.optimizedPayload(from: payload) != nil else {
      reject("widget_payload_invalid", "The widget payload is malformed or invalid.", nil)
      return
    }

    sharedDefaults.set(payload, forKey: payloadKey)
    guard sharedDefaults.string(forKey: payloadKey) == payload else {
      reject("widget_storage_write_failed", "The widget payload could not be saved.", nil)
      return
    }

    WidgetCenter.shared.reloadAllTimelines()

    synchronizeWatch(with: payload)

    resolve(nil)
  }

  /// The app has checked who is signed in, so the saved payload may go to the watch.
  @objc
  func connectWatch() {
    pendingWatchPayload.confirmSaved()
    if WCSession.isSupported() {
      sendSavedPayload(through: WCSession.default)
    }
  }

  private func synchronizeWatch(with payload: String) {
    guard WCSession.isSupported() else {
      return
    }
    guard
      let optimizedPayload = WatchPayloadProjection.optimizedPayload(
        from: payload
      )
    else {
      print("[WidgetSharedModule] Watch payload projection failed.")
      return
    }

    pendingWatchPayload.replace(with: optimizedPayload)
    let session = WCSession.default
    guard session.activationState == .activated else {
      session.activate()
      return
    }
    drainPendingPayload(through: session)
  }

  private func sendWatchPayload(
    _ payload: String,
    through session: WCSession,
    refreshesComplication: Bool = true
  ) -> Bool {
    let context = [payloadKey: payload]
    do {
      try session.updateApplicationContext(context)
    } catch {
      print(
        "[WidgetSharedModule] Failed to update watch context: "
          + error.localizedDescription
      )
      return false
    }

    if refreshesComplication, session.isComplicationEnabled,
      session.remainingComplicationUserInfoTransfers > 0
    {
      session.transferCurrentComplicationUserInfo(context)
    }
    return true
  }

  private func openWatchHandoff(_ message: [String: Any]) {
    guard let url = WatchHandoff.validatedURL(from: message) else {
      print("[WidgetSharedModule] Rejected invalid watch handoff.")
      return
    }
    DispatchQueue.main.async {
      UIApplication.shared.open(url, options: [:])
    }
  }

  private func drainPendingPayload(through session: WCSession) {
    guard session.activationState == .activated else {
      return
    }
    pendingWatchPayload.send { sendWatchPayload($0, through: session) }
  }

  /// The phone saves its payload only when it reads a new forecast. A watch paired, or a watch app
  /// installed, after that save gets the saved payload, also when the phone app restarted since.
  /// It leaves the few daily complication transfers to new forecasts.
  private func sendSavedPayload(through session: WCSession) {
    drainPendingPayload(through: session)
    guard session.activationState == .activated else {
      return
    }
    pendingWatchPayload.sendSaved {
      UserDefaults(suiteName: appGroup)?.string(forKey: payloadKey)
        .flatMap(WatchPayloadProjection.optimizedPayload(from:))
    } _: {
      sendWatchPayload($0, through: session, refreshesComplication: false)
    }
  }

  // MARK: - WCSessionDelegate

  func session(
    _ session: WCSession,
    activationDidCompleteWith activationState: WCSessionActivationState,
    error: Error?
  ) {
    if let error {
      print("[WidgetSharedModule] WCSession activation failed: \(error.localizedDescription)")
      return
    }
    sendSavedPayload(through: session)
  }

  func sessionDidBecomeInactive(_ session: WCSession) {
    print("[WidgetSharedModule] WCSession became inactive")
  }

  func sessionDidDeactivate(_ session: WCSession) {
    print("[WidgetSharedModule] WCSession deactivated. Reactivating.")
    let defaultSession = WCSession.default
    defaultSession.activate()
    drainPendingPayload(through: defaultSession)
  }

  func sessionWatchStateDidChange(_ session: WCSession) {
    sendSavedPayload(through: session)
  }

  func sessionReachabilityDidChange(_ session: WCSession) {
    print("[WidgetSharedModule] WCSession reachability changed: \(session.isReachable)")
    if session.isReachable {
      drainPendingPayload(through: session)
    }
  }

  func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
    openWatchHandoff(message)
  }

  func session(
    _ session: WCSession,
    didReceiveMessage message: [String: Any],
    replyHandler: @escaping ([String: Any]) -> Void
  ) {
    openWatchHandoff(message)
    replyHandler(["accepted": true])
  }

  func session(
    _ session: WCSession,
    didReceiveUserInfo userInfo: [String: Any]
  ) {
    openWatchHandoff(userInfo)
  }
}
