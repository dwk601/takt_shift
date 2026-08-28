export type CreateScenarioCommand = {
	type: "create_scenario";
	scenarioId: string;
	label: string;
};

export type SelectScenarioCommand = {
	type: "select_scenario";
	scenarioId: string | null;
};

export type RenameScenarioCommand = {
	type: "rename_scenario";
	scenarioId: string;
	label: string;
};

export type DeleteScenarioCommand = {
	type: "delete_scenario";
	scenarioId: string;
};

export type MoveOrderCommand = {
	type: "move_order";
	scenarioId: string;
	orderId: string;
	machineId: string;
	beforeOrderId: string | null;
};

export type OptimizeScenarioCommand = {
	type: "optimize_scenario";
	scenarioId: string;
};

export type RequestReviewCommand = {
	type: "request_review";
	scenarioId: string;
};

export type RejectReviewCommand = {
	type: "reject_review";
	reason?: string;
};

export type ApproveAndCommitCommand = {
	type: "approve_and_commit";
};

export type ResetSandboxCommand = {
	type: "reset_sandbox";
};

export type Command =
	| CreateScenarioCommand
	| SelectScenarioCommand
	| RenameScenarioCommand
	| DeleteScenarioCommand
	| MoveOrderCommand
	| OptimizeScenarioCommand
	| RequestReviewCommand
	| RejectReviewCommand
	| ApproveAndCommitCommand
	| ResetSandboxCommand;

export type ScenarioCommand = Command;
