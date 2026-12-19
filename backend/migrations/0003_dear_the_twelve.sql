CREATE TABLE `upload_intents` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`conversation_id` text NOT NULL,
	`file_name` text NOT NULL,
	`mime_type` text NOT NULL,
	`media_type` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`storage_key` text NOT NULL,
	`duration_ms` integer,
	`expires_at` integer NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`conversation_id`) REFERENCES `conversations`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "upload_intents_size_positive_check" CHECK("upload_intents"."size_bytes" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `upload_intents_storage_key_unique` ON `upload_intents` (`storage_key`);--> statement-breakpoint
CREATE INDEX `upload_intents_user_id_idx` ON `upload_intents` (`user_id`);--> statement-breakpoint
CREATE INDEX `upload_intents_expires_at_idx` ON `upload_intents` (`expires_at`);--> statement-breakpoint
ALTER TABLE `attachments` ADD `media_type` text DEFAULT 'document' NOT NULL;--> statement-breakpoint
ALTER TABLE `attachments` ADD `duration_ms` integer;--> statement-breakpoint
ALTER TABLE `conversations` ADD `direct_key` text;--> statement-breakpoint
CREATE UNIQUE INDEX `conversations_direct_key_unique` ON `conversations` (`direct_key`);