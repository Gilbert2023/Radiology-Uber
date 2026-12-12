// PDF and Word exports of MRI documents. Both follow the same layout as the on-screen sheet (FormDocument).
import fs from "node:fs";
import path from "node:path";
import PDFDocument from "pdfkit";
import {
  BorderStyle, Document, Footer, Header, HeightRule, ImageRun, Packer, PageNumber, Paragraph, ShadingType,
  Table, TableCell, TableRow, TabStopType, TextRun, WidthType, VerticalAlign,
} from "docx";
import { parseForm, type FormBlock } from "@/lib/forms";

const INK = "#2c3135", AMBER = "#df8500", GREY = "#64748b", LINE = "#94a3b8";
export interface FormMeta { title: string; version: string | null; hospital: string; department: string }

function logo(): Buffer | null {
  const p = path.join(process.cwd(), "public", "brand", "logo.png");
  return fs.existsSync(p) ? fs.readFileSync(p) : null;
}
const numberQuestions = (blocks: FormBlock[]) => { let n = 0; return blocks.map((b) => (b.t === "question" && !b.indent ? ++n : 0)); };

// ---------------------------------------------------------------- PDF
export async function formPdf(body: string, m: FormMeta): Promise<Buffer> {
  const L = 42, doc = new PDFDocument({ size: "A4", margins: { top: 40, bottom: 50, left: L, right: L }, bufferPages: true, info: { Title: m.title, Author: m.hospital } });
  const chunks: Buffer[] = [];
  doc.on("data", (c) => chunks.push(c));
  const done = new Promise<Buffer>((res) => doc.on("end", () => res(Buffer.concat(chunks))));
  const W = doc.page.width - 2 * L, BOTTOM = doc.page.height - 58, img = logo();
  const header = () => {
    if (img) doc.image(img, L, 30, { fit: [44, 44] });
    doc.fillColor(INK).font("Helvetica-Bold").fontSize(14).text(m.hospital, L + 54, 34, { lineBreak: false });
    doc.fillColor("#b86e00").font("Helvetica").fontSize(8.5).text(`${m.department} · GE SIGNA Creator 1.5T`, L + 54, 52, { lineBreak: false });
    doc.save().dash(2, { space: 2 }).lineWidth(0.6).strokeColor(LINE).roundedRect(L + W - 130, 30, 130, 38, 2).stroke().undash().restore();
    doc.fillColor(GREY).fontSize(6.5).text("Patient label", L + W - 126, 33, { lineBreak: false });
    doc.moveTo(L, 80).lineTo(L + W, 80).lineWidth(2.2).strokeColor(AMBER).stroke();
    doc.x = L; doc.y = 90;
  };
  const ensure = (h: number) => { if (doc.y + h > BOTTOM) { doc.addPage(); header(); } };
  const box = (x: number, y: number) => doc.lineWidth(1).strokeColor(INK).rect(x, y, 8.5, 8.5).stroke();

  header();
  doc.fillColor(INK).font("Helvetica-Bold").fontSize(16).text(m.title, L, doc.y, { width: W });
  if (m.version) doc.fillColor(GREY).font("Helvetica").fontSize(7.5).text(`VERSION ${m.version}`, L, doc.y + 1);
  doc.y += 8;

  const blocks = parseForm(body), nums = numberQuestions(blocks);
  blocks.forEach((b, i) => {
    doc.x = L;
    switch (b.t) {
      case "heading": {
        ensure(46); doc.y += 6; const y = doc.y;
        doc.rect(L, y, W, 17).fill(INK); doc.rect(L, y, 3.5, 17).fill(AMBER);
        doc.fillColor("#fff").font("Helvetica-Bold").fontSize(9).text(b.text.toUpperCase(), L + 10, y + 4.5, { width: W - 16, lineBreak: false, ellipsis: true, characterSpacing: 0.4 });
        doc.y = y + 23; break;
      }
      case "fields": {
        ensure(36); const y = doc.y, g = 10, cw = (W - g * (b.labels.length - 1)) / b.labels.length;
        b.labels.forEach((l, k) => { const x = L + k * (cw + g);
          doc.fillColor(GREY).font("Helvetica-Bold").fontSize(6.5).text(l.toUpperCase(), x, y, { width: cw, lineBreak: false, ellipsis: true });
          doc.lineWidth(0.7).strokeColor(LINE).rect(x, y + 9, cw, 19).stroke(); });
        doc.y = y + 34; break;
      }
      case "question": {
        const tx = L + (b.indent ? 30 : 20), tw = W - (tx - L) - 92;
        doc.font("Helvetica").fontSize(9);
        const h = Math.max(doc.heightOfString(b.text, { width: tw }), 10) + 7; ensure(h); const y = doc.y;
        if (b.indent) doc.fillColor(LINE).fontSize(9).text("›", L + 20, y + 3, { lineBreak: false });
        else doc.fillColor(AMBER).font("Helvetica-Bold").fontSize(8).text(`${nums[i]}.`, L, y + 3.5, { width: 15, align: "right", lineBreak: false });
        doc.fillColor(b.indent ? "#334155" : "#0f172a").font("Helvetica").fontSize(9).text(b.text, tx, y + 3, { width: tw });
        const by = y + (h - 8.5) / 2 - 0.5;
        [["Yes", L + W - 84], ["No", L + W - 38]].forEach(([t, x]) => { box(x as number, by); doc.fillColor(INK).font("Helvetica-Bold").fontSize(8).text(t as string, (x as number) + 12, by + 1, { lineBreak: false }); });
        doc.save().dash(1, { space: 2 }).lineWidth(0.5).strokeColor("#cbd5e1").moveTo(L, y + h).lineTo(L + W, y + h).stroke().undash().restore();
        doc.y = y + h; break;
      }
      case "checks": {
        ensure(18); let x = L, y = doc.y + 3; doc.font("Helvetica").fontSize(9);
        for (const o of b.options) { const w = 14 + doc.widthOfString(o) + 18; if (x + w > L + W) { x = L; y += 15; ensure(18); } box(x, y); doc.fillColor("#0f172a").text(o, x + 13, y, { lineBreak: false }); x += w; }
        doc.y = y + 16; break;
      }
      case "bullet": {
        doc.font("Helvetica").fontSize(9); const h = doc.heightOfString(b.text, { width: W - 14 }) + 3; ensure(h); const y = doc.y;
        doc.circle(L + 4, y + 5, 1.7).fill(AMBER); doc.fillColor("#0f172a").text(b.text, L + 12, y + 1, { width: W - 14 }); doc.y = y + h; break;
      }
      case "note": {
        doc.font("Helvetica").fontSize(8.5); const h = doc.heightOfString(b.text, { width: W - 20 }) + 12; ensure(h + 6); const y = doc.y + 3;
        doc.rect(L, y, W, h).fill("#fff7e0"); doc.rect(L, y, 3.5, h).fill(AMBER);
        doc.fillColor("#4a3a12").text(b.text, L + 12, y + 6, { width: W - 20 }); doc.y = y + h + 5; break;
      }
      case "sign": {
        ensure(44); const y = doc.y + 18, g = 18, cw = (W - g * (b.labels.length - 1)) / b.labels.length;
        b.labels.forEach((l, k) => { const x = L + k * (cw + g);
          doc.moveTo(x, y + 12).lineTo(x + cw, y + 12).lineWidth(0.8).strokeColor(INK).stroke();
          doc.fillColor(GREY).font("Helvetica-Bold").fontSize(6.5).text(l.toUpperCase(), x, y + 15, { width: cw, lineBreak: false, ellipsis: true }); });
        doc.y = y + 28; break;
      }
      case "table": {
        const cw = W / b.columns.length, rh = 19;
        doc.font("Helvetica-Bold").fontSize(7.5);
        const hh = Math.max(...b.columns.map((c) => doc.heightOfString(c, { width: cw - 8 }))) + 8;
        const head = () => { ensure(hh + rh); const y = doc.y; doc.rect(L, y, W, hh).fill("#eef0f1");
          b.columns.forEach((c, k) => doc.fillColor(INK).font("Helvetica-Bold").fontSize(7.5).text(c, L + k * cw + 4, y + 4, { width: cw - 8 }));
          doc.lineWidth(0.7).strokeColor(INK).rect(L, y, W, hh).stroke(); doc.y = y + hh; };
        doc.y += 3; head();
        for (let r = 0; r < b.rows; r++) {
          if (doc.y + rh > BOTTOM) { doc.addPage(); header(); head(); }
          const y = doc.y; b.columns.forEach((_, k) => doc.lineWidth(0.5).strokeColor(LINE).rect(L + k * cw, y, cw, rh).stroke()); doc.y = y + rh;
        }
        doc.y += 6; break;
      }
      case "space": doc.y += 10; break;
      default: {
        doc.font("Helvetica").fontSize(9); const h = doc.heightOfString(b.text, { width: W }) + 5; ensure(h);
        doc.fillColor("#1e293b").text(b.text, L, doc.y + 2, { width: W, lineGap: 1.5 }); doc.y += 3;
      }
    }
  });

  const range = doc.bufferedPageRange();
  for (let p = range.start; p < range.start + range.count; p++) {
    doc.switchToPage(p);
    doc.page.margins.bottom = 0; // footer sits inside the bottom margin – don't let it start a new page
    const y = doc.page.height - 38;
    doc.moveTo(L, y - 5).lineTo(L + W, y - 5).lineWidth(0.5).strokeColor("#cbd5e1").stroke();
    doc.fillColor(GREY).font("Helvetica").fontSize(7).text(`${m.hospital} · MRI Unit · ${m.title}${m.version ? ` · v${m.version}` : ""}`, L, y, { width: W - 70, lineBreak: false, ellipsis: true });
    doc.text(`Page ${p - range.start + 1} of ${range.count}`, L + W - 70, y, { width: 70, align: "right", lineBreak: false });
  }
  doc.end();
  return done;
}

// ---------------------------------------------------------------- Word (.docx)
const hex = (c: string) => c.replace("#", "");
const NONE = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const NO_BORDERS = { top: NONE, bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE };
const CONTENT = 10206; // A4 width (11906) minus 15 mm margins, in twentieths of a point
const run = (text: string, o: Record<string, unknown> = {}) => new TextRun({ text, font: "Calibri", size: 20, ...o });
const small = (text: string) => run(text.toUpperCase(), { size: 14, bold: true, color: hex(GREY) });

function evenTable(cols: number, rows: TableRow[], borders: any = NO_BORDERS) {
  return new Table({ width: { size: CONTENT, type: WidthType.DXA }, columnWidths: Array(cols).fill(Math.floor(CONTENT / cols)), borders, rows });
}
const cell = (children: Paragraph[], o: Record<string, unknown> = {}) => new TableCell({ children, margins: { left: 60, right: 60 }, ...o });

export async function formDocx(body: string, m: FormMeta): Promise<Buffer> {
  const img = logo(), blocks = parseForm(body), nums = numberQuestions(blocks);
  const children: (Paragraph | Table)[] = [
    new Paragraph({ spacing: { after: 40 }, children: [run(m.title, { size: 34, bold: true, color: hex(INK) })] }),
  ];
  if (m.version) children.push(new Paragraph({ spacing: { after: 160 }, children: [run(`VERSION ${m.version}`, { size: 15, color: hex(GREY) })] }));
  const line = { style: BorderStyle.SINGLE, size: 6, color: hex(LINE) };
  blocks.forEach((b, i) => {
    switch (b.t) {
      case "heading":
        children.push(new Paragraph({ spacing: { before: 240, after: 120 }, keepNext: true, shading: { type: ShadingType.CLEAR, fill: hex(INK), color: "auto" },
          border: { left: { style: BorderStyle.SINGLE, size: 36, color: hex(AMBER), space: 4 } }, children: [run(b.text.toUpperCase(), { bold: true, color: "FFFFFF", size: 19 })] }));
        break;
      case "fields":
        children.push(evenTable(b.labels.length, [
          new TableRow({ cantSplit: true, children: b.labels.map((l) => cell([new Paragraph({ children: [small(l)] })])) }),
          new TableRow({ cantSplit: true, height: { value: 420, rule: HeightRule.ATLEAST }, children: b.labels.map(() => cell([new Paragraph("")], { borders: { top: line, bottom: line, left: line, right: line } })) }),
        ]), new Paragraph({ spacing: { after: 60 }, children: [] }));
        break;
      case "question":
        children.push(new Paragraph({ spacing: { before: 50, after: 50 }, indent: { left: b.indent ? 560 : 340, hanging: b.indent ? 220 : 340 },
          border: { bottom: { style: BorderStyle.DOTTED, size: 4, color: "CBD5E1", space: 2 } },
          tabStops: [{ type: TabStopType.RIGHT, position: CONTENT - 900 }, { type: TabStopType.RIGHT, position: CONTENT }],
          children: [b.indent ? run("› ", { color: hex(LINE) }) : run(`${nums[i]}. `, { bold: true, color: hex(AMBER), size: 17 }),
            run(b.text, { color: b.indent ? "334155" : "0F172A" }), run("\t☐ Yes", { bold: true, size: 18 }), run("\t☐ No", { bold: true, size: 18 })] }));
        break;
      case "checks":
        children.push(new Paragraph({ spacing: { before: 60, after: 80 }, children: b.options.flatMap((o, k) => [run(`${k ? "    " : ""}☐ `, { bold: true }), run(o)]) }));
        break;
      case "bullet":
        children.push(new Paragraph({ bullet: { level: 0 }, spacing: { after: 30 }, children: [run(b.text)] }));
        break;
      case "note":
        children.push(new Paragraph({ spacing: { before: 100, after: 120 }, shading: { type: ShadingType.CLEAR, fill: "FFF7E0", color: "auto" },
          border: { left: { style: BorderStyle.SINGLE, size: 36, color: hex(AMBER), space: 6 } }, children: [run(b.text, { color: "4A3A12", size: 19 })] }));
        break;
      case "sign":
        children.push(new Paragraph({ spacing: { before: 200 }, children: [] }), evenTable(b.labels.length, [
          new TableRow({ cantSplit: true, height: { value: 480, rule: HeightRule.ATLEAST }, children: b.labels.map(() => cell([new Paragraph("")], { verticalAlign: VerticalAlign.BOTTOM, borders: { top: NONE, left: NONE, right: NONE, bottom: { style: BorderStyle.SINGLE, size: 8, color: hex(INK) } } })) }),
          new TableRow({ cantSplit: true, children: b.labels.map((l) => cell([new Paragraph({ children: [small(l)] })])) }),
        ]), new Paragraph({ spacing: { after: 80 }, children: [] }));
        break;
      case "table": {
        const g = { style: BorderStyle.SINGLE, size: 6, color: hex(LINE) }, dark = { style: BorderStyle.SINGLE, size: 8, color: hex(INK) };
        children.push(evenTable(b.columns.length, [
          new TableRow({ tableHeader: true, children: b.columns.map((c) => cell([new Paragraph({ children: [run(c, { bold: true, size: 17, color: hex(INK) })] })], { shading: { type: ShadingType.CLEAR, fill: "EEF0F1", color: "auto" } })) }),
          ...Array.from({ length: b.rows }, () => new TableRow({ height: { value: 400, rule: HeightRule.ATLEAST }, children: b.columns.map(() => cell([new Paragraph("")])) })),
        ], { top: dark, bottom: g, left: g, right: g, insideHorizontal: g, insideVertical: g }), new Paragraph({ spacing: { after: 100 }, children: [] }));
        break;
      }
      case "space":
        children.push(new Paragraph({ spacing: { after: 160 }, children: [] }));
        break;
      default:
        children.push(new Paragraph({ spacing: { before: 40, after: 80 }, children: [run(b.text, { color: "1E293B" })] }));
    }
  });

  const headerChildren = [
    new Paragraph({
      border: { bottom: { style: BorderStyle.SINGLE, size: 18, color: hex(AMBER), space: 6 } },
      tabStops: [{ type: TabStopType.RIGHT, position: CONTENT }],
      children: [
        ...(img ? [new ImageRun({ type: "png", data: img, transformation: { width: 44, height: 44 } }), run("  ")] : []),
        run(m.hospital, { bold: true, size: 28, color: hex(INK) }),
        run(`\t${m.department} · GE SIGNA Creator 1.5T`, { size: 16, color: "B86E00" }),
      ],
    }),
  ];
  const doc = new Document({
    creator: m.hospital, title: m.title,
    styles: { default: { document: { run: { font: "Calibri", size: 20 } } } },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1000, bottom: 900, left: 850, right: 850, header: 450, footer: 450 } } },
      headers: { default: new Header({ children: headerChildren }) },
      footers: { default: new Footer({ children: [new Paragraph({ tabStops: [{ type: TabStopType.RIGHT, position: CONTENT }], border: { top: { style: BorderStyle.SINGLE, size: 4, color: "CBD5E1", space: 4 } },
        children: [run(`${m.hospital} · MRI Unit · ${m.title}${m.version ? ` · v${m.version}` : ""}`, { size: 14, color: hex(GREY) }),
          new TextRun({ font: "Calibri", size: 14, color: hex(GREY), children: ["\tPage ", PageNumber.CURRENT, " of ", PageNumber.TOTAL_PAGES] })] })] }) },
      children,
    }],
  });
  return Packer.toBuffer(doc);
}
