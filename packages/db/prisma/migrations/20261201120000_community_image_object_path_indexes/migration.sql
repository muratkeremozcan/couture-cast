-- Story 8.3 review: the daily orphan object sweep asks, in batches of 500 paths, whether any
-- post, draft, moderation event or report still names an object
-- (`image_object_path = ANY($1::text[])`). Without these indexes each batch scanned all three
-- tables; with them each batch is an index lookup.
CREATE INDEX "LookbookPost_image_object_path_idx" ON "LookbookPost"("image_object_path");
CREATE INDEX "ModerationEvent_image_object_path_idx" ON "ModerationEvent"("image_object_path");
CREATE INDEX "CommunityPostReport_image_object_path_idx" ON "CommunityPostReport"("image_object_path");
