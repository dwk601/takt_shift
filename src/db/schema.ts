import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const sandboxes = sqliteTable("sandboxes", {
	userId: text("user_id").primaryKey(),
	status: text("status").notNull(),
	revision: integer("revision").notNull(),
	catalogJson: text("catalog_json").notNull(),
	committedJson: text("committed_json").notNull(),
	revisionsJson: text("revisions_json").notNull(),
	scenariosJson: text("scenarios_json").notNull(),
	activeScenarioId: text("active_scenario_id"),
});
