// Cor do comunicado de 2027 a partir do logo da empresa: logo com verde fica no verde padrão; os outros usam a
// cor que predomina no logo (preto e cinza viram grafite), escurecida o bastante para o texto branco aparecer.
import type { LogoComunicado } from "./comunicado2027Pdf";

export type Cor = [number, number, number]; // 0 a 1

const GRAFITE: Cor = [0.2, 0.22, 0.24];
const luminancia = (c: Cor) => {
  const [r, g, b] = c.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** Cor predominante dos pontos (RGBA) do logo; null = o verde padrão. */
export function corPredominante(px: Uint8ClampedArray | Uint8Array): Cor | null {
  const FAIXAS = 24;
  const f = Array.from({ length: FAIXAS }, () => ({ peso: 0, r: 0, g: 0, b: 0 }));
  let tinta = 0;
  let vivos = 0;
  let verdes = 0;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 128) continue;
    const [r, g, b] = [px[i] / 255, px[i + 1] / 255, px[i + 2] / 255];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const croma = max - min;
    if (min > 0.88) continue; // fundo branco
    tinta++;
    if (croma < 0.15 || croma / max < 0.28) continue; // preto, cinza
    vivos++;
    const h = ((max === r ? (g - b) / croma : max === g ? (b - r) / croma + 2 : (r - g) / croma + 4) * 60 + 360) % 360;
    if (h >= 75 && h <= 165) verdes++;
    const x = f[Math.floor((h / 360) * FAIXAS) % FAIXAS];
    x.peso += croma;
    x.r += r * croma;
    x.g += g * croma;
    x.b += b * croma;
  }
  if (!tinta) return null;
  if (vivos < tinta * 0.08) return GRAFITE;
  if (verdes >= vivos * 0.2) return null;
  // Tons vizinhos contam juntos (uma cor com sombra ou borda serrilhada se espalha em mais de uma faixa).
  const soma = (i: number) => [i - 1, i, i + 1].map((k) => f[(k + FAIXAS) % FAIXAS]);
  const melhor = f.map((_, i) => soma(i)).sort((a, b) => b.reduce((s, x) => s + x.peso, 0) - a.reduce((s, x) => s + x.peso, 0))[0];
  const p = melhor.reduce((s, x) => s + x.peso, 0);
  let cor = (["r", "g", "b"] as const).map((k) => melhor.reduce((s, x) => s + x[k], 0) / p) as Cor;
  while (luminancia(cor) > 0.11) cor = cor.map((v) => v * 0.94) as Cor;
  return cor;
}

/** Cor do logo no navegador, só da parte que aparece (o recorte do Excel). Sem conseguir ler: verde padrão. */
export async function corDoLogoComunicado(logo: LogoComunicado | null): Promise<Cor | null> {
  if (!logo || typeof document === "undefined") return null;
  try {
    const bmp = await createImageBitmap(new Blob([logo.bytes as BlobPart]));
    const { l, t, r, b } = logo.corte;
    const [w, h] = [bmp.width * (1 - l - r), bmp.height * (1 - t - b)];
    const k = Math.min(1, 200 / Math.max(w, h));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w * k));
    c.height = Math.max(1, Math.round(h * k));
    const g = c.getContext("2d")!;
    g.drawImage(bmp, bmp.width * l, bmp.height * t, w, h, 0, 0, c.width, c.height);
    return corPredominante(g.getImageData(0, 0, c.width, c.height).data);
  } catch {
    return null;
  }
}
