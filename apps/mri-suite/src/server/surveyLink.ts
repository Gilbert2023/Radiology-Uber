import "server-only";
import { headers } from "next/headers";
import QRCode from "qrcode";

/** Public address of the survey – PUBLIC_BASE_URL if set, otherwise the address this site was opened on. */
export async function surveyUrl(src: "qr" | "link" = "qr") {
  const h = await headers();
  const base = (process.env.PUBLIC_BASE_URL || `${h.get("x-forwarded-proto") ?? "https"}://${h.get("x-forwarded-host") ?? h.get("host")}`).replace(/\/$/, "");
  return `${base}/survey${src === "link" ? "?src=link" : ""}`;
}

export async function qrSvg(text: string) {
  return QRCode.toString(text, { type: "svg", errorCorrectionLevel: "M", margin: 1, color: { dark: "#1f2326", light: "#ffffff" } });
}
