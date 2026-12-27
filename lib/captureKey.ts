/**
 * A fresh capture key: one per filled-in sitting. The same key twice is the
 * same save, so a double tap or a resubmit writes nothing the second time
 * (scenario C-08).
 *
 * crypto.randomUUID needs a secure context, which localhost and https both
 * are; the fallback keeps a plain-http preview working rather than throwing
 * on a screen whose whole job is one tap.
 */
export function newCaptureKey(): string {
  const c = typeof crypto !== "undefined" ? crypto : undefined;
  if (c?.randomUUID) return c.randomUUID();
  const b = new Uint8Array(16);
  if (c?.getRandomValues) c.getRandomValues(b);
  else for (let i = 0; i < 16; i += 1) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = [...b].map((n) => n.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
