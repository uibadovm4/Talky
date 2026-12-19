PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_attachments` (
	`id` text PRIMARY KEY NOT NULL,
	`message_id` text NOT NULL,
	`file_name` text NOT NULL,
	`mime_type` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`storage_key` text NOT NULL,
	`content` blob,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`message_id`) REFERENCES `messages`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "attachments_size_positive_check" CHECK("__new_attachments"."size_bytes" >= 0)
);
--> statement-breakpoint
INSERT INTO `__new_attachments`("id", "message_id", "file_name", "mime_type", "size_bytes", "storage_key", "content", "created_at") SELECT "id", "message_id", "file_name", "mime_type", "size_bytes", "storage_key", "content", "created_at" FROM `attachments`;--> statement-breakpoint
DROP TABLE `attachments`;--> statement-breakpoint
ALTER TABLE `__new_attachments` RENAME TO `attachments`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `attachments_message_id_idx` ON `attachments` (`message_id`);--> statement-breakpoint
CREATE TABLE `__new_blocked_users` (
	`id` text PRIMARY KEY NOT NULL,
	`blocker_id` text NOT NULL,
	`blocked_id` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`blocker_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`blocked_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "blocked_users_no_self_check" CHECK("__new_blocked_users"."blocker_id" <> "__new_blocked_users"."blocked_id")
);
--> statement-breakpoint
INSERT INTO `__new_blocked_users`("id", "blocker_id", "blocked_id", "created_at") SELECT "id", "blocker_id", "blocked_id", "created_at" FROM `blocked_users`;--> statement-breakpoint
DROP TABLE `blocked_users`;--> statement-breakpoint
ALTER TABLE `__new_blocked_users` RENAME TO `blocked_users`;--> statement-breakpoint
CREATE UNIQUE INDEX `blocked_users_pair_unique` ON `blocked_users` (`blocker_id`,`blocked_id`);--> statement-breakpoint
CREATE INDEX `blocked_users_blocked_id_idx` ON `blocked_users` (`blocked_id`);--> statement-breakpoint
CREATE TABLE `__new_friend_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`sender_id` text NOT NULL,
	`receiver_id` text NOT NULL,
	`pair_key` text NOT NULL,
	`status` text DEFAULT 'PENDING' NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`sender_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`receiver_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "friend_requests_no_self_check" CHECK("__new_friend_requests"."sender_id" <> "__new_friend_requests"."receiver_id"),
	CONSTRAINT "friend_requests_status_check" CHECK("__new_friend_requests"."status" in ('PENDING', 'ACCEPTED', 'REJECTED', 'CANCELED'))
);
--> statement-breakpoint
INSERT INTO `__new_friend_requests`("id", "sender_id", "receiver_id", "pair_key", "status", "created_at", "updated_at") SELECT "id", "sender_id", "receiver_id", "pair_key", "status", "created_at", "updated_at" FROM `friend_requests`;--> statement-breakpoint
DROP TABLE `friend_requests`;--> statement-breakpoint
ALTER TABLE `__new_friend_requests` RENAME TO `friend_requests`;--> statement-breakpoint
CREATE UNIQUE INDEX `friend_requests_pair_key_unique` ON `friend_requests` (`pair_key`);--> statement-breakpoint
CREATE INDEX `friend_requests_sender_status_created_idx` ON `friend_requests` (`sender_id`,`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `friend_requests_receiver_status_created_idx` ON `friend_requests` (`receiver_id`,`status`,`created_at`);--> statement-breakpoint
CREATE TABLE `__new_friendships` (
	`id` text PRIMARY KEY NOT NULL,
	`user_one_id` text NOT NULL,
	`user_two_id` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`user_one_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_two_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "friendships_canonical_pair_check" CHECK("__new_friendships"."user_one_id" < "__new_friendships"."user_two_id")
);
--> statement-breakpoint
INSERT INTO `__new_friendships`("id", "user_one_id", "user_two_id", "created_at") SELECT "id", "user_one_id", "user_two_id", "created_at" FROM `friendships`;--> statement-breakpoint
DROP TABLE `friendships`;--> statement-breakpoint
ALTER TABLE `__new_friendships` RENAME TO `friendships`;--> statement-breakpoint
CREATE UNIQUE INDEX `friendships_pair_unique` ON `friendships` (`user_one_id`,`user_two_id`);--> statement-breakpoint
CREATE INDEX `friendships_user_one_idx` ON `friendships` (`user_one_id`);--> statement-breakpoint
CREATE INDEX `friendships_user_two_idx` ON `friendships` (`user_two_id`);--> statement-breakpoint
CREATE TABLE `__new_user_statuses` (
	`user_id` text PRIMARY KEY NOT NULL,
	`status` text DEFAULT 'OFFLINE' NOT NULL,
	`last_seen` integer,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "user_statuses_status_check" CHECK("__new_user_statuses"."status" in ('ONLINE', 'IDLE', 'OFFLINE'))
);
--> statement-breakpoint
INSERT INTO `__new_user_statuses`("user_id", "status", "last_seen", "updated_at") SELECT "user_id", "status", "last_seen", "updated_at" FROM `user_statuses`;--> statement-breakpoint
DROP TABLE `user_statuses`;--> statement-breakpoint
ALTER TABLE `__new_user_statuses` RENAME TO `user_statuses`;--> statement-breakpoint
CREATE INDEX `user_statuses_status_idx` ON `user_statuses` (`status`);