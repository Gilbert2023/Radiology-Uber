import { createHash } from "node:crypto";
import { z } from "zod";
import { q, one } from "@/lib/db";
import { ALL_ITEMS, SURVEY_VERSION } from "@/lib/survey";
import { zonedToUtc, localDate } from "@/lib/time";
import { DomainError } from "../errors";
import { parse, optStr, optDate } from "../validation";

const enumOrNull = <T extends [string, ...string[]]>(vals: T) => z.preprocess((v) => (v === "" || v === undefined ? null : v), z.enum(vals).nullable());
const score = (min: number, max: number) => z.preprocess((v) => (v === "" || v === undefined || v === null ? null : Number(v)), z.number().int().min(min).max(max).nullable());

const schema = z.object({
  overall: score(1, 5),
  recommend: score(0, 10),
  likedMost: optStr,
  improve: optStr,
  visitDate: optDate,
  patientType: enumOrNull(["OUTPATIENT", "INPATIENT", "EMERGENCY"]),
  respondent: enumOrNull(["PATIENT", "RELATIVE", "OTHER"]),
  firstMri: enumOrNull(["YES", "NO"]),
  ageBand: enumOrNull(["UNDER_18", "18_34", "35_54", "55_74", "75_PLUS"]),
  sex: enumOrNull(["FEMALE", "MALE", "OTHER", "PREFER_NOT"]),
  source: z.preprocess((v) => (v === "LINK" || v === "KIOSK" ? v : "QR"), z.enum(["QR", "LINK", "KIOSK"])),
  website: optStr, // honeypot – real people never fill it
});

const MAX_PER_HOUR = 5;

function clientHash(ip: string | null) {
  if (!ip) return null;
  const salt = process.env.SURVEY_SALT || process.env.DATABASE_URL || "mri-suite";
  return createHash("sha256").update(`${salt}|${ip}`).digest("hex").slice(0, 32);
}

/** Stores one anonymous response. Returns false (silently) for bot submissions. */
export async function submitSurvey(input: Record<string, any>, ip: string | null): Promise<boolean> {
  const d = parse(schema, input);
  if (d.website) return false;
  const answers: Record<string, number> = {};
  for (const it of ALL_ITEMS) {
    const raw = input[`q_${it.key}`];
    if (raw === undefined || raw === "") continue;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 0 || n > 5 || (n === 0 && !it.na)) throw new DomainError("One of the answers was not valid – please check and send again.");
    answers[it.key] = n;
  }
  const answered = Object.keys(answers).length;
  if (answered < Math.ceil(ALL_ITEMS.length / 2) || d.overall === null)
    throw new DomainError("Please answer at least half of the statements and give an overall rating.");
  if (d.visitDate && (d.visitDate > localDate() || d.visitDate < "2020-01-01")) throw new DomainError("Please check the date of your visit.");
  for (const t of [d.likedMost, d.improve]) if (t && t.length > 2000) throw new DomainError("Comments are limited to 2000 characters.");
  const hash = clientHash(ip);
  if (hash) {
    const recent = await one<{ n: number }>(`SELECT count(*)::int AS n FROM survey_responses WHERE client_hash = $1 AND submitted_at > now() - interval '1 hour'`, [hash]);
    if (recent!.n >= MAX_PER_HOUR) throw new DomainError("Thank you – we have already received several responses from this device. Please try again later.");
  }
  const h = await one<{ id: string }>(`SELECT id FROM hospitals LIMIT 1`);
  await q(
    `INSERT INTO survey_responses (hospital_id, survey_version, visit_date, patient_type, respondent, first_mri, age_band, sex, answers, overall_rating, recommend, liked_most, improve, source, client_hash)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
    [h?.id ?? null, SURVEY_VERSION, d.visitDate, d.patientType, d.respondent, d.firstMri === null ? null : d.firstMri === "YES", d.ageBand, d.sex,
      JSON.stringify(answers), d.overall, d.recommend, d.likedMost, d.improve, d.source, hash]);
  return true;
}

export interface SurveyStats {
  responses: number;
  overallMean: number | null;
  satisfiedPct: number | null; // overall rating "very good" or "excellent"
  nps: number | null; promoters: number; passives: number; detractors: number; recommendAnswered: number;
  items: { key: string; domain: string; n: number; mean: number | null; agreePct: number | null }[];
  domains: { key: string; mean: number | null }[];
  byMonth: { month: string; n: number; overall: number | null }[];
  comments: { at: string; liked: string | null; improve: string | null; overall: number | null }[];
}

export async function surveyStats(from: string, to: string): Promise<SurveyStats> {
  const range = [zonedToUtc(from), zonedToUtc(to)];
  const rows = await q(`SELECT answers, overall_rating, recommend, liked_most, improve, submitted_at FROM survey_responses WHERE submitted_at >= $1 AND submitted_at < $2 ORDER BY submitted_at DESC`, range);
  const items = ALL_ITEMS.map((it) => {
    const vals = rows.map((r: any) => r.answers?.[it.key]).filter((v: any) => typeof v === "number" && v >= 1);
    return { key: it.key, domain: it.domain, n: vals.length, mean: vals.length ? vals.reduce((a: number, b: number) => a + b, 0) / vals.length : null,
      agreePct: vals.length ? (vals.filter((v: number) => v >= 4).length / vals.length) * 100 : null };
  });
  const domains = [...new Set(ALL_ITEMS.map((i) => i.domain))].map((key) => {
    const its = items.filter((i) => i.domain === key && i.mean !== null);
    const n = its.reduce((a, i) => a + i.n, 0);
    return { key, mean: n ? its.reduce((a, i) => a + i.mean! * i.n, 0) / n : null };
  });
  const ov = rows.map((r: any) => r.overall_rating).filter((v: any) => v != null);
  const rec = rows.map((r: any) => r.recommend).filter((v: any) => v != null);
  const promoters = rec.filter((v: number) => v >= 9).length, detractors = rec.filter((v: number) => v <= 6).length;
  const byMonth = await q(`SELECT to_char(submitted_at AT TIME ZONE 'Africa/Accra', 'YYYY-MM') AS month, count(*)::int AS n, round(avg(overall_rating)::numeric, 2)::float AS overall
                             FROM survey_responses WHERE submitted_at >= $1 AND submitted_at < $2 GROUP BY 1 ORDER BY 1`, range);
  return {
    responses: rows.length,
    overallMean: ov.length ? ov.reduce((a: number, b: number) => a + b, 0) / ov.length : null,
    satisfiedPct: ov.length ? (ov.filter((v: number) => v >= 4).length / ov.length) * 100 : null,
    nps: rec.length ? Math.round(((promoters - detractors) / rec.length) * 100) : null,
    promoters, passives: rec.length - promoters - detractors, detractors, recommendAnswered: rec.length,
    items, domains, byMonth,
    comments: rows.filter((r: any) => r.liked_most || r.improve).slice(0, 200).map((r: any) => ({ at: r.submitted_at, liked: r.liked_most, improve: r.improve, overall: r.overall_rating })),
  };
}

export interface SurveyResponseRow {
  id: string; submitted_at: string; visit_date: string | null; patient_type: string | null; respondent: string | null; first_mri: boolean | null;
  age_band: string | null; sex: string | null; answers: Record<string, number>; overall_rating: number | null; recommend: number | null;
  liked_most: string | null; improve: string | null; source: string;
}
/** Individual (anonymous) responses in the period, newest first. */
export async function listSurveyResponses(from: string, to: string, limit = 500): Promise<SurveyResponseRow[]> {
  return q(`SELECT id, submitted_at, visit_date, patient_type, respondent, first_mri, age_band, sex, answers, overall_rating, recommend, liked_most, improve, source
              FROM survey_responses WHERE submitted_at >= $1 AND submitted_at < $2 ORDER BY submitted_at DESC LIMIT $3`, [zonedToUtc(from), zonedToUtc(to), limit]);
}
