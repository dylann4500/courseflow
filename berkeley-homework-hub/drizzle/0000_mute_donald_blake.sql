CREATE TABLE `assignments` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`course_id` text NOT NULL,
	`title` text NOT NULL,
	`kind` text NOT NULL,
	`due_at` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`source_url` text,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`course_id`) REFERENCES `courses`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_assignments_user_due` ON `assignments` (`user_id`,`due_at`);--> statement-breakpoint
CREATE INDEX `idx_assignments_course_id` ON `assignments` (`course_id`);--> statement-breakpoint
CREATE INDEX `idx_assignments_open` ON `assignments` (`user_id`,`status`);--> statement-breakpoint
CREATE TABLE `courses` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`source_type` text NOT NULL,
	`source_url` text NOT NULL,
	`accent` text DEFAULT 'blue' NOT NULL,
	`sync_status` text DEFAULT 'ready' NOT NULL,
	`last_synced_at` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_courses_user_id` ON `courses` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `idx_courses_user_code` ON `courses` (`user_id`,`code`);--> statement-breakpoint
CREATE TABLE `integrations` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`provider` text NOT NULL,
	`status` text DEFAULT 'available' NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_integrations_user_provider` ON `integrations` (`user_id`,`provider`);