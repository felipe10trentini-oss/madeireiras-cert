// Comunicado de tratamento de 2027: modelo único para todas as empresas, meia folha A4, em quadros (layout
// aprovado em 11/12/2026). O cabeçalho sai do cadastro; o logo, do Excel que a empresa já usava. Vale só para
// os números de 2027 em diante: os de 2026 continuam no Excel de cada empresa.
// Os rótulos e a ordem do texto são lidos de volta por comunicado2027Texto.ts: mudou aqui, muda lá.
import fontkit from "@pdf-lib/fontkit";
import JSZip from "jszip";
import { clip, closePath, degrees, endPath, lineTo, moveTo, PDFDocument, popGraphicsState, pushGraphicsState, rgb, type PDFFont, type PDFImage, type RGB } from "pdf-lib";
import type { CampoComunicado, ModeloComunicado } from "./comunicadoModelo";
import { partirNumero } from "./comunicadoRetificacao";
import { QUADROS_2027, ROTULO_CAMARA, type Quadro2027 } from "./comunicado2027Texto";
import type { Cor } from "./corComunicado";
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
  /** Nome da empresa e as linhas do endereço, CEP/cidade, CNPJ e CREA (ver cabecalhoDe). */
  cabecalho: string[];
  regMapa?: string | null;
  logo?: LogoComunicado | null;
  /** Cor tirada do logo; sem ela, o verde padrão. */
  cor?: Cor | null;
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

/**
 * Cabeçalho completo da empresa, como no Excel dela: nome, endereço, CEP/cidade, CNPJ e CREA. Em várias planilhas
 * a célula do nome tem, escondido nas linhas de baixo, o endereço de outra empresa: vale só a primeira linha de
 * cada célula. Sem o CNPJ no Excel (MG Comex: o cabeçalho é uma imagem), sai do cadastro.
 */
export function cabecalhoDe(m: Pick<ModeloComunicado, "cabecalho" | "tabela">, e: { razaoSocial: string; cnpj: string; endereco?: string | null; crea?: string | null }): string[] {
  const limpar = (s: string) => s.replace(/\s+/g, " ").replace(/^[\s/;,-]+|[\s/;,-]+$/g, "");
  const linhas = m.cabecalho.flatMap((c) => (m.tabela ? c.split(/\r?\n/) : c.trim().split(/\r?\n/).slice(0, 1))).map(limpar).filter(Boolean);
  const temCnpj = linhas.some((l) => /\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/.test(l));
  if (!temCnpj || linhas.length < 2) {
    return [e.razaoSocial, e.endereco ?? "", [`CNPJ: ${e.cnpj}`, e.crea ? `Reg. CREA: ${e.crea.replace(/^\s*(?:Reg\.?\s*)?CREA\s*:?\s*/i, "")}` : ""].filter(Boolean).join(" - ")].map(limpar).filter(Boolean);
  }
  if (!m.tabela) return linhas;
  // Quadro da CJ, um dado por linha: nome, endereço, CNPJ + CREA, telefone + e-mail.
  const nome = linhas.find((l) => /\b(?:LTDA|EIRELI|S\.?A|ME|EPP)\b\.?$/i.test(l)) ?? e.razaoSocial;
  const tira = (re: RegExp) => linhas.filter((l) => l !== nome && re.test(l));
  const doc = tira(/\bCNPJ\b|\bCREA\b/i).sort((a, b) => +/CREA/i.test(a) - +/CREA/i.test(b));
  const contato = tira(/telefone|\bfone\b|e-?mail|@/i).filter((l) => !doc.includes(l));
  const resto = linhas.filter((l) => l !== nome && !doc.includes(l) && !contato.includes(l));
  return [nome, ...resto, doc.join(" - "), contato.join(" - ")].filter(Boolean);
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
/** Tons do comunicado: o verde padrão ou os da cor da empresa (ver corComunicado.ts). */
function tons(cor?: Cor | null) {
  if (!cor) return { VERDE: hex("#1f4d36"), VERDE_ESCURO: hex("#163a28"), VERDE_CLARO: hex("#cfe0d5"), FUNDO: hex("#eef4f0"), LINHA: hex("#b9c6bd"), LINHA_CLARA: hex("#d3e0d7"), ETIQUETA: hex("#e2efe6") };
  const com = (alvo: number, k: number) => rgb(...(cor.map((v) => v + (alvo - v) * k) as Cor));
  return { VERDE: rgb(...cor), VERDE_ESCURO: com(0, 0.27), VERDE_CLARO: com(1, 0.82), FUNDO: com(1, 0.94), LINHA: com(0.78, 0.8), LINHA_CLARA: com(1, 0.82), ETIQUETA: com(1, 0.89) };
}
const TINTA = hex("#1b1f1d");
const CINZA = hex("#5a655f");
const BRANCO = rgb(1, 1, 1);
const SITUACAO: Record<Exclude<Situacao, "emitido">, { nome: string; fundo: RGB; tinta: RGB }> = {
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
  const { VERDE, VERDE_ESCURO, VERDE_CLARO, FUNDO, LINHA, LINHA_CLARA, ETIQUETA } = tons(c.empresa.cor);
  const S = sit === "emitido" ? { nome: "Emitido", fundo: ETIQUETA, tinta: VERDE } : SITUACAO[sit];
  doc.setTitle(`Comunicado de tratamento ${numero}`);
  doc.setAuthor(c.empresa.cabecalho[0] ?? "");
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
  const textos: Record<Exclude<Quadro2027, "aviso">, string> = {
    tomador: ouTraco(tom.nome),
    cnpj: ouTraco(tom.cnpj),
    local: ouTraco(v("local")),
    destino: v("destino") || "Indefinido",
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
  type Quadro = keyof typeof textos;
  const grade: [Quadro, number][][] = [
    [["tomador", 4], ["cnpj", 2]],
    v("unidade") ? [["local", 4], ["destino", 1], ["unidade", 1]] : [["local", 5], ["destino", 1]],
    ...(qtdLonga
      ? ([[["produto", 4], ["volumes", 1], ["marcas", 1]], [["quantidade", 6]]] as [Quadro, number][][])
      : ([[["produto", 3], ["volumes", 1], ["quantidade", 1], ["marcas", 1]]] as [Quadro, number][][])),
  ];
  const linhasGrade = grade.map((l) => {
    const cels = l.map(([k, n]) => ({ k, n, linhas: quebrar(textos[k], b, VAL, larguraDe(n) - 12) }));
    return { cels, h: 4 + ROT + 4 + Math.max(...cels.map((x) => x.linhas.length)) * 12 + 3 };
  });
  const hGrade = linhasGrade.reduce((s, l) => s + l.h, 0);

  // Faixa do tratamento.
  const partes: [Quadro, number][] = [["modalidade", 1.7], ["data", 1.1], ["horario", 1], ["duracao", 0.9], ["temperatura", 1]];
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
  const hObs = obs.length * 12;
  const hRodape = 24;

  // Cabeçalho da empresa: o nº e a situação à direita; logo, nome e dados à esquerda.
  const tamNum = 21;
  const wNum = b.widthOfTextAtSize(numero, tamNum);
  const wTag = b.widthOfTextAtSize(S.nome, 8.25) + 14;
  const wDir = wNum + 7 + wTag + 2 * PAD;
  let img: PDFImage | null = null;
  const logo = c.empresa.logo;
  if (logo) {
    try {
      img = logo.tipo === "png" ? await doc.embedPng(logo.bytes) : await doc.embedJpg(logo.bytes);
    } catch {
      img = null; // imagem que o PDF não aceita: sai sem logo
    }
  }
  const corte = logo?.corte ?? { l: 0, t: 0, r: 0, b: 0 };
  const wi = img ? img.width * (1 - corte.l - corte.r) : 0;
  const hi = img ? img.height * (1 - corte.t - corte.b) : 0;
  const kLogo = img ? Math.min(100 / wi, 46 / hi) : 0;
  const wLogo = img ? Math.max(52, wi * kLogo + 6) : 0;
  const xEmp = MARGEM + PAD + (img ? wLogo + 11 : 0);
  const wEmp = MARGEM + L - wDir - 8 - xEmp;
  const nome = ajustar(c.empresa.cabecalho[0] ?? "", b, 11.5, 8.5, wEmp, 1);
  const nomeLin = nome.linhas.slice(0, 2);
  const mapa = (c.empresa.regMapa ?? "").replace(/^.*?(BR)/i, "$1").replace(/\s+/g, "");
  const info = c.empresa.cabecalho.slice(1).flatMap((l) => quebrar(l, r, 8.25, wEmp));
  // O registro do MAPA em destaque, na última linha quando cabe.
  const junto = info.length > 0 && r.widthOfTextAtSize(`${info[info.length - 1]} · MAPA `, 8.25) + b.widthOfTextAtSize(mapa, 8.25) <= wEmp;
  if (mapa && !junto) info.push("");
  const hEmp = nomeLin.length * nome.tam * 1.15 + info.length * 10.5 + 1;
  const hTopo = Math.max(60, hEmp + 14);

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
  ret(X, T, L, hTopo, VERDE);
  ret(X + L - wDir, T, wDir, hTopo, VERDE_ESCURO);
  const meio = T + hTopo / 2;
  if (img) {
    const [w, h] = [wi * kLogo, hi * kLogo];
    arredondado(X + PAD, meio - 26, wLogo, 52, 3, BRANCO);
    const x0 = X + PAD + (wLogo - w) / 2;
    const y0 = ALT - meio - h / 2;
    pg.pushOperators(pushGraphicsState(), moveTo(x0, y0), lineTo(x0 + w, y0), lineTo(x0 + w, y0 + h), lineTo(x0, y0 + h), closePath(), clip(), endPath());
    pg.drawImage(img, { x: x0 - img.width * corte.l * kLogo, y: y0 - img.height * corte.b * kLogo, width: img.width * kLogo, height: img.height * kLogo });
    pg.pushOperators(popGraphicsState());
  }
  const xe = xEmp;
  let ye = meio - hEmp / 2;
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
  txt(rotCom, X + L - PAD - r.widthOfTextAtSize(rotCom, 8.25), meio - 18, 8.25, r, VERDE_CLARO);
  txt(numero, X + L - wDir + PAD, meio - 5, tamNum, b, BRANCO);
  arredondado(X + L - PAD - wTag, meio - 2, wTag, 15, 7.5, S.fundo);
  txt(S.nome, X + L - PAD - wTag + 7, meio + 1.4, 8.25, b, S.tinta);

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
      txt(cel.k === "unidade" && /^C[AÂ]M[AE]RA\b/i.test(v("unidade")) ? ROTULO_CAMARA : QUADROS_2027[cel.k][0], x + 6, y + 4, ROT, r, CINZA);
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
