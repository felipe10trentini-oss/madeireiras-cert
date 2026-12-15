// Programações de tratamento mensais (a partir de 2027). Cada empresa tem o seu documento (o "modelo"),
// lido do Word de dezembro/2026: timbre, parágrafos, imagens (mapas) e tabelas, na ordem do original. Por
// mês muda só o que está marcado como editável (cronograma, quantidades, volumes) e o mês. Roda no
// navegador e no servidor (sem segredos aqui).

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
export function nomeArquivo(m: Pick<ModeloProgramacao, "prefixoArquivo">, ano: number, mes: number): string {
  const nome = `${mes}. ${m.prefixoArquivo.trim()} - ${MESES[mes - 1].toUpperCase()} ${ano}.pdf`;
  return nome.replace(/[\\/:*?"<>|]/g, "-");
}

/** Troca as marcas do mês ({MM}, {AAAA}, {MES}, {Mes}, {mes}). */
export function comMes(s: string, ano: number, mes: number): string {
  const nome = MESES[mes - 1];
  return s
    .replace(/\{MM\}/g, String(mes).padStart(2, "0"))
    .replace(/\{AAAA\}/g, String(ano))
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
  for (const g of partesEditaveis(m)) for (const p of g.partes) out[p.chave] = doMes?.valores?.[p.chave] ?? anterior?.valores?.[p.chave] ?? p.original;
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
      });
  }
  const tb = (o.timbre ?? {}) as Record<string, unknown>;
  return {
    versao: 2,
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
