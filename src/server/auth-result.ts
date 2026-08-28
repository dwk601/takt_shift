import type { Violation } from "../domain/types";
import type { ReducerResult } from "../state/reducer";

export type UnauthenticatedResult = {
	ok: false;
	reason: "unauthenticated";
};

export type InvalidInputResult = {
	ok: false;
	reason: "invalid_input";
	rejections: Violation[];
};

export type AuthenticatedReducerResult = {
	ok: true;
} & ReducerResult;

export type MutatingServerResult =
	| AuthenticatedReducerResult
	| UnauthenticatedResult
	| InvalidInputResult;
