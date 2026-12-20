export function bad(message) {
  const e = new Error(message);
  e.status = 400;
  return e;
}

export const int = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(String(v).replace(/[,\s]/g, ''));
  return Number.isFinite(n) ? Math.round(n) : null;
};
export const str = (v, max = 2000) => (v === null || v === undefined ? null : String(v).slice(0, max));
