import { HospitalLogo } from "@/components/brand";
export const metadata = { title: "Thank you" };
export default function Thanks() {
  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col items-center justify-center px-4 py-10 text-center">
      <HospitalLogo size="md" />
      <h1 className="mt-6 text-2xl font-bold text-brand-900">Thank you for your feedback</h1>
      <p className="mt-3 text-slate-600">Your answers are anonymous and help the MRI team at The Bank Hospital improve care for every patient.</p>
      <p className="mt-6 text-sm text-slate-500">You can now close this page.</p>
    </main>
  );
}
