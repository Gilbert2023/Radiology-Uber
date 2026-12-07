/* MRI SafeScreen – form-agnostic screening rules engine.
 * Input: lines of text read from any screening form (OCR or AI reader), each { text, conf }.
 * Output: flags grouped into tiers. The engine never clears a patient: uncertainty escalates.
 */
(function (root) {
  "use strict";

  // Tiers, most severe first.
  const TIERS = {
    stop:    { rank: 4, label: "STOP – do not scan", short: "Stop" },
    review:  { rank: 3, label: "MRSO review required", short: "MRSO review" },
    caution: { rank: 2, label: "Caution", short: "Caution" },
    gap:     { rank: 1, label: "Not asked on this form", short: "Form gap" },
  };

  // Safety concepts. `k` = regex fragments that identify the concept in any wording.
  // `essential` = every form must ask it; if missing, the tool flags a form gap.
  const CONCEPTS = [
    { id: "pacemaker", tier: "stop", essential: true, name: "Cardiac pacemaker / ICD / CRT",
      k: ["pace ?maker", "\\bicd\\b", "defibrillat", "\\bcrt\\b", "cardiac (device|implant)", "heart (device|implant)", "loop recorder", "\\bilr\\b"],
      check: "Identify make/model. Only MR Conditional systems with a full MR-conditional lead set, under cardiology protocol." },
    { id: "cochlear", tier: "stop", essential: true, name: "Cochlear / ear implant",
      k: ["cochlear", "ear implant", "hearing implant", "bone anchored", "\\bbaha\\b", "auditory brainstem"],
      check: "Confirm model and whether magnet removal / head bandage protocol applies at 1.5T." },
    { id: "eye_metal", tier: "stop", essential: true, name: "Metal in the eyes / orbit",
      k: ["metal (in|into|fragment)[^.]{0,20}eye", "eye[^.]{0,20}(metal|injur|fragment)", "orbit", "welding|welder|grinding|metal ?work", "foreign body"],
      check: "If any doubt, orbit radiographs (2 views) and radiologist review before entering Zone IV." },
    { id: "neurostim", tier: "stop", essential: true, name: "Neurostimulator / DBS / VNS / spinal stimulator",
      k: ["neuro ?stim", "deep brain", "\\bdbs\\b", "vagus|\\bvns\\b", "spinal (cord )?stim", "nerve stim", "\\btens\\b implant", "bladder stim|sacral"],
      check: "Check exact system & MRI mode; most require manufacturer settings and SAR/B1+rms limits." },
    { id: "aneurysm_clip", tier: "stop", essential: true, name: "Aneurysm clip / brain surgery clip",
      k: ["aneurysm", "brain clip", "cerebral clip", "intracranial clip", "clip[^.]{0,15}(brain|head)"],
      check: "Clip type must be documented as MR Conditional. Unknown clip = do not scan." },
    { id: "pump", tier: "stop", essential: false, name: "Implanted drug pump / insulin pump",
      k: ["insulin pump", "drug pump", "infusion pump", "intrathecal", "baclofen pump", "\\bpump\\b"],
      check: "External pumps removed; implanted pumps per manufacturer MR conditions, re-interrogate after scan." },
    { id: "bullet", tier: "stop", essential: true, name: "Shrapnel / bullet / gunshot",
      k: ["shrapnel", "bullet", "gunshot", "gun shot", "pellet", "blast injur"],
      check: "Location relative to vital structures; radiograph and radiologist decision." },

    { id: "implant", tier: "review", essential: true, name: "Any implant / implanted device",
      k: ["implant", "prosthe", "joint replace", "(hip|knee|shoulder) (replace|surgery|done|op)", "had my (hip|knee)", "\\bplate", "\\bscrews?\\b", "\\brods?\\b", "\\bpins?\\b", "orthopa?edic", "metal work"],
      check: "Document type, site, year. Passive ortho implants usually MR Conditional – check heating/SAR." },
    { id: "stent", tier: "review", essential: false, name: "Stent / coil / filter",
      k: ["stent", "\\bcoils?\\b", "ivc filter", "\\bfilter\\b", "embolis"],
      check: "Check implant date and labelling; most modern stents MR Conditional at 1.5T." },
    { id: "valve", tier: "review", essential: false, name: "Heart valve / annuloplasty ring",
      k: ["heart valve", "valve replace", "\\bvalve\\b", "annuloplasty", "\\btavi\\b|\\btavr\\b"],
      check: "Confirm valve type – most are MR Conditional." },
    { id: "shunt", tier: "review", essential: false, name: "Shunt (VP / programmable)",
      k: ["shunt", "\\bvp\\b", "programmable valve", "hydroceph"],
      check: "Programmable shunts: document setting before and re-check after scan." },
    { id: "recent_surgery", tier: "review", essential: true, name: "Surgery (recent or any)",
      k: ["surgery", "operation", "operated", "surgical", "\\bop\\b", "last (6|six) weeks"],
      check: "Clarify what, when, and whether any device/clips/wires were left in situ." },
    { id: "electronic", tier: "review", essential: false, name: "Other electronic / magnetic device",
      k: ["electronic (device|implant)", "magnetic (device|implant)", "hearing aid", "glucose (sensor|monitor)", "\\bcgm\\b", "libre", "dexcom", "holter"],
      check: "Remove external devices before Zone IV; implanted → identify make/model." },
    { id: "dentures", tier: "review", essential: false, name: "Dental implant / magnetic dentures / braces",
      k: ["denture", "dental (implant|magnet)", "\\bbraces\\b", "retainer"],
      check: "Remove removable items; fixed braces may cause artefact for head/neck imaging." },
    { id: "wires", tier: "review", essential: false, name: "Wires / pacing wires / catheters / ports",
      k: ["pacing wire", "epicardial wire", "\\bwires?\\b", "catheter", "port[ -]?a[ -]?cath", "\\bport\\b", "swan"],
      check: "Retained pacing wires / thermodilution catheters need radiologist decision." },

    { id: "pregnancy", tier: "caution", essential: true, name: "Pregnancy / possibly pregnant",
      k: ["pregnan", "\\blmp\\b", "last menstrual", "breast ?feed", "lactat"],
      check: "Confirm benefit > risk; avoid gadolinium in pregnancy unless essential." },
    { id: "tattoo", tier: "caution", essential: false, name: "Tattoo / permanent make-up / piercing",
      k: ["tattoo", "permanent make ?up", "eyeliner", "piercing", "microblad"],
      check: "Warn patient of heating; cold compress, stop if burning sensation." },
    { id: "patch", tier: "caution", essential: false, name: "Medication patch",
      k: ["\\bpatch", "transdermal", "nicotine", "fentanyl"],
      check: "Remove foil-backed patches (with prescriber advice) before scan." },
    { id: "claustro", tier: "caution", essential: false, name: "Claustrophobia / anxiety",
      k: ["claustroph", "anxi", "closed spaces", "panic"],
      check: "Consider feet-first, music, prism glasses, sedation pathway." },
    { id: "renal", tier: "caution", essential: true, name: "Kidney disease / dialysis (contrast)",
      k: ["kidney", "\\brenal", "dialysis", "\\begfr\\b", "creatinine", "\\bckd\\b"],
      check: "If gadolinium planned: eGFR within 3 months; group II agent; dialysis timing.", contrastOnly: true },
    { id: "allergy", tier: "caution", essential: true, name: "Allergy / previous contrast reaction",
      k: ["allerg", "contrast reaction", "reaction to (dye|contrast|gadolinium)", "asthma"],
      check: "Previous gadolinium reaction → radiologist; asthma/atopy → caution with contrast.", contrastOnly: true },
    { id: "seizure", tier: "caution", essential: false, name: "Epilepsy / seizures / blackouts",
      k: ["epilep", "seizure", "\\bfits\\b", "blackout", "convuls"],
      check: "Ensure supervision; plan for seizure management in Zone IV." },
    { id: "weight", tier: "caution", essential: false, name: "Weight / body size (table limit)",
      k: ["weight", "\\bkg\\b"],
      check: "Check against table limit and bore diameter.", informational: true },
  ];

  // Implant manufacturers – a named brand on the form is always surfaced to the MRSO.
  const BRANDS = ["medtronic", "st\\.? ?jude", "abbott", "boston scientific", "biotronik", "sorin", "livanova",
    "cochlear ltd", "med-?el", "advanced bionics", "oticon", "codman", "nevro", "stryker", "zimmer", "depuy",
    "smith ?& ?nephew", "edwards", "cyberonics", "insulet", "omnipod", "tandem", "dexcom", "freestyle"];

  const reYes = /\b(yes|yeah|y)\b/i;
  const reNo  = /\b(no|nil|none|never|n\/a|na|not applicable|denies)\b/i;
  const MARK  = "(?:\\[\\s*[x✓✔vV]\\s*\\]|\\(\\s*[x✓✔vV]\\s*\\)|☑|☒|✓|✔|■|●|\\bx\\b)";
  const reYesMarked = new RegExp(`(${MARK}\\s*yes\\b|\\byes\\s*[:\\-]?\\s*${MARK})`, "i");
  const reNoMarked  = new RegExp(`(${MARK}\\s*no\\b|\\bno\\s*[:\\-]?\\s*${MARK})`, "i");
  const reAiAnswer  = /\|\s*(YES|NO|UNCLEAR|BLANK)\s*$/i;
  const reNegPhrase = /\b(no|not|never|denies|without|nil)\s+(known\s+|history of\s+|previous\s+|any\s+)?/i;

  function normalise(s) {
    return String(s || "").replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim();
  }

  // Decide the answer recorded on a line: yes | no | unclear | mention
  function readAnswer(text, nextText) {
    const t = normalise(text);
    const ai = t.match(reAiAnswer);
    if (ai) {
      const a = ai[1].toLowerCase();
      return a === "blank" ? "unclear" : a;
    }
    // Tick boxes: pair each Yes/No label with its own box ("Yes [X] No [ ]" or "[ ] Yes [X] No")
    const toks = [...t.matchAll(/\[\s*([^\]]?)\s*\]|\(\s*([x✓✔vV]?)\s*\)|☐|☑|☒|\b(yes|no)\b/gi)].map(m =>
      m[3] ? { lab: m[3].toLowerCase() } : { box: true, on: /[x✓✔v☑☒]/i.test(m[1] || m[2] || (m[0] !== "☐" ? m[0] : "")) });
    if (toks.some(k => k.box) && toks.some(k => k.lab)) {
      const labelFirst = !!toks[0].lab, ticks = { yes: false, no: false };
      toks.forEach((k, i) => {
        if (!k.lab) return;
        const b = labelFirst ? toks[i + 1] : toks[i - 1];
        if (b && b.box && b.on) ticks[k.lab] = true;
      });
      if (ticks.yes && !ticks.no) return "yes";
      if (ticks.no && !ticks.yes) return "no";
      if (ticks.yes && ticks.no) return "unclear";
      if (toks.filter(k => k.box).length >= 2) return "unclear"; // boxes printed, none ticked
    }
    const ym = reYesMarked.test(t), nm = reNoMarked.test(t);
    if (ym && !nm) return "yes";
    if (nm && !ym) return "no";
    if (ym && nm) return "unclear"; // both ticked
    const hasY = reYes.test(t), hasN = reNo.test(t);
    // "Yes / No" printed with no visible tick → the tick was not read
    if (hasY && hasN) return "unclear";
    if (hasY) return "yes";
    if (hasN) return "no";
    // Answer sometimes lands on the following short line
    if (nextText && normalise(nextText).length <= 14) {
      const n = readAnswer(nextText, null);
      if (n === "yes" || n === "no" || n === "unclear") return n;
    }
    if (/\?\s*$/.test(t) || /[_.]{3,}\s*$/.test(t)) return "unclear"; // a question with no answer
    return "mention"; // free text, e.g. "had my hip done 2018"
  }

  function mkFlag(tier, concept, title, line, answer, check) {
    return { tier, concept, title, evidence: line.text, answer, note: "", check, conf: line.conf, lineNo: null };
  }

  function matchConcept(c, text) {
    for (const frag of c.k) {
      const m = text.match(new RegExp(frag, "i"));
      if (m) return m;
    }
    return null;
  }

  function isNegatedMention(text, m) {
    const before = text.slice(Math.max(0, m.index - 28), m.index);
    return reNegPhrase.test(before) && !/\b(yes|but)\b/i.test(before);
  }

  /**
   * @param {{text:string, conf?:number}[]} lines
   * @param {{contrast?:boolean, lowConf?:number}} opts
   */
  function screen(lines, opts = {}) {
    const lowConf = opts.lowConf ?? 60;
    const clean = lines.map(l => ({ text: normalise(l.text), conf: l.conf ?? 100 })).filter(l => l.text.length > 1);
    const found = new Map(); // concept id -> { asked, hits[] }
    const flags = [];

    clean.forEach((line, i) => {
      for (const c of CONCEPTS) {
        const m = matchConcept(c, line.text);
        if (!m) continue;
        const rec = found.get(c.id) || { asked: true, hits: [] };
        let ans = readAnswer(line.text, clean[i + 1]?.text);
        if (ans === "mention" && isNegatedMention(line.text, m)) ans = "no";
        rec.hits.push({ text: line.text, conf: line.conf, ans, lineNo: i + 1 });
        found.set(c.id, rec);
      }
      // Brand names anywhere
      for (const b of BRANDS) {
        const m = line.text.match(new RegExp(`\\b${b}`, "i"));
        if (m) flags.push(mkFlag("review", "brand", `Device manufacturer named: “${m[0]}”`, line, "yes",
          "Obtain exact model; check MR conditions on MRIsafety.com / manufacturer IFU for this field strength."));
      }
    });

    for (const c of CONCEPTS) {
      const rec = found.get(c.id);
      if (!rec) {
        if (c.essential && !(c.contrastOnly && !opts.contrast)) {
          flags.push({ tier: "gap", concept: c.id, title: `${c.name} – not found on this form`,
            evidence: "No question or answer about this item was found.", answer: "missing",
            check: "Ask the patient verbally and document the answer.", conf: null, lineNo: null });
        }
        continue;
      }
      // Pick the most concerning hit
      const order = { yes: 4, mention: 3, unclear: 2, no: 1 };
      const hit = rec.hits.slice().sort((a, b) => order[b.ans] - order[a.ans] || a.conf - b.conf)[0];
      const low = hit.conf < lowConf;
      if (hit.ans === "no" && !low) continue; // clearly answered "no"
      if (c.informational && hit.ans !== "yes") continue;

      let tier = c.tier, note = "";
      if (hit.ans === "unclear" || hit.ans === "no") {
        note = "";
        if (tier === "caution" || tier === "gap") tier = "caution";
        // An unclear STOP item stays STOP until verified
      } else if (hit.ans === "mention") {
        note = "";
      }
      if (low && hit.ans !== "no") note = (note ? note + " · " : "") + `low read confidence (${Math.round(hit.conf)}%)`;
      if (c.contrastOnly && !opts.contrast && tier === "caution") note = (note ? note + " · " : "") + "relevant if contrast given";

      const also = rec.hits.filter(h => h !== hit && h.ans !== "no" && h.text !== hit.text).map(h => h.text);
      flags.push({ tier, concept: c.id, title: c.name, evidence: hit.text, also, answer: hit.ans, note,
        check: c.check, conf: hit.conf, lineNo: hit.lineNo });
    }

    // De-duplicate brand flags
    const seen = new Set();
    const out = flags.filter(f => { const k = f.tier + f.title; if (seen.has(k)) return false; seen.add(k); return true; });
    out.sort((a, b) => TIERS[b.tier].rank - TIERS[a.tier].rank);

    const counts = { stop: 0, review: 0, caution: 0, gap: 0 };
    out.forEach(f => counts[f.tier]++);
    const lowLines = clean.filter(l => l.conf < lowConf).length;
    const overall = counts.stop ? "stop" : counts.review ? "review" : (counts.caution || counts.gap) ? "caution" : "clear";
    return { flags: out, counts, overall, linesRead: clean.length, lowLines,
      concepts: CONCEPTS.length, foundConcepts: found.size };
  }

  const api = { screen, readAnswer, CONCEPTS, TIERS, BRANDS };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SafeEngine = api;
})(typeof window !== "undefined" ? window : globalThis);
