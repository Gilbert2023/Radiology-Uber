// MRI documents & forms – a small line-based form language shared by the on-screen preview,
// the PDF export and the Word export, so every document looks the same in all three.
//
//   # Heading                      section heading (coloured band)
//   _ Label | Label | Label        row of fill-in boxes
//   ? Question                     Yes / No question (indent with two spaces for a sub-question)
//   [] Option | Option | Option    tick boxes
//   - Item                         bullet point
//   > Text                         highlighted note
//   = Label | Label                signature / date lines
//   || Col | Col | Col *5          table with 5 empty rows (default 4)
//   ---                            space
//   any other text                 paragraph

export type FormBlock =
  | { t: "heading"; text: string }
  | { t: "fields"; labels: string[] }
  | { t: "question"; text: string; indent: boolean }
  | { t: "checks"; options: string[] }
  | { t: "bullet"; text: string }
  | { t: "note"; text: string }
  | { t: "sign"; labels: string[] }
  | { t: "table"; columns: string[]; rows: number }
  | { t: "space" }
  | { t: "para"; text: string };

const cells = (s: string) => s.split("|").map((c) => c.trim()).filter(Boolean);

export function parseForm(body: string): FormBlock[] {
  const out: FormBlock[] = [];
  for (const raw of (body ?? "").split(/\r?\n/)) {
    const line = raw.replace(/\s+$/, "");
    if (!line.trim()) continue;
    const indent = /^ {2,}\?/.test(line);
    const l = line.trim();
    if (l === "---") out.push({ t: "space" });
    else if (l.startsWith("# ")) out.push({ t: "heading", text: l.slice(2).trim() });
    else if (l.startsWith("_ ")) out.push({ t: "fields", labels: cells(l.slice(2)) });
    else if (l.startsWith("? ")) out.push({ t: "question", text: l.slice(2).trim(), indent });
    else if (l.startsWith("[] ")) out.push({ t: "checks", options: cells(l.slice(3)) });
    else if (l.startsWith("- ")) out.push({ t: "bullet", text: l.slice(2).trim() });
    else if (l.startsWith("> ")) out.push({ t: "note", text: l.slice(2).trim() });
    else if (l.startsWith("= ")) out.push({ t: "sign", labels: cells(l.slice(2)) });
    else if (l.startsWith("|| ")) {
      const m = l.match(/\*(\d{1,2})\s*$/);
      const cols = cells((m ? l.slice(0, m.index) : l).slice(3));
      out.push({ t: "table", columns: cols, rows: m ? Math.min(Math.max(Number(m[1]), 1), 30) : 4 });
    } else out.push({ t: "para", text: l });
  }
  return out;
}

export const FORM_CATEGORIES: Record<string, { label: string; tone: string }> = {
  CONSENT: { label: "Safety & consent", tone: "bg-sky-50 text-sky-800 ring-sky-200" },
  CONTRAST: { label: "Contrast & medicines", tone: "bg-violet-50 text-violet-800 ring-violet-200" },
  PROCEDURE: { label: "Procedure checklist", tone: "bg-amber-50 text-amber-800 ring-amber-200" },
  OTHER: { label: "Other", tone: "bg-slate-100 text-slate-700 ring-slate-300" },
};

export const FORM_SYNTAX_HELP: [string, string][] = [
  ["# Heading", "Section heading"],
  ["_ Full name | Date of birth", "Fill-in boxes on one row"],
  ["? Do you have a pacemaker?", "Yes / No question (two leading spaces = sub-question)"],
  ["[] Hearing aid | Dentures", "Tick boxes"],
  ["- Bring previous scans", "Bullet point"],
  ["> Important note", "Highlighted note"],
  ["= Patient signature | Date", "Signature lines"],
  ["|| Drug | Dose | Route *4", "Table with 4 empty rows"],
  ["---", "Extra space"],
];
