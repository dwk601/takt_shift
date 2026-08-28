CREATE TABLE `sandboxes` (
	`user_id` text PRIMARY KEY NOT NULL,
	`status` text NOT NULL,
	`revision` integer NOT NULL,
	`committed_json` text NOT NULL,
	`scenario_json` text
);
