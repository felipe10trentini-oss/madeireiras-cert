// Programações de tratamento mensais (a partir de 2027). Cada empresa tem o seu documento (o "modelo"),
// lido do Word de dezembro/2026: timbre, parágrafos, imagens (mapas) e tabelas, na ordem do original. Por
// mês muda só o que está marcado como editável (cronograma, quantidades, volumes) e o mês. Roda no
// navegador e no servidor (sem segredos aqui).

import { diaSemComunicado } from "./certificado";

export interface Run {
  t: string;
  b: boolean;
}

export interface BlocoP {
  t: "p";
  id: string;
  runs: Run[];
  centro?: boolean;
  direita?: boolean;
  just?: boolean;
  rotulo?: string | null;
  recuo?: number;
  primeira?: number;
  /** Muda por mês (cronograma, volumes, quantidades). */
  varia?: boolean;
  /** Linha da quantidade estimada (entra no total do mês). */
  qtd?: boolean;
}

export interface BlocoImg {
  t: "img";
  id: string;
  img: string;
  w: number | null;
  h: number | null;
  centro?: boolean;
}

export interface Celula {
  texto: string;
  b?: boolean;
  centro?: boolean;
  span?: number;
  /** Continuação de célula mesclada na vertical. */
  cont?: boolean;
}

export interface BlocoTab {
  t: "tab";
  id: string;
  larg: number[];
  linhas: Celula[][];
  /** Colunas editáveis (da linha 1 em diante) nas tabelas do cronograma. */
  editaveis: number[];
  /** Células editáveis avulsas ("linha.coluna"), nas tabelas fora do padrão. */
  editaveisCel?: string[];
  /** Coluna da quantidade (m³), para o total; -1 se não tem. */
  colQtd?: number;
  /**
   * Programação trimestral (MART): a tabela só guarda os parâmetros (1 horários, 2 sábados, 3 dias sem
   * tratamento, 4 dias a mais, 5 quantidade); no PDF sai uma linha por tratamento (cronogramaTrimestral).
   */
  trimestral?: boolean;
}

export type Bloco = BlocoP | BlocoImg | BlocoTab | { t: "vazio" };

export interface ImagemProgramacao {
  tipo: "png" | "jpg";
  /** base64 */
  dados: string;
}

export interface Timbre {
  logo: string | null;
  logoW: number | null;
  logoH: number | null;
  /** Linhas do timbre; cada uma com 1 ou 2 colunas. */
  linhas: string[][];
  /** Texto embaixo do logo (Conrado: "REGISTRO M.A.P.A. BR-PR1018"). */
  sobLogo?: string | null;
}

export interface ModeloProgramacao {
  versao: 2;
  /** Uma programação por trimestre (MART): aparece em janeiro, abril, julho e outubro. */
  trimestral?: boolean;
  /** Nome da pasta da empresa na "Madeireiras 2" (também a chave do cadastro). */
  chave: string;
  regMapa: string;
  cnpj: string;
  /** Pasta das programações dentro da pasta da empresa ("Programação de Tratamento"). */
  pasta: string;
  /** Os PDFs ficam numa subpasta do ano ("…/2027"). */
  porAno: boolean;
  /** Nome do arquivo sem o número e o mês: "PROGRAMAÇÃO DE TRATAMENTO - PONTE ALTA". */
  prefixoArquivo: string;
  arquivoDezembro: string | null;
  timbre: Timbre;
  /** Rodapé do Word (nome e endereço da empresa em algumas). */
  rodape: Run[];
  blocos: Bloco[];
  imagens: Record<string, ImagemProgramacao>;
  /** Largura do texto no Word (pt), para a escala dos recuos, imagens e tabelas. */
  larguraTexto: number;
}

/** Modelo sem as imagens (a lista da tela). */
export type ResumoModelo = Omit<ModeloProgramacao, "imagens">;

export interface MesEmpresa {
  /** Texto de cada parte editável: parágrafo "b12" ou célula "b20:3:2" (linha:coluna). */
  valores: Record<string, string>;
  /** Conferido pela equipe (alterado ou "repetir o mês anterior"). */
  conferido: boolean;
  atualizado?: string;
  por?: string;
  /** Quando o PDF foi gerado e salvo na pasta. */
  gerado?: string;
}

/** Um mês inteiro: chave da empresa → valores. */
export type DadosMes = Record<string, MesEmpresa>;

export const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

/** Primeiro mês com programação pelo site. */
export const INICIO = { ano: 2027, mes: 1 };

export const mesValido = (ano: number, mes: number) =>
  Number.isInteger(ano) && Number.isInteger(mes) && mes >= 1 && mes <= 12 && ano >= INICIO.ano && ano <= 2100;

export const mesAnterior = (ano: number, mes: number) => (mes === 1 ? { ano: ano - 1, mes: 12 } : { ano, mes: mes - 1 });

/** "1. PROGRAMAÇÃO DE TRATAMENTO - PONTE ALTA - JANEIRO 2027.pdf" (como os de 2026). */
export function nomeArquivo(m: Pick<ModeloProgramacao, "prefixoArquivo" | "trimestral">, ano: number, mes: number): string {
  // "1. PROGRAMAÇÃO TRIMESTRAL DE TRATAMENTO - MART (JAN FEV MAR) 2027.pdf"
  const tri = mesesDoTrimestre(mes).map((n) => MESES[n - 1].slice(0, 3).toUpperCase()).join(" ");
  const nome = m.trimestral ? `${Math.ceil(mes / 3)}. ${m.prefixoArquivo.trim()} (${tri}) ${ano}.pdf` : `${mes}. ${m.prefixoArquivo.trim()} - ${MESES[mes - 1].toUpperCase()} ${ano}.pdf`;
  return nome.replace(/[\\/:*?"<>|]/g, "-");
}

/** Os três meses do trimestre de um mês (2 → [1, 2, 3]). */
export function mesesDoTrimestre(mes: number): number[] {
  const p = Math.floor((mes - 1) / 3) * 3 + 1;
  return [p, p + 1, p + 2];
}

/** A empresa entra na lista deste mês? (a trimestral só no 1º mês do trimestre) */
export const entraNoMes = (m: Pick<ModeloProgramacao, "trimestral">, mes: number) => !m.trimestral || mes % 3 === 1;

/** Troca as marcas do mês ({MM}, {AAAA}, {MES}, {Mes}, {mes}) e do trimestre ({TT} = "01", {MESES}). */
export function comMes(s: string, ano: number, mes: number): string {
  const nome = MESES[mes - 1];
  return s
    .replace(/\{MM\}/g, String(mes).padStart(2, "0"))
    .replace(/\{AAAA\}/g, String(ano))
    .replace(/\{TT\}/g, String(Math.ceil(mes / 3)).padStart(2, "0"))
    .replace(/\{MESES\}/g, mesesDoTrimestre(mes).map((n) => MESES[n - 1].toUpperCase()).join(" / "))
    .replace(/\{MES\}/g, nome.toUpperCase())
    .replace(/\{Mes\}/g, nome[0].toUpperCase() + nome.slice(1))
    .replace(/\{mes\}/g, nome);
}

export const textoRuns = (runs: Run[]) => runs.map((r) => r.t).join("");

/**
 * Frase partida em dois parágrafos no Word ("…Os pontos referenciais de" / "coordenadas geográficas são…",
 * IAS): volta a ser um parágrafo só. Só texto fixo, sem rótulo; o 1º sem pontuação no fim, o 2º em minúscula.
 */
export function juntarFrases(blocos: Bloco[]): Bloco[] {
  const out: Bloco[] = [];
  for (const b of blocos) {
    const a = out[out.length - 1];
    const solto = (x: Bloco | undefined): x is BlocoP => x?.t === "p" && !x.varia && !x.rotulo && !x.centro && !x.direita;
    if (solto(a) && solto(b) && /[^\s.;:!?]\s*$/.test(textoRuns(a.runs)) && /^\s*[a-zà-ú]/.test(textoRuns(b.runs)))
      out[out.length - 1] = { ...a, runs: [...a.runs, { t: " ", b: false }, ...b.runs] };
    else out.push(b);
  }
  return out;
}

/** Tipo do rótulo de um item de lista: "1." "a)" "A." "•". */
const tipoRotulo = (r: string) => (/^\d/.test(r) ? "n" : /^[a-z]/.test(r) ? "a" : /^[A-Z]/.test(r) ? "A" : "•");

/**
 * Mesmo desenho para todas as empresas (cada Word tinha os seus recuos): título centralizado, texto corrido
 * com recuo só na 1ª linha, listas alinhadas por nível, sem espaço solto entre itens, e observação e
 * registro antes da assinatura. Não muda texto nem os ids (os valores do mês continuam valendo).
 */
export function padronizar(blocos: Bloco[]): Bloco[] {
  const bl = blocos.map((b): Bloco => {
    if (b.t !== "p" || b.varia || b.rotulo) return b;
    // rótulo digitado no texto ("a)\tNúmero de câmaras…")
    const m = b.runs[0]?.t.match(/^\s*(\d{1,2}[.)]|[A-Za-z][.)]|•)\t+\s*/);
    return m ? { ...b, rotulo: m[1], runs: [{ ...b.runs[0], t: b.runs[0].t.slice(m[0].length) }, ...b.runs.slice(1)] } : b;
  });
  const texto = (b: BlocoP) => textoRuns(b.runs).trim();
  const negrito = (b: BlocoP) => b.runs.every((r) => r.b || !r.t.trim());
  const destaque = (b: BlocoP) => !!texto(b) && texto(b).length < 110 && (negrito(b) || texto(b) === texto(b).toUpperCase());
  const ehSub = (b: BlocoP) => /^\d+\.\d+/.test(b.rotulo || texto(b));
  const ehSecao = (b: BlocoP) => !ehSub(b) && destaque(b) && (/^\d+[.)]?$/.test(b.rotulo ?? "") || (!b.rotulo && /^\d+[.)]\s/.test(texto(b))));

  // observação / registro que ficou depois da assinatura: vai para antes dela
  const iAss = bl.findIndex((b) => b.t === "p" && /^_{5,}$/.test(texto(b)));
  if (iAss >= 0) {
    const desce = bl.filter((b, i) => i > iAss && b.t === "p" && /^(obs|registro)\b/i.test(texto(b)));
    if (desce.length) {
      const fica = bl.filter((b) => !desce.includes(b));
      fica.splice(iAss, 0, ...desce.flatMap((b): Bloco[] => [b, { t: "vazio" }]));
      bl.splice(0, bl.length, ...fica);
    }
  }

  // assinatura (figura) que ficou embaixo da linha "_____": vai para cima dela
  const iLinha = bl.findIndex((b) => b.t === "p" && /^_{5,}$/.test(texto(b)));
  if (iLinha >= 0) {
    let j = iLinha + 1;
    while (bl[j]?.t === "vazio") j++;
    const fig = bl[j];
    if (fig?.t === "img" && (fig.w ?? 999) < 200) bl.splice(iLinha, j - iLinha + 1, fig, bl[iLinha]);
  }
  // mapa entre o penúltimo e o último item do roteiro ("8." mapa "9."): vai para depois do último
  for (let i = 1; i < bl.length - 1; i++) {
    const a = bl[i - 1];
    const fig = bl[i];
    const c = bl[i + 1];
    if (a.t !== "p" || fig.t !== "img" || c.t !== "p") continue;
    const num = (b?: Bloco) => (b?.t === "p" ? Number(b.rotulo?.match(/^(\d{1,2})[.)]$/)?.[1] ?? 0) : 0);
    const n = num(a);
    if (n && !destaque(a) && !destaque(c) && num(c) === n + 1 && num(bl[i + 2]) !== n + 2) bl.splice(i, 2, c, fig);
  }

  // título do cronograma que ficou depois da sua tabela: vai para antes dela
  for (let i = 1; i < bl.length; i++) {
    const b = bl[i];
    if (b.t !== "p" || bl[i - 1].t !== "tab" || !destaque(b) || !/CRONOGRAMA DOS TRATAMENTOS/i.test(texto(b))) continue;
    if (bl.slice(i + 1).find((x) => x.t !== "vazio")?.t !== "tab") bl.splice(i - 1, 2, b, bl[i - 1]);
  }
  // pedaço de frase solto ("…por 271." / "km.") e item que perdeu a letra entre "b)" e "d)"
  for (let i = 1; i < bl.length; i++) {
    const b = bl[i];
    const a = bl[i - 1];
    if (b.t !== "p" || a.t !== "p" || b.rotulo || !a.rotulo || b.varia || a.varia || !texto(b)) continue;
    if (/^[a-zà-ú]{1,6}\.?$/.test(texto(b))) {
      const fim = a.runs[a.runs.length - 1];
      bl.splice(i - 1, 2, { ...a, runs: [...a.runs.slice(0, -1), { ...fim, t: `${fim.t.trimEnd().replace(/\.$/, "")} ${texto(b)}` }] });
      i--;
      continue;
    }
    const d = bl.slice(i + 1).find((x) => x.t !== "vazio");
    const la = a.rotulo.match(/^([a-z])([.)])$/i);
    const ld = d?.t === "p" ? d.rotulo?.match(/^([a-z])([.)])$/i) : null;
    if (la && ld && ld[1].charCodeAt(0) === la[1].charCodeAt(0) + 2) bl[i] = { ...b, rotulo: String.fromCharCode(la[1].charCodeAt(0) + 1) + la[2] };
  }

  const out: Bloco[] = [];
  let secao = false;
  let sub = false;
  let pilha: string[] = [];
  for (const b of bl) {
    if (b.t !== "p") {
      if (b.t !== "vazio") pilha = b.t === "img" ? pilha : [];
      out.push(b);
      continue;
    }
    const s = texto(b);
    if (!s) continue;
    if (!secao && !ehSecao(b) && /^(programação|plano de trabalho|ref\b|registro\b.*\bref\b)/i.test(s) && !b.rotulo) {
      out.push({ ...b, centro: true, recuo: 0, primeira: 0, runs: b.runs.map((r, i) => ({ t: i === 0 ? r.t.trimStart() : r.t, b: true })) });
      continue;
    }
    if (ehSecao(b)) {
      secao = true;
      sub = false;
      pilha = [];
      out.push({ ...b, centro: false, recuo: 0, primeira: 0 });
      continue;
    }
    if (!secao || b.centro || b.direita || /^_{5,}$/.test(s)) {
      out.push(b);
      continue;
    }
    if (ehSub(b)) {
      sub = true;
      pilha = [];
      out.push({ ...b, recuo: 14, primeira: 0 });
      continue;
    }
    if (b.rotulo) {
      const tipo = tipoRotulo(b.rotulo);
      const n = pilha.indexOf(tipo);
      const mesmo = n >= 0 && n === pilha.length - 1;
      pilha = n >= 0 ? pilha.slice(0, n + 1) : [...pilha, tipo];
      // espaço solto entre dois itens da mesma lista
      while (mesmo && out[out.length - 1]?.t === "vazio") out.pop();
      out.push({ ...b, recuo: 28 + (pilha.length - 1) * 20, primeira: 0 });
      continue;
    }
    if (/^(obs|registro)\b/i.test(s)) out.push({ ...b, recuo: sub && pilha.length ? 28 : 0, primeira: 0 });
    else if (s.length > 90) out.push({ ...b, recuo: 0, primeira: 28, just: true });
    else if (!destaque(b)) out.push({ ...b, recuo: sub ? 28 : 0, primeira: sub ? 0 : 28 });
    else out.push(b);
  }
  // espaço solto logo abaixo de um título
  return out.filter((b, i) => {
    if (b.t !== "vazio") return true;
    let a = i - 1;
    while (a >= 0 && out[a].t === "vazio") a--;
    const t = out[a];
    return !(t?.t === "p" && (ehSecao(t) || (ehSub(t) && destaque(t))));
  });
}

export interface ParteEditavel {
  chave: string;
  /** Texto original (dezembro/2026). */
  original: string;
  /** Para mostrar: "Estufa 1 · Quantidade (m³)" ou o título da seção. */
  rotulo: string;
  bloco: string;
  /** Entra no total do mês. */
  qtd: boolean;
}

/** As partes que mudam por mês, na ordem do documento, agrupadas por seção/tabela. */
export function partesEditaveis(m: Pick<ModeloProgramacao, "blocos">): { titulo: string; partes: ParteEditavel[]; tabela?: BlocoTab }[] {
  const grupos: { titulo: string; partes: ParteEditavel[]; tabela?: BlocoTab }[] = [];
  let titulo = "";
  let atual: { titulo: string; partes: ParteEditavel[] } | null = null;
  for (const b of m.blocos) {
    if (b.t === "p") {
      const t = textoRuns(b.runs).trim();
      if (!b.varia) {
        if (t && t.length < 120 && (t === t.toUpperCase() || b.runs.every((r) => r.b || !r.t.trim()) || /:\s*$/.test(t))) titulo = `${b.rotulo ? `${b.rotulo} ` : ""}${t}`;
        atual = null;
        continue;
      }
      if (!atual) {
        atual = { titulo, partes: [] };
        grupos.push(atual);
      }
      atual.partes.push({ chave: b.id, original: textoRuns(b.runs), rotulo: b.rotulo ?? "", bloco: b.id, qtd: !!b.qtd });
    } else if (b.t === "tab") {
      atual = null;
      const cels = celulasEditaveis(b);
      if (!cels.length) continue;
      grupos.push({
        titulo: titulo || "Cronograma",
        tabela: b,
        partes: cels.map(([r, c]) => ({
          chave: `${b.id}:${r}:${c}`,
          original: b.linhas[r][c]?.texto ?? "",
          rotulo: `${b.linhas[r][0]?.texto ?? ""} · ${b.linhas[0]?.[c]?.texto ?? ""}`,
          bloco: b.id,
          qtd: c === b.colQtd,
        })),
      });
    }
  }
  return grupos;
}

export function celulasEditaveis(b: BlocoTab): [number, number][] {
  const out: [number, number][] = [];
  b.linhas.forEach((l, r) => {
    if (r === 0) return;
    if (/^total/i.test(l[0]?.texto ?? "")) return;
    l.forEach((_, c) => {
      if (b.editaveis.includes(c) || b.editaveisCel?.includes(`${r}.${c}`)) out.push([r, c]);
    });
  });
  return out;
}

export interface CronogramaTrimestral {
  linhas: { mes: number; dia: string; hora: string }[];
  dias: number;
  quantidade: string;
  /** Feriados e dias de folga que ficaram fora ("09/02 feriado (Carnaval)"). */
  fora: string[];
  /** O que não deu para entender nos parâmetros. */
  avisos: string[];
}

/**
 * Cronograma trimestral (MART): os horários de cada dia útil do trimestre, sem feriados (nacionais e de
 * São Paulo). A segunda de Carnaval entra, como nas programações de 2025 e 2026.
 */
export function cronogramaTrimestral(b: BlocoTab, v: Record<string, string>, ano: number, mes: number): CronogramaTrimestral {
  const val = (r: number) => (v[`${b.id}:${r}:1`] ?? b.linhas[r]?.[1]?.texto ?? "").trim();
  const avisos: string[] = [];
  const horas = [...val(1).matchAll(/(\d{1,2})\s*[:hH]\s*(\d{2})?/g)]
    .filter((x) => Number(x[1]) < 24 && Number(x[2] ?? 0) < 60)
    .map((x) => `${x[1].padStart(2, "0")}:${x[2] ?? "00"}`);
  if (!horas.length) avisos.push("Informe os horários (ex.: 08:00 e 11:00).");
  const meses = mesesDoTrimestre(mes);
  const datas = (r: number) => {
    const out = new Set<string>();
    for (const p of val(r).split(/[;,\s]+|\be\b/).filter((x) => /\d/.test(x))) {
      const m = p.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/);
      const d = m ? new Date(Date.UTC(ano, Number(m[2]) - 1, Number(m[1]))) : null;
      if (m && d && d.getUTCDate() === Number(m[1]) && meses.includes(Number(m[2])) && (!m[3] || Number(m[3]) === ano)) out.add(`${m[1].padStart(2, "0")}/${m[2].padStart(2, "0")}/${ano}`);
      else avisos.push(`Data fora do trimestre ou inválida: ${p}`);
    }
    return out;
  };
  const sabados = /^s/i.test(val(2));
  const semTratamento = datas(3);
  const aMais = datas(4);
  const linhas: CronogramaTrimestral["linhas"] = [];
  const fora: string[] = [];
  let dias = 0;
  for (let t = Date.UTC(ano, meses[0] - 1, 1); t < Date.UTC(ano, meses[0] + 2, 1); t += 86400000) {
    const dia = new Date(t).toISOString().slice(0, 10).split("-").reverse().join("/");
    const motivo = diaSemComunicado(dia);
    const segunda = new Date(t).getUTCDay() === 1;
    const util = !motivo || (motivo === "sábado" && sabados) || (segunda && /Carnaval/.test(motivo));
    if (semTratamento.has(dia)) {
      fora.push(`${dia.slice(0, 5)} sem tratamento`);
      continue;
    }
    if (!util && !aMais.has(dia)) {
      if (motivo!.startsWith("feriado")) fora.push(`${dia.slice(0, 5)} ${motivo}`);
      continue;
    }
    dias++;
    for (const hora of horas) linhas.push({ mes: new Date(t).getUTCMonth() + 1, dia, hora });
  }
  return { linhas, dias, quantidade: val(5), fora, avisos };
}

/** A tabela do PDF: uma linha por tratamento. */
export function tabelaTrimestral(b: BlocoTab, v: Record<string, string>, ano: number, mes: number): BlocoTab {
  const c = cronogramaTrimestral(b, v, ano, mes);
  if (c.avisos.length) throw new Error(c.avisos.join(" "));
  const cel = (texto: string, neg = false): Celula => ({ texto, b: neg, centro: true, span: 1 });
  const nomeMes = (n: number) => MESES[n - 1][0].toUpperCase() + MESES[n - 1].slice(1);
  return {
    t: "tab",
    id: b.id,
    larg: [70, 160, 80, 70, 80, 60],
    linhas: [
      ["TRATAMENTO", "PRODUTO", "QUANTIDADE", "MÊS", "DIA", "HORÁRIO"].map((s) => cel(s, true)),
      ...c.linhas.map((l) => ["HT - AQF", "Madeira serrada p/ embalagens", c.quantidade, nomeMes(l.mes), l.dia, `${l.hora} h`].map((s) => cel(s))),
    ],
    editaveis: [1],
    colQtd: -1,
  };
}

/** Número em texto brasileiro ("1.234,5" / "600 m³") → número, ou null. */
export function numeroDe(s: string | null | undefined): number | null {
  const t = (s ?? "").replace(/m³|m3/gi, "").trim();
  const m = t.match(/^\d{1,3}(?:\.\d{3})+(?:,\d+)?$|^\d+(?:,\d+)?$/);
  if (!m) return null;
  const n = Number(m[0].replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

/** O último número antes de "m³" numa linha ("Estufa 1 = 345 m³ de madeira…" → 345). */
export function m3DaLinha(s: string): number | null {
  const ms = [...s.matchAll(/(\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?)\s*m³/gi)];
  if (!ms.length) return null;
  return numeroDe(ms[ms.length - 1][1]);
}

export const m3Texto = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 2 });

/** Primeiro número de um texto ("2.580 m³" → 2580; "43 ciclos" → 43). */
function primeiroNumero(s: string): { n: number; trecho: string } | null {
  const m = s.match(/\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?/);
  if (!m) return null;
  const n = numeroDe(m[0]);
  return n == null ? null : { n, trecho: m[0] };
}

/**
 * Linhas "TOTAL" das tabelas do cronograma: cada número do total que era a soma de uma coluna editável
 * no original passa a ser a soma do mês (os outros ficam como estão). Devolve os textos das células.
 */
export function totaisDasTabelas(m: Pick<ModeloProgramacao, "blocos">, v: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const b of m.blocos) {
    if (b.t !== "tab" || !b.editaveis.length) continue;
    const corpo = b.linhas.map((l, r) => ({ l, r })).filter(({ l, r }) => r > 0 && !/^total/i.test(l[0]?.texto ?? ""));
    const soma = (c: number, atual: boolean) =>
      corpo.reduce((s, { l, r }) => s + (primeiroNumero(atual ? (v[`${b.id}:${r}:${c}`] ?? l[c]?.texto ?? "") : (l[c]?.texto ?? ""))?.n ?? 0), 0);
    b.linhas.forEach((l, r) => {
      if (r === 0 || !/^total/i.test(l[0]?.texto ?? "")) return;
      l.forEach((cel, ci) => {
        const num = primeiroNumero(cel.texto);
        if (!num) return;
        // pela unidade (m³ → coluna da quantidade; ciclos → coluna dos ciclos); senão a coluna cuja soma dava o total
        const cab = (c: number) => b.linhas[0]?.[c]?.texto ?? "";
        const col = /m³|m3/i.test(cel.texto) && b.colQtd != null && b.colQtd >= 0
          ? b.colQtd
          : /ciclo/i.test(cel.texto)
            ? b.editaveis.find((c) => /ciclo/i.test(cab(c)))
            : b.editaveis.find((c) => Math.abs(soma(c, false) - num.n) < 0.001);
        if (col == null) return;
        out[`${b.id}:${r}:${ci}`] = cel.texto.replace(num.trecho, m3Texto(soma(col, true)));
      });
    });
  }
  return out;
}

/**
 * Valores do mês de uma empresa: o que foi gravado no mês; senão o último mês gravado antes (o site
 * passa o mês anterior); senão o texto de dezembro/2026 do documento.
 */
export function valoresDoMes(m: Pick<ModeloProgramacao, "blocos">, doMes: MesEmpresa | undefined, anterior: MesEmpresa | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const g of partesEditaveis(m))
    for (const p of g.partes) {
      // dias sem tratamento / dias a mais da trimestral são só daquele trimestre
      const soDeste = g.tabela?.trimestral && /:[34]:1$/.test(p.chave);
      out[p.chave] = doMes?.valores?.[p.chave] ?? (soDeste ? undefined : anterior?.valores?.[p.chave]) ?? p.original;
    }
  return out;
}

/** Total do mês (m³): coluna da quantidade nas tabelas; linhas da quantidade estimada no texto. */
export function totalM3(m: Pick<ModeloProgramacao, "blocos">, v: Record<string, string>): number {
  let s = 0;
  for (const g of partesEditaveis(m))
    for (const p of g.partes) {
      if (!p.qtd) continue;
      const t = v[p.chave] ?? p.original;
      s += (g.tabela ? (numeroDe(t) ?? m3DaLinha(t)) : m3DaLinha(t)) ?? 0;
    }
  return s;
}

const txt = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const b64 = (v: unknown) => typeof v === "string" && /^[A-Za-z0-9+/=]+$/.test(v);

/** Confere e limpa um modelo recebido (importação). Devolve null se faltar o essencial. */
export function limparModelo(x: unknown): ModeloProgramacao | null {
  const o = x as Record<string, unknown> | null;
  if (!o || o.versao !== 2 || typeof o.chave !== "string" || !o.chave.trim() || !Array.isArray(o.blocos)) return null;
  const imagens: Record<string, ImagemProgramacao> = {};
  for (const [k, v] of Object.entries((o.imagens as Record<string, Record<string, unknown>>) ?? {}).slice(0, 40)) {
    if (/^[\w.-]{1,80}$/.test(k) && v && (v.tipo === "png" || v.tipo === "jpg") && b64(v.dados)) imagens[k] = { tipo: v.tipo, dados: v.dados as string };
  }
  const blocos: Bloco[] = [];
  for (const b of (o.blocos as Record<string, unknown>[]).slice(0, 600)) {
    if (!b) continue;
    const id = txt(b.id, 20);
    if (b.t === "vazio") blocos.push({ t: "vazio" });
    else if (b.t === "p" && Array.isArray(b.runs))
      blocos.push({
        t: "p",
        id,
        runs: (b.runs as Record<string, unknown>[]).slice(0, 80).map((r) => ({ t: txt(r?.t, 4000), b: r?.b === true })),
        centro: b.centro === true,
        direita: b.direita === true,
        just: b.just === true,
        rotulo: txt(b.rotulo, 20) || null,
        recuo: num(b.recuo) ?? 0,
        primeira: num(b.primeira) ?? 0,
        varia: b.varia === true,
        qtd: b.qtd === true,
      });
    else if (b.t === "img" && typeof b.img === "string" && imagens[b.img]) blocos.push({ t: "img", id, img: b.img, w: num(b.w), h: num(b.h), centro: b.centro === true });
    else if (b.t === "tab" && Array.isArray(b.linhas))
      blocos.push({
        t: "tab",
        id,
        larg: Array.isArray(b.larg) ? (b.larg as unknown[]).map((n) => num(n) ?? 0).slice(0, 30) : [],
        linhas: (b.linhas as unknown[][]).slice(0, 200).map((l) =>
          (Array.isArray(l) ? (l as Record<string, unknown>[]) : []).slice(0, 30).map((c) => ({
            texto: txt(c?.texto, 2000),
            b: c?.b === true,
            centro: c?.centro === true,
            span: num(c?.span) ?? 1,
            cont: c?.cont === true,
          }))
        ),
        editaveis: Array.isArray(b.editaveis) ? (b.editaveis as unknown[]).map((n) => num(n)).filter((n): n is number => n != null) : [],
        editaveisCel: Array.isArray(b.editaveisCel) ? (b.editaveisCel as unknown[]).map((s) => txt(s, 10)).filter(Boolean) : undefined,
        colQtd: num(b.colQtd) ?? -1,
        trimestral: b.trimestral === true || undefined,
      });
  }
  const tb = (o.timbre ?? {}) as Record<string, unknown>;
  return {
    versao: 2,
    trimestral: o.trimestral === true || undefined,
    chave: txt(o.chave, 120).trim(),
    regMapa: txt(o.regMapa, 30),
    cnpj: txt(o.cnpj, 30),
    pasta: txt(o.pasta, 200),
    porAno: o.porAno !== false,
    prefixoArquivo: txt(o.prefixoArquivo, 200) || `PROGRAMAÇÃO DE TRATAMENTO - ${txt(o.chave, 120).toUpperCase()}`,
    arquivoDezembro: txt(o.arquivoDezembro, 300) || null,
    timbre: {
      logo: typeof tb.logo === "string" && imagens[tb.logo] ? tb.logo : null,
      logoW: num(tb.logoW),
      logoH: num(tb.logoH),
      linhas: Array.isArray(tb.linhas) ? (tb.linhas as unknown[][]).slice(0, 12).map((l) => (Array.isArray(l) ? l.slice(0, 16).map((s) => txt(s, 300)) : [])) : [],
      sobLogo: txt(tb.sobLogo, 120) || null,
    },
    rodape: Array.isArray(o.rodape) ? (o.rodape as Record<string, unknown>[]).slice(0, 4).map((r) => ({ t: txt(r?.t, 300), b: r?.b === true })).filter((r) => r.t) : [],
    blocos,
    imagens,
    larguraTexto: num(o.larguraTexto) ?? 453,
  };
}

/** Nome do arquivo no armazenamento (sem acento, sem barra). */
export const arquivoModelo = (chave: string) =>
  `${chave
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase()}.json`;
