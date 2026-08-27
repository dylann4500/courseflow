CREATE TABLE `google_calendar_connections` (
	`user_id` text PRIMARY KEY NOT NULL,
	`encrypted_refresh_token` text NOT NULL,
	`google_email` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`last_synced_at` text
);
--> statement-breakpoint
CREATE TABLE `google_oauth_states` (
	`state` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`expires_at` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_google_oauth_states_user` ON `google_oauth_states` (`user_id`);