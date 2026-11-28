import { describe, expect, it } from "vitest";
import { evalSummary } from "./routes";

describe("the accuracy page's numbers", () => {
  it("fit the schema and add up", () => {
    expect(evalSummary.suites.map((suite) => suite.id)).toEqual(["visits_original", "visits_hard", "photos", "chat"]);
    for (const suite of evalSummary.suites) {
      expect(suite.after.total).toBeGreaterThan(0);
      expect(suite.after.correct).toBeLessThanOrEqual(suite.after.total);
      for (const group of suite.groups) for (const row of group.rows) expect(row.after.correct).toBeLessThanOrEqual(row.after.total);
    }
    // The rows of "By visit" are the whole suite, split up.
    for (const suite of evalSummary.suites.filter((entry) => entry.id.startsWith("visits"))) {
      const byVisit = suite.groups.find((group) => group.title === "By visit")!.rows;
      expect(byVisit.reduce((total, row) => total + row.after.total, 0)).toBe(suite.after.total);
      expect(byVisit.reduce((total, row) => total + row.after.correct, 0)).toBe(suite.after.correct);
    }
    // Every point that was lost shows up as a failure.
    for (const suite of evalSummary.suites) {
      const lost = evalSummary.failures.filter((failure) => failure.suite === suite.id && !failure.where.some((place) => place.includes("probe"))).reduce((total, failure) => total + failure.count, 0);
      expect(lost).toBe(suite.after.total - suite.after.correct);
    }
  });
});
