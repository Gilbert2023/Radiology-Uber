/** Ghana numbers: 0XXXXXXXXX → 233XXXXXXXXX (for WhatsApp and international dialling). */
export const intlPhone = (p: string) => { const d = p.replace(/\D/g, ""); return d.startsWith("0") ? "233" + d.slice(1) : d; };
export const telHref = (p: string) => `tel:+${intlPhone(p)}`;
export const whatsappHref = (p: string, text?: string) => `https://wa.me/${intlPhone(p)}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
