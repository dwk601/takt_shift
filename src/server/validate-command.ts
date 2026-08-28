import type { Violation } from "../domain/types";
import type { Command } from "../state/commands";

const COMMAND_TYPES = [
	"create_scenario",
	"select_scenario",
	"rename_scenario",
	"delete_scenario",
	"move_order",
	"optimize_scenario",
	"request_review",
	"reject_review",
	"approve_and_commit",
	"reset_sandbox",
] as const;

type CommandType = (typeof COMMAND_TYPES)[number];
type InputRecord = Record<string, unknown>;

export type CommandValidationResult =
	| { ok: true; command: Command }
	| { ok: false; rejection: Violation };

function invalid(message: string): CommandValidationResult {
	return {
		ok: false,
		rejection: { code: "INVALID_INPUT", message },
	};
}

function isRecord(value: unknown): value is InputRecord {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCommandType(value: unknown): value is CommandType {
	return COMMAND_TYPES.some((commandType) => commandType === value);
}

function hasOnlyKeys(record: InputRecord, keys: readonly string[]): boolean {
	return Object.keys(record).every((key) => keys.includes(key));
}

function nonEmptyString(record: InputRecord, key: string): string | null {
	const value = record[key];
	return typeof value === "string" && value.trim() !== "" ? value : null;
}

function isNullableNonEmptyString(value: unknown): value is string | null {
	return value === null || (typeof value === "string" && value.trim() !== "");
}

function rejectTenantKeys(record: InputRecord): CommandValidationResult | null {
	const forbiddenKeys = [
		"userId",
		"user_id",
		"tenantId",
		"tenant_id",
		"tenantKey",
		"tenant_key",
		"organizationId",
		"organization_id",
		"orgId",
		"org_id",
	];
	if (forbiddenKeys.some((key) => key in record)) {
		return invalid("Commands must not contain a user id or tenant key.");
	}
	return null;
}

export function validateCommand(input: unknown): CommandValidationResult {
	if (!isRecord(input)) {
		return invalid("Command must be a JSON object.");
	}

	const tenantRejection = rejectTenantKeys(input);
	if (tenantRejection) return tenantRejection;

	if (!isCommandType(input.type)) {
		return invalid("Command type is not recognized.");
	}

	switch (input.type) {
		case "create_scenario": {
			if (!hasOnlyKeys(input, ["type", "scenarioId", "label"])) {
				return invalid("create_scenario contains an unknown field.");
			}
			const scenarioId = nonEmptyString(input, "scenarioId");
			const label = nonEmptyString(input, "label");
			if (!scenarioId || !label) {
				return invalid("scenarioId and label must be non-empty strings.");
			}
			if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(scenarioId)) {
				return invalid(
					"scenarioId must start with a letter or number and contain only letters, numbers, underscores, or hyphens.",
				);
			}
			if (label.trim().length > 80) {
				return invalid("label must be at most 80 characters after trimming.");
			}
			return {
				ok: true,
				command: { type: input.type, scenarioId, label },
			};
		}

		case "select_scenario": {
			if (!hasOnlyKeys(input, ["type", "scenarioId"])) {
				return invalid("select_scenario contains an unknown field.");
			}
			const scenarioId = input.scenarioId;
			if (!isNullableNonEmptyString(scenarioId)) {
				return invalid("scenarioId must be a non-empty string or null.");
			}
			return {
				ok: true,
				command: { type: input.type, scenarioId },
			};
		}

		case "rename_scenario": {
			if (!hasOnlyKeys(input, ["type", "scenarioId", "label"])) {
				return invalid("rename_scenario contains an unknown field.");
			}
			const scenarioId = nonEmptyString(input, "scenarioId");
			const label = nonEmptyString(input, "label");
			if (!scenarioId || !label) {
				return invalid("scenarioId and label must be non-empty strings.");
			}
			if (label.trim().length > 80) {
				return invalid("label must be at most 80 characters after trimming.");
			}
			return {
				ok: true,
				command: { type: input.type, scenarioId, label },
			};
		}

		case "delete_scenario": {
			if (!hasOnlyKeys(input, ["type", "scenarioId"])) {
				return invalid("delete_scenario contains an unknown field.");
			}
			const scenarioId = nonEmptyString(input, "scenarioId");
			if (!scenarioId) {
				return invalid("scenarioId must be a non-empty string.");
			}
			return {
				ok: true,
				command: { type: input.type, scenarioId },
			};
		}

		case "move_order": {
			if (
				!hasOnlyKeys(input, [
					"type",
					"scenarioId",
					"orderId",
					"machineId",
					"beforeOrderId",
				])
			) {
				return invalid("move_order contains an unknown field.");
			}
			const scenarioId = nonEmptyString(input, "scenarioId");
			const orderId = nonEmptyString(input, "orderId");
			const machineId = nonEmptyString(input, "machineId");
			const beforeOrderId = input.beforeOrderId;
			if (!scenarioId || !orderId || !machineId) {
				return invalid(
					"scenarioId, orderId, and machineId must be non-empty strings.",
				);
			}
			if (
				beforeOrderId !== null &&
				(typeof beforeOrderId !== "string" || beforeOrderId.trim() === "")
			) {
				return invalid("beforeOrderId must be a non-empty string or null.");
			}
			return {
				ok: true,
				command: {
					type: input.type,
					scenarioId,
					orderId,
					machineId,
					beforeOrderId,
				},
			};
		}

		case "optimize_scenario":
		case "request_review": {
			if (!hasOnlyKeys(input, ["type", "scenarioId"])) {
				return invalid(`${input.type} contains an unknown field.`);
			}
			const scenarioId = nonEmptyString(input, "scenarioId");
			if (!scenarioId) {
				return invalid("scenarioId must be a non-empty string.");
			}
			return { ok: true, command: { type: input.type, scenarioId } };
		}

		case "approve_and_commit":
		case "reset_sandbox":
			if (!hasOnlyKeys(input, ["type"])) {
				return invalid(`${input.type} contains an unknown field.`);
			}
			return { ok: true, command: { type: input.type } };

		case "reject_review": {
			if (!hasOnlyKeys(input, ["type", "reason"])) {
				return invalid("reject_review contains an unknown field.");
			}
			if ("reason" in input) {
				if (typeof input.reason !== "string") {
					return invalid("reason must be a string when provided.");
				}
				return {
					ok: true,
					command: { type: input.type, reason: input.reason },
				};
			}
			return { ok: true, command: { type: input.type } };
		}
	}
}
