// Programações de tratamento mensais (a partir de 2027). A parte fixa de cada empresa (o "modelo": locais,
// informações, câmaras, roteiro de acesso, logo e mapa) fica no cadastro; por mês muda só a quantidade
// (e os volumes/ciclos) de cada câmara. Roda no navegador e no servidor (sem segredos aqui).

export interface CamaraProgramacao {
  camara: string;
  produto: string;
  tratamento: string;
  capacidade: string;
  volumeInterno: string;
  /** "8 ciclos", "9 a 12 tratamentos/mês". */
  ciclos: string;
  /** Volumes (fardos) por mês, nas empresas que informam. */
  volumes: string;
  /** Quantidade de dezembro/2026 (o ponto de partida de janeiro). */
  quantidade: string;
  obs: string;
}

export interface LocalProgramacao {
  /** Nome do local quando a empresa tem mais de um (Exata); senão vazio. */
  nome: string;
  texto: string;
  municipio: string;
  endereco: string;
  coordenadas: string;
  distancia: string | null;
  infos: { rotulo: string; valor: string }[];
  textos: string[];
  camaras: CamaraProgramacao[];
  /** Roteiro de acesso (passos), só nas empresas que mandam roteiro + mapa. */
  roteiro: string[];
}

export interface ImagemProgramacao {
  tipo: "png" | "jpg";
  /** base64 */
  dados: string;
}

export interface ModeloProgramacao {
  /** Nome da pasta da empresa na "Madeireiras 2" (também a chave do cadastro). */
  chave: string;
  regMapa: string;
  cnpj: string;
  cabecalho: string[];
  /** Pasta das programações dentro da pasta da empresa ("Programação de Tratamento"). */
  pasta: string;
  /** Os PDFs ficam numa subpasta do ano ("…/2027"). */
  porAno: boolean;
  /** Nome do arquivo sem o número e o mês: "PROGRAMAÇÃO DE TRATAMENTO - PONTE ALTA". */
  prefixoArquivo: string;
  arquivoDezembro: string | null;
  locais: LocalProgramacao[];
  obsCronograma: string | null;
  logo: ImagemProgramacao | null;
  mapa: ImagemProgramacao | null;
}

/** Modelo sem as imagens (a lista da tela). */
export type ResumoModelo = Omit<ModeloProgramacao, "logo" | "mapa"> & { temLogo: boolean; temMapa: boolean };

/** Valores do mês de uma câmara (índice "local.câmara": "0.3"). */
export interface ValorCamara {
  quantidade: string;
  volumes?: string;
  ciclos?: string;
}

export interface MesEmpresa {
  /** Por câmara: "0.3" → valores. */
  camaras: Record<string, ValorCamara>;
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

export const idCamara = (local: number, camara: number) => `${local}.${camara}`;

/** "1. PROGRAMAÇÃO DE TRATAMENTO - PONTE ALTA - JANEIRO 2027.pdf" (como os de 2026). */
export function nomeArquivo(m: Pick<ModeloProgramacao, "prefixoArquivo">, ano: number, mes: number): string {
  const nome = `${mes}. ${m.prefixoArquivo.trim()} - ${MESES[mes - 1].toUpperCase()} ${ano}.pdf`;
  return nome.replace(/[\\/:*?"<>|]/g, "-");
}

/** Número em texto brasileiro ("1.234,5" / "600 m³") → número, ou null. */
export function numeroDe(s: string | null | undefined): number | null {
  const t = (s ?? "").replace(/m³|m3/gi, "").trim();
  const m = t.match(/^\d{1,3}(?:\.\d{3})+(?:,\d+)?$|^\d+(?:,\d+)?$/);
  if (!m) return null;
  const n = Number(m[0].replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

export const m3Texto = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 2 });

/**
 * Valores do mês de uma empresa: o que foi gravado no mês; senão o último mês gravado antes (o site
 * passa o mês anterior); senão a quantidade de dezembro/2026 do cadastro.
 */
export function valoresDoMes(m: Pick<ModeloProgramacao, "locais">, doMes: MesEmpresa | undefined, anterior: MesEmpresa | undefined): Record<string, ValorCamara> {
  const out: Record<string, ValorCamara> = {};
  m.locais.forEach((l, li) =>
    l.camaras.forEach((c, ci) => {
      const id = idCamara(li, ci);
      const base: ValorCamara = { quantidade: c.quantidade.replace(/\s*m³\s*$/i, ""), volumes: c.volumes, ciclos: c.ciclos };
      out[id] = { ...base, ...(anterior?.camaras[id] ?? {}), ...(doMes?.camaras[id] ?? {}) };
    })
  );
  return out;
}

/** Soma das quantidades (só as numéricas). */
export function totalM3(v: Record<string, ValorCamara>): number {
  return Object.values(v).reduce((s, x) => s + (numeroDe(x.quantidade) ?? 0), 0);
}

const txt = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

/** Confere e limpa um modelo recebido (importação). Devolve null se faltar o essencial. */
export function limparModelo(x: unknown): ModeloProgramacao | null {
  const o = x as Record<string, unknown> | null;
  if (!o || typeof o.chave !== "string" || !o.chave.trim() || !Array.isArray(o.locais) || !o.locais.length) return null;
  const img = (i: unknown): ImagemProgramacao | null => {
    const v = i as Record<string, unknown> | null;
    if (!v || (v.tipo !== "png" && v.tipo !== "jpg") || typeof v.dados !== "string" || !/^[A-Za-z0-9+/=]+$/.test(v.dados)) return null;
    return { tipo: v.tipo, dados: v.dados };
  };
  const lista = (a: unknown, max: number, n = 80) => (Array.isArray(a) ? a.slice(0, n).map((s) => txt(s, max)).filter(Boolean) : []);
  return {
    chave: txt(o.chave, 120).trim(),
    regMapa: txt(o.regMapa, 30),
    cnpj: txt(o.cnpj, 30),
    cabecalho: lista(o.cabecalho, 600, 8),
    pasta: txt(o.pasta, 200),
    porAno: o.porAno !== false,
    prefixoArquivo: txt(o.prefixoArquivo, 200) || `PROGRAMAÇÃO DE TRATAMENTO - ${txt(o.chave, 120).toUpperCase()}`,
    arquivoDezembro: txt(o.arquivoDezembro, 300) || null,
    obsCronograma: txt(o.obsCronograma, 1000) || null,
    locais: (o.locais as Record<string, unknown>[]).slice(0, 10).map((l) => ({
      nome: txt(l?.nome, 200),
      texto: txt(l?.texto, 2000),
      municipio: txt(l?.municipio, 200),
      endereco: txt(l?.endereco, 400),
      coordenadas: txt(l?.coordenadas, 120),
      distancia: txt(l?.distancia, 1000) || null,
      infos: (Array.isArray(l?.infos) ? (l.infos as Record<string, unknown>[]) : [])
        .slice(0, 30)
        .map((i) => ({ rotulo: txt(i?.rotulo, 200), valor: txt(i?.valor, 2000) }))
        .filter((i) => i.rotulo && i.valor),
      textos: lista(l?.textos, 2000, 10),
      roteiro: lista(l?.roteiro, 400, 60),
      camaras: (Array.isArray(l?.camaras) ? (l.camaras as Record<string, unknown>[]) : []).slice(0, 60).map((c) => ({
        camara: txt(c?.camara, 120),
        produto: txt(c?.produto, 300),
        tratamento: txt(c?.tratamento, 120),
        capacidade: txt(c?.capacidade, 120),
        volumeInterno: txt(c?.volumeInterno, 120),
        ciclos: txt(c?.ciclos, 120),
        volumes: txt(c?.volumes, 120),
        quantidade: txt(c?.quantidade, 60),
        obs: txt(c?.obs, 300),
      })),
    })),
    logo: img(o.logo),
    mapa: img(o.mapa),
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
