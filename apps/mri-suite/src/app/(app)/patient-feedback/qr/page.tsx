import Link from "next/link";
import { QrCode } from "lucide-react";
import { requireActor } from "@/server/auth";
import { surveyUrl, qrSvg } from "@/server/surveyLink";
import { PageHeader, Card } from "@/components/ui";
import { PrintButton } from "@/components/client/misc";
import { HospitalLogo } from "@/components/brand";

export const metadata = { title: "Survey QR code" };
export const dynamic = "force-dynamic";

export default async function SurveyQr() {
  const a = await requireActor("feedback.share");
  const url = await surveyUrl("qr");
  const link = await surveyUrl("link");
  const svg = await qrSvg(url);
  return (
    <div>
      <div className="no-print">
        <PageHeader title="Patient Survey – QR Code & Link" icon={QrCode} description="Print the poster for the waiting area and changing rooms, or send the link to patients after their scan."
          actions={<><PrintButton label="Print poster" />{a.permissions.has("feedback.view") && <Link href="/patient-feedback" className="btn-secondary">View results</Link>}</>} />
        <Card title="Link to send by SMS / WhatsApp" className="mb-4">
          <p className="break-all rounded-lg bg-slate-50 px-3 py-2 font-mono text-sm ring-1 ring-slate-200">{link}</p>
          <p className="mt-2 text-xs text-slate-500">Patients do not need an account. Responses are anonymous.</p>
        </Card>
      </div>
      <section className="mx-auto max-w-xl rounded-2xl border-2 border-brand-900 bg-white p-8 text-center print:max-w-none print:border-0 print:p-0" aria-label="Printable poster">
        <div className="flex justify-center"><HospitalLogo size="lg" /></div>
        <h2 className="mt-6 text-3xl font-extrabold text-brand-900">How was your MRI scan?</h2>
        <p className="mt-2 text-lg text-slate-700">Scan the code with your phone camera and tell us in 3 minutes.</p>
        <div className="mx-auto mt-6 w-64 max-w-full sm:w-72 [&>svg]:h-auto [&>svg]:w-full" role="img" aria-label="QR code for the MRI patient satisfaction survey" dangerouslySetInnerHTML={{ __html: svg }} />
        <p className="mt-4 break-all text-sm font-semibold text-slate-700">{url}</p>
        <p className="mt-4 text-sm text-slate-600">Anonymous · No account needed · Thank you for helping us improve</p>
        <p className="mt-2 text-xs uppercase tracking-widest text-accent-700">Radiology Department · MRI Unit</p>
      </section>
    </div>
  );
}
