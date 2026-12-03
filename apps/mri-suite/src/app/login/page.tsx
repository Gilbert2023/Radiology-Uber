import { redirect } from "next/navigation";
import { Activity, CalendarClock, LockKeyhole, MonitorCheck, Network, ScanLine, ShieldCheck, Workflow } from "lucide-react";
import { getActor } from "@/server/auth";
import { one } from "@/lib/db";
import { homeFor } from "@/lib/nav";
import { logoUrl } from "@/components/brand";
import { LoginForm } from "./LoginForm";

export const metadata = { title: "Sign in" };

// Decorative labels around the scanner. They name the system's modules only – no live data or status is implied.
const PANELS = [
  { label: "MRI Suite Operations", Icon: Activity, pos: "left-[-20%] top-[4%]", delay: "0s" },
  { label: "Patient Scheduling", Icon: CalendarClock, pos: "right-[-18%] top-[0%]", delay: "1.2s" },
  { label: "Imaging Workflow", Icon: Workflow, pos: "left-[-27%] top-[42%]", delay: "2.4s" },
  { label: "Scanner Status", Icon: ScanLine, pos: "right-[-25%] top-[38%]", delay: "0.6s" },
  { label: "Examination Monitoring", Icon: MonitorCheck, pos: "left-[-18%] bottom-[6%]", delay: "1.8s" },
  { label: "PACS Connectivity", Icon: Network, pos: "right-[-20%] bottom-[10%]", delay: "3s" },
];

function Logo() {
  const url = logoUrl();
  return (
    <div className="flex items-center gap-3">
      {url && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="The Bank Hospital logo" className="h-14 w-14 shrink-0 rounded-full bg-white object-contain p-0.5 shadow-[0_0_0_4px_rgba(255,255,255,0.06),0_8px_24px_rgba(0,0,0,0.35)]" />
      )}
      <div className="leading-tight">
        <div className="text-lg font-bold tracking-tight text-white">The Bank Hospital</div>
        <div className="text-xs font-medium text-cyan-200/80">Radiology Department · MRI Unit</div>
      </div>
    </div>
  );
}

function ScannerVisual({ compact = false }: { compact?: boolean }) {
  return (
    <div className={compact ? "relative mx-auto w-full max-w-sm" : "relative mx-auto w-full max-w-[min(460px,64vh)] xl:max-w-[min(500px,64vh)] 2xl:max-w-[min(580px,64vh)]"}>
      {/* Glow behind the scanner */}
      <div aria-hidden className="login-glow absolute inset-[6%] rounded-full bg-[radial-gradient(closest-side,rgba(56,189,248,0.38),rgba(14,116,144,0.18)_55%,transparent)] blur-2xl" />
      <div aria-hidden className="absolute inset-x-[12%] bottom-[3%] h-[10%] rounded-[100%] bg-cyan-300/20 blur-2xl" />
      {/* Bore rings echo the magnet behind the image */}
      {!compact && (
        <svg aria-hidden viewBox="0 0 200 200" className="login-spin absolute inset-[-4%] h-[108%] w-[108%] opacity-40">
          <circle cx="100" cy="100" r="96" fill="none" stroke="url(#ring)" strokeWidth="0.6" strokeDasharray="2 5" />
          <circle cx="100" cy="100" r="86" fill="none" stroke="rgba(125,211,252,0.25)" strokeWidth="0.4" />
          <defs><linearGradient id="ring" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stopColor="#67e8f9" /><stop offset="1" stopColor="#38bdf8" stopOpacity="0" /></linearGradient></defs>
        </svg>
      )}
      <picture>
        <source srcSet="/brand/signa-scanner.webp" type="image/webp" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/signa-scanner.webp" width={595} height={575} alt="GE SIGNA 1.5T MRI scanner"
          className="login-scanner relative h-auto w-full select-none" draggable={false} fetchPriority="high" />
      </picture>
      {/* Cool tint so the white scanner sits in the blue lighting of the page */}
      <div aria-hidden className="login-tint pointer-events-none absolute inset-0" />
      {/* Scan line sweeping across the bore */}
      <div aria-hidden className="login-scan pointer-events-none absolute inset-x-[22%] top-[18%] h-[52%] overflow-hidden rounded-[45%]">
        <div className="h-px w-full bg-gradient-to-r from-transparent via-cyan-200/80 to-transparent shadow-[0_0_12px_2px_rgba(103,232,249,0.55)]" />
      </div>
      {!compact && PANELS.map(({ label, Icon, pos, delay }, i) => (
        <div key={label} aria-hidden className={`login-panel absolute z-10 ${pos} hidden xl:block`} style={{ animationDelay: `${0.35 + i * 0.12}s, ${delay}` }}>
          <div className="flex items-center gap-2.5 rounded-2xl border border-white/15 bg-[#0b1e38]/70 px-3.5 py-2.5 shadow-[0_8px_32px_rgba(2,12,27,0.45)] backdrop-blur-md">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-400/30 to-sky-600/30 ring-1 ring-cyan-300/30">
              <Icon className="h-4 w-4 text-cyan-200" />
            </span>
            <div>
              <div className="text-[12px] font-semibold text-white/90">{label}</div>
              <div className="mt-1 flex gap-1">
                <span className="h-1 w-8 rounded-full bg-cyan-300/60" /><span className="h-1 w-5 rounded-full bg-white/20" /><span className="h-1 w-3 rounded-full bg-white/10" />
              </div>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const a = await getActor();
  // Only advertise demo accounts when the synthetic demo data set is actually loaded.
  const demo = !!(await one(`SELECT 1 FROM staff WHERE is_demo LIMIT 1`).catch(() => null));
  if (a) redirect(homeFor(a.permissions));
  const msg = sp.timeout ? "You were signed out after a period of inactivity." : sp.expired ? "Your session expired. Please sign in again." : sp.reset ? "Password updated – please sign in." : null;
  const year = new Date().toLocaleDateString("en-GB", { year: "numeric", timeZone: "Africa/Accra" });

  return (
    <main className="login-bg relative min-h-screen overflow-x-hidden text-white">
      {/* Background: deep navy with soft light and a faint technical grid */}
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_50%_at_75%_40%,rgba(14,165,233,0.20),transparent_70%),radial-gradient(40%_40%_at_10%_90%,rgba(34,211,238,0.10),transparent_70%)]" />
      <div aria-hidden className="login-grid pointer-events-none absolute inset-0 opacity-[0.35]" />

      <div className="relative mx-auto grid min-h-screen max-w-[1440px] lg:grid-cols-[minmax(420px,5fr)_7fr]">
        {/* LEFT – sign-in */}
        <section className="flex flex-col px-4 py-6 sm:px-10 lg:py-10 xl:px-16">
          <div className="login-rise"><Logo /></div>

          <div className="my-auto w-full max-w-md py-8 lg:py-10">
            <div className="login-rise" style={{ animationDelay: ".08s" }}>
              <p className="text-[11px] font-semibold uppercase tracking-[0.28em] text-cyan-300">GE SIGNA 1.5T · Accra</p>
              <h1 className="mt-2 text-[26px] font-extrabold uppercase leading-tight tracking-[0.04em] text-white sm:text-3xl">
                MRI Suite <span className="bg-gradient-to-r from-cyan-200 to-sky-400 bg-clip-text text-transparent">Management</span> System
              </h1>
              <p className="mt-2 text-sm text-slate-300">Intelligent Imaging. Efficient Operations. Exceptional Patient Care.</p>
            </div>

            <div className="login-rise login-card mt-7 rounded-3xl p-6 sm:p-8" style={{ animationDelay: ".16s" }}>
              <div className="flex items-start gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-cyan-400 to-sky-600 shadow-[0_6px_20px_rgba(14,165,233,0.45)]">
                  <LockKeyhole className="h-5 w-5 text-white" aria-hidden />
                </span>
                <div>
                  <h2 className="text-xl font-bold text-white">Welcome Back</h2>
                  <p className="text-sm text-slate-300">Sign in to access your MRI Suite workspace.</p>
                </div>
              </div>
              {msg && <p role="status" className="mt-5 rounded-xl border border-sky-300/30 bg-sky-400/10 px-3.5 py-2.5 text-sm text-sky-100">{msg}</p>}
              <LoginForm />
              <p className="mt-5 flex items-center gap-2 border-t border-white/10 pt-4 text-xs text-slate-400">
                <ShieldCheck className="h-4 w-4 shrink-0 text-cyan-300" aria-hidden />
                Secure access for authorised MRI Suite personnel only. All activity is audited.
              </p>
            </div>

            {demo && (
              <div className="login-rise mt-4 rounded-2xl border border-dashed border-fuchsia-300/40 bg-fuchsia-400/10 p-3 text-xs text-fuchsia-100" style={{ animationDelay: ".24s" }}>
                <div className="font-semibold">Demonstration environment</div>
                Usernames: supervisor, radiographer1, nurse1, receptionist1, mrso, manager, admin · Password: <code>Demo@MRI2026</code>. All patient data is synthetic.
              </div>
            )}
          </div>

          {/* Scanner on phones and tablets, below the form */}
          <div className="login-rise mb-6 lg:hidden" style={{ animationDelay: ".3s" }}><ScannerVisual compact /></div>

          <footer className="text-xs text-slate-400">
            <p>© {year} The Bank Hospital | MRI Suite Management System</p>
            <p className="mt-0.5 text-slate-500">Advancing Imaging Excellence Through Technology.</p>
          </footer>
        </section>

        {/* RIGHT – MRI technology visual */}
        <section aria-label="GE SIGNA MRI scanner" className="relative hidden items-center justify-center px-8 py-12 lg:flex xl:px-14">
          <div className="login-zoom w-full"><ScannerVisual /></div>
          <p className="absolute bottom-8 left-1/2 -translate-x-1/2 whitespace-nowrap text-[11px] uppercase tracking-[0.3em] text-slate-400/80">GE SIGNA 1.5T · Magnetic Resonance Imaging</p>
        </section>
      </div>
    </main>
  );
}
