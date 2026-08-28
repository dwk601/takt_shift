import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const sandboxes = sqliteTable("sandboxes", {
	userId: text("user_id").primaryKey(),
	status: text("status").notNull(),
	revision: integer("revision").notNull(),
	committedJson: text("committed_json").notNull(),
	scenarioJson: text("scenario_json"),
});
