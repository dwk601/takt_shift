import type { Violation } from "../domain/types";
import type { ReducerResult } from "../state/reducer";

export type InvalidInputResult = {
	ok: false;
	reason: "invalid_input";
	rejections: Violation[];
};

export type ReducerSuccessResult = {
	ok: true;
} & ReducerResult;

export type MutatingServerResult = ReducerSuccessResult | InvalidInputResult;
