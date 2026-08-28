export type CreateScenarioCommand = {
	type: "create_scenario";
	scenarioId: string;
	label: string;
};

export type MoveOrderCommand = {
	type: "move_order";
	orderId: string;
	machineId: string;
	beforeOrderId: string | null;
};

export type OptimizeScenarioCommand = {
	type: "optimize_scenario";
};

export type RequestReviewCommand = {
	type: "request_review";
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
	| MoveOrderCommand
	| OptimizeScenarioCommand
	| RequestReviewCommand
	| RejectReviewCommand
	| ApproveAndCommitCommand
	| ResetSandboxCommand;

export type ScenarioCommand = Command;
