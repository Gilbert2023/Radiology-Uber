// A4 sheet rendering of an MRI document written in the form language (src/lib/forms.ts).
// Pure component: used by server pages and by the client-side live preview in the editor.
import { parseForm, type FormBlock } from "@/lib/forms";

const Box = () => <span className="inline-block h-3.5 w-3.5 shrink-0 rounded-[2px] border-[1.5px] border-[#2c3135] bg-white align-middle" />;

function Block({ b, n }: { b: FormBlock; n: number }) {
  switch (b.t) {
    case "heading":
      return <h3 className="mb-2 mt-5 break-after-avoid rounded-sm border-l-4 border-[#df8500] bg-[#2c3135] px-3 py-1.5 text-[12.5px] font-bold uppercase tracking-wide text-white first:mt-0">{b.text}</h3>;
    case "fields":
      return (
        <div className="mb-2 grid gap-3" style={{ gridTemplateColumns: `repeat(${b.labels.length}, minmax(0, 1fr))` }}>
          {b.labels.map((l, i) => <div key={i} className="break-inside-avoid"><div className="text-[10px] font-semibold uppercase tracking-wide text-slate-600">{l}</div><div className="h-7 rounded-sm border border-slate-400 bg-white" /></div>)}
        </div>
      );
    case "question":
      return (
        <div className={`flex break-inside-avoid items-center gap-3 border-b border-dotted border-slate-300 py-1.5 text-[12px] ${b.indent ? "pl-7 text-slate-700" : ""}`}>
          {!b.indent && <span className="w-5 shrink-0 text-right text-[10px] font-bold text-[#df8500]">{n}.</span>}
          {b.indent && <span className="shrink-0 text-slate-400">↳</span>}
          <span className="flex-1">{b.text}</span>
          <span className="flex shrink-0 items-center gap-1.5 text-[11px] font-semibold"><Box />Yes</span>
          <span className="flex shrink-0 items-center gap-1.5 text-[11px] font-semibold"><Box />No</span>
        </div>
      );
    case "checks":
      return <div className="my-1.5 flex flex-wrap gap-x-5 gap-y-1.5 text-[12px]">{b.options.map((o, i) => <span key={i} className="flex items-center gap-1.5"><Box />{o}</span>)}</div>;
    case "bullet":
      return <div className="flex gap-2 py-0.5 pl-1 text-[12px]"><span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-[#df8500]" /><span>{b.text}</span></div>;
    case "note":
      return <div className="my-2 break-inside-avoid rounded-sm border-l-4 border-[#df8500] bg-[#fff7e0] px-3 py-2 text-[11.5px] text-[#4a3a12]">{b.text}</div>;
    case "sign":
      return (
        <div className="mb-1 mt-5 grid break-inside-avoid gap-5" style={{ gridTemplateColumns: `repeat(${b.labels.length}, minmax(0, 1fr))` }}>
          {b.labels.map((l, i) => <div key={i}><div className="h-7 border-b border-[#2c3135]" /><div className="pt-1 text-[10px] font-semibold uppercase tracking-wide text-slate-600">{l}</div></div>)}
        </div>
      );
    case "table":
      return (
        <table className="my-2 w-full border-collapse text-[11px]">
          <thead><tr>{b.columns.map((c, i) => <th key={i} className="border border-[#2c3135] bg-[#eef0f1] px-2 py-1 text-left font-semibold text-[#2c3135]">{c}</th>)}</tr></thead>
          <tbody>{Array.from({ length: b.rows }, (_, r) => <tr key={r}>{b.columns.map((_, i) => <td key={i} className="h-7 border border-slate-400" />)}</tr>)}</tbody>
        </table>
      );
    case "space":
      return <div className="h-4" />;
    default:
      return <p className="my-1.5 text-[12px] leading-relaxed text-slate-800">{b.text}</p>;
  }
}

export function FormDocument({ title, version, body, hospital = "The Bank Hospital", department = "Radiology – MRI Unit", logo = "/brand/logo.png" }: {
  title: string; version?: string | null; body: string; hospital?: string; department?: string; logo?: string | null;
}) {
  const blocks = parseForm(body);
  let q = 0;
  return (
    <article className="form-sheet mx-auto w-full max-w-[210mm] bg-white px-[14mm] py-[12mm] font-sans text-slate-900 shadow-lg ring-1 ring-slate-200">
      <header className="mb-4 flex items-center gap-4 border-b-[3px] border-[#df8500] pb-3">
        {logo && /* eslint-disable-next-line @next/next/no-img-element */ <img src={logo} alt="" className="h-14 w-14 object-contain" />}
        <div className="flex-1">
          <div className="text-[17px] font-bold leading-tight text-[#2c3135]">{hospital}</div>
          <div className="text-[11px] font-medium text-[#b86e00]">{department} · GE SIGNA Creator 1.5T</div>
        </div>
        <div className="text-right text-[10px] leading-snug text-slate-500"><div>Patient label</div><div className="mt-1 h-10 w-40 rounded-sm border border-dashed border-slate-400" /></div>
      </header>
      <h2 className="mb-1 text-[19px] font-bold text-[#2c3135]">{title}</h2>
      {version && <div className="mb-3 text-[10px] uppercase tracking-wider text-slate-500">Version {version}</div>}
      {blocks.map((b, i) => { if (b.t === "question" && !b.indent) q++; return <Block key={i} b={b} n={q} />; })}
      <footer className="mt-6 flex justify-between border-t border-slate-300 pt-2 text-[9.5px] text-slate-500">
        <span>{hospital} · MRI Unit</span><span>{title}{version ? ` · v${version}` : ""}</span>
      </footer>
    </article>
  );
}
