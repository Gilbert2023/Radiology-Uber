// End-to-end smoke test against a running server with demo data (npm run build && npm start).
// Usage: BASE_URL=http://localhost:3000 node tests/e2e/smoke.mjs
import { createRequire } from "node:module";
import { execSync } from "node:child_process";
const require = createRequire(import.meta.url);
let pw;
try { pw = require("playwright"); } catch { pw = require(execSync("npm root -g").toString().trim() + "/playwright"); }
const BASE = process.env.BASE_URL || "http://localhost:3000";
const PW = "Demo@MRI2026";
let failures = 0;
const check = (cond, msg) => { console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`); if (!cond) failures++; };

const browser = await pw.chromium.launch();
async function login(username, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 }, ...opts });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/login`);
  await page.fill("#username", username);
  await page.fill("#password", PW);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30000 }), page.click("button[type=submit]")]);
  return { ctx, page };
}

// 1. Authentication
{
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${BASE}/command-centre`);
  check(page.url().includes("/login"), "unauthenticated user is redirected to login");
  await page.fill("#username", "supervisor");
  await page.fill("#password", "wrong-password");
  await page.click("button[type=submit]");
  await page.waitForSelector("form [role=alert]");
  check((await page.textContent("form [role=alert]")).includes("Invalid username or password"), "wrong password shows a generic error");
  const r = await page.request.get(`${BASE}/api/export/monthly?format=pdf`);
  check(r.status() === 401, "export API requires authentication");
  await ctx.close();
}

// 2. Role landing pages and access control
const landing = { supervisor: "/command-centre", radiographer1: "/command-centre", nurse1: "/command-centre", receptionist1: "/appointments", mrso: "/command-centre", manager: "/executive", admin: "/admin/users" };
for (const [u, path] of Object.entries(landing)) {
  const { ctx, page } = await login(u);
  check(new URL(page.url()).pathname === path, `${u} lands on ${path}`);
  await ctx.close();
}
{
  const { ctx, page } = await login("receptionist1");
  await page.goto(`${BASE}/screening`);
  check(page.url().includes("/access-denied"), "receptionist cannot open MRI safety screening");
  await page.goto(`${BASE}/executive`);
  check(page.url().includes("/access-denied"), "receptionist cannot open executive dashboard");
  await page.goto(`${BASE}/appointments/audit`);
  check(page.url().includes("/access-denied"), "receptionist cannot open the appointment audit trail");
  const nav = await page.$$eval("nav[aria-label='Main navigation'] a", (a) => a.map((x) => x.textContent));
  check(!nav.some((t) => /Executive|Audit|Roles/.test(t)), "receptionist navigation hides unauthorised modules");
  await ctx.close();
}
{
  const { ctx, page } = await login("admin");
  await page.goto(`${BASE}/patients`);
  check(page.url().includes("/access-denied"), "system administrator has no patient access by default");
  const r = await page.request.get(`${BASE}/api/patients/search?q=me`);
  check(r.status() === 403, "patient search API enforces permissions");
  await ctx.close();
}

// 3. UI-driven safety screening by a radiographer
{
  const { ctx, page } = await login("radiographer1");
  await page.goto(`${BASE}/worklist?tab=screening`);
  const links = await page.$$eval("table a[href^='/appointments/']", (a) => a.map((x) => x.getAttribute("href")));
  let done = false;
  for (const href of [...new Set(links)]) {
    await page.goto(`${BASE}${href.split("#")[0]}`);
    const hasImplant = await page.$("text=Implants / devices");
    const summary = await page.$("summary:has-text('Record safety screening')");
    if (hasImplant || !summary) continue;
    await page.check("input[name=questionnaireChecked]");
    await page.click("button:has-text('Yes – cleared for MRI')");
    await page.waitForSelector("text=Cleared by", { timeout: 15000 });
    await page.reload();
    check((await page.textContent("body")).includes("Cleared by"), "radiographer records simple Yes/No safety clearance through the UI");
    done = true;
    break;
  }
  if (!done) check(false, "found a patient awaiting routine screening");
  await ctx.close();
}

// 3a. MRI documents – preview, PDF and Word export
{
  const { ctx, page } = await login("nurse1");
  await page.goto(`${BASE}/documents`);
  check((await page.textContent("body")).includes("MRI Safety Questionnaire & Consent"), "MRI documents library lists the seeded forms");
  await page.click("text=MRI Safety Questionnaire & Consent");
  await page.waitForSelector(".form-sheet");
  const pdfHref = await page.getAttribute("a:has-text('Download PDF')", "href");
  const pdf = await page.request.get(`${BASE}${pdfHref}`);
  check(pdf.status() === 200 && (await pdf.body()).subarray(0, 5).toString() === "%PDF-", "document downloads as PDF");
  const docx = await page.request.get(`${BASE}${pdfHref.replace("/pdf", "/docx")}`);
  check(docx.status() === 200 && (await docx.body()).subarray(0, 2).toString() === "PK", "document downloads as Word");
  check(!(await page.$("a:has-text('Edit')")), "nurse cannot edit documents");
  await ctx.close();
}

// 3b. Simple booking – patient details typed in, no prior registration
{
  const { ctx, page } = await login("receptionist1");
  await page.goto(`${BASE}/appointments/new`);
  const mrn = `E2E-${Date.now()}`;
  await page.fill("#patientName", "Kofi E2E Typed");
  await page.fill("#patientMrn", mrn);
  await page.fill("#patientAge", "47");
  await page.fill("#patientPhone", "024 123 4567");
  await page.selectOption("#patientSex", "MALE");
  // Two examinations in one appointment; renal test fields hidden while contrast is not required
  await page.fill("input[aria-label='Filter examinations']", "Brain");
  await page.locator("[aria-label=Examinations] label", { hasText: /^MRI Brain(?!.*contrast)/ }).first().locator("input").check();
  await page.fill("input[aria-label='Filter examinations']", "Cervical");
  await page.locator("[aria-label=Examinations] label").first().locator("input").check();
  check(await page.locator("#renalTestStatus").count() === 0, "renal test fields hidden when contrast is not required");
  check(/Preparation to tell the patient/.test(await page.textContent("body")) && (await page.inputValue("#prepInstructionsNote")).length > 0, "preparation instructions shown and note filled at booking");
  check((await page.locator("input[name='bodyRegions[]']:checked").count()) === 2, "body regions filled from both examinations");
  await page.fill("#requestedBy", "Outpatient clinic");
  await page.check("input[name=prepInstructionsGiven]");
  await page.selectOption("#implantDeclared", "YES");
  await page.fill("#implantType", "Knee replacement");
  const d = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
  await page.fill("input[name=date]", d);
  await page.fill("input[name=time]", "03:15");
  await Promise.all([page.waitForURL(/\/appointments\/[0-9a-f-]{36}$/, { timeout: 30000 }), page.click("button[type=submit]:has-text('Book')")]);
  const t = await page.textContent("body");
  check(t.includes(mrn) && /Outpatient clinic/.test(t), "appointment booked from typed patient details (no registration step)");
  check(/Implant checklist/.test(t) && /scanning locked/i.test(t), "declared implant shows the checklist and locks scanning");
  check(/MRI Brain \+ MRI Cervical spine/.test(t), "appointment shows both examinations");
  await page.click("a:has-text('Patient instructions')");
  await page.waitForURL(/\/instructions$/);
  const it = await page.textContent("[aria-label='Instruction sheet']");
  check(/Please arrive by/.test(it) && /For every MRI scan/.test(it), "printable instruction sheet");
  check((await page.locator("a[href^='https://wa.me/233241234567']").count()) === 1, "WhatsApp link uses the patient's phone");
  check(/MRI-\d{6}|E2E-/.test(it), "patient number shown on the sheet");
  await ctx.close();
}

// 3c. Patient survey – public form, QR poster, results
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/survey`);
  check(page.url().endsWith("/survey"), "survey opens without signing in");
  const groups = await page.locator("fieldset").count();
  for (let i = 0; i < groups; i++) await page.locator("fieldset").nth(i).locator("label").first().click();
  await page.fill("#improve", "E2E – shorter waiting time please");
  await Promise.all([page.waitForURL(/\/survey\/thanks/, { timeout: 30000 }), page.click("button[type=submit]")]);
  check(/Thank you/.test(await page.textContent("body")), "survey response submitted from a phone");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(overflow <= 1, `survey has no horizontal scroll on a phone (${overflow}px)`);
  await ctx.close();
  const sup = await login("supervisor");
  await sup.page.goto(`${BASE}/patient-feedback/qr`);
  check((await sup.page.locator("[aria-label='Printable poster'] svg").count()) === 1, "QR poster renders a QR code");
  await sup.page.goto(`${BASE}/patient-feedback`);
  check(/shorter waiting time/.test(await sup.page.textContent("body")), "survey results show the new comment");
  const ex = await sup.page.request.get(`${BASE}/api/export/survey?format=xlsx`);
  check(ex.status() === 200 && (await ex.body()).subarray(0, 2).toString() === "PK", "survey Excel export");
  await sup.ctx.close();
  const rec = await login("receptionist1");
  await rec.page.goto(`${BASE}/patient-feedback`);
  check(!/shorter waiting time/.test(await rec.page.textContent("body")), "receptionist cannot see survey results");
  await rec.page.goto(`${BASE}/patient-feedback/qr`);
  check((await rec.page.locator("[aria-label='Printable poster'] svg").count()) === 1, "receptionist can print the QR poster");
  await rec.ctx.close();
}

// 4. Exports and sign-out
{
  const { ctx, page } = await login("supervisor");
  await page.goto(`${BASE}/appointments/audit`);
  const auditText = await page.textContent("body");
  check(/Appointment Audit Trail/.test(auditText) && /Status: /.test(auditText), "supervisor sees the appointment audit trail with field-level changes");
  check((await page.$$("img[alt='The Bank Hospital']")).length > 0, "official hospital logo is displayed");
  const ax = await page.request.get(`${BASE}/api/export/appointment_audit?format=xlsx`);
  check(ax.status() === 200 && (await ax.body()).subarray(0, 2).toString() === "PK", "appointment audit trail Excel export");
  const pdf = await page.request.get(`${BASE}/api/export/monthly?format=pdf`);
  const body = await pdf.body();
  check(pdf.status() === 200 && pdf.headers()["content-type"] === "application/pdf" && body.subarray(0, 5).toString() === "%PDF-", `monthly PDF export (${body.length} bytes)`);
  const x = await page.request.get(`${BASE}/api/export/pacs?format=xlsx`);
  const xb = await x.body();
  check(x.status() === 200 && xb.subarray(0, 2).toString() === "PK", `PACS Excel export (${xb.length} bytes)`);
  const nurse = await login("nurse1");
  const denied = await nurse.page.request.get(`${BASE}/api/export/monthly?format=pdf`);
  check(denied.status() === 403, "nurse cannot export management reports");
  await nurse.ctx.close();
  await page.goto(`${BASE}/command-centre`);
  await page.click("button[aria-label='Sign out']");
  await page.waitForURL(/\/login/);
  await page.goto(`${BASE}/command-centre`);
  check(page.url().includes("/login"), "sign-out ends the session");
  await ctx.close();
}

// 5. Responsive layout (phone + tablet)
for (const [name, device] of [["phone", pw.devices["iPhone 13"]], ["tablet", pw.devices["iPad (gen 7)"]]]) {
  const { ctx, page } = await login("supervisor", device);
  for (const path of ["/command-centre", "/appointments", "/pacs", "/executive"]) {
    await page.goto(`${BASE}${path}`, { waitUntil: "networkidle" });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(overflow <= 1, `${name}: ${path} has no horizontal page scroll (overflow ${overflow}px)`);
  }
  await ctx.close();
}

await browser.close();
console.log(failures ? `\n${failures} check(s) failed` : "\nAll end-to-end checks passed");
process.exit(failures ? 1 : 0);
