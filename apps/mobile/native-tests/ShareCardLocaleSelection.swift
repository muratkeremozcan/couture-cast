import XCTest

/// Share-card proofs change language through the same Profile destination a member uses.
@MainActor
func selectShareCardLocale(
  _ locale: String,
  in app: XCUIApplication,
  file: StaticString = #filePath,
  line: UInt = #line
) {
  func element(_ id: String) -> XCUIElement {
    app.descendants(matching: .any).matching(identifier: id).firstMatch
  }

  let settings = element("settings-screen")
  let language = element("settings-language-screen")
  if !language.exists {
    if !settings.exists {
      let settingsTab = element("tab-settings")
      XCTAssertTrue(settingsTab.waitForExistence(timeout: 15), "Profile tab present", file: file, line: line)
      settingsTab.tap()
      if !settings.waitForExistence(timeout: 10) { settingsTab.tap() }
      XCTAssertTrue(settings.waitForExistence(timeout: 10), "Profile screen present", file: file, line: line)
    }
    let languageRow = element("profile-language-row")
    for _ in 0..<8 where !languageRow.isHittable { app.swipeUp() }
    XCTAssertTrue(languageRow.isHittable, "Profile Language row present", file: file, line: line)
    languageRow.tap()
    if !language.waitForExistence(timeout: 10) && languageRow.isHittable { languageRow.tap() }
    XCTAssertTrue(language.waitForExistence(timeout: 10), "Language screen present", file: file, line: line)
  }

  let choice = element("locale-btn-\(locale)")
  for _ in 0..<8 where !choice.exists || (choice.isEnabled && !choice.isHittable) { app.swipeUp() }
  XCTAssertTrue(choice.exists, "Language option \(locale) present", file: file, line: line)
  if choice.isEnabled { choice.tap() }

  // The selected button stays disabled after saving. Another enabled option proves the change
  // finished, since the screen disables every option while a language change is in flight.
  let otherEnabled = app.descendants(matching: .any).matching(
    NSPredicate(format: "identifier BEGINSWITH %@ AND identifier != %@ AND enabled == true", "locale-btn-", "locale-btn-\(locale)")
  ).firstMatch
  let settled = XCTNSPredicateExpectation(
    predicate: NSPredicate { _, _ in choice.exists && !choice.isEnabled && otherEnabled.exists },
    object: nil
  )
  XCTAssertEqual(XCTWaiter.wait(for: [settled], timeout: 15), .completed, "Selected language \(locale) settled", file: file, line: line)

  let back = element("app-top-bar-back")
  back.tap()
  if !settings.waitForExistence(timeout: 10) && language.exists { back.tap() }
  XCTAssertTrue(settings.waitForExistence(timeout: 10), "Returned to Profile", file: file, line: line)
}
