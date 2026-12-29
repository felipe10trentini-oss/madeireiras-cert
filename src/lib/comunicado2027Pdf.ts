// Comunicado de tratamento de 2027: modelo único para todas as empresas, meia folha A4, em quadros (layout
// aprovado em 11/12/2026). O cabeçalho sai do cadastro; o logo, do Excel que a empresa já usava. Vale só para
// os números de 2027 em diante: os de 2026 continuam no Excel de cada empresa.
// Os rótulos e a ordem do texto são lidos de volta por comunicado2027Texto.ts: mudou aqui, muda lá.
import fontkit from "@pdf-lib/fontkit";
import JSZip from "jszip";
import { clip, closePath, degrees, endPath, lineTo, moveTo, PDFDocument, popGraphicsState, pushGraphicsState, rgb, type PDFFont, type PDFImage, type RGB } from "pdf-lib";
import type { CampoComunicado } from "./comunicadoModelo";
import { partirNumero } from "./comunicadoRetificacao";
import { QUADROS_2027, type Quadro2027 } from "./comunicado2027Texto";
import type { FontesPdf } from "./declaracaoLgPdf";

export type Situacao = "emitido" | "alteracao" | "cancelado";
export type ValoresComunicado = Partial<Record<CampoComunicado, string>>;

export interface LogoComunicado {
  bytes: Uint8Array;
  tipo: "png" | "jpg";
  /** Recorte do Excel (fração de cada lado). */
  corte: { l: number; t: number; r: number; b: number };
}

export interface EmpresaComunicado {
  razaoSocial: string;
  cnpj: string;
  endereco?: string | null;
  regMapa?: string | null;
  logo?: LogoComunicado | null;
}

export interface Comunicado2027 {
  empresa: EmpresaComunicado;
  valores: ValoresComunicado;
  /** Nas retificações: o nº retificado e o que mudou ("quantidade de 420 para 380"). */
  referencia?: { numero: string; mudancas: string[] } | null;
  emitidoEm: Date;
}

/** Situação pelo sufixo do nº: "-C" e "-AC" cancelam; "-A", "-A2", "-AH"… alteram. */
export function situacaoDe(numero: string): Situacao {
  const { sufixo } = partirNumero(numero);
  return !sufixo ? "emitido" : /^A?C\d*$/.test(sufixo) ? "cancelado" : "alteracao";
}

/** "8:00", "9h30m" -> "08h00m", "09h30m" (como nos comunicados e certificados). */
export function horario2027(h: string): string {
  const m = h.trim().match(/^(\d{1,2})\s*[:h]\s*(\d{2})?\s*m?(?:in)?$/i);
  return m ? `${m[1].padStart(2, "0")}h${m[2] ?? "00"}m` : h.trim();
}

/** "X Ltda - CNPJ: 00…", "X Ltda; CNPJ 00…" -> nome e CNPJ separados. */
export function partirTomador(t: string): { nome: string; cnpj: string } {
  const m = t.match(/^(.*?)[;:|\-–,\s]*(?:CNPJ\s*:?\s*)?(\d{2}\.?\d{3}\.?\d{3}[/.]?\d{4}-?\s*\d{2})(?!\d)/i);
  if (!m) return { nome: t.trim(), cnpj: "" };
  return { nome: m[1].trim(), cnpj: m[2].replace(/\D/g, "").replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5") };
}

/** Cidade/UF no fim do endereço do cadastro ("… - Quedas do Iguaçu - PR"), ou "". */
export function cidadeUf(endereco: string | null | undefined): string {
  const t = (endereco ?? "").replace(/CEP\s*:?\s*/gi, " ").replace(/\d{2}\.?\d{3}\s*-\s*\d{3}/g, " ").replace(/[-–,\s]*Brasil\.?\s*$/i, "").replace(/[-–,.;\s]+$/, "");
  const m = t.match(/([A-Za-zÀ-ÿ'][A-Za-zÀ-ÿ' ]+?)\s*[-–/,]\s*([A-Z]{2})$/);
  return m ? `${m[1].trim()}/${m[2]}` : "";
}

const attr = (tag: string, k: string) => tag.match(new RegExp(`\\s${k}="([^"]*)"`))?.[1];

/** Logo do Excel modelo: a primeira imagem da aba do comunicado, com o recorte feito no Excel. */
export async function logoDoModelo(bytes: Uint8Array | ArrayBuffer, aba: string): Promise<LogoComunicado | null> {
  const zip = await JSZip.loadAsync(bytes);
  const ler = async (n: string) => (await zip.file(n)?.async("string")) ?? "";
  const rels = (n: string) => ler(n.replace(/([^/]+)$/, "_rels/$1.rels"));
  const alvo = (xml: string, id: string, base: string) => {
    const t = attr(xml.match(new RegExp(`<Relationship\\b[^>]*Id="${id}"[^>]*>`))?.[0] ?? "", "Target");
    return t ? decodeURIComponent(new URL(t, `http://x/${base}`).pathname.slice(1)) : null;
  };
  const rid = attr((await ler(aba)).match(/<drawing\b[^>]*>/)?.[0] ?? "", "r:id");
  const des = rid && alvo(await rels(aba), rid, aba);
  if (!des) return null;
  const relsDes = await rels(des);
  for (const pic of (await ler(des)).match(/<xdr:pic\b[\s\S]*?<\/xdr:pic>/g) ?? []) {
    const id = pic.match(/<a:blip\b[^>]*r:embed="([^"]+)"/)?.[1];
    const media = id && alvo(relsDes, id, des);
    const arq = media ? await zip.file(media)?.async("uint8array") : null;
    const tipo = arq?.[0] === 0x89 && arq[1] === 0x50 ? "png" : arq?.[0] === 0xff && arq[1] === 0xd8 ? "jpg" : null;
    if (!arq || !tipo) continue;
    const sr = pic.match(/<a:srcRect\b[^>]*>/)?.[0] ?? "";
    const fr = (k: string) => Math.min(0.9, Math.max(0, +(attr(sr, k) ?? 0) / 100000));
    return { bytes: arq, tipo, corte: { l: fr("l"), t: fr("t"), r: fr("r"), b: fr("b") } };
  }
  return null;
}

const hex = (h: string): RGB => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
const VERDE = hex("#1f4d36");
const VERDE_ESCURO = hex("#163a28");
const VERDE_CLARO = hex("#cfe0d5");
const FUNDO = hex("#eef4f0");
const LINHA = hex("#b9c6bd");
const LINHA_CLARA = hex("#d3e0d7");
const TINTA = hex("#1b1f1d");
const CINZA = hex("#5a655f");
const BRANCO = rgb(1, 1, 1);
const SITUACAO: Record<Situacao, { nome: string; fundo: RGB; tinta: RGB }> = {
  emitido: { nome: "Emitido", fundo: hex("#e2efe6"), tinta: VERDE },
  alteracao: { nome: "Alteração", fundo: hex("#e3ecfb"), tinta: hex("#1d4796") },
  cancelado: { nome: "Cancelado", fundo: hex("#fbe5e3"), tinta: hex("#9b1c1c") },
};

const LARG = 595.28;
const MEIA_FOLHA = 420.94;
const MARGEM = 20;
const L = LARG - 2 * MARGEM; // largura do quadro
const PAD = 14;
const ROT = 7.5;
const VAL = 9.75;

const p2 = (n: number) => String(n).padStart(2, "0");

export async function gerarComunicado2027(c: Comunicado2027, fontes: FontesPdf): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const [r, b] = await Promise.all([doc.embedFont(fontes.r, { subset: true }), doc.embedFont(fontes.b, { subset: true })]);
  const tem = new Set(b.getCharacterSet());
  const limpa = (s: string) =>
    [...s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/→/g, "para").replace(/[\u00a0\t]/g, " ").replace(/\r/g, "")].filter((ch) => ch === "\n" || tem.has(ch.codePointAt(0)!)).join("");
  const numero = (c.valores.numero ?? "").trim();
  const sit = situacaoDe(numero);
  const S = SITUACAO[sit];
  doc.setTitle(`Comunicado de tratamento ${numero}`);
  doc.setAuthor(c.empresa.razaoSocial);
  doc.setCreator("Certificados Madeireiras");
  doc.setCreationDate(c.emitidoEm);

  /** Linhas do texto na largura (palavra maior que a linha é cortada). */
  const quebrar = (t: string, f: PDFFont, tam: number, larg: number): string[] =>
    limpa(t).split("\n").flatMap((par) => {
      const out: string[] = [];
      let at = "";
      // "Itararé - SP" não separa a UF da cidade.
      for (let p of par.replace(/ ([-–]) ([A-Z]{2})(?![A-Za-zÀ-ÿ])/g, "\u0001$1\u0001$2").split(/\s+/).filter(Boolean)) {
        p = p.replace(/\u0001/g, " ");
        if (at && f.widthOfTextAtSize(`${at} ${p}`, tam) <= larg) {
          at = `${at} ${p}`;
          continue;
        }
        if (at) out.push(at);
        while (p.length > 1 && f.widthOfTextAtSize(p, tam) > larg) {
          let n = p.length - 1;
          while (n > 1 && f.widthOfTextAtSize(p.slice(0, n), tam) > larg) n--;
          out.push(p.slice(0, n));
          p = p.slice(n);
        }
        at = p;
      }
      if (at) out.push(at);
      return out;
    });
  /** Maior tamanho (até o mínimo) em que o texto cabe em `max` linhas. */
  const ajustar = (t: string, f: PDFFont, tam: number, min: number, larg: number, max: number) => {
    let s = tam;
    while (s > min && quebrar(t, f, s, larg).length > max) s -= 0.25;
    return { tam: s, linhas: quebrar(t, f, s, larg) };
  };

  // Valores dos quadros.
  const v = (k: CampoComunicado) => (c.valores[k] ?? "").trim();
  const tom = partirTomador(v("tomador"));
  const ouTraco = (t: string) => t || "-";
  const frase = (t: string) => (/[a-zà-ÿ]/.test(t) ? t : t.charAt(0) + t.slice(1).toLowerCase()); // CJ: "PALETES DE MADEIRA"
  const textos: Record<Quadro2027, string> = {
    tomador: ouTraco(tom.nome),
    cnpj: ouTraco(tom.cnpj),
    local: ouTraco(v("local")),
    destino: v("destino") || "Indefinido",
    aviso: v("aviso") || "N/A",
    unidade: ouTraco(v("unidade")),
    produto: ouTraco(frase(v("produto"))),
    volumes: v("volumes") || "Unidades",
    quantidade: ouTraco(v("quantidade")),
    marcas: v("marcas") || "N/A",
    modalidade: v("modalidade") || "Tratamento Térmico HT - AQF",
    data: ouTraco(v("data")),
    horario: ouTraco(horario2027(v("horario"))),
    duracao: ouTraco(v("duracao")),
    temperatura: v("temperatura") || "56°C",
  };

  // Grade de 6 colunas. Quantidade comprida (lista de itens, "36 fardos - 59,400 m³") ganha a linha toda.
  const col = L - 2 * PAD;
  const larguraDe = (n: number) => (col * n) / 6;
  const qtdLonga = textos.quantidade.includes("\n") || b.widthOfTextAtSize(limpa(textos.quantidade), VAL) > larguraDe(1) - 12;
  const grade: [Quadro2027, number][][] = [
    [["tomador", 4], ["cnpj", 2]],
    v("unidade") ? [["local", 3], ["destino", 1], ["aviso", 1], ["unidade", 1]] : [["local", 4], ["destino", 1], ["aviso", 1]],
    ...(qtdLonga
      ? ([[["produto", 4], ["volumes", 1], ["marcas", 1]], [["quantidade", 6]]] as [Quadro2027, number][][])
      : ([[["produto", 3], ["volumes", 1], ["quantidade", 1], ["marcas", 1]]] as [Quadro2027, number][][])),
  ];
  const linhasGrade = grade.map((l) => {
    const cels = l.map(([k, n]) => ({ k, n, linhas: quebrar(textos[k], b, VAL, larguraDe(n) - 12) }));
    return { cels, h: 4 + ROT + 4 + Math.max(...cels.map((x) => x.linhas.length)) * 12 + 3 };
  });
  const hGrade = linhasGrade.reduce((s, l) => s + l.h, 0);

  // Faixa do tratamento.
  const partes: [Quadro2027, number][] = [["modalidade", 1.7], ["data", 1.1], ["horario", 1], ["duracao", 0.9], ["temperatura", 1]];
  const soma = partes.reduce((s, x) => s + x[1], 0);
  const trat = partes.map(([k, n]) => {
    const w = (col * n) / soma;
    return { k, w, ...(k === "modalidade" ? ajustar(textos[k], b, 13, 9.5, w - 18, 2) : ajustar(textos[k], b, 15, 8, w - 18, 1)) };
  });
  const hTrat = 9 + ROT + 6 + Math.max(...trat.map((t) => t.linhas.length * t.tam * 1.15)) + 7;

  const obs = quebrar(v("observacao") || "-", r, 9, col - 30);
  const mud = c.referencia?.mudancas.filter(Boolean) ?? [];
  const ref = c.referencia ? [sit === "cancelado" ? `Cancela o nº ${c.referencia.numero}` : `Retifica o nº ${c.referencia.numero}`, ...(sit === "cancelado" ? ["dados do comunicado original"] : mud)].join(" · ") : "";
  const linhasRef = ref ? quebrar(ref, b, 8.75, L - 2 * PAD) : [];
  const hRef = linhasRef.length ? linhasRef.length * 11.5 + 8 : 0;
  const hTopo = 54;
  const hObs = obs.length * 12;
  const hRodape = 24;
  const altura = Math.max(330, hTopo + hRef + 12 + hGrade + 10 + hTrat + 10 + hObs + 10 + hRodape);
  const ALT = Math.max(MEIA_FOLHA, altura + 2 * MARGEM);

  const pg = doc.addPage([LARG, ALT]);
  const X = MARGEM;
  const T = MARGEM;
  // Coordenadas de cima para baixo.
  const ret = (x: number, y: number, w: number, h: number, cor: RGB) => pg.drawRectangle({ x, y: ALT - y - h, width: w, height: h, color: cor });
  const txt = (t: string, x: number, y: number, tam: number, f: PDFFont, cor: RGB) => t && pg.drawText(t, { x, y: ALT - y - tam * 0.905, size: tam, font: f, color: cor });
  const risco = (x1: number, y1: number, x2: number, y2: number, cor = LINHA, e = 0.75) => pg.drawLine({ start: { x: x1, y: ALT - y1 }, end: { x: x2, y: ALT - y2 }, thickness: e, color: cor });
  const arredondado = (x: number, y: number, w: number, h: number, k: number, cor: RGB) =>
    pg.drawSvgPath(`M ${k} 0 H ${w - k} Q ${w} 0 ${w} ${k} V ${h - k} Q ${w} ${h} ${w - k} ${h} H ${k} Q 0 ${h} 0 ${h - k} V ${k} Q 0 0 ${k} 0 Z`, { x, y: ALT - y, color: cor, borderWidth: 0 });

  // Faixa de cima: logo, empresa e o nº com a situação.
  const tamNum = 21;
  const wNum = b.widthOfTextAtSize(numero, tamNum);
  const wTag = b.widthOfTextAtSize(S.nome, 8.25) + 14;
  const wDir = wNum + 7 + wTag + 2 * PAD;
  ret(X, T, L, hTopo, VERDE);
  ret(X + L - wDir, T, wDir, hTopo, VERDE_ESCURO);
  let xe = X + PAD;
  if (c.empresa.logo) {
    const { bytes, tipo, corte } = c.empresa.logo;
    let img: PDFImage | null = null;
    try {
      img = tipo === "png" ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
    } catch {
      img = null; // imagem que o PDF não aceita: sai sem logo
    }
    if (img) {
      const wi = img.width * (1 - corte.l - corte.r);
      const hi = img.height * (1 - corte.t - corte.b);
      const k = Math.min(100 / wi, 40 / hi);
      const [w, h] = [wi * k, hi * k];
      const wc = Math.max(46, w + 6);
      arredondado(xe, T + 4, wc, 46, 3, BRANCO);
      const x0 = xe + (wc - w) / 2;
      const y0 = ALT - (T + 4 + (46 - h) / 2) - h;
      pg.pushOperators(pushGraphicsState(), moveTo(x0, y0), lineTo(x0 + w, y0), lineTo(x0 + w, y0 + h), lineTo(x0, y0 + h), closePath(), clip(), endPath());
      pg.drawImage(img, { x: x0 - img.width * corte.l * k, y: y0 - img.height * corte.b * k, width: img.width * k, height: img.height * k });
      pg.pushOperators(popGraphicsState());
      xe += wc + 11;
    }
  }
  const wEmp = X + L - wDir - 8 - xe;
  const nome = ajustar(c.empresa.razaoSocial, b, 11.5, 8.5, wEmp, 1);
  const nomeLin = nome.linhas.slice(0, 2);
  const mapa = (c.empresa.regMapa ?? "").replace(/^.*?(BR)/i, "$1").replace(/\s+/g, "");
  // CNPJ e cidade; o registro do MAPA em destaque, na mesma linha quando cabe.
  const info = quebrar([`CNPJ ${c.empresa.cnpj}`, cidadeUf(c.empresa.endereco)].filter(Boolean).join(" · "), r, 8.25, wEmp);
  const junto = r.widthOfTextAtSize(`${info[info.length - 1]} · MAPA `, 8.25) + b.widthOfTextAtSize(mapa, 8.25) <= wEmp;
  if (mapa && !junto) info.push("");
  let ye = T + (hTopo - (nomeLin.length * nome.tam * 1.15 + info.length * 10.5 + 1)) / 2;
  for (const l of nomeLin) {
    txt(l, xe, ye, nome.tam, b, BRANCO);
    ye += nome.tam * 1.15;
  }
  info.forEach((l, i) => {
    ye += 1;
    const t = i === info.length - 1 && mapa ? `${l}${l ? " · " : ""}MAPA ` : l;
    txt(t, xe, ye, 8.25, r, VERDE_CLARO);
    if (t !== l) txt(mapa, xe + r.widthOfTextAtSize(t, 8.25), ye, 8.25, b, BRANCO);
    ye += 9.5;
  });
  const rotCom = "Comunicado de tratamento";
  txt(rotCom, X + L - PAD - r.widthOfTextAtSize(rotCom, 8.25), T + 9, 8.25, r, VERDE_CLARO);
  txt(numero, X + L - wDir + PAD, T + 22, tamNum, b, BRANCO);
  arredondado(X + L - PAD - wTag, T + 25, wTag, 15, 7.5, S.fundo);
  txt(S.nome, X + L - PAD - wTag + 7, T + 28.4, 8.25, b, S.tinta);

  let y = T + hTopo;
  if (hRef) {
    ret(X, y, L, hRef, S.fundo);
    linhasRef.forEach((l, i) => txt(l, X + PAD, y + 5 + i * 11.5, 8.75, b, S.tinta));
    y += hRef;
  }

  // Quadros.
  y += 12;
  const gx = X + PAD;
  risco(gx, y, gx + col, y);
  risco(gx, y, gx, y + hGrade);
  for (const l of linhasGrade) {
    let x = gx;
    for (const cel of l.cels) {
      const w = larguraDe(cel.n);
      txt(QUADROS_2027[cel.k][0], x + 6, y + 4, ROT, r, CINZA);
      cel.linhas.forEach((t, i) => txt(t, x + 6, y + 4 + ROT + 3 + i * 12, VAL, b, TINTA));
      x += w;
      risco(x, y, x, y + l.h);
    }
    y += l.h;
    risco(gx, y, gx + col, y);
  }

  // Faixa do tratamento.
  y += 10;
  arredondado(gx, y, col, hTrat, 4.5, FUNDO);
  let xt = gx;
  trat.forEach((t, i) => {
    if (!i) {
      arredondado(xt, y, t.w, hTrat, 4.5, VERDE);
      ret(xt + t.w - 5, y, 5, hTrat, VERDE);
    } else if (i > 1) risco(xt, y, xt, y + hTrat, LINHA_CLARA);
    txt(QUADROS_2027[t.k][0], xt + 9, y + 8, ROT, r, i ? CINZA : VERDE_CLARO);
    t.linhas.forEach((l, j) => txt(l, xt + 9, y + 8 + ROT + 5 + j * t.tam * 1.15, t.tam, b, i ? TINTA : BRANCO));
    xt += t.w;
  });
  y += hTrat + 10;

  txt("Obs.:", gx, y, 9, b, VERDE);
  obs.forEach((l, i) => txt(l, gx + 28, y + i * 12, 9, r, TINTA));

  // Rodapé e moldura.
  const d = c.emitidoEm;
  const em = `Emitido em ${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()} ${p2(d.getHours())}h${p2(d.getMinutes())}`;
  risco(X, T + altura - hRodape, X + L, T + altura - hRodape, LINHA_CLARA);
  txt(em, X + L - PAD - r.widthOfTextAtSize(em, 8.25), T + altura - hRodape + 7.5, 8.25, r, CINZA);
  pg.drawRectangle({ x: X, y: ALT - T - altura, width: L, height: altura, borderColor: LINHA, borderWidth: 0.75 });

  if (sit === "cancelado") {
    // Carimbo por último: no texto do PDF ele fica depois de todos os campos.
    const cor = hex("#b22222");
    const [w, h, a] = [290, 56, 12];
    const cx = LARG / 2;
    const cy = ALT - (T + altura * 0.58);
    const rad = (a * Math.PI) / 180;
    const ponto = (dx: number, dy: number) => ({ x: cx + dx * Math.cos(rad) - dy * Math.sin(rad), y: cy + dx * Math.sin(rad) + dy * Math.cos(rad) });
    const o = 0.5;
    pg.drawRectangle({ ...ponto(-w / 2, -h / 2), width: w, height: h, rotate: degrees(a), borderColor: cor, borderWidth: 3, borderOpacity: o });
    const t = "CANCELADO";
    pg.drawText(t, { ...ponto(-b.widthOfTextAtSize(t, 44) / 2, -15.5), size: 44, font: b, color: cor, opacity: o, rotate: degrees(a) });
  }
  return doc.save();
}
