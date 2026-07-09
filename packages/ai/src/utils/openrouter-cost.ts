import type { Usage } from "../types.ts";

export interface OpenRouterUsageAccounting {
	/** Amount charged to the user's OpenRouter account. */
	cost: number | null;
	/** Whether OpenRouter used the user's upstream provider key. */
	is_byok: boolean;
	cost_details: {
		/** Total inference cost billed through the user's upstream provider account, when available. */
		upstream_inference_cost: number | null;
		/** Upstream cost for prompt processing, including any provider-side cache pricing. */
		upstream_inference_prompt_cost: number;
		/** Upstream cost for completion generation. */
		upstream_inference_completions_cost: number;
		/** Metered server-tool cost already included in OpenRouter's charged `cost`. */
		server_tool_cost?: number | null;
	} | null;
}

function isValidCost(value: unknown): value is number {
	return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

/** OpenRouter by provider ID, which survives baseUrl overrides, or by host, which covers regional endpoints. */
export function isOpenRouterModel(model: { provider: string; baseUrl: string }): boolean {
	return model.provider === "openrouter" || model.baseUrl.includes("openrouter.ai");
}

/** Apply a billed total while preserving the catalog-derived proportions of the component costs. */
export function applyOpenRouterCost(usage: Usage, totalCost: number): void {
	if (!isValidCost(totalCost)) return;
	if (usage.cost.total > 0) {
		const scale = totalCost / usage.cost.total;
		usage.cost.input *= scale;
		usage.cost.output *= scale;
		usage.cost.cacheRead *= scale;
		usage.cost.cacheWrite *= scale;
	} else {
		usage.cost.input = totalCost;
		usage.cost.output = 0;
		usage.cost.cacheRead = 0;
		usage.cost.cacheWrite = 0;
	}
	usage.cost.total = totalCost;
	usage.cost.totalFromProvider = true;
}

/** Apply OpenRouter's billed total, leaving component estimates unchanged unless requested for chat. */
export function applyOpenRouterReportedCost(
	usage: Usage,
	reported: OpenRouterUsageAccounting,
	mode: "total-only" | "scale-components" = "total-only",
): void {
	const total = getOpenRouterReportedCost(reported);
	if (total === undefined) return;
	if (mode === "scale-components") {
		applyOpenRouterCost(usage, total);
	} else {
		usage.cost.total = total;
		usage.cost.totalFromProvider = true;
	}
}

function getOpenRouterReportedCost(reported: OpenRouterUsageAccounting): number | undefined {
	if (!isValidCost(reported.cost)) return;
	if (reported.is_byok === false) return reported.cost;

	if (reported.is_byok === true) {
		const details = reported.cost_details;
		if (!details) return;
		let upstreamCost: unknown = details.upstream_inference_cost;
		if (upstreamCost === null) {
			if (
				!isValidCost(details.upstream_inference_prompt_cost) ||
				!isValidCost(details.upstream_inference_completions_cost)
			) {
				return;
			}
			upstreamCost = details.upstream_inference_prompt_cost + details.upstream_inference_completions_cost;
		}
		if (!isValidCost(upstreamCost)) return;
		const total = reported.cost + upstreamCost;
		if (isValidCost(total)) return total;
	}
}
