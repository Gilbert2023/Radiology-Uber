import { HospitalLogo } from "@/components/brand";
import { ActionForm, SubmitButton } from "@/components/client/forms";
import { SURVEY_DOMAINS, AGREEMENT, OVERALL, AGE_BANDS, RESPONDENT, SURVEY_SEX } from "@/lib/survey";
import { localDate } from "@/lib/time";
import { submitSurveyAction } from "./actions";

export const metadata = { title: "MRI patient satisfaction survey" };
export const dynamic = "force-dynamic";

const pill = "flex min-h-11 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white px-2 py-2 text-center text-xs font-medium text-slate-700 has-[:checked]:border-accent-500 has-[:checked]:bg-accent-50 has-[:checked]:text-accent-900 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent-400";

function Choice({ name, value, label }: { name: string; value: string | number; label: string }) {
  return <label className={pill}><input type="radio" name={name} value={value} className="sr-only" />{label}</label>;
}

export default async function SurveyPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  let n = 0;
  return (
    <main className="mx-auto max-w-2xl px-4 pb-16 pt-6">
      <header className="flex flex-col items-center text-center">
        <HospitalLogo size="md" />
        <h1 className="mt-4 text-2xl font-bold text-brand-900">MRI Patient Satisfaction Survey</h1>
        <p className="mt-2 text-sm text-slate-600">Radiology Department · MRI Unit</p>
        <p className="mt-4 rounded-xl bg-slate-50 px-4 py-3 text-left text-sm text-slate-700 ring-1 ring-slate-200">
          Thank you for having your MRI scan with us. This survey takes about 3 minutes. It is <b>anonymous</b> – please do not write your name,
          hospital number or phone number. Your answers help us improve care.
        </p>
      </header>

      <ActionForm action={submitSurveyAction} className="mt-6 space-y-6">
        <input type="hidden" name="source" value={sp.src === "link" ? "LINK" : sp.src === "kiosk" ? "KIOSK" : "QR"} />
        <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden"><label>Website<input name="website" tabIndex={-1} autoComplete="off" /></label></div>

        {SURVEY_DOMAINS.map((d) => (
          <section key={d.key} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="text-base font-bold text-brand-900">{d.title}</h2>
            <div className="mt-3 space-y-5">
              {d.items.map((it) => (
                <fieldset key={it.key}>
                  <legend className="text-sm font-medium text-slate-800">{++n}. {it.text}</legend>
                  <div className={`mt-2 grid gap-1.5 ${it.na ? "grid-cols-3 sm:grid-cols-6" : "grid-cols-5"}`}>
                    {AGREEMENT.map((o) => <Choice key={o.v} name={`q_${it.key}`} value={o.v} label={o.label} />)}
                    {it.na && <Choice name={`q_${it.key}`} value={0} label="Does not apply" />}
                  </div>
                </fieldset>
              ))}
            </div>
          </section>
        ))}

        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="text-base font-bold text-brand-900">Overall</h2>
          <fieldset className="mt-3">
            <legend className="text-sm font-medium text-slate-800">{++n}. Overall, how would you rate your experience in the MRI unit? *</legend>
            <div className="mt-2 grid grid-cols-5 gap-1.5">{OVERALL.map((o) => <Choice key={o.v} name="overall" value={o.v} label={o.label} />)}</div>
          </fieldset>
          <fieldset className="mt-5">
            <legend className="text-sm font-medium text-slate-800">{++n}. How likely are you to recommend our MRI service to friends or family?</legend>
            <div className="mt-2 grid grid-cols-6 gap-1.5 sm:grid-cols-11">{Array.from({ length: 11 }, (_, i) => <Choice key={i} name="recommend" value={i} label={String(i)} />)}</div>
            <div className="mt-1 flex justify-between text-xs text-slate-500"><span>0 = not at all likely</span><span>10 = extremely likely</span></div>
          </fieldset>
          <div className="mt-5"><label className="text-sm font-medium text-slate-800" htmlFor="likedMost">{++n}. What did we do well?</label>
            <textarea id="likedMost" name="likedMost" rows={3} maxLength={2000} className="input mt-2" /></div>
          <div className="mt-4"><label className="text-sm font-medium text-slate-800" htmlFor="improve">{++n}. What could we do better?</label>
            <textarea id="improve" name="improve" rows={3} maxLength={2000} className="input mt-2" /></div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="text-base font-bold text-brand-900">About your visit <span className="text-sm font-normal text-slate-500">(optional)</span></h2>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <div><label className="label" htmlFor="visitDate">Date of your scan</label><input id="visitDate" name="visitDate" type="date" max={localDate()} defaultValue={localDate()} className="input" /></div>
            <div><label className="label" htmlFor="respondent">Who is completing this survey?</label>
              <select id="respondent" name="respondent" className="input" defaultValue=""><option value="">—</option>{Object.entries(RESPONDENT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
            <div><label className="label" htmlFor="patientType">Type of visit</label>
              <select id="patientType" name="patientType" className="input" defaultValue=""><option value="">—</option><option value="OUTPATIENT">Outpatient</option><option value="INPATIENT">Admitted (ward) patient</option><option value="EMERGENCY">Emergency</option></select></div>
            <div><label className="label" htmlFor="firstMri">Was this your first MRI scan?</label>
              <select id="firstMri" name="firstMri" className="input" defaultValue=""><option value="">—</option><option value="YES">Yes</option><option value="NO">No</option></select></div>
            <div><label className="label" htmlFor="ageBand">Age group</label>
              <select id="ageBand" name="ageBand" className="input" defaultValue=""><option value="">—</option>{Object.entries(AGE_BANDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
            <div><label className="label" htmlFor="sex">Sex</label>
              <select id="sex" name="sex" className="input" defaultValue=""><option value="">—</option>{Object.entries(SURVEY_SEX).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          </div>
        </section>

        <div className="flex flex-col items-center gap-2">
          <SubmitButton className="btn-primary w-full justify-center py-3 text-base sm:w-auto sm:px-10">Send my feedback</SubmitButton>
          <p className="text-center text-xs text-slate-500">No personal details are collected. Responses are seen only as anonymous summaries by the MRI department.</p>
        </div>
      </ActionForm>
    </main>
  );
}
