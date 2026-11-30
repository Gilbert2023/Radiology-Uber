import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { setup, teardown, one, q } from "./helpers";
import { submitSurvey, surveyStats } from "../src/server/services/survey";
import { ALL_ITEMS } from "../src/lib/survey";
import { localDate, addDays } from "../src/lib/time";
import { DomainError } from "../src/server/errors";

before(setup);
after(teardown);

const full = (v: number, extra: Record<string, unknown> = {}) => ({ ...Object.fromEntries(ALL_ITEMS.map((i) => [`q_${i.key}`, String(v)])), overall: String(Math.min(5, v)), ...extra });

describe("Patient satisfaction survey", () => {
  test("stores anonymous responses, validates answers, ignores bots, limits repeat submissions", async () => {
    await q(`DELETE FROM survey_responses`);
    assert.equal(await submitSurvey(full(5, { recommend: "10", likedMost: "Friendly staff" }), "10.0.0.1"), true);
    assert.equal(await submitSurvey(full(2, { recommend: "3", improve: "Long wait" }), "10.0.0.2"), true);
    await assert.rejects(submitSurvey({ overall: "4" }, "10.0.0.3"), DomainError);                       // too few answers
    await assert.rejects(submitSurvey(full(4, { q_booking_easy: "0" }), "10.0.0.3"), /not valid/);      // N/A not allowed on this item
    await assert.rejects(submitSurvey(full(4, { overall: "" }), "10.0.0.3"), /overall rating/);
    assert.equal(await submitSurvey(full(5, { website: "http://spam" }), "10.0.0.4"), false);           // honeypot
    for (let i = 0; i < 4; i++) await submitSurvey(full(4), "10.0.0.9");
    await submitSurvey(full(4), "10.0.0.9");
    await assert.rejects(submitSurvey(full(4), "10.0.0.9"), /already received/);
    const row = await one(`SELECT * FROM survey_responses WHERE liked_most = 'Friendly staff'`);
    assert.equal(row.answers.booking_easy, 5); assert.equal(row.recommend, 10);
    assert.notEqual(row.client_hash, "10.0.0.1"); assert.ok(!JSON.stringify(row).includes("10.0.0.1"), "IP address is not stored");
  });

  test("summary: means, % agree and Net Promoter Score", async () => {
    const s = await surveyStats(localDate(), addDays(localDate(), 1));
    assert.equal(s.responses, 7);
    // recommend: one 10 (promoter), one 3 (detractor) => NPS 0
    assert.equal(s.nps, 0); assert.equal(s.promoters, 1); assert.equal(s.detractors, 1);
    const booking = s.items.find((i) => i.key === "booking_easy")!;
    assert.equal(booking.n, 7);
    assert.ok(Math.abs(booking.mean! - (5 + 2 + 4 * 5) / 7) < 1e-9);
    assert.equal(s.comments.length, 2);
  });
});
