/**
 * Versiones de la política de privacidad (B5.11, TRANS-011): `1.0`, `1.2`, `2`… Se comparan por números; si alguna parte no
 * es numérica, por texto. Negativo si `a` es anterior a `b`.
 */
export function comparePolicyVersions(a: string, b: string): number {
  const pa = a.split('.');
  const pb = b.split('.');
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const x = pa[i] ?? '0';
    const y = pb[i] ?? '0';
    const nx = Number(x);
    const ny = Number(y);
    const d = Number.isInteger(nx) && Number.isInteger(ny) ? nx - ny : x.localeCompare(y);
    if (d !== 0) return d;
  }
  return 0;
}
