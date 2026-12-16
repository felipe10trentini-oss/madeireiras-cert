// PDF da programação de tratamento mensal: o documento da empresa como no Word de dezembro/2026 (timbre em
// todas as páginas, título, REF do mês, seções, mapas, tabelas, registro), com o mês e as partes do mês
// (cronograma, volumes, quantidades) trocadas. Quantas páginas precisar. Roda no navegador.
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import type { FontesPdf } from "./declaracaoLgPdf";
import { comMes, juntarFrases, nomeArquivo, padronizar, tabelaTrimestral, textoRuns, totaisDasTabelas, type BlocoTab, type ModeloProgramacao, type Run } from "./programacao";
import { pad2 } from "./util";

const A4 = { w: 595.28, h: 841.89 };
const ME = 62; // margem esquerda
const MD = 48; // margem direita
const LARG = A4.w - ME - MD;
// Visual: verde escuro de destaque, texto grafite, linhas claras
const PRETO = rgb(0.13, 0.15, 0.17);
const CINZA = rgb(0.42, 0.45, 0.48);
const COR = rgb(0.09, 0.36, 0.27); // verde floresta
const COR_CLARA = rgb(0.92, 0.96, 0.94);
const LINHA = rgb(0.78, 0.82, 0.8);
const ZEBRA = rgb(0.97, 0.98, 0.975);
const BRANCO = rgb(1, 1, 1);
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
  const normal = await montarPdf(d, fontes, 1);
  if (!normal.sobra) return normal.pdf;
  // só a assinatura (ou o registro) passou para a última página: figuras um pouco menores para caber
  for (const escala of [0.88, 0.76]) {
    const r = await montarPdf(d, fontes, escala);
    if (!r.sobra) return r.pdf;
  }
  return normal.pdf;
}

/** `sobra`: a última página ficou só com observação, registro e assinatura. */
async function montarPdf(d: DadosProgramacaoPdf, fontes: FontesPdf, escalaFig: number): Promise<{ pdf: Uint8Array; sobra: boolean }> {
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

  // linhas do timbre com texto (sem as de sublinhado); partes separadas por tab ou 3+ espaços viram colunas
  const textoTimbre = m.timbre.linhas
    .map((l) => l.flatMap((s) => limpa(s).split(/\t+|\s{3,}/)).map((s) => s.trim()).filter((s) => s && !/^_+$/.test(s)))
    .filter((l) => l.length);
  function timbre() {
    const tl = { ...m.timbre, linhas: textoTimbre };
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
      // texto embaixo do logo (registro do MAPA na Conrado)
      if (tl.sobLogo) {
        const t = limpa(tl.sobLogo);
        const xl = tl.linhas.length ? x : ME + (LARG - w) / 2;
        const tam = cabeTam(t, fb, 7.5, w + 16);
        const wt = fb.widthOfTextAtSize(t, tam);
        const xt = Math.max(ME - 10, xl + (w - wt) / 2);
        escrever(t, xt, topo + h + 3, tam, fb, COR);
        hLogo += tam + 5;
        if (tl.linhas.length) x = Math.max(x, xt + wt - w - 14 + 10); // o texto do timbre começa depois dele
      }
      if (tl.linhas.length) x += w + 14;
    }
    // texto do timbre: 1ª linha em negrito; 2 colunas quando a linha tem duas partes
    const largT = A4.w - MD - x;
    let yy = topo + 2;
    // 1ª parte = nome (negrito); o resto em pares, como no Word: endereço | bairro, cidade | CEP, CNPJ | CREA…
    const linhasT = textoTimbre;
    const nome = linhasT[0]?.[0];
    if (nome) {
      const tamNome = cabeTam(nome, fb, 12.5, largT);
      escrever(nome, x, yy, tamNome, fb, COR);
      yy += tamNome * 1.3;
    }
    // linha com uma parte só ocupa a largura toda; com várias, vão em pares (duas colunas)
    const pares: string[][] = [];
    linhasT.forEach((l, i) => {
      const r = i === 0 ? l.slice(1) : l;
      if (r.length === 1) pares.push(r);
      else for (let j = 0; j < r.length; j += 2) pares.push(r.slice(j, j + 2));
    });
    const col = largT * 0.56;
    for (const [a, b] of pares) {
      if (b == null) {
        escrever(a, x, yy, cabeTam(a, fr, 8.5, largT), fr, CINZA);
      } else {
        escrever(a, x, yy, cabeTam(a, fr, 8.5, col - 6), fr, CINZA);
        escrever(b, x + col, yy, cabeTam(b, fr, 8.5, largT - col), fr, CINZA);
      }
      yy += 8.5 * 1.3;
    }
    const base = Math.max(topo + hLogo, yy) + 6;
    pg.drawRectangle({ x: ME - 10, y: A4.h - base - 2.5, width: LARG + 16, height: 2.5, color: COR });
    y = base + 18;
  }
  /** Tamanho da letra para o texto caber na largura (diminui até 6,5 pt). */
  const cabeTam = (s: string, f: PDFFont, tam: number, larg: number) => {
    let t = tam;
    while (t > 6.5 && f.widthOfTextAtSize(s, t) > larg) t -= 0.25;
    return t;
  };

  function novaPagina() {
    pg = doc.addPage([A4.w, A4.h]);
    pg.drawRectangle({ x: 0, y: A4.h - 8, width: A4.w, height: 8, color: COR });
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

  function paragrafo(runs: Run[], o: { recuo: number; primeira: number; rotulo?: string | null; centro?: boolean; direita?: boolean; just?: boolean; tam?: number; antes?: number; cor?: ReturnType<typeof rgb> }) {
    const cor = o.cor ?? PRETO;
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
      if (i === 0 && o.rotulo) escrever(limpa(o.rotulo), x0, y, tam, negRot ? fb : fr, o.cor ?? (negRot ? COR : PRETO));
      const espaco = fr.widthOfTextAtSize(" ", tam);
      const wLinha = l.reduce((s, p, j) => s + largP(p, tam) + (j && p.esp ? espaco : 0), 0);
      const xIni = xTexto + (i === 0 ? prim : 0);
      const disp = ME + LARG - xIni;
      let x = o.centro ? ME + (LARG - wLinha) / 2 : o.direita ? ME + LARG - wLinha : xIni;
      const lacunas = l.filter((p, j) => j && p.esp).length;
      const just = o.just && i < ls.length - 1 && lacunas > 0 ? (disp - wLinha) / lacunas : 0;
      l.forEach((p, j) => {
        if (j && p.esp) x += espaco + (just > 0 && just < 12 ? just : 0);
        escrever(p.t, x, y, tam, p.b ? fb : fr, cor);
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
    if (somaL > LARG) {
      // encolhe só o que sobra além da maior palavra de cada coluna (para "TRATAMENTO" não vazar da célula)
      const minimo = Array.from({ length: nCol }, () => 24);
      b.linhas.forEach((l, r) => {
        let col = 0;
        l.forEach((c, ci) => {
          const f = c.b || r === 0 ? fb : fr;
          if ((c.span ?? 1) === 1 && col < nCol) for (const p of limpa(texto(r, ci)).split(/\s+/)) minimo[col] = Math.max(minimo[col], f.widthOfTextAtSize(p, tam) + 10);
          col += c.span ?? 1;
        });
      });
      const folga = larg.reduce((s, v, i) => s + Math.max(0, v - minimo[i]), 0);
      const f = folga >= somaL - LARG ? (somaL - LARG) / folga : 0;
      const parelho = larg.map((v) => (v / somaL) * LARG);
      larg = f && parelho.some((v, i) => v < minimo[i] - 8) ? larg.map((v, i) => v - Math.max(0, v - minimo[i]) * f) : parelho;
    }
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
      const h = Math.max(lh + 8, ...cels.map((c) => c.linhas.length * lh + 8));
      return { cels, h };
    };
    const cab = desenhaLinha(0);
    const pintar = (ln: ReturnType<typeof desenhaLinha>, r: number) => {
      const ehCab = r === 0;
      const total = /^total/i.test(b.linhas[r]?.[0]?.texto ?? "");
      const fundo = ehCab ? COR : total ? COR_CLARA : r % 2 === 0 ? ZEBRA : undefined;
      for (const c of ln.cels) {
        pg.drawRectangle({ x: c.x, y: A4.h - y - ln.h, width: c.w, height: ln.h, color: fundo, borderColor: ehCab ? COR : LINHA, borderWidth: 0.5 });
        c.linhas.forEach((t, i) => {
          const f = total ? fb : c.f;
          const wt = f.widthOfTextAtSize(t, tam);
          const dy = (ln.h - c.linhas.length * lh) / 2;
          escrever(t, c.centro || ehCab ? c.x + (c.w - wt) / 2 : c.x + 5, y + dy + 1 + i * lh, tam, f, ehCab ? BRANCO : total ? COR : PRETO);
        });
      }
      y += ln.h;
    };
    garantir(cab.h + 20);
    const n = b.linhas.length;
    for (let r = 0; r < n; r++) {
      const ln = r === 0 ? cab : desenhaLinha(r);
      // a última linha (o TOTAL) não fica sozinha na página seguinte: a penúltima vai junto
      const junto = r > 1 && r === n - 2 ? desenhaLinha(n - 1).h : 0;
      if (!cabe(ln.h + junto)) {
        novaPagina();
        if (r > 0 && b.editaveis.length) pintar(cab, 0); // repete o cabeçalho do cronograma
      }
      pintar(ln, r);
    }
    y += 8;
  }
  /** Altura aproximada da tabela (linhas de uma ou duas linhas de texto), para não partir as curtas. */
  function alturaTabela(b: BlocoTab) {
    return b.linhas.reduce((s, l, r) => s + (r === 0 || l.some((c) => c.texto.length > 34) ? 33 : 20.5), 0);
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
  const blocos = padronizar(juntarFrases(m.blocos));
  let secaoVista = false;
  let fimFigura = 0; // pé da última figura (a linha da assinatura encosta nele)
  let pagConteudo = 1; // última página com tabela, figura ou texto do corpo
  const runsDe = (b: Extract<(typeof blocos)[number], { t: "p" }>) => {
    const val = b.varia ? valores[b.id] : undefined;
    return val != null && val !== textoRuns(b.runs) ? [{ t: val, b: b.runs.length > 0 && b.runs.every((r) => r.b || !r.t.trim()) }] : b.runs;
  };
  for (let i = 0; i < blocos.length; i++) {
    const b = blocos[i];
    // título do documento (parágrafos centralizados antes da 1ª seção): faixa clara com o título e a REF
    if (!secaoVista && b.t === "p" && b.centro && textoRuns(b.runs).trim()) {
      const grupo: string[] = [];
      let j = i;
      for (; j < blocos.length; j++) {
        const q = blocos[j];
        if (q.t === "vazio") continue;
        if (q.t !== "p" || !q.centro) break;
        const t = textoRuns(runsDe(q)).replace(/\s+/g, " ").trim();
        if (t) grupo.push(limpa(t));
      }
      const refs = grupo.filter((t) => /^ref\b/i.test(t));
      const tits = grupo.filter((t) => !/^ref\b/i.test(t));
      // linhas de tamanho parecido (sem uma palavra sozinha na última)
      const lTit = tits.flatMap((t) => {
        const n = quebrar(t, fb, 12, LARG - 40).length;
        let larg = LARG - 40;
        while (n > 1 && quebrar(t, fb, 12, larg - 5).length === n && larg > 100) larg -= 5;
        return quebrar(t, fb, 12, larg);
      });
      // mesma folga (14) em cima e embaixo: da altura das maiúsculas até a última linha ou a faixa da REF
      const CAP = 8.6;
      const hBox = 28 + (lTit.length ? CAP + (lTit.length - 1) * 16 : 0) + (lTit.length && refs.length ? 9 : 0) + (refs.length ? refs.length * 26 - 7 : 0);
      garantir(hBox + 10);
      pg.drawRectangle({ x: ME, y: A4.h - y - hBox, width: LARG, height: hBox, color: COR_CLARA });
      pg.drawRectangle({ x: ME, y: A4.h - y - hBox, width: 3.5, height: hBox, color: COR });
      let yy = y + 14 - (lTit.length ? 0.76 : 0);
      for (const t of lTit) {
        escrever(t, ME + (LARG - fb.widthOfTextAtSize(t, 12)) / 2, yy, 12, fb, COR);
        yy += 16;
      }
      if (lTit.length && refs.length) yy += 2.4;
      for (const t of refs) {
        const wt = fb.widthOfTextAtSize(t, 10);
        const xP = ME + (LARG - wt) / 2 - 12;
        pg.drawRectangle({ x: xP, y: A4.h - yy - 19, width: wt + 24, height: 19, color: COR });
        escrever(t, xP + 12, yy + 4.5, 10, fb, BRANCO);
        yy += 26;
      }
      y += hBox + 14;
      i = j - 1;
      continue;
    }
    if (b.t === "vazio") {
      y += TAM * 0.7;
      continue;
    }
    if (b.t === "p") {
      const runs = runsDe(b);
      const texto = textoRuns(runs).trim();
      // linha de assinatura ("_____" e embaixo o nome / "Responsável Técnico" / CREA): bloco centralizado
      if (/^_{5,}$/.test(texto)) {
        const abaixo: string[] = [];
        let j = i + 1;
        while (j < blocos.length && abaixo.length < 4) {
          const q = blocos[j];
          if (q.t === "vazio") { if (abaixo.length) break; j++; continue; }
          if (q.t !== "p" || q.rotulo) break;
          const tq = limpa(textoRuns(q.runs).replace(/\s+/g, " ").trim());
          if (!tq || tq.length > 70 || /^(registro|obs)/i.test(tq) || /_{5,}/.test(tq)) break;
          abaixo.push(tq);
          j++;
        }
        if (abaixo.length) {
          // com a assinatura desenhada logo acima, a linha fica encostada nela
          let ant = i - 1;
          while (blocos[ant]?.t === "vazio") ant--;
          const fig = blocos[ant];
          if (fig?.t === "img" && (fig.w ?? 999) < 200) y = fimFigura;
          else {
            garantir(50 + abaixo.length * 12);
            y += 30;
          }
          const wl = 190;
          pg.drawLine({ start: { x: ME + (LARG - wl) / 2, y: A4.h - y }, end: { x: ME + (LARG + wl) / 2, y: A4.h - y }, thickness: 0.7, color: PRETO });
          y += 4;
          abaixo.forEach((t, k) => {
            const f = k === 0 ? fb : fr;
            escrever(t, ME + (LARG - f.widthOfTextAtSize(t, 8.5)) / 2, y, 8.5, f, PRETO);
            y += 11.5;
          });
          y += 10;
          i = j - 1;
          continue;
        }
      }
      const todoNegrito = runs.length > 0 && runs.every((r) => r.b || !r.t.trim());
      const maiusc = /[A-ZÀ-Ú]/.test(texto) && texto === texto.toUpperCase();
      // título de seção: não fica sozinho no pé da página
      const titulo = !!texto && texto.length < 110 && (maiusc || todoNegrito);
      // seção principal: "1." / "2)" / "1. LOCAL…", em maiúsculas ou negrito, sem ser centralizado
      const rot = (b.rotulo ?? "").trim();
      const principal =
        titulo && !b.centro && !/^registro/i.test(texto) &&
        (/^\d+[.)]?$/.test(rot) || (!rot && /^\d+[.)]\s/.test(texto)) || (!rot && !/^\d+\.\d+/.test(texto) && maiusc && todoNegrito && (b.recuo ?? 0) < 20 && !/:/.test(texto)));
      const sub = titulo && !principal && !b.centro && (/^\d+\.\d+/.test(rot) || /^\d+\.\d+/.test(texto));
      if (principal) secaoVista = true;
      const fecho = /^(obs|registro)\b/i.test(texto);
      // título junto do que vem depois (tabela ou imagem não ficam sozinhas na outra página)
      let prox = blocos[i + 1];
      for (let j = i + 1; prox && prox.t === "vazio"; j++) prox = blocos[j + 1];
      const junto = prox?.t === "tab" ? (prox.trimestral || prox.linhas.length > 24 ? 110 : 40 + alturaTabela(prox)) : prox?.t === "img" ? 170 : TAM * ENTRE * 3;
      if (titulo && !cabe(junto + (principal ? 16 : 0))) novaPagina();
      // registro do MAPA: em destaque
      if (/^registro\s+m\.?\s*a\.?\s*p\.?\s*a\b/i.test(texto)) {
        const t = limpa(texto.replace(/\s+/g, " "));
        const wt = fb.widthOfTextAtSize(t, 10.5);
        garantir(30);
        y += 6;
        pg.drawRectangle({ x: ME, y: A4.h - y - 22, width: wt + 28, height: 22, color: COR_CLARA, borderColor: COR, borderWidth: 0.8 });
        escrever(t, ME + 14, y + 6, 10.5, fb, COR);
        y += 30;
        continue;
      }
      if (principal) {
        y += 6;
        paragrafo(runs.map((r) => ({ ...r, b: true })), { recuo: Math.min(b.recuo ?? 0, 0), primeira: 0, rotulo: b.rotulo, tam: 11.5, cor: COR });
        pg.drawLine({ start: { x: ME, y: A4.h - y + 4 }, end: { x: ME + LARG, y: A4.h - y + 4 }, thickness: 0.6, color: LINHA });
        y += 5;
      } else if (sub) {
        paragrafo(runs.map((r) => ({ ...r, b: true })), { recuo: b.recuo ?? 0, primeira: 0, rotulo: b.rotulo, cor: COR, antes: 3 });
      } else {
        paragrafo(runs, { recuo: b.recuo ?? 0, primeira: b.primeira ?? 0, rotulo: b.rotulo, centro: b.centro, direita: b.direita, just: b.just, antes: titulo ? 2 : 0 });
      }
      if (!fecho) pagConteudo = paginas.length;
      continue;
    }
    if (b.t === "img") {
      const im = await img(b.img);
      if (!im) continue;
      let w = (b.w ?? im.width * 0.75) * k;
      let h = (b.h ?? im.height * 0.75) * k;
      const esc = Math.min(1, LARG / w, (FIM - 140) / h) * escalaFig;
      w *= esc;
      h *= esc;
      // contorno só em mapas e croquis: a assinatura (figura pequena logo acima da linha "_____") fica sem
      let seg = i + 1;
      while (blocos[seg]?.t === "vazio") seg++;
      const q = blocos[seg];
      const assinatura = w < 200 && q?.t === "p" && /^_{5,}$/.test(textoRuns(q.runs).trim());
      if (assinatura) {
        y += 10;
        garantir(h + 60); // assinatura, linha e nome na mesma página
      } else if (!cabe(h + 6)) {
        const resto = FIM - y - 6;
        if (resto > h * 0.7) {
          w *= resto / h;
          h = resto;
        } else novaPagina();
      }
      const x = b.centro === false ? ME : ME + (LARG - w) / 2;
      pg.drawImage(im, { x, y: A4.h - y - h, width: w, height: h });
      if (!assinatura) pg.drawRectangle({ x, y: A4.h - y - h, width: w, height: h, borderColor: LINHA, borderWidth: 0.5 });
      fimFigura = y + h + 2;
      y += h + 8;
      pagConteudo = paginas.length;
      continue;
    }
    if (b.t === "tab" && b.trimestral) {
      const tri = tabelaTrimestral(b, valores, ano, mes);
      tabela(tri, (r, c) => tri.linhas[r][c]?.texto ?? "");
    } else if (b.t === "tab") tabela(b, (r, c) => valores[`${b.id}:${r}:${c}`] ?? b.linhas[r][c]?.texto ?? "");
    pagConteudo = paginas.length;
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
      p.drawText(t, { x: (A4.w - f.widthOfTextAtSize(t, tam)) / 2, y: 44 + (todos.length - 1 - j) * 10, size: tam, font: f, color: r.b ? COR : CINZA });
    });
    p.drawLine({ start: { x: ME - 10, y: 36 }, end: { x: A4.w - MD + 6, y: 36 }, thickness: 0.5, color: LINHA });
    p.drawText(limpa(nomePdf), { x: ME - 10, y: 24, size: 7, font: fr, color: CINZA });
    const pag = `${i + 1} / ${paginas.length}`;
    const wPag = fb.widthOfTextAtSize(pag, 7.5) + 12;
    const xPag = A4.w - MD + 6 - wPag;
    p.drawRectangle({ x: xPag, y: 20.5, width: wPag, height: 12, color: COR });
    p.drawText(pag, { x: xPag + 6, y: 24, size: 7.5, font: fb, color: BRANCO });
    p.drawText(gerado, { x: xPag - 8 - fr.widthOfTextAtSize(gerado, 7), y: 24, size: 7, font: fr, color: CINZA });
  });
  return { pdf: await doc.save(), sobra: paginas.length > pagConteudo };
}
