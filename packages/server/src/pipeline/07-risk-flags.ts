/**
 * Step 7: risk flags. Code only, no AI, so a flag fires every time and not most of the time.
 * One rule per FlagRuleId, see architecture section 3, "Risk flag rules". The two open thresholds come from
 * config.pipeline.risk and switch the numeric part of their rule off while undefined.
 */
import type { Answer, Fact, Flag, FlatChecklist } from "@onsite/shared";
import type { Config } from "../config";
import { NotImplementedError } from "../errors";

export function riskFlags(_input: { flat: FlatChecklist; facts: Fact[]; answers: Answer[]; thresholds: Config["pipeline"]["risk"] }): Flag[] {
  throw new NotImplementedError("pipeline/07-risk-flags");
}
