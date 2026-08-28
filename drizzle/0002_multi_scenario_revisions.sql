ALTER TABLE `sandboxes` ADD `revisions_json` text NOT NULL DEFAULT '[]';
--> statement-breakpoint
ALTER TABLE `sandboxes` ADD `scenarios_json` text NOT NULL DEFAULT '[]';
--> statement-breakpoint
ALTER TABLE `sandboxes` ADD `active_scenario_id` text;
--> statement-breakpoint
UPDATE `sandboxes` SET `revisions_json` = '[' || `committed_json` || ']';
--> statement-breakpoint
UPDATE `sandboxes` SET `scenarios_json` = '[' || `scenario_json` || ']',
       `active_scenario_id` = json_extract(`scenario_json`, '$.id')
 WHERE `scenario_json` IS NOT NULL;
--> statement-breakpoint
ALTER TABLE `sandboxes` DROP COLUMN `scenario_json`;
