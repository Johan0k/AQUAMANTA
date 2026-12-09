export function crearAleatorio(nombreSistema: string): () => number {
  let s = 2166136261;
  for (const c of nombreSistema) {
    s ^= c.codePointAt(0)!;
    s = Math.imul(s, 16777619);
  }
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
