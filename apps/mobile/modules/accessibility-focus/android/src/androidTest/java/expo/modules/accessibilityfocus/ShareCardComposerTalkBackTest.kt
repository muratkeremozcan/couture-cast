// Learning path Step 58: Production status and nightly health, production follow-ups.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#production-follow-ups-after-the-project-close
// Learning path Step 48: Safe branded share-card export.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-48-safe-branded-share-card-export
package expo.modules.accessibilityfocus

import android.accessibilityservice.AccessibilityServiceInfo
import android.app.Instrumentation
import android.app.UiAutomation
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Rect
import android.os.SystemClock
import android.os.Bundle
import android.os.ParcelFileDescriptor
import android.view.accessibility.AccessibilityManager
import android.view.accessibility.AccessibilityNodeInfo
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.After
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import kotlin.math.abs

/** Real TalkBack and the real signed-in Story68 app, separate from module fixture activities. */
@RunWith(AndroidJUnit4::class)
class ShareCardComposerTalkBackTest {
  private val instrumentation = InstrumentationRegistry.getInstrumentation()
  private val automation = instrumentation.getUiAutomation(UiAutomation.FLAG_DONT_SUPPRESS_ACCESSIBILITY_SERVICES)
  private val context = instrumentation.context

  private fun nodes(node: AccessibilityNodeInfo?): List<AccessibilityNodeInfo> {
    if (node == null) return emptyList()
    return listOf(node) + (0 until node.childCount).flatMap { nodes(node.getChild(it)) }
  }
  private fun all() = nodes(automation.rootInActiveWindow)
  private fun hasId(node: AccessibilityNodeInfo, id: String) = node.viewIdResourceName?.substringAfterLast('/') == id
  private fun find(id: String) = all().firstOrNull { hasId(it, id) }
  private val clock = TreeSettling.Clock({ SystemClock.uptimeMillis() }, { SystemClock.sleep(it) })
  private fun dump() = all().joinToString { "${it.viewIdResourceName}:${it.text}:${it.contentDescription}" }
  private fun waitFor(message: String, condition: () -> Boolean) =
    TreeSettling.waitFor(message, clock, diagnostic = ::dump, condition = condition)
  /** Focus returns and jumps are felt by a TalkBack user: 5 s, and the failure names the bound. */
  private val focusLatencies = mutableListOf<TreeSettling.FocusLatency>()
  private val focusHolders = mutableListOf<TreeSettling.FocusHolder>()
  private fun waitForFocus(message: String, condition: () -> Boolean) =
    TreeSettling.waitForFocus(message, clock, diagnostic = ::dump, record = {
      focusLatencies += it
      if (it.timedOut) focusHolders += focusHolder(it.wait)
    }, condition = condition)

  /**
   * Where TalkBack focus is when a focus wait runs out: the focused node's testID in the active
   * window and that window's type (main run 44076358778 timed out on Cancel without saying).
   */
  private fun focusHolder(wait: String): TreeSettling.FocusHolder {
    val focused = runCatching { automation.rootInActiveWindow?.findFocus(AccessibilityNodeInfo.FOCUS_ACCESSIBILITY) }.getOrNull()
    return TreeSettling.FocusHolder(wait, focused?.let { it.viewIdResourceName ?: "" }, activeWindowType())
  }

  /** Window types need interactive-window retrieval, which this failure path turns on itself. */
  private fun activeWindowType(): String = runCatching {
    val info = automation.serviceInfo
    if (info.flags and AccessibilityServiceInfo.FLAG_RETRIEVE_INTERACTIVE_WINDOWS == 0) {
      info.flags = info.flags or AccessibilityServiceInfo.FLAG_RETRIEVE_INTERACTIVE_WINDOWS
      automation.serviceInfo = info
    }
    TreeSettling.FocusHolder.windowTypeName(automation.windows.firstOrNull { it.isActive }?.type)
  }.getOrDefault(TreeSettling.FocusHolder.windowTypeName(null))

  /** Pass or fail, the harness gets every focus wait's latency, and each timeout's holder, as closed lines. */
  @After
  fun reportFocusLatencies() {
    if (focusLatencies.isEmpty() && focusHolders.isEmpty()) return
    val lines = focusLatencies.map { it.line() } + focusHolders.map { it.line() }
    instrumentation.sendStatus(0, Bundle().apply {
      putString(Instrumentation.REPORT_KEY_STREAMRESULT, lines.joinToString("\n", "\n", "\n"))
    })
    focusLatencies.clear()
    focusHolders.clear()
  }
  /** Id plus bounds of every node: it stops changing once the composer tree is complete. */
  private fun signature(): String = all().joinToString("|") {
    val bounds = Rect()
    it.getBoundsInScreen(bounds)
    "${it.viewIdResourceName}@${bounds.flattenToString()}"
  }
  private fun settledTree(message: String) = TreeSettling.settled(message, clock, signature = ::signature)
  private fun tryClick(id: String): Boolean {
    val node = find(id) ?: return false
    node.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SHOW_ON_SCREEN.id)
    return node.performAction(AccessibilityNodeInfo.ACTION_CLICK)
  }
  private fun click(id: String) {
    waitFor("Click $id") { tryClick(id) }
  }
  /**
   * Leaves the composer if it is open. A deep link or screen blur can close it between the look
   * and the click, so a Cancel that is gone by then is the wanted outcome, never a 20 s wait.
   */
  private fun closeComposerIfOpen() {
    val closed = TreeSettling.clickIfPresent(
      clock,
      present = { find("share-card-cancel") != null },
      click = { tryClick("share-card-cancel") },
    )
    assertTrue("The composer's Cancel stayed present and unclickable: ${dump()}", closed)
  }
  private fun label(node: AccessibilityNodeInfo) = (node.contentDescription ?: node.text ?: "").toString()

  private fun showOnScreen(id: String) {
    find(id)?.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SHOW_ON_SCREEN.id)
  }

  private fun waitForCoverStatus(expected: String) {
    showOnScreen("share-card-cover-status")
    waitFor(expected) {
      find("share-card-cover-status")?.let { it.isVisibleToUser && label(it) == expected } == true
    }
  }

  private fun waitForMarker(horizontal: Int, vertical: Int) {
    waitFor("Placement marker at $horizontal% across, $vertical% down") {
      all().any { it.isVisibleToUser && label(it) == "Position $horizontal% across, $vertical% down." }
    }
  }

  /** The center of the rectangle placed between (50%, 50%) and (55%, 55%). */
  private fun coverInteriorPixel(): Int? {
    val area = find("share-card-cover-area")?.takeIf { it.isVisibleToUser } ?: return null
    val bounds = Rect()
    area.getBoundsInScreen(bounds)
    if (bounds.isEmpty || abs(bounds.width().toDouble() / bounds.height() - 936.0 / 900.0) > 0.02) return null
    val screenshot = automation.takeScreenshot() ?: return null
    try {
      if (!Rect(0, 0, screenshot.width, screenshot.height).contains(bounds)) return null
      val pixels = screenshot.copy(Bitmap.Config.ARGB_8888, false) ?: return null
      try {
        val x = bounds.left + (bounds.width() * 0.525).toInt()
        val y = bounds.top + (bounds.height() * 0.525).toInt()
        return pixels.getPixel(x, y)
      } finally {
        pixels.recycle()
      }
    } finally {
      screenshot.recycle()
    }
  }

  private fun shell(command: String): String = ParcelFileDescriptor.AutoCloseInputStream(
    automation.executeShellCommand(command)
  ).use { String(it.readBytes()) }

  private fun fixture(mode: String) {
    require(mode in listOf("real", "deferred", "release", "face_encode_failure_once"))
    // Runtime.exec treats shell quotes as literal URI characters.
    val result = shell("am start -W -a android.intent.action.VIEW -d couturecast-story68://__story68__/share-card?mode=$mode com.couturecast.story68")
    assertTrue("Fixture $mode must reach the Story68 activity: $result", result.lineSequence().any { it.trim() == "Status: ok" })
  }

  private fun cacheFiles(): Set<String> = shell(
    "run-as com.couturecast.story68 find cache/share-cards -name cc68-*.png"
  ).lineSequence().filter { Regex("cache/share-cards/cc68-[a-f0-9-]+\\.png").matches(it) }.toSet()

  private fun assertCacheEnumeration() {
    val probe = "cache/share-cards/cc68-${java.util.UUID.randomUUID()}.png"
    shell("run-as com.couturecast.story68 mkdir -p cache/share-cards")
    shell("run-as com.couturecast.story68 touch $probe")
    try {
      assertTrue("Owned sentinel must be returned by the native cache query", probe in cacheFiles())
    } finally {
      shell("run-as com.couturecast.story68 rm $probe")
    }
  }

  /** Expanded Details stays in the tree while the recommendation action is unavailable. */
  private fun revealOutfitAction() {
    if (find("outfit-recommendation-details") == null) click("today-outfit-details")
    waitFor("Outfit action") { find("outfit-share-card-open") != null }
  }

  private fun assertHeader(title: String, removedContentHeading: String) {
    waitFor("Existing $title header") { all().any { label(it) == title && it.isHeading } }
    assertEquals("Exactly one existing $title header", 1, all().count { label(it) == title && it.isHeading })
    assertFalse("No duplicate content heading", all().any { label(it) == removedContentHeading && it.isHeading })
  }

  /** TalkBack is bound, touch exploration is on and a window is active before any fixture opens. */
  private fun awaitTalkBackReady() {
    val manager = context.getSystemService(AccessibilityManager::class.java)
    waitFor("Actual TalkBack touch exploration required") { manager.isEnabled && manager.isTouchExplorationEnabled }
    waitFor("TalkBack service must be bound") {
      manager.getEnabledAccessibilityServiceList(AccessibilityServiceInfo.FEEDBACK_ALL_MASK)
        .any { it.id.contains("com.google.android.marvin.talkback") }
    }
    waitFor("Active window available") { automation.rootInActiveWindow != null }
  }

  @Test
  fun actualTalkBackCommunityFaceEditorFocusAndRecovery() {
    awaitTalkBackReady()
    fixture("real")
    closeComposerIfOpen()
    // Arm the one-shot failure before the real composer opens.
    fixture("face_encode_failure_once")
    val postId = requireNotNull(InstrumentationRegistry.getArguments().getString("story101PostId"))
    require(postId.matches(Regex("cc68-native-[a-f0-9-]{36}")))
    val opener = "community-share-card-open-$postId"
    val title = "community-card-title-$postId"
    click("tab-community")
    waitFor("Community feed") { find("community-feed-list") != null && find("community-feed-skeleton") == null }
    repeat(2) { if (find(title) == null && find("community-feed-next")?.isEnabled == true) click("community-feed-next") }
    click(title)
    click(opener)
    waitFor("Original Community preview") { all().any { it.viewIdResourceName?.contains("share-card-preview-loaded-") == true } }
    click("share-card-hide-faces")
    waitForFocus("Face editor heading") { find("share-card-privacy-title")?.isAccessibilityFocused == true }

    val widthDp = instrumentation.targetContext.resources.configuration.screenWidthDp
    assertTrue("Phone-width viewport", widthDp in 280..440)
    val coverArea = "share-card-cover-area"
    val undo = "share-card-undo-cover"
    val review = "share-card-review-covers"
    val oneCoverStatus = "1 cover placed."
    val coverFill = Color.rgb(0x38, 0x2d, 0x43) // SHARE_CARD_FACE_COVER_COLOR
    showOnScreen(coverArea)
    var originalPixel: Int? = null
    waitFor("Original photo has a visible uncovered sample") {
      originalPixel = coverInteriorPixel()
      originalPixel != null && originalPixel != coverFill
    }
    click("share-card-move-marker")
    click("share-card-mark-corner")
    waitForCoverStatus("First corner placed. Choose the opposite corner.")
    click("share-card-marker-right")
    waitForMarker(55, 50)
    click("share-card-marker-down")
    waitForMarker(55, 55)
    click("share-card-mark-corner")
    waitForCoverStatus(oneCoverStatus)
    showOnScreen(coverArea)
    waitFor("Placed rectangle draws the opaque cover sample") { coverInteriorPixel() == coverFill }
    click(undo)
    waitForFocus("Face editor placement after final Undo") { find("share-card-cover-area")?.isAccessibilityFocused == true }
    waitForCoverStatus("0 covers placed.")
    showOnScreen(coverArea)
    waitFor("Final Undo restores the original photo sample") { coverInteriorPixel() == originalPixel }
    showOnScreen(review)
    waitFor("Review disabled after final Undo") {
      find(review)?.let { it.isVisibleToUser && !it.isEnabled } == true
    }
    waitFor("Final Undo leaves no live visible Undo control") {
      val node = find(undo)
      node == null || !node.refresh() || !node.isVisibleToUser
    }

    click("share-card-mark-corner")
    waitForCoverStatus("First corner placed. Choose the opposite corner.")
    click("share-card-marker-left")
    waitForMarker(50, 55)
    click("share-card-marker-up")
    waitForMarker(50, 50)
    click("share-card-mark-corner")
    waitForCoverStatus(oneCoverStatus)
    click(review)
    var retrySeen = false
    var retryEnabled = false
    var coverRetained = false
    var exportsBlocked = false
    try {
      waitForFocus("Face editor Retry preview") {
        val tree = all()
        val retry = tree.firstOrNull { hasId(it, "share-card-retry-preview") && it.isVisibleToUser }
        retrySeen = retrySeen || retry != null
        retryEnabled = retryEnabled || retry?.isEnabled == true
        coverRetained = tree.any { hasId(it, "share-card-cover-status") && label(it) == oneCoverStatus }
        exportsBlocked = tree.none {
          (hasId(it, "share-card-save") || hasId(it, "share-card-share")) && it.isEnabled
        }
        retry?.let { it.isEnabled && it.isAccessibilityFocused } == true && coverRetained && exportsBlocked
      }
    } catch (failure: AssertionError) {
      // The host's closed assertion summary keeps this line and omits the private tree dump.
      throw AssertionError(
        "Face editor Retry focus within ${TreeSettling.FOCUS_BOUND_MS} ms " +
          "retrySeen $retrySeen retryEnabled $retryEnabled coverRetained $coverRetained exportsBlocked $exportsBlocked",
        failure,
      )
    }
    click("share-card-retry-preview")
    waitFor("Native encoder approved preview") { find("share-card-edited-native-encoder") != null }
    waitForFocus("Edited preview heading") { find("share-card-privacy-title")?.isAccessibilityFocused == true }

    click("share-card-cancel")
    waitForFocus("Community opener after editor Cancel") { find(opener)?.isAccessibilityFocused == true }
    click("app-top-bar-back")
    waitFor("Community detail dismissed") { find("community-post-detail") == null && find("tab-home") != null }
    instrumentation.sendStatus(0, Bundle().apply {
      putString(Instrumentation.REPORT_KEY_STREAMRESULT, "\nCC101_ANDROID_EDITOR_FOCUS_PASS|$widthDp\n")
    })
  }

  @Test
  fun actualTalkBackOpenSaveCancelTraversalAndFocus() {
    awaitTalkBackReady()
    // The real adapter writes "Saved to photos"; earlier harness steps may leave another mode.
    fixture("real")
    waitFor("Story68 app active") { find("tab-home") != null || find("share-card-cancel") != null }
    closeComposerIfOpen()
    click("tab-home")
    revealOutfitAction()
    click("outfit-share-card-open")
    waitFor("Approved preview") { all().any { it.viewIdResourceName?.contains("share-card-preview-loaded-") == true } }
    waitFor("TalkBack focus on modal title") { find("share-card-title")?.isAccessibilityFocused == true }
    // The tree fills in after the title takes focus: wait for it to be complete and still.
    settledTree("Composer tree settles")
    waitFor("Traversal order title, watermark, save, cancel") {
      TreeSettling.orderHolds(
        all().mapNotNull { it.viewIdResourceName?.substringAfterLast('/') },
        listOf("share-card-title", "share-card-watermark", "share-card-save", "share-card-cancel")
      )
    }
    for (id in listOf("share-card-title", "share-card-save", "share-card-cancel"))
      waitFor("Label of $id") { find(id)?.let { label(it).isNotBlank() } == true }
    // A Save the previous test's old save still holds is disabled yet clickable: wait for both.
    waitFor("Save is enabled and clickable") {
      find("share-card-save")?.let { it.isEnabled && it.isClickable } == true
    }
    click("share-card-save")
    waitFor("Saved status") { all().any { label(it) == "Saved to photos" } }
    // Saved feedback returns TalkBack focus to Save, the same target iOS asserts.
    waitForFocus("TalkBack focus on Save after saving") { find("share-card-save")?.isAccessibilityFocused == true }
    waitForFocus("Focused Save is in the active modal window") { automation.rootInActiveWindow?.findFocus(AccessibilityNodeInfo.FOCUS_ACCESSIBILITY)?.let { hasId(it, "share-card-save") } == true }
    click("share-card-cancel")
    waitFor("Title dismissed") { find("share-card-title") == null }
    waitForFocus("TalkBack restored to opener") { find("outfit-share-card-open")?.isAccessibilityFocused == true }
    waitFor("Restored opener visible") {
      val bounds = Rect()
      find("outfit-share-card-open")?.getBoundsInScreen(bounds)
      !bounds.isEmpty
    }
  }
  @Test
  fun actualTalkBackOwnedSavingAndReopenedFinishingRestoreWatermark() {
    awaitTalkBackReady()
    try {
      fixture("real")
      assertCacheEnumeration()
      closeComposerIfOpen()
      click("tab-home")
      assertHeader("Today", "Outfit")
      click("tab-community")
      assertHeader("Community", "Latest looks")
      click("tab-home")
      revealOutfitAction()
      waitFor("Action label Make a card") { find("outfit-share-card-open")?.let { label(it) } == "Make a card" }
      fixture("deferred")
      click("outfit-share-card-open")
      waitFor("Approved preview and enabled Save") {
        all().any { it.viewIdResourceName?.contains("share-card-preview-loaded-") == true } && find("share-card-save")?.isEnabled == true
      }
      waitFor("Accessibility focus moves to Save") { find("share-card-save")?.performAction(AccessibilityNodeInfo.ACTION_ACCESSIBILITY_FOCUS) == true }
      waitForFocus("Save initially focused") { find("share-card-save")?.isAccessibilityFocused == true }
      val before = cacheFiles()
      click("share-card-save")
      waitFor("Committed file remains owned") { (cacheFiles() - before).isNotEmpty() }
      waitForFocus("Owned Saving without a Cancel focus jump") {
        find("share-card-feedback")?.let { label(it) == "Saving" } == true && find("share-card-save")?.isAccessibilityFocused == true
      }
      assertFalse("No Finishing up label while owned saving", all().any { label(it) == "Finishing up" })
      click("share-card-cancel")
      click("outfit-share-card-open")
      waitFor("Reopened Finishing up") { find("share-card-feedback")?.let { label(it) == "Finishing up" } == true }
      waitForFocus("Old save focuses its Cancel recovery control") { find("share-card-cancel")?.isAccessibilityFocused == true }
      waitFor("Save is disabled while the old save finishes") { find("share-card-save")?.isEnabled == false }
      fixture("release")
      waitFor("Settled old save re-enables the watermark") { find("share-card-watermark")?.isEnabled == true && find("share-card-feedback") == null }
      var checked = false
      waitFor("Watermark state readable") { find("share-card-watermark")?.also { checked = it.isChecked } != null }
      click("share-card-watermark")
      waitFor("Re-enabled watermark toggles") { find("share-card-watermark")?.isChecked != checked }
      assertFalse("No Saved to photos label for the old save", all().any { label(it) == "Saved to photos" })
      click("share-card-cancel")
    } catch (failure: Throwable) {
      // Cleanup runs for the next test's sake; whatever it hits must not replace this failure.
      try { restoreRealFixture() } catch (cleanup: Throwable) { failure.addSuppressed(cleanup) }
      throw failure
    }
    restoreRealFixture()
  }

  private fun restoreRealFixture() {
    fixture("release")
    // The released old save settles before anything else opens the composer. An open composer
    // shows it: the watermark re-enables and Finishing up leaves, as the passing path waits for.
    waitFor("Released old save settles") {
      find("share-card-title") == null ||
        (find("share-card-watermark")?.isEnabled == true && find("share-card-feedback") == null)
    }
    fixture("real")
    closeComposerIfOpen()
  }

}
