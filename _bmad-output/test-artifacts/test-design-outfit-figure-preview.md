# Outfit figure preview test design

The figure must represent the outfit the member is choosing. A wrong garment or a
private image from another session is a release blocker. Use distinct synthetic
garment IDs and recognizable image fixtures. Keep the existing tests and CI lanes.

| Entry       | Web                                                   | Native                                                | Direct assertions                                                                                                                                                                                                            |
| ----------- | ----------------------------------------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Today       | Open Today from the signed-in shell                   | Open the Today tab                                    | Exact ordered IDs, dress and outerwear layering, missing and invalid image fallback, and stable bounds before and after image resolution. Swap one piece, verify the other IDs and actions, and check the Wear this payload. |
| Looks Ideas | Select Ideas in Looks                                 | Select Ideas in the Looks tab                         | One active outfit. Pin a piece and shuffle, check the pinned ID and new unpinned IDs, save, and compare the saved composition with the figure.                                                                               |
| Looks Plan  | Select Plan, then open one scenario                   | Select Plan, then open one scenario                   | Expand one scenario and verify only its figure. Reshuffle the date and verify its current scenario; opening another scenario replaces the previous preview. Preserve the daily action and free preview.                      |
| Looks Saved | Select Saved and open a tile or use View after a save | Select Saved and open a tile or use View after a save | Keep the grid compact. Compare the opened figure to saved composition, including fallback in a missing piece's position. Check signed-out and switched-owner behavior.                                                       |

Use a delayed image response or a delayed owned-data read to exercise session changes.
After a transition, verify prior IDs and image URLs are absent and the current
selection has settled. Check denied consent with a positive control using the same
image fixture under eligible conditions. Exercise the existing image access boundary
with synthetic URLs and check for unexpected private-image requests.

Check the normal-text first fold using the existing web 390 × 664 and native
360 × 640 fixture budgets. Verify the existing action remains reachable and the
figure does not become an extra interactive stop. At 320 px and 200% text on web,
verify readable content and reachable actions in both themes. Check keyboard
navigation and focus return from Swap. The native browser fixture can assert
semantics, bounds, and simulated input. A screenshot of a rendered fixture gives
visual evidence for that fixture. Device screenshots and VoiceOver or TalkBack
speech require a device run and should be recorded separately.

The Closet's Style this piece editor is an anchored selection surface with its
own selected-slot and save flow. It can reuse the figure renderer once its selected
slots are adapted. Trip date choice is a list of eligible saved looks with an
immediate assignment action. Reuse is appropriate for a single reviewed look.
Trace both paths without adding a figure to every picker row.

Step 95 should link directly to cases whose assertions observe the figure,
selection, image fallback, or relevant action from those entry points. Record the
published head SHA, the matching CI run and artifacts, and any device checks that
remain open before reporting the gate.
