// PDF da programação de tratamento mensal (modelo 2027, o layout aprovado): faixa verde com logo, razão
// social, registro e o mês; quadro do local com as informações fixas do cadastro; cronograma do mês por
// câmara com o total; roteiro de acesso + mapa nas empresas que mandam. Roda no navegador.
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import type { FontesPdf } from "./declaracaoLgPdf";
import { idCamara, m3Texto, MESES, nomeArquivo, numeroDe, totalM3, type ModeloProgramacao, type ValorCamara } from "./programacao";
import { pad2 } from "./util";

const A4 = { w: 595.28, h: 841.89 };
const M = 34; // margem lateral
const VERDE = rgb(0x1f / 255, 0x4d / 255, 0x36 / 255);
const VERDE_ESC = rgb(0x16 / 255, 0x3a / 255, 0x28 / 255);
const VERDE_CLARO = rgb(0xee / 255, 0xf4 / 255, 0xf0 / 255);
const CLARO_TXT = rgb(0xcf / 255, 0xe0 / 255, 0xd5 / 255);
const BORDA = rgb(0xb9 / 255, 0xc6 / 255, 0xbd / 255);
const LINHA = rgb(0xdf / 255, 0xe6 / 255, 0xe1 / 255);
const TXT = rgb(0x1b / 255, 0x1f / 255, 0x1d / 255);
const ROT = rgb(0x5a / 255, 0x65 / 255, 0x5f / 255);
const BRANCO = rgb(1, 1, 1);

export interface DadosProgramacaoPdf {
  modelo: ModeloProgramacao;
  ano: number;
  mes: number;
  valores: Record<string, ValorCamara>;
  /** Razão social do cadastro de empresas (se achada); senão a do cabeçalho do Word. */
  razaoSocial?: string | null;
  geradoEm?: Date;
}

interface F {
  r: PDFFont;
  b: PDFFont;
}

/** Tira caracteres que a fonte não tem (o PDF não aceita). */
function limpador(f: PDFFont) {
  const tem = new Set(f.getCharacterSet());
  return (s: string) =>
    [...s.replace(/[\t\r\n]+/g, " ").replace(/[‘’]/g, "'").replace(/[“”]/g, '"')]
      .map((c) => (tem.has(c.codePointAt(0)!) ? c : c === " " ? " " : ""))
      .join("");
}

function quebrar(texto: string, f: PDFFont, tam: number, largura: number): string[] {
  const linhas: string[] = [];
  for (const par of texto.split(/\n/)) {
    let atual = "";
    for (const p of par.split(/\s+/).filter(Boolean)) {
      const tenta = atual ? `${atual} ${p}` : p;
      if (f.widthOfTextAtSize(tenta, tam) <= largura || !atual) atual = tenta;
      else {
        linhas.push(atual);
        atual = p;
      }
    }
    if (atual) linhas.push(atual);
  }
  return linhas.length ? linhas : [""];
}

/** Razão social do cabeçalho do Word: a primeira linha curta que parece nome de empresa. */
function razaoDoCabecalho(m: ModeloProgramacao): string {
  const l = m.cabecalho.map((c) => c.replace(/\s{2,}.*/, "").trim()).find((c) => c && c.length < 90 && /ltda|eireli|s\/?a\b|me\b|madeir|ind/i.test(c));
  return l ?? m.chave;
}

export async function gerarPdfProgramacao(d: DadosProgramacaoPdf, fontes: FontesPdf): Promise<Uint8Array> {
  const { modelo: m, ano, mes, valores } = d;
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const f: F = { r: await doc.embedFont(fontes.r, { subset: true }), b: await doc.embedFont(fontes.b, { subset: true }) };
  const limpa = limpador(f.r);
  const nomePdf = nomeArquivo(m, ano, mes).replace(/\.pdf$/i, "");
  const razao = limpa(d.razaoSocial?.trim() || razaoDoCabecalho(m));
  doc.setTitle(nomePdf);
  doc.setAuthor(razao);
  doc.setCreator("Certificados Madeireiras");

  const embed = async (i: ModeloProgramacao["logo"]): Promise<PDFImage | null> => {
    if (!i) return null;
    try {
      const bytes = Uint8Array.from(atob(i.dados), (c) => c.charCodeAt(0));
      return i.tipo === "png" ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
    } catch {
      return null;
    }
  };
  const logo = await embed(m.logo);
  const mapa = await embed(m.mapa);
  const gerado = d.geradoEm ?? new Date();
  const geradoTxt = `Gerado em ${pad2(gerado.getDate())}/${pad2(gerado.getMonth() + 1)}/${gerado.getFullYear()}`;
  const local0 = m.locais[0];
  const cidade = limpa(local0?.municipio || "");

  // --- páginas e cursor ---
  const paginas: PDFPage[] = [];
  let pg!: PDFPage;
  let y = 0; // distância do topo
  const RODAPE = 30;
  const texto = (s: string, x: number, yTopo: number, tam: number, fonte: PDFFont, cor = TXT) =>
    pg.drawText(limpa(s), { x, y: A4.h - yTopo - tam * 0.8, size: tam, font: fonte, color: cor });
  const ret = (x: number, yTopo: number, w: number, h: number, o: { cor?: ReturnType<typeof rgb>; borda?: ReturnType<typeof rgb> }) =>
    pg.drawRectangle({ x, y: A4.h - yTopo - h, width: w, height: h, color: o.cor, borderColor: o.borda, borderWidth: o.borda ? 0.75 : 0 });

  function cabecalho(primeira: boolean) {
    const h = primeira ? 62 : 34;
    ret(0, 0, A4.w, h, { cor: VERDE });
    const wDir = primeira ? 170 : 150;
    ret(A4.w - wDir, 0, wDir, h, { cor: VERDE_ESC });
    let x = M;
    if (primeira && logo) {
      const box = { w: 52, h: 40 };
      ret(x, (h - box.h) / 2, box.w, box.h, { cor: BRANCO });
      const esc = Math.min((box.w - 6) / logo.width, (box.h - 6) / logo.height);
      const w = logo.width * esc;
      const hh = logo.height * esc;
      pg.drawImage(logo, { x: x + (box.w - w) / 2, y: A4.h - (h - box.h) / 2 - box.h + (box.h - hh) / 2, width: w, height: hh });
      x += box.w + 12;
    }
    const largNome = A4.w - wDir - x - 10;
    let tamNome = primeira ? 12 : 10;
    while (tamNome > 8 && f.b.widthOfTextAtSize(razao, tamNome) > largNome) tamNome -= 0.5;
    if (primeira) {
      texto(razao, x, 15, tamNome, f.b, BRANCO);
      const sub = [cidade, m.regMapa ? `MAPA ${m.regMapa}` : ""].filter(Boolean).join("  ·  ");
      texto(sub, x, 34, 8.5, f.r, CLARO_TXT);
    } else texto(razao, x, 12, tamNome, f.b, BRANCO);
    const xr = A4.w - wDir + 14;
    if (primeira) {
      texto("Programação de tratamento", xr, 13, 8.5, f.r, CLARO_TXT);
      texto(`${pad2(mes)}/${ano} · ${MESES[mes - 1][0].toUpperCase()}${MESES[mes - 1].slice(1)}`, xr, 28, 17, f.b, BRANCO);
    } else texto(`${pad2(mes)}/${ano} · ${MESES[mes - 1]}`, xr, 12, 11, f.b, BRANCO);
    y = h;
  }

  function novaPagina() {
    pg = doc.addPage([A4.w, A4.h]);
    paginas.push(pg);
    cabecalho(paginas.length === 1);
    y += 12;
  }
  /** Garante `h` de espaço; senão abre página. */
  const espaco = (h: number) => {
    if (y + h > A4.h - RODAPE - 8) novaPagina();
  };

  novaPagina();
  // Faixa de apresentação
  ret(0, y - 12, A4.w, 22, { cor: VERDE_CLARO });
  texto("Tratamento fitossanitário com fins quarentenários · secagens e tratamentos executados de forma contínua", M, y - 6, 8.5, f.r, rgb(0.23, 0.26, 0.24));
  y += 22;

  const largura = A4.w - 2 * M;

  // --- quadro de campos (grade de 6 colunas) ---
  function quadro(celulas: { rotulo: string; valor: string; span: number }[]) {
    const col = largura / 6;
    let linha: typeof celulas = [];
    const linhas: (typeof celulas)[] = [];
    let soma = 0;
    for (const c of celulas) {
      if (soma + c.span > 6) {
        linhas.push(linha);
        linha = [];
        soma = 0;
      }
      linha.push(c);
      soma += c.span;
    }
    if (linha.length) linhas.push(linha);
    for (const ln of linhas) {
      // última célula da linha estica até o fim
      const spans = ln.map((c) => c.span);
      spans[spans.length - 1] += 6 - spans.reduce((a, b) => a + b, 0);
      const rotulos = ln.map((c, i) => quebrar(limpa(c.rotulo), f.r, 7.5, spans[i] * col - 12));
      const nRot = Math.max(...rotulos.map((q) => q.length));
      const quebras = ln.map((c, i) => quebrar(limpa(c.valor), f.b, 9.5, spans[i] * col - 12));
      const h = 6 + nRot * 9 + Math.max(...quebras.map((q) => q.length)) * 12 + 4;
      espaco(h);
      let x = M;
      ln.forEach((c, i) => {
        const w = spans[i] * col;
        ret(x, y, w, h, { borda: BORDA });
        rotulos[i].forEach((t, k) => texto(t, x + 6, y + 5 + k * 9, 7.5, f.r, ROT));
        quebras[i].forEach((t, k) => texto(t, x + 6, y + 6 + nRot * 9 + k * 12, 9.5, f.b));
        x += w;
      });
      y += h;
    }
  }

  function paragrafo(s: string, tam = 8.5, cor = rgb(0.23, 0.26, 0.24)) {
    for (const t of quebrar(limpa(s), f.r, tam, largura)) {
      espaco(tam + 4);
      texto(t, M, y, tam, f.r, cor);
      y += tam + 3.5;
    }
  }

  function titulo(s: string, direita?: string) {
    espaco(40);
    texto(s, M, y, 9.5, f.b, VERDE);
    if (direita) {
      const w = f.b.widthOfTextAtSize(limpa(direita), 10.5);
      texto(direita, A4.w - M - w, y - 1, 10.5, f.b);
    }
    y += 16;
  }

  let totalGeral = 0;
  m.locais.forEach((l, li) => {
    if (m.locais.length > 1) {
      y += li ? 8 : 0;
      titulo(`Local ${li + 1}${l.nome ? ` · ${l.nome}` : ""}`);
    }
    const endereco = [l.endereco, l.municipio].filter(Boolean).join(" – ") || l.texto;
    const cels: { rotulo: string; valor: string; span: number }[] = [];
    if (endereco) cels.push({ rotulo: "Local de realização dos tratamentos", valor: endereco, span: l.coordenadas ? 4 : 6 });
    if (l.coordenadas) cels.push({ rotulo: "Coordenadas", valor: l.coordenadas, span: 2 });
    for (const i of l.infos) cels.push({ rotulo: i.rotulo, valor: i.valor, span: i.valor.length > 70 ? 6 : i.valor.length > 34 ? 3 : 2 });
    quadro(cels);
    y += 8;
    if (l.distancia) {
      paragrafo(l.distancia);
      y += 4;
    }
    for (const t of l.textos) {
      paragrafo(t);
      y += 4;
    }

    // --- cronograma do mês ---
    const linhas = l.camaras.map((c, ci) => ({ c, v: valores[idCamara(li, ci)] ?? { quantidade: c.quantidade } }));
    if (!linhas.length) return;
    const total = totalM3(Object.fromEntries(linhas.map((x, i) => [String(i), x.v])));
    totalGeral += total;
    y += 4;
    titulo(`Cronograma dos tratamentos · ${MESES[mes - 1]} de ${ano}`, total ? `Total ${m3Texto(total)} m³` : undefined);
    const tem = (k: (x: (typeof linhas)[number]) => string) => linhas.some((x) => k(x).trim());
    type Col = { t: string; peso: number; dir?: boolean; neg?: boolean; v: (x: (typeof linhas)[number]) => string };
    const cols: Col[] = [{ t: "Câmara", peso: 1.4, neg: true, v: (x) => x.c.camara }];
    if (tem((x) => x.c.produto)) cols.push({ t: "Produto", peso: 2.6, v: (x) => x.c.produto });
    if (tem((x) => x.c.capacidade)) cols.push({ t: "Capacidade/ciclo", peso: 1.6, v: (x) => x.c.capacidade });
    if (tem((x) => x.v.ciclos ?? x.c.ciclos)) cols.push({ t: "Ciclos/mês", peso: 1.5, v: (x) => x.v.ciclos ?? x.c.ciclos });
    if (tem((x) => x.v.volumes ?? x.c.volumes)) cols.push({ t: "Volumes/mês", peso: 1.2, dir: true, v: (x) => x.v.volumes ?? x.c.volumes });
    cols.push({
      t: "Quantidade (m³)",
      peso: 1.3,
      dir: true,
      neg: true,
      v: (x) => {
        const n = numeroDe(x.v.quantidade);
        return n != null ? m3Texto(n) : x.v.quantidade;
      },
    });
    if (tem((x) => x.c.tratamento)) cols.push({ t: "Tratamento", peso: 1.2, v: (x) => x.c.tratamento });
    const somaPeso = cols.reduce((s, c) => s + c.peso, 0);
    const ws = cols.map((c) => (c.peso / somaPeso) * largura);
    const cabTabela = () => {
      espaco(20);
      ret(M, y, largura, 18, { cor: VERDE_CLARO });
      let x = M;
      cols.forEach((c, i) => {
        const w = f.b.widthOfTextAtSize(c.t, 7.5);
        texto(c.t, c.dir ? x + ws[i] - 7 - w : x + 7, y + 5.5, 7.5, f.b, rgb(0.23, 0.26, 0.24));
        x += ws[i];
      });
      y += 18;
    };
    cabTabela();
    for (const ln of linhas) {
      const cel = cols.map((c, i) => quebrar(limpa(c.v(ln) || "–"), c.neg ? f.b : f.r, 9, ws[i] - 14));
      const h = 7 + Math.max(...cel.map((q) => q.length)) * 11 + 3;
      if (y + h > A4.h - RODAPE - 8) {
        novaPagina();
        cabTabela();
      }
      let x = M;
      cols.forEach((c, i) => {
        cel[i].forEach((t, k) => {
          const fonte = c.neg ? f.b : f.r;
          const w = fonte.widthOfTextAtSize(t, 9);
          texto(t, c.dir ? x + ws[i] - 7 - w : x + 7, y + 6 + k * 11, 9, fonte);
        });
        x += ws[i];
      });
      pg.drawLine({ start: { x: M, y: A4.h - y - h }, end: { x: M + largura, y: A4.h - y - h }, thickness: 0.75, color: LINHA });
      y += h;
    }
    y += 6;
  });
  if (m.locais.length > 1 && totalGeral) {
    espaco(18);
    const s = `Total geral dos locais: ${m3Texto(totalGeral)} m³`;
    texto(s, A4.w - M - f.b.widthOfTextAtSize(limpa(s), 10.5), y, 10.5, f.b);
    y += 18;
  }
  if (m.obsCronograma) {
    paragrafo(m.obsCronograma);
    y += 4;
  }

  // --- roteiro de acesso + mapa ---
  const roteiro = m.locais.flatMap((l) => l.roteiro);
  if (roteiro.length || mapa) {
    y += 6;
    titulo("Roteiro de acesso");
    if (roteiro.length) {
      const meio = Math.ceil(roteiro.length / 2);
      const colW = (largura - 16) / 2;
      const colunas = [roteiro.slice(0, meio), roteiro.slice(meio)].map((ps, ci) =>
        ps.map((p, k) => ({ n: ci * meio + k + 1, linhas: quebrar(limpa(p), f.r, 8, colW - 18) }))
      );
      // as duas colunas andam juntas, linha a linha
      for (let k = 0; k < meio; k++) {
        const par = colunas.map((c) => c[k]).filter(Boolean);
        const h = Math.max(...par.map((p) => p.linhas.length)) * 10 + 3;
        espaco(h);
        par.forEach((p, ci) => {
          const x = M + ci * (colW + 16);
          texto(`${p.n}.`, x, y, 8, f.b, VERDE);
          p.linhas.forEach((t, j) => texto(t, x + 18, y + j * 10, 8, f.r));
        });
        y += h;
      }
      y += 8;
    }
    if (mapa) {
      const maxH = A4.h - RODAPE - 8 - (12 + 34) - 10; // página inteira
      let w = largura;
      let h = (mapa.height / mapa.width) * w;
      if (h > maxH) {
        h = maxH;
        w = (mapa.width / mapa.height) * h;
      }
      // cabe no resto da página reduzindo até 60%? senão vai para a próxima
      const resto = A4.h - RODAPE - 8 - y;
      if (h > resto) {
        if (resto >= h * 0.6) {
          w *= resto / h;
          h = resto;
        } else novaPagina();
      }
      ret(M + (largura - w) / 2 - 1, y - 1, w + 2, h + 2, { borda: BORDA });
      pg.drawImage(mapa, { x: M + (largura - w) / 2, y: A4.h - y - h, width: w, height: h });
      y += h + 6;
    }
  }

  // --- rodapé em todas as páginas ---
  paginas.forEach((p, i) => {
    pg = p;
    p.drawLine({ start: { x: M, y: RODAPE }, end: { x: A4.w - M, y: RODAPE }, thickness: 0.75, color: rgb(0xd3 / 255, 0xe0 / 255, 0xd7 / 255) });
    const dir = paginas.length > 1 ? `${geradoTxt} · página ${i + 1} de ${paginas.length}` : geradoTxt;
    p.drawText(limpa(nomePdf), { x: M, y: RODAPE - 12, size: 7.5, font: f.r, color: ROT });
    p.drawText(limpa(dir), { x: A4.w - M - f.r.widthOfTextAtSize(limpa(dir), 7.5), y: RODAPE - 12, size: 7.5, font: f.r, color: ROT });
  });

  return doc.save();
}
