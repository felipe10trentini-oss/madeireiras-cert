// PDF da programação de tratamento mensal: o documento da empresa como no Word de dezembro/2026 (timbre em
// todas as páginas, título, REF do mês, seções, mapas, tabelas, registro), com o mês e as partes do mês
// (cronograma, volumes, quantidades) trocadas. Quantas páginas precisar. Roda no navegador.
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import type { FontesPdf } from "./declaracaoLgPdf";
import { comMes, nomeArquivo, textoRuns, totaisDasTabelas, type BlocoTab, type ModeloProgramacao, type Run } from "./programacao";
import { pad2 } from "./util";

const A4 = { w: 595.28, h: 841.89 };
const ME = 62; // margem esquerda
const MD = 48; // margem direita
const LARG = A4.w - ME - MD;
const PRETO = rgb(0, 0, 0);
const CINZA = rgb(0.35, 0.35, 0.35);
const TAM = 10.5;
const ENTRE = 1.38; // altura da linha / tamanho

export interface DadosProgramacaoPdf {
  modelo: ModeloProgramacao;
  ano: number;
  mes: number;
  /** Texto do mês de cada parte editável (chave → texto). */
  valores: Record<string, string>;
  geradoEm?: Date;
}

interface Palavra {
  t: string;
  b: boolean;
  /** Espaço antes. */
  esp: boolean;
}

export async function gerarPdfProgramacao(d: DadosProgramacaoPdf, fontes: FontesPdf): Promise<Uint8Array> {
  const { modelo: m, ano, mes } = d;
  const valores = { ...d.valores, ...totaisDasTabelas(d.modelo, d.valores) };
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const fr = await doc.embedFont(fontes.r, { subset: true });
  const fb = await doc.embedFont(fontes.b, { subset: true });
  const tem = new Set([...fr.getCharacterSet(), ...fb.getCharacterSet()]);
  const limpa = (s: string) =>
    [...comMes(s, ano, mes).replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/ /g, " ")]
      .map((c) => (c === "\n" || c === "\t" || tem.has(c.codePointAt(0)!) ? c : ""))
      .join("");
  const nomePdf = nomeArquivo(m, ano, mes).replace(/\.pdf$/i, "");
  doc.setTitle(nomePdf);
  doc.setAuthor(m.timbre.linhas[0]?.[0] ?? m.chave);
  doc.setCreator("Certificados Madeireiras");

  const cacheImg = new Map<string, PDFImage | null>();
  const img = async (nome: string | null): Promise<PDFImage | null> => {
    if (!nome) return null;
    if (cacheImg.has(nome)) return cacheImg.get(nome)!;
    const i = m.imagens[nome];
    let r: PDFImage | null = null;
    if (i) {
      try {
        const bytes = Uint8Array.from(atob(i.dados), (c) => c.charCodeAt(0));
        r = i.tipo === "png" ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
      } catch {
        r = null;
      }
    }
    cacheImg.set(nome, r);
    return r;
  };
  const k = Math.min(1.1, LARG / (m.larguraTexto || LARG)); // escala do Word para esta página
  const logo = await img(m.timbre.logo);

  // ---------- páginas ----------
  const paginas: PDFPage[] = [];
  let pg!: PDFPage;
  let y = 0; // distância do topo
  const FIM = A4.h - 50 - (m.rodape?.length ?? 0) * 10;
  const escrever = (s: string, x: number, yTopo: number, tam: number, f: PDFFont, cor = PRETO) => {
    if (s) pg.drawText(s, { x, y: A4.h - yTopo - tam * 0.78, size: tam, font: f, color: cor });
  };

  function timbre() {
    const tl = m.timbre;
    if (!logo && !tl.linhas.length) {
      y = 46;
      return;
    }
    const topo = 30;
    let x = ME;
    let hLogo = 0;
    if (logo) {
      const maxW = tl.linhas.length ? 120 : LARG;
      const maxH = tl.linhas.length ? 78 : 95;
      let w = (tl.logoW ?? logo.width) * k;
      let h = (tl.logoH ?? logo.height) * k;
      const esc = Math.min(1, maxW / w, maxH / h);
      w *= esc;
      h *= esc;
      pg.drawImage(logo, { x: tl.linhas.length ? x : ME + (LARG - w) / 2, y: A4.h - topo - h, width: w, height: h });
      hLogo = h;
      if (tl.linhas.length) x += w + 14;
    }
    // texto do timbre: 1ª linha em negrito; 2 colunas quando a linha tem duas partes
    const largT = A4.w - MD - x;
    let yy = topo + 2;
    // 1ª parte = nome (negrito); o resto em pares, como no Word: endereço | bairro, cidade | CEP, CNPJ | CREA…
    const partes = tl.linhas
      .flat()
      .map((s) => limpa(s).trim())
      .filter((s) => s && !/^_+$/.test(s));
    if (partes.length) {
      const tamNome = cabeTam(partes[0], fb, 12.5, largT);
      escrever(partes[0], x, yy, tamNome, fb);
      yy += tamNome * 1.3;
    }
    const resto = partes.slice(1);
    const col = largT * 0.56;
    for (let i = 0; i < resto.length; i += 2) {
      const [a, b] = [resto[i], resto[i + 1]];
      if (b == null) {
        escrever(a, x, yy, cabeTam(a, fr, 9, largT), fr);
      } else {
        escrever(a, x, yy, cabeTam(a, fr, 9, col - 6), fr);
        escrever(b, x + col, yy, cabeTam(b, fr, 9, largT - col), fr);
      }
      yy += 9 * 1.25;
    }
    const base = Math.max(topo + hLogo, yy) + 6;
    pg.drawLine({ start: { x: ME - 10, y: A4.h - base }, end: { x: A4.w - MD + 6, y: A4.h - base }, thickness: 0.8, color: PRETO });
    y = base + 16;
  }
  /** Tamanho da letra para o texto caber na largura (diminui até 6,5 pt). */
  const cabeTam = (s: string, f: PDFFont, tam: number, larg: number) => {
    let t = tam;
    while (t > 6.5 && f.widthOfTextAtSize(s, t) > larg) t -= 0.25;
    return t;
  };

  function novaPagina() {
    pg = doc.addPage([A4.w, A4.h]);
    paginas.push(pg);
    timbre();
  }
  const cabe = (h: number) => y + h <= FIM;
  const garantir = (h: number) => {
    if (!cabe(h)) novaPagina();
  };

  // ---------- texto com negrito misturado ----------
  function palavras(runs: Run[]): Palavra[] {
    const out: Palavra[] = [];
    let esp = false;
    for (const r of runs) {
      const t = limpa(r.t).replace(/\t/g, "    ");
      for (const pedaco of t.split(/(\s+)/)) {
        if (!pedaco) continue;
        if (/^\s+$/.test(pedaco)) {
          esp = true;
          continue;
        }
        out.push({ t: pedaco, b: r.b, esp: esp && out.length > 0 });
        esp = false;
      }
    }
    return out;
  }
  const largP = (p: Palavra, tam: number) => (p.b ? fb : fr).widthOfTextAtSize(p.t, tam);

  function linhasDe(ps: Palavra[], tam: number, larg1: number, larg: number): Palavra[][] {
    const linhas: Palavra[][] = [];
    let atual: Palavra[] = [];
    let w = 0;
    const espaco = fr.widthOfTextAtSize(" ", tam);
    for (const p of ps) {
      const lp = largP(p, tam);
      const lim = linhas.length ? larg : larg1;
      const extra = atual.length && p.esp ? espaco : 0;
      if (atual.length && w + extra + lp > lim) {
        linhas.push(atual);
        atual = [{ ...p, esp: false }];
        w = lp;
      } else {
        atual.push(p);
        w += extra + lp;
      }
    }
    if (atual.length) linhas.push(atual);
    return linhas;
  }

  function paragrafo(runs: Run[], o: { recuo: number; primeira: number; rotulo?: string | null; centro?: boolean; direita?: boolean; just?: boolean; tam?: number; antes?: number }) {
    const tam = o.tam ?? TAM;
    const lh = tam * ENTRE;
    const x0 = ME + Math.max(0, o.recuo * k);
    const negRot = runs.length > 0 && runs.every((r) => r.b || !r.t.trim());
    let xTexto = x0;
    if (o.rotulo) xTexto = x0 + Math.max(fr.widthOfTextAtSize(`${o.rotulo} `, tam) + 4, 18);
    const larg = ME + LARG - xTexto;
    const prim = o.rotulo ? 0 : Math.max(-o.recuo * k, (o.primeira ?? 0) * k);
    const ls = linhasDe(palavras(runs), tam, larg - prim, larg);
    y += o.antes ?? 0;
    ls.forEach((l, i) => {
      if (!cabe(lh)) novaPagina();
      if (i === 0 && o.rotulo) escrever(limpa(o.rotulo), x0, y, tam, negRot ? fb : fr);
      const espaco = fr.widthOfTextAtSize(" ", tam);
      const wLinha = l.reduce((s, p, j) => s + largP(p, tam) + (j && p.esp ? espaco : 0), 0);
      const xIni = xTexto + (i === 0 ? prim : 0);
      const disp = ME + LARG - xIni;
      let x = o.centro ? ME + (LARG - wLinha) / 2 : o.direita ? ME + LARG - wLinha : xIni;
      const lacunas = l.filter((p, j) => j && p.esp).length;
      const just = o.just && i < ls.length - 1 && lacunas > 0 ? (disp - wLinha) / lacunas : 0;
      l.forEach((p, j) => {
        if (j && p.esp) x += espaco + (just > 0 && just < 12 ? just : 0);
        escrever(p.t, x, y, tam, p.b ? fb : fr);
        x += largP(p, tam);
      });
      y += lh;
    });
    y += 3;
  }

  // ---------- tabela ----------
  function tabela(b: BlocoTab, texto: (r: number, c: number) => string) {
    const nCol = Math.max(1, ...b.linhas.map((l) => l.reduce((s, c) => s + (c.span ?? 1), 0)), b.larg.length);
    const tam = 9.5;
    let larg = b.larg.length >= nCol ? b.larg.slice(0, nCol) : Array.from({ length: nCol }, () => 1);
    const soma = larg.reduce((s, v) => s + v, 0) || 1;
    const total0 = Math.min(LARG, soma * k > 40 ? soma * k : LARG);
    larg = larg.map((v) => (v / soma) * total0);
    // cada coluna ao menos a largura do maior texto numa linha (até caber na página)
    const natural = Array.from({ length: nCol }, () => 0);
    b.linhas.forEach((l, r) => {
      let col = 0;
      l.forEach((c, ci) => {
        if ((c.span ?? 1) === 1 && col < nCol) {
          const f = c.b || r === 0 ? fb : fr;
          for (const par of limpa(texto(r, ci)).split("\n")) natural[col] = Math.max(natural[col], Math.min(f.widthOfTextAtSize(par, tam) + 10, LARG * 0.6));
        }
        col += c.span ?? 1;
      });
    });
    larg = larg.map((v, i) => Math.max(v, natural[i]));
    const somaL = larg.reduce((s, v) => s + v, 0);
    if (somaL > LARG) larg = larg.map((v) => (v / somaL) * LARG);
    const total = Math.min(LARG, somaL);
    const x0 = ME + (LARG - total) / 2;
    const lh = tam * 1.3;
    const desenhaLinha = (r: number) => {
      const l = b.linhas[r];
      let col = 0;
      const cels = l.map((c, ci) => {
        const span = c.span ?? 1;
        const w = larg.slice(col, col + span).reduce((s, v) => s + v, 0);
        const x = x0 + larg.slice(0, col).reduce((s, v) => s + v, 0);
        col += span;
        const f = c.b || r === 0 ? fb : fr;
        const linhas = c.cont ? [] : limpa(texto(r, ci)).split("\n").flatMap((par) => quebrar(par, f, tam, w - 8));
        return { x, w, f, linhas, centro: c.centro ?? false };
      });
      const h = Math.max(lh + 6, ...cels.map((c) => c.linhas.length * lh + 6));
      return { cels, h };
    };
    const cab = desenhaLinha(0);
    const pintar = (ln: ReturnType<typeof desenhaLinha>) => {
      for (const c of ln.cels) {
        pg.drawRectangle({ x: c.x, y: A4.h - y - ln.h, width: c.w, height: ln.h, borderColor: PRETO, borderWidth: 0.6 });
        c.linhas.forEach((t, i) => {
          const wt = c.f.widthOfTextAtSize(t, tam);
          escrever(t, c.centro ? c.x + (c.w - wt) / 2 : c.x + 4, y + 3.5 + i * lh, tam, c.f);
        });
      }
      y += ln.h;
    };
    garantir(cab.h + 20);
    for (let r = 0; r < b.linhas.length; r++) {
      const ln = r === 0 ? cab : desenhaLinha(r);
      if (!cabe(ln.h)) {
        novaPagina();
        if (r > 0 && b.editaveis.length) pintar(cab); // repete o cabeçalho do cronograma
      }
      pintar(ln);
    }
    y += 8;
  }
  function quebrar(s: string, f: PDFFont, tam: number, larg: number): string[] {
    const out: string[] = [];
    let atual = "";
    for (const p of s.split(/\s+/).filter(Boolean)) {
      const t = atual ? `${atual} ${p}` : p;
      if (f.widthOfTextAtSize(t, tam) <= larg || !atual) atual = t;
      else {
        out.push(atual);
        atual = p;
      }
    }
    if (atual) out.push(atual);
    return out.length ? out : [""];
  }

  // ---------- corpo ----------
  novaPagina();
  const blocos = m.blocos;
  for (let i = 0; i < blocos.length; i++) {
    const b = blocos[i];
    if (b.t === "vazio") {
      y += TAM * 0.7;
      continue;
    }
    if (b.t === "p") {
      const val = b.varia ? valores[b.id] : undefined;
      const runs = val != null && val !== textoRuns(b.runs) ? [{ t: val, b: b.runs.length > 0 && b.runs.every((r) => r.b || !r.t.trim()) }] : b.runs;
      const texto = textoRuns(runs).trim();
      // título de seção: não fica sozinho no pé da página
      const titulo = texto.length < 110 && (texto === texto.toUpperCase() || runs.every((r) => r.b || !r.t.trim()));
      if (titulo && !cabe(TAM * ENTRE * 3)) novaPagina();
      paragrafo(runs, { recuo: b.recuo ?? 0, primeira: b.primeira ?? 0, rotulo: b.rotulo, centro: b.centro, direita: b.direita, just: b.just, antes: titulo ? 2 : 0 });
      continue;
    }
    if (b.t === "img") {
      const im = await img(b.img);
      if (!im) continue;
      let w = (b.w ?? im.width * 0.75) * k;
      let h = (b.h ?? im.height * 0.75) * k;
      const esc = Math.min(1, LARG / w, (FIM - 140) / h);
      w *= esc;
      h *= esc;
      if (!cabe(h + 6)) {
        const resto = FIM - y - 6;
        if (resto > h * 0.7) {
          w *= resto / h;
          h = resto;
        } else novaPagina();
      }
      const x = b.centro === false ? ME : ME + (LARG - w) / 2;
      pg.drawImage(im, { x, y: A4.h - y - h, width: w, height: h });
      y += h + 6;
      continue;
    }
    if (b.t === "tab") tabela(b, (r, c) => valores[`${b.id}:${r}:${c}`] ?? b.linhas[r][c]?.texto ?? "");
  }

  // ---------- rodapé ----------
  const g = d.geradoEm ?? new Date();
  const gerado = `Gerado em ${pad2(g.getDate())}/${pad2(g.getMonth() + 1)}/${g.getFullYear()}`;
  paginas.forEach((p, i) => {
    // rodapé do Word, centralizado, acima da linha
    (m.rodape ?? []).forEach((r, j, todos) => {
      const t = limpa(r.t);
      const f = r.b ? fb : fr;
      const tam = cabeTam(t, f, 8, LARG + 20);
      p.drawText(t, { x: (A4.w - f.widthOfTextAtSize(t, tam)) / 2, y: 44 + (todos.length - 1 - j) * 10, size: tam, font: f, color: PRETO });
    });
    p.drawLine({ start: { x: ME - 10, y: 36 }, end: { x: A4.w - MD + 6, y: 36 }, thickness: 0.8, color: PRETO });
    const dir = paginas.length > 1 ? `${gerado} · página ${i + 1} de ${paginas.length}` : gerado;
    p.drawText(limpa(nomePdf), { x: ME - 10, y: 24, size: 7, font: fr, color: CINZA });
    p.drawText(dir, { x: A4.w - MD + 6 - fr.widthOfTextAtSize(dir, 7), y: 24, size: 7, font: fr, color: CINZA });
  });
  return doc.save();
}
