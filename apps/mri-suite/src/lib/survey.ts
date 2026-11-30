/**
 * MRI Patient Satisfaction Survey – DRAFT v1.0.
 *
 * Structured on the domains used by internationally recognised patient-experience instruments
 * (access, information and communication, waiting, safety explanation, comfort and anxiety,
 * respect, privacy and dignity, environment, overall rating and likelihood to recommend),
 * adapted to the MRI patient pathway. Items use a standard 5-point agreement scale with a
 * "not applicable" option, an overall 5-point rating and a 0–10 likelihood-to-recommend scale.
 *
 * It is a draft: it has not been formally validated. Before using results for formal performance
 * management, pilot it, check comprehension (and any translation) with patients, and test
 * reliability (e.g. internal consistency per domain).
 */
export const SURVEY_VERSION = "TBH-MRI-PSS draft 1.0";

export interface SurveyItem { key: string; text: string; na?: boolean }
export interface SurveyDomain { key: string; title: string; items: SurveyItem[] }

export const SURVEY_DOMAINS: SurveyDomain[] = [
  { key: "access", title: "Before your visit", items: [
    { key: "booking_easy", text: "It was easy to get an appointment for my MRI scan." },
    { key: "info_before", text: "I was given clear information about how to prepare for the scan." },
  ] },
  { key: "waiting", title: "Arrival and waiting", items: [
    { key: "reception_courteous", text: "Reception staff were polite and helpful." },
    { key: "wait_acceptable", text: "The time I waited before my scan was acceptable." },
    { key: "wait_informed", text: "I was told if there was a delay and why.", na: true },
  ] },
  { key: "information", title: "Safety and explanation", items: [
    { key: "screening_explained", text: "The safety questions (metal, implants, devices) were explained to me." },
    { key: "procedure_explained", text: "Staff explained what would happen during the scan and how long it would take." },
    { key: "questions_answered", text: "I could ask questions and got answers I understood." },
    { key: "contrast_explained", text: "If I had a contrast injection, the reason and possible effects were explained to me.", na: true },
  ] },
  { key: "comfort", title: "During the scan", items: [
    { key: "comfort", text: "I was made as comfortable as possible (position, padding, blanket)." },
    { key: "noise_protection", text: "I was given ear protection and warned about the noise." },
    { key: "anxiety_support", text: "Staff helped me if I felt anxious or closed in.", na: true },
    { key: "communication_during", text: "I knew how to reach staff during the scan (call button / speaker)." },
  ] },
  { key: "respect", title: "Care and environment", items: [
    { key: "respect_dignity", text: "I was treated with respect and dignity." },
    { key: "privacy", text: "My privacy was protected (changing area, conversations, personal information)." },
    { key: "clean", text: "The MRI department was clean." },
    { key: "results_info", text: "I was told how and when I would receive my results." },
  ] },
];

export const ALL_ITEMS = SURVEY_DOMAINS.flatMap((d) => d.items.map((i) => ({ ...i, domain: d.key })));

export const AGREEMENT = [
  { v: 5, label: "Strongly agree" }, { v: 4, label: "Agree" }, { v: 3, label: "Neutral" },
  { v: 2, label: "Disagree" }, { v: 1, label: "Strongly disagree" },
];
export const OVERALL = [
  { v: 5, label: "Excellent" }, { v: 4, label: "Very good" }, { v: 3, label: "Good" }, { v: 2, label: "Fair" }, { v: 1, label: "Poor" },
];
export const AGE_BANDS: Record<string, string> = { UNDER_18: "Under 18", "18_34": "18–34", "35_54": "35–54", "55_74": "55–74", "75_PLUS": "75 or over" };
export const RESPONDENT: Record<string, string> = { PATIENT: "The patient", RELATIVE: "A relative / carer on their behalf", OTHER: "Other" };
export const SURVEY_SEX: Record<string, string> = { FEMALE: "Female", MALE: "Male", OTHER: "Other", PREFER_NOT: "Prefer not to say" };
