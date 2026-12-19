ALTER TABLE `messages` ADD `delivered_at` integer;--> statement-breakpoint
ALTER TABLE `messages` ADD `read_at` integer;--> statement-breakpoint
UPDATE `messages` SET `delivered_at` = `created_at` WHERE `delivered_at` IS NULL;