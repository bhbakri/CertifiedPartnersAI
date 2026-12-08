import { effectiveFacts } from "./contacts.js";
// A human's prospect decision is independent of the email draft lifecycle.
export const prospectStatus = (r) =>
  r.workflow?.prospect_status ||
  (r.workflow?.stage === "rejected" ? "rejected" : "pending");
export function classifyResearch(r) {
  const rules = r.prepared.profile.rules,
    score = r.prepared.fit_score.total;
  const excluded = (rules.industry?.excluded || []).some((x) =>
    effectiveFacts(r).some(
      (f) =>
        f.field === "industry" && f.value.toLowerCase() === x.toLowerCase(),
    ),
  );
  if (excluded)
    return { group: "poor", reason: "Industry excluded by this profile." };
  if (r.identity !== "likely")
    return { group: "needs_review", reason: "Company identity needs review." };
  const { queueMin = 50, strongMin = 75 } = rules.thresholds || {};
  if (score >= strongMin)
    return {
      group: "strong",
      reason: `Meets the strong-fit threshold (${strongMin}).`,
    };
  if (score < queueMin)
    return {
      group: "poor",
      reason: `Below the review threshold (${queueMin}).`,
    };
  return {
    group: "needs_review",
    reason: `Between the review (${queueMin}) and strong-fit (${strongMin}) thresholds.`,
  };
}
