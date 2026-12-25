import Foundation

private func require(_ condition: @autoclosure () -> Bool, _ message: String) {
  guard condition() else {
    fatalError(message)
  }
}

@main
struct WatchSyncSupportTests {
  static func main() {
    let pending = PendingWatchPayload()
    pending.replace(with: "first")
    pending.replace(with: "latest")
    var sent: [String] = []
    pending.send { _ in false }
    pending.send {
      sent.append($0)
      return true
    }
    require(sent == ["latest"], "A refused send must keep the latest payload, and only that one")
    pending.send {
      sent.append($0)
      return true
    }
    require(sent == ["latest"], "A delivered payload must not be sent again")
    let record: (String) -> Bool = {
      sent.append($0)
      return true
    }
    pending.sendSaved({ "saved" }, record)
    require(sent == ["latest", "saved"], "A saved payload must reach a watch paired later")
    pending.replace(with: "newest")
    pending.sendSaved({ "older save" }, record)
    require(sent.last == "saved", "A saved payload must not go out while a newer one waits")
    pending.send(record)
    require(sent.last == "newest", "The newer payload must still be sent")

    let restarted = PendingWatchPayload()
    restarted.sendSaved({ "another member's" }, record)
    require(sent.last == "newest", "A saved payload must wait until its member is confirmed")
    restarted.confirmSaved()
    restarted.sendSaved({ "saved" }, record)
    require(sent.last == "saved", "A confirmed saved payload must be sent after a restart")

    let payload = """
      {
        "currentTemp": "70°F",
        "feelsLikeTemp": "68°F",
        "lastUpdated": "2026-07-27T12:00:00.000Z",
        "unknownField": "private"
      }
      """
    let optimized = WatchPayloadProjection.optimizedPayload(from: payload)
    require(optimized?.contains("feelsLikeTemp") == true, "Watch fields must be retained")
    require(optimized?.contains("currentTemp") == false, "Unused fields must be removed")
    require(optimized?.contains("unknownField") == false, "Unknown fields must be removed")

    let validMessage: [String: Any] = [
      WatchHandoff.messageKey: "mobile://(tabs)?source=watch&slot=now"
    ]
    require(
      WatchHandoff.validatedURL(from: validMessage) != nil,
      "Valid watch handoffs must be accepted"
    )
    let invalidMessage: [String: Any] = [
      WatchHandoff.messageKey: "https://example.com"
    ]
    require(
      WatchHandoff.validatedURL(from: invalidMessage) == nil,
      "External handoff URLs must be rejected"
    )

    print("WatchSyncSupportTests passed")
  }
}
