CREATE TABLE `calendar_feeds` (
	`token` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` text NOT NULL,
	`last_accessed_at` text,
	`revoked_at` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_calendar_feeds_user` ON `calendar_feeds` (`user_id`);