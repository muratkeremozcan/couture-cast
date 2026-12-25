// Story CC-6.15e D14 and X-IPAD-ANCHOR. Copied only into the iPad Story69 test target.
import CryptoKit
import UIKit
import XCTest

@MainActor
extension ShareCardShareSheetUITests {
  struct IPadScene: Codable {
    let token: String
    let scene: String
    let window: String
    let pid: Int
    let bounds: [Double]
  }

  struct IPadFrame: Codable {
    let x, y, width, height: Double
    init(_ frame: CGRect) {
      x = Double(frame.minX)
      y = Double(frame.minY)
      width = Double(frame.width)
      height = Double(frame.height)
    }
  }

  struct IPadStep: Codable {
    let scene: IPadScene
    let screenWindow: IPadFrame
    let deviceOrientation: Int
  }

  struct IPadAnchor: Codable {
    let share: IPadFrame
    let popup: IPadFrame
    let nativeAnchor: IPadFrame
  }

  struct IPadScreenshot: Codable {
    let sha256: String
    let pixelWidth: Int
    let pixelHeight: Int
  }

  struct IPadObservation: Codable {
    let before: IPadStep
    let resized: IPadStep
    let resizedAgain: IPadStep
    let afterClose: IPadStep
    let initialAnchor: IPadAnchor
    let finalAnchor: IPadAnchor
    let anchorScreenshot: IPadScreenshot
    let resizedPopoverScreenshot: IPadScreenshot
  }

  func requireWindowedApps() {
    let settings = XCUIApplication(bundleIdentifier: "com.apple.Preferences")
    settings.launch()
    // These are the user-visible labels in Apple's Windowed Apps setup instructions.
    let multitasking = settings.descendants(matching: .any)
      .matching(NSPredicate(format: "label == %@", "Multitasking & Gestures")).firstMatch
    for _ in 0..<6 where !multitasking.isHittable { settings.swipeUp() }
    XCTAssertTrue(multitasking.isHittable, "iPad multitasking Settings row is reachable")
    multitasking.tap()
    let windowed = settings.descendants(matching: .any)
      .matching(NSPredicate(format: "label == %@", "Windowed Apps")).firstMatch
    XCTAssertTrue(windowed.waitForExistence(timeout: 8), "iPad Windowed Apps option exists")
    XCTAssertTrue(windowed.isHittable, "iPad Windowed Apps option is reachable")
    windowed.tap()
    app.activate()
    XCTAssertTrue(element("tab-home").waitForExistence(timeout: 20))
  }

  /// Home keeps the card's opener inside the collapsed Details section, so it does not exist until
  /// a member opens Details. The phone lane does this in open-today-outfit-details.yaml.
  func ipadOpenDetails() {
    element("tab-home").tap()
    let details = element("today-outfit-details")
    XCTAssertTrue(details.waitForExistence(timeout: 30), "Today's outfit is on Home")
    let opener = app.buttons.matching(identifier: "outfit-share-card-open").firstMatch
    if opener.exists { return }
    for _ in 0..<8 where !details.isHittable { app.swipeUp() }
    XCTAssertTrue(details.isHittable, "Today's Details control is reachable")
    details.tap()
    XCTAssertTrue(opener.waitForExistence(timeout: 15), "Details shows the share card opener")
  }

  /// x,y,width,height in whole points; the failure report keeps only a short line.
  func ipadRect(_ frame: CGRect) -> String {
    [frame.minX, frame.minY, frame.width, frame.height].map { String(Int($0.rounded())) }
      .joined(separator: ",")
  }

  func ipadSample() throws -> (scene: IPadScene, window: XCUIElement) {
    let observed = try XCTUnwrap(read("/ipad-scene", as: IPadScene.self, within: 30))
    XCTAssertEqual(observed.bounds.count, 4)
    let width = observed.bounds[2] - observed.bounds[0]
    let height = observed.bounds[3] - observed.bounds[1]
    let windows = app.windows.allElementsBoundByIndex.filter {
      abs(Double($0.frame.width) - width) <= 2 &&
        abs(Double($0.frame.height) - height) <= 2
    }
    // The open composer is a modal with its own window over the app's, at the same frame. Windows
    // that share one frame measure the same; two different frames leave the size ambiguous.
    XCTAssertEqual(Set(windows.map { ipadRect($0.frame) }).count, 1,
                   "native \(observed.bounds.map { Int($0) }) XCUI "
                     + app.windows.allElementsBoundByIndex.map { ipadRect($0.frame) }.joined(separator: " "))
    return (observed, try XCTUnwrap(windows.first))
  }

  func ipadStep(_ sample: (scene: IPadScene, window: XCUIElement)) -> IPadStep {
    IPadStep(scene: sample.scene, screenWindow: IPadFrame(sample.window.frame),
             deviceOrientation: XCUIDevice.shared.orientation.rawValue)
  }

  func ipadResize(_ sample: (scene: IPadScene, window: XCUIElement), by delta: CGFloat) throws -> (scene: IPadScene, window: XCUIElement) {
    let oldFrame = sample.window.frame
    // The operating system draws the resize affordance in the bottom-right corner. Coordinates
    // are relative to the observed window's own frame and do not change device orientation.
    for inset: CGFloat in [12, 6, 18] {
      let corner = sample.window.coordinate(withNormalizedOffset: CGVector(dx: 1, dy: 1))
        .withOffset(CGVector(dx: -inset, dy: -inset))
      let end = corner.withOffset(CGVector(dx: delta, dy: delta * 0.65))
      corner.press(forDuration: 0.1, thenDragTo: end, withVelocity: .slow, thenHoldForDuration: 0)
      if waitUntil(5, {
        let frame = sample.window.frame
        return abs(frame.width - oldFrame.width) >= 32
      }) {
        return try ipadSample()
      }
    }
    XCTFail("no resize by \(Int(delta)): \(ipadRect(oldFrame)) then \(ipadRect(sample.window.frame))")
    throw ReadError.unavailable
  }

  func ipadAssertControls(_ digest: String, in window: CGRect) {
    let share = readyShare()
    let save = element("share-card-save")
    XCTAssertTrue(save.isHittable && save.isEnabled)
    XCTAssertTrue(share.isHittable && share.isEnabled)
    XCTAssertTrue(window.insetBy(dx: -1, dy: -1).contains(save.frame))
    XCTAssertTrue(window.insetBy(dx: -1, dy: -1).contains(share.frame))
    XCTAssertFalse(save.frame.intersects(share.frame))
    XCTAssertTrue(element("share-card-preview-loaded-\(digest)").exists)
    XCTAssertFalse(element("share-card-error").exists)
  }

  func ipadPopover() throws -> XCUIElement {
    // In a true popover the system activity controller's public filename is inside a Popover
    // accessibility element. Phone-sheet close buttons and zero-size anchors do not qualify.
    let name = NSPredicate(format: "label == %@ OR label == %@", "couturecast-card.png", "couturecast-card")
    let matches = {
      self.app.popovers.allElementsBoundByIndex.filter {
        $0.descendants(matching: .any).matching(name).firstMatch.exists
      }
    }
    XCTAssertTrue(waitUntil(12) { matches().count == 1 },
                  "Share popover: \(app.popovers.count) popovers, sheet \(shareSheetPresented())")
    return try XCTUnwrap(matches().first)
  }

  func ipadAttachScreenshot(_ name: String) throws -> IPadScreenshot {
    let bytes = XCUIScreen.main.screenshot().pngRepresentation
    let decoded = try XCTUnwrap(UIImage(data: bytes)?.cgImage)
    // Keep the exact screen PNG whose digest and decoded pixel dimensions the host will check.
    let attachment = XCTAttachment(data: bytes, uniformTypeIdentifier: "public.png")
    attachment.name = name
    attachment.lifetime = .keepAlways
    add(attachment)
    let digest = SHA256.hash(data: bytes).map { String(format: "%02x", $0) }.joined()
    return IPadScreenshot(sha256: digest, pixelWidth: decoded.width, pixelHeight: decoded.height)
  }

  func ipadOpenShare(_ digest: String, in window: CGRect) throws -> IPadAnchor {
    ipadAssertControls(digest, in: window)
    let share = readyShare()
    let screenRect = share.frame
    let prior = try read("/share-anchor", as: AnchorReport.self)
    let priorItem = try read("/share-item", as: ItemReport.self)
    share.tap()
    let item = try poll("/share-item", as: ItemReport.self) { $0.id != priorItem?.id }
    XCTAssertTrue(item.itemIsFileURL)
    XCTAssertEqual(item.itemSha256, digest)

    let measurement = try poll("/share-anchor", as: AnchorReport.self) {
      $0.session != prior?.session || $0.sequence != prior?.sequence
    }
    XCTAssertTrue(measurement.presented && measurement.mainThread)
    XCTAssertTrue(measurement.sourceViewSet && measurement.sourceViewIsPresenterView)
    let nativeRect = CGRect(x: measurement.sourceRect.x, y: measurement.sourceRect.y,
                            width: measurement.sourceRect.width, height: measurement.sourceRect.height)
    XCTAssertGreaterThan(nativeRect.width, 0)
    XCTAssertGreaterThan(nativeRect.height, 0)
    XCTAssertEqual(nativeRect.minX + window.minX, screenRect.minX, accuracy: 1)
    XCTAssertEqual(nativeRect.minY + window.minY, screenRect.minY, accuracy: 1)
    XCTAssertEqual(nativeRect.width, screenRect.width, accuracy: 1)
    XCTAssertEqual(nativeRect.height, screenRect.height, accuracy: 1)
    let popup = try ipadPopover()
    XCTAssertTrue(window.insetBy(dx: -1, dy: -1).contains(popup.frame),
                  "popover \(ipadRect(popup.frame)) in window \(ipadRect(window))")
    return IPadAnchor(share: IPadFrame(screenRect), popup: IPadFrame(popup.frame),
                      nativeAnchor: IPadFrame(nativeRect))
  }

  @objc func testIPadWindowResizeKeepsComposerAndAnchoredShare() throws {
    XCTAssertEqual(UIDevice.current.userInterfaceIdiom, .pad)
    let labels = try localizedCopy()
    fixture("real")
    requireWindowedApps()
    ipadOpenDetails()
    let digest = try openCard()
    let beforeSample = try ipadSample()
    let before = ipadStep(beforeSample)
    ipadAssertControls(digest, in: beforeSample.window.frame)

    let resizedSample = try ipadResize(beforeSample, by: -150)
    let resized = ipadStep(resizedSample)
    let initial = try ipadOpenShare(digest, in: resizedSample.window.frame)
    let anchorScreenshot = try ipadAttachScreenshot("cc615e-ipad-anchor")

    XCTAssertTrue(closeShareSheet(settlingOn: labels.shareClosed), "first resized popover dismisses")
    ipadAssertControls(digest, in: resizedSample.window.frame)

    // Reopen the UIKit popover at the new width and measure its fresh native Share anchor.
    let againSample = try ipadResize(resizedSample, by: 112)
    let resizedAgain = ipadStep(againSample)
    let final = try ipadOpenShare(digest, in: againSample.window.frame)
    let resizedScreenshot = try ipadAttachScreenshot("cc615e-ipad-popover-after-drag")
    XCTAssertTrue(closeShareSheet(settlingOn: labels.shareClosed), "second resized popover dismisses")
    ipadAssertControls(digest, in: againSample.window.frame)
    let afterClose = ipadStep(try ipadSample())
    let observed = IPadObservation(
      before: before, resized: resized, resizedAgain: resizedAgain, afterClose: afterClose,
      initialAnchor: initial, finalAnchor: final, anchorScreenshot: anchorScreenshot,
      resizedPopoverScreenshot: resizedScreenshot)
    print("CC615E_IPAD_OBSERVATION|\(try JSONEncoder().encode(observed).base64EncodedString())")
  }
}
