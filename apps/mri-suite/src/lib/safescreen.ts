// Display maps for SafeScreen records (shared by the dashboard pages).
export const SS_STATUS: Record<string, { label: string; badge: string }> = {
  pending: { label: "Awaiting screening", badge: "bg-sky-50 text-sky-800 ring-sky-300" },
  screened: { label: "Awaiting MRSO", badge: "bg-amber-50 text-amber-800 ring-amber-300" },
  approved: { label: "Approved", badge: "bg-green-50 text-green-800 ring-green-300" },
  conditional: { label: "Approved with conditions", badge: "bg-accent-100 text-accent-800 ring-accent-300" },
  hold: { label: "On hold", badge: "bg-slate-100 text-slate-800 ring-slate-300" },
  rejected: { label: "Do not scan", badge: "bg-red-600 text-white ring-red-700" },
};
export const SS_OVERALL: Record<string, { label: string; badge: string }> = {
  stop: { label: "STOP", badge: "bg-red-600 text-white ring-red-700" },
  review: { label: "MRSO review", badge: "bg-brand-800 text-white ring-brand-900" },
  caution: { label: "Caution", badge: "bg-amber-100 text-amber-900 ring-amber-300" },
  clear: { label: "No flags", badge: "bg-green-50 text-green-800 ring-green-300" },
};
export const SS_TIER: Record<string, { label: string; badge: string }> = {
  stop: { label: "Stop", badge: "bg-red-600 text-white ring-red-700" },
  review: { label: "MRSO review", badge: "bg-brand-800 text-white ring-brand-900" },
  caution: { label: "Caution", badge: "bg-amber-100 text-amber-900 ring-amber-300" },
  gap: { label: "Form gap", badge: "bg-sky-50 text-sky-800 ring-sky-300" },
};
