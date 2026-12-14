import type { Comunicado } from "./comunicado";
import type { Curva } from "./curvas/tipos";
import { lerNomeArquivo, type Madeireira } from "./madeireiras";
import { MODELOS, type Modelo, type ValoresCertificado } from "./modelos";
import { chaveDoCiclo } from "./sequenciaCiclo";
import { descricaoSerrada, fardos, frasePropria } from "./produtoTexto";
import type { Tomador } from "./relatorio";
import { duracaoHM, horaFmt, m3BR, semAcento, snMinusculo, soDigitos, somarMinutos, tempBR, type DataHora } from "./util";

/**
 * KD  = secagem em estufa, umidade final até 18,0% (18,00% ainda é KD)
 * HT  = tratamento térmico em estufa (empresa KD/HT com umidade acima de 18% — 18,1% já é HT)
 * AQF = ar quente forçado: empresas só HT, ou skids/suportes/paletes de empresa KD/HT
 */
export type TipoTratamento = "KD" | "HT" | "AQF";

export const UMIDADE_LIMITE_KD = 18;

export interface EntradaCertificado {
  curva: Curva;
  empresa: Madeireira;
  comunicado: Comunicado | null;
  nomeArquivo: string;
  /** Tomadores já preenchidos antes para esta empresa (por CNPJ só com dígitos). */
  tomadores?: Record<string, Tomador>;
  /** Cadastro inteiro (para achar a matriz de uma filial: regra prestadorCnpj). */
  empresas?: Madeireira[];
  /** Último lote usado pela empresa (para empresas com lote sequencial, ex.: GM). */
  ultimoLote?: string | null;
}

/**
 * Padrões próprios de algumas empresas, observados nos certificados emitidos
 * (setembro/2026). Chave: CNPJ só com dígitos.
 */
export interface RegraEmpresa {
  /** Unidade dos volumes quando a curva traz a contagem ("Tábuas" em vez de "Fardos"). */
  unidadeVolumes?: string;
  /** Lote com o ciclo em 3 dígitos: "4-43" -> "4-043". */
  loteTresDigitos?: boolean;
  /** O nº do certificado é o próprio lote ("11-298"). */
  numeroEhLote?: boolean;
  /** O lote é o nº do certificado ("247/2026"). */
  loteEhNumero?: boolean;
  destino?: string;
  /** Skids: "Madeira para suportes" / "N peças" / m³ (em vez de "Suportes de madeira" / "N unidades"). */
  suportesEmPecas?: boolean;
  /** Formato próprio do ciclo (secagem SV520/DMC2051/Mahild), se não for o padrão "Estufa {e} - Ciclo {c3}". */
  cicloSV520?: string;
  /** Minutos a somar ao término do tratamento HT/AQF (Madeico usa 1 minuto a menos). */
  ajusteFimMin?: number;
  /** Lote sequencial da empresa (GM: 820, 821…): o site sugere o último usado + 1. */
  loteSequencial?: boolean;
  /** Lote = ano (2 dígitos) + semana do ano do início do tratamento (MART: 01/09/2026 -> "2636"). */
  loteAnoSemana?: boolean;
  /** E-mail usado nos certificados, quando difere da planilha. */
  email?: string;
  /** Descrição do produto sempre igual nos certificados da empresa (MART). */
  produto?: string;
  /**
   * Prestadora de serviço (igual à Mann móvel): trata na casa do cliente, com comunicado
   * por tratamento. Tomador e endereço do tratamento são do cliente; produto e
   * quantidade vêm do comunicado; volumes "Nihil".
   */
  prestadora?: boolean;
  /**
   * Programação trimestral ("03/2026" = 3º trimestre). Sábado, domingo, feriado em SP ou
   * mais de dois tratamentos no dia exigem comunicado próprio (MART).
   */
  programacaoTrimestral?: boolean;
  /** Nº da programação diferente do mês do tratamento: "10/2026" -> "05/2026" (Madepar). */
  programacaoDoMes?: Record<string, string>;
  /** Kits de paletes são sempre AQF em unidades (Maxi). */
  kitEhAqf?: boolean;
  /** Curva SV580 "Finalizado (HT)" vai no modelo AQF "AQF - HT" (Palletimber). */
  htEhAqf?: boolean;
  /** Nº do ciclo com 3 dígitos quando a curva traz só o número: "77" -> "077" (Induspacking). */
  cicloTresDigitos?: boolean;
  /** Lote sem hífen: "1-514" -> "1514" (Palletimber). */
  loteSemHifen?: boolean;
  /** Duração do tratamento HT/AQF em "00h40m" (certificado e relatório) em vez de "40 min" (Palletimber). */
  duracaoHtEmHM?: boolean;
  /** Relatório: duração do AQF em "00h32m" (Madeval, AGK, MD); o certificado segue em minutos. */
  relatorioAqfHM?: boolean;
  /** Certificado: "32min" sem espaço (AGK, MD). */
  minSemEspaco?: boolean;
  /** Prestadora: local de emissão é o município dela (Mann móvel: Curitiba - PR), não o do cliente. */
  localDoPrestador?: boolean;
  /** Local de emissão fixo, quando o endereço do cadastro não termina em "Cidade - UF" (Exata: Ponte Alta - SC). */
  localEmissao?: string;
  /** Caixas da curva são "kit caixas" (TLP). */
  caixasEmKit?: boolean;
  /** "Madeira de Pinus com 7000 Pcs" = 7000 ripas; produto "Madeira reflorestada de pinus" (Madeico). */
  madeiraEmRipas?: boolean;
  /** Bitola quando a curva não traz (Rio Timbó: quase sempre 17 mm; o operador corrige se for outra). */
  bitolaPadraoMm?: number;
  /** Embalagens sempre "… de madeira" na descrição dos volumes (MD: "Paletes de madeira"). */
  embalagemDeMadeira?: boolean;
  /**
   * Filial que emite em nome da matriz (Inexport Capivari): os dados do prestador (1.x) são
   * os da empresa com este CNPJ, e o tomador (2.x) é a própria filial.
   */
  prestadorCnpj?: string;
  /** Tomador sempre o mesmo (Reis -> Madeireira São Gabriel); campos vazios usam os da empresa. */
  tomadorFixo?: Partial<Tomador> & { razao: string; cnpj: string };
  /** Secagem (KD/HT em estufa) sempre para o mesmo tomador, pelo CNPJ no Cadastro de terceiros (Madeval -> Resimad). */
  tomadorSecagemCnpj?: string;
}

export const REGRAS_EMPRESA: Record<string, RegraEmpresa> = {
  "39271111000178": { unidadeVolumes: "Tábuas", suportesEmPecas: true }, // ABB Wood
  "73931933000176": { unidadeVolumes: "tábuas", loteTresDigitos: true }, // Decorbras (cadastrada desde 14/10/2026)
  "06941489000182": { loteTresDigitos: true }, // CL
  "49890808000180": { loteTresDigitos: true, unidadeVolumes: "fardos" }, // Serraria Céu Azul (fardos e bitola: curva + comunicado)
  "03298956000100": { numeroEhLote: true }, // Pinustan
  "02927182000176": { loteEhNumero: true }, // JJ Thomazi
  "24046686000110": { prestadora: true, localDoPrestador: true, localEmissao: "Ponte Alta - SC" }, // Exata (prestadora; emite em Ponte Alta - SC, não no local do tratamento)
  "00093600000141": { prestadora: true, localDoPrestador: true }, // Mann Unid. Volante (local de emissão: Curitiba - PR)
  // Pallet do Brasil: credenciada desde 20/10/2026, no padrão da Mann móvel (prestadora: tomador e local do
  // comunicado; emite na cidade dela) e o lote é o ciclo do tratamento, com 3 dígitos ("087").
  "01137302000179": { prestadora: true, localDoPrestador: true, cicloTresDigitos: true },
  "21730230000186": { loteSequencial: true }, // GM
  "03636539000120": { loteAnoSemana: true, produto: "Madeira serrada para embalagens", programacaoTrimestral: true }, // MART
  "21495060000283": { kitEhAqf: true }, // Maxi
  "50709371000115": { email: "faturamento2@lgpallets.com.br" }, // LG Logística
  "20593206000180": { htEhAqf: true, loteSemHifen: true, duracaoHtEmHM: true }, // Palletimber
  "13804475000182": { bitolaPadraoMm: 17, loteTresDigitos: true }, // Rio Timbó
  "04456108000144": { embalagemDeMadeira: true, relatorioAqfHM: true, minSemEspaco: true }, // MD Paletes (paletes e tampas item a item)
  "26341045000113": { cicloTresDigitos: true }, // Induspacking Cotia: ciclo "077" como o lote
  // CJ Tedeski (prestadora: cadastro com "Prestadora de serviço"): emite em Torrinha - SP, lote/ciclo "016".
  "13273758000145": { localDoPrestador: true, cicloTresDigitos: true },
  "05199829000260": { prestadorCnpj: "05199829000189" }, // Inexport Capivari: prestador é a matriz (Palmares)
  "06249793000163": { tomadorFixo: { razao: "Madeireira São Gabriel Ltda", cnpj: "40.950.343/0001-31" } }, // Reis
  "83951012000129": { ajusteFimMin: -1, madeiraEmRipas: true }, // Madeico
  "15705169000114": { relatorioAqfHM: true, minSemEspaco: true }, // AGK
  // Madeval: a secagem é sempre para a Resimad (certificados desde o 239, nov/2026); o AQF segue o comunicado.
  "12579164000102": { relatorioAqfHM: true, tomadorSecagemCnpj: "05386124000251" },
  "09146616000140": { relatorioAqfHM: true }, // Madepallete (relatório "00h32m")
  "52249461000104": { caixasEmKit: true }, // TLP
  // Madepar: programações protocoladas fora da sequência do mês (14/10/2026).
  "83418434000133": { programacaoDoMes: { "10/2026": "05/2026", "11/2026": "06/2026", "12/2026": "07/2026" } },
  // Salamoni: as programações são numeradas a partir de julho/2026 (1. JULHO, 2. AGOSTO … 4. OUTUBRO
  // = "REF: 04/2026 - OUTUBRO"), não pelo mês (20/10/2026).
  "83054544000163": {
    programacaoDoMes: { "07/2026": "01/2026", "08/2026": "02/2026", "09/2026": "03/2026", "10/2026": "04/2026", "11/2026": "05/2026", "12/2026": "06/2026" },
  },
};

/** Páscoa (algoritmo de Meeus) — base dos feriados móveis. */
function pascoa(ano: number): Date {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(ano, mes - 1, dia));
}

/** Sábado, domingo ou feriado em SP (nacionais, estadual 09/07 e móveis) — "dd/mm/aaaa" -> motivo ou null. */
export function diaSemComunicado(data: string): string | null {
  const [d, m, a] = data.split("/").map((x) => parseInt(x, 10));
  const dt = new Date(Date.UTC(a, m - 1, d));
  if (dt.getUTCDay() === 6) return "sábado";
  if (dt.getUTCDay() === 0) return "domingo";
  const fixos: Record<string, string> = {
    "01/01": "Confraternização Universal", "21/04": "Tiradentes", "01/05": "Dia do Trabalho",
    "09/07": "Revolução Constitucionalista (SP)", "07/09": "Independência", "12/10": "N. Sra. Aparecida",
    "02/11": "Finados", "15/11": "Proclamação da República", "20/11": "Consciência Negra", "25/12": "Natal",
  };
  const fixo = fixos[data.slice(0, 5)];
  if (fixo) return `feriado (${fixo})`;
  const p = pascoa(a).getTime();
  const dias = Math.round((dt.getTime() - p) / 86400000);
  const moveis: Record<number, string> = { [-48]: "Carnaval", [-47]: "Carnaval", [-2]: "Sexta-feira Santa", 60: "Corpus Christi" };
  return moveis[dias] ? `feriado (${moveis[dias]})` : null;
}

/** "Estufa 03 - Ciclo 761" num formato próprio: {e} estufa, {e2} estufa com 2 dígitos, {c} ciclo, {c3} ciclo com 3. */
function cicloNoFormato(ciclo: string | null, formato: string | undefined): string | null {
  const m = ciclo?.match(/Estufa\s*(\d+)\s*-?\s*Ciclo\s*(\d+)/i);
  if (!m || !formato) return ciclo;
  const e = parseInt(m[1], 10);
  const c = parseInt(m[2], 10);
  return formato
    .replace("{e2}", String(e).padStart(2, "0"))
    .replace("{e}", String(e))
    .replace("{c3}", String(c).padStart(3, "0"))
    .replace("{c}", m[2]);
}

/** Padrão da equipe para secagem (KD ou KD/HT) nas curvas sem código UR: "Estufa 04 - Ciclo 208". */
const FORMATO_CICLO_PADRAO = "Estufa {e2} - Ciclo {c3}";
const SISTEMAS_CICLO_PADRAO = new Set(["SV520", "DMC2051", "DMC2051 Gráfico", "Digisystem Relatório", "Mahild"]);

function cicloDoCertificado(curva: Curva, empresa: Madeireira, regra: RegraEmpresa): string | null {
  if (regra.cicloTresDigitos && /^\d{1,2}$/.test(curva.ciclo ?? "")) return curva.ciclo!.padStart(3, "0");
  // Empresas que secam (KD ou KD/HT); as só HT (AQF) mantêm o nº da curva.
  if (!SISTEMAS_CICLO_PADRAO.has(curva.sistema) || !empresa.tratamentos.includes("KD")) return curva.ciclo;
  // DMC2051 traz só o nº da secagem ("478"): a estufa vem do controlador.
  const ch = chaveDoCiclo(curva.ciclo, curva.camara, curva.lote);
  if (!ch) return curva.ciclo;
  return cicloNoFormato(`Estufa ${ch.estufa} Ciclo ${ch.numero}`, regra.cicloSV520 ?? FORMATO_CICLO_PADRAO);
}

/** Regras do código + as da planilha de cadastro (colunas de configuração), que valem por cima. */
export const regraDe = (e: Madeireira): RegraEmpresa => ({ ...(REGRAS_EMPRESA[soDigitos(e.cnpj)] ?? {}), ...(e.config ?? {}) });

const up = (s: string | null | undefined) => semAcento(s ?? "").toUpperCase();

/**
 * Embalagens (paletes, kits, caixas, skids) no comunicado ou na descrição da curva Digisystem.
 * Não contam: "Palete / Tábua" (rótulo genérico do SV580) e "madeira serrada para embalagens" (é madeira).
 */
const EMBALAGEM = /PALET|PALLET|KIT|EMBALA|SKID|SUPORTE|CAIXA|ENGRADADO/;
const SUPORTES = /SKID|SUPORTE/;

function ehEmbalagem(texto: string): boolean {
  return EMBALAGEM.test(up(texto).replace(/PALETE\s*\/\s*TABUA/g, "").replace(/PARA\s+EMBALAG\w*/g, ""));
}

/** Tipo sugerido pelas regras da equipe; o usuário pode trocar na tela. */
export function sugerirTipo(e: EntradaCertificado): { tipo: TipoTratamento; motivo: string } {
  const { empresa, curva, comunicado } = e;
  const fazKD = empresa.tratamentos.includes("KD");
  const fazHT = empresa.tratamentos.includes("HT");
  if (fazHT && !fazKD) return { tipo: "AQF", motivo: "a empresa é habilitada só para HT" };
  if (fazKD && !fazHT) return { tipo: "KD", motivo: "a empresa é habilitada só para KD" };

  if (regraDe(empresa).kitEhAqf && curva.produtos.some((p) => /\bKIT\b/.test(up(p.descricao)))) {
    return { tipo: "AQF", motivo: "kit de paletes (sempre AQF nesta empresa)" };
  }
  if (regraDe(empresa).htEhAqf && curva.sistema === "SV580" && curva.statusTipo === "HT") {
    return { tipo: "AQF", motivo: "curva SV580 finalizada em HT: ar quente forçado nesta empresa" };
  }
  if (curva.sistema === "CRG08 HT") return { tipo: "AQF", motivo: "curva de equipamento HT (CRG08 HT)" };
  if (SUPORTES.test(up(curva.textoProduto)) || (comunicado?.produto && ehEmbalagem(comunicado.produto))) {
    return { tipo: "AQF", motivo: "produto é embalagem/skid/suporte (exceção: ar quente forçado)" };
  }
  if (!curva.produtos.some((p) => p.m3 != null) && curva.descricao && ehEmbalagem(curva.descricao)) {
    return { tipo: "AQF", motivo: "produto é embalagem (paletes/caixas)" };
  }
  if (curva.umidadeFinal != null) {
    return curva.umidadeFinal <= UMIDADE_LIMITE_KD
      ? { tipo: "KD", motivo: `umidade final ${tempBR(curva.umidadeFinal)}% (até ${UMIDADE_LIMITE_KD}%)` }
      : { tipo: "HT", motivo: `umidade final ${tempBR(curva.umidadeFinal)}% (acima de ${UMIDADE_LIMITE_KD}%)` };
  }
  if (curva.statusTipo) return { tipo: curva.statusTipo, motivo: `a curva indica "${curva.statusTipo}"` };
  return { tipo: "KD", motivo: "a curva não informa umidade — confira" };
}

export function modeloPara(empresa: Madeireira, tipo: TipoTratamento): Modelo {
  const cad = empresa.modalidade === "Credenciada" ? "credenciada" : "cadastrada";
  return MODELOS[`${cad}-${tipo === "AQF" ? "aqf" : "estufa"}`];
}

/**
 * Só "Município - UF" do endereço (sem rua, número, CEP, e sempre com hífen simples):
 * "... - CEP: 84.570-000 - Mallet – PR" -> "Mallet - PR"; "… CEP 83.480-000 Tunas do Paraná - PR" -> "Tunas do Paraná - PR".
 */
export function localDoEndereco(endereco: string | null | undefined): string {
  const t = (endereco ?? "").replace(/CEP:?\s*[\d.]+-?\d*/gi, " ").replace(/\s+/g, " ").trim();
  const m = t.match(/([A-Za-zÀ-ÿ' .]+?)\s*[-–/]\s*([A-Z]{2})\.?\s*$/);
  return m ? `${m[1].trim()} - ${m[2]}` : "";
}

/**
 * Dois endereços são o mesmo lugar? Pelo CEP quando os dois têm; senão pelo começo da rua
 * ("Lote 01, Sala2…" = "Lote 01, sala 02…"; "Rua 11, quadra 1…" ≠ "Rua Ariadne Feltrin…").
 */
export function mesmoLocal(a: string | null | undefined, b: string | null | undefined): boolean {
  const cep = (s: string) => s.match(/\b(\d{2})\.?(\d{3})\s*-\s*(\d{3})\b/)?.slice(1).join("") ?? null;
  const [ca, cb] = [cep(a ?? ""), cep(b ?? "")];
  if (ca && cb) return ca === cb;
  const rua = (s: string) => semAcento(s).toLowerCase().split(/[,–-]/)[0].replace(/[^a-z0-9]/g, "").slice(0, 10);
  return !!a && !!b && rua(a) === rua(b);
}

/** "pallets de madeirs", "PALLETS DE MADEIRA" -> "Paletes de madeira". */
function normalizarProdutoComunicado(produto: string): string {
  let t = produto.trim().replace(/\s+/g, " ");
  t = t.replace(/\bpallets?\b/gi, "Paletes").replace(/\bmadei\w*\s*$/i, "madeira");
  return t.charAt(0).toUpperCase() + t.slice(1).toLowerCase();
}

/** "Paletes de madeira" -> "paletes" (unidade da quantidade no certificado). */
function unidadeDoProduto(produto: string): string {
  return produto.replace(/\s+de\s+madei\w*\s*$/i, "").trim().toLowerCase();
}

/** "60 Paletes 1000x1200 mm 40 Kit caixas 1000x1200x680 mm" -> "60 Paletes (1000x1200mm) 40 Kit caixas (1000x1200x680mm)". */
function quantidadeDetalhada(q: string): string {
  return q
    .replace(/\s+/g, " ")
    .replace(/(?<!\()\b(\d+(?:[xX]\d+){1,2})\s*mm\b(?!\))/g, "($1mm)")
    .trim();
}

/** "31,00" -> "31"; "19,064" e "46.1106" ficam como estão. */
const m3Limpo = (bruto: string) => bruto.replace(/[.,]0+$/, "");

export interface CertificadoMontado {
  modelo: Modelo;
  valores: ValoresCertificado;
  avisos: string[];
  /** Período usado nas datas (para o relatório). */
  inicio: DataHora | null;
  duracaoTexto: string | null;
}

interface Produto {
  produto: string | null;
  volumes: string | null;
  quantidade: string | null;
}

// Material de cada item da curva, pela palavra principal antes do "com" ("PALLET DE MADEIRA" -> paletes).
const MATERIAIS: [RegExp, string][] = [
  [/^PAL+ET/, "paletes"],
  [/^CAIXA/, "caixas"],
  [/^TAMPA/, "tampas"],
  [/^ENGRADADO/, "engradados"],
  [/^CAVALETE/, "cavaletes"],
  [/^RIPA/, "ripas"],
  [/^CAIBRO/, "caibros"],
];
const GENERICAS = new Set(["DE", "DA", "DO", "E", "MADEIRA", "KIT", "COM"]);

/**
 * Itens "<material> com <N> peças/Pcs/unidades" do texto da curva, somados por material, na ordem
 * em que aparecem. A DMC2051 repete a linha depois de "Bitola da madeira:" — só vale a 1ª parte.
 */
function itensDaCurva(texto: string, regra: RegraEmpresa): { nome: string; n: number }[] {
  const parte = texto.split(/Bitola da madeira:/i)[0];
  const soma = new Map<string, number>();
  for (const m of parte.matchAll(/([A-Za-zÀ-ú][A-Za-zÀ-ú ]*?)\s+com\s+(\d[\d.]*)\s*(?:pe[çc]as|p[çc]s|unidades|und)\b/gi)) {
    const palavras = semAcento(m[1]).toUpperCase().split(/\s+/).filter(Boolean).reverse();
    const chave = palavras.find((p) => !GENERICAS.has(p));
    if (!chave || SUPORTES.test(chave)) continue;
    let nome = MATERIAIS.find(([re]) => re.test(chave))?.[1] ?? null;
    // Madeico: "Madeira de Pinus/Eucalipto com 7000 Pcs" são ripas.
    if (!nome && /PINUS|EUCALIPTO/.test(chave)) nome = regra.madeiraEmRipas ? "ripas" : null;
    if (!nome) nome = chave.toLowerCase();
    if (nome === "caixas" && regra.caixasEmKit) nome = "kit caixas";
    soma.set(nome, (soma.get(nome) ?? 0) + parseInt(m[2].replace(/\./g, ""), 10));
  }
  return [...soma].map(([nome, n]) => ({ nome, n }));
}

function montarProduto(e: EntradaCertificado, tipo: TipoTratamento, avisos: string[]): Produto {
  const { curva, empresa, comunicado } = e;
  const regra = regraDe(empresa);
  const comM3 = curva.produtos.filter((p) => p.m3 != null);
  const texto = curva.textoProduto;

  // 0) Prestadora (Exata, Mann móvel): como no certificado da Mann móvel.
  if (regra.prestadora && comunicado?.produto) {
    const produto = normalizarProdutoComunicado(comunicado.produto);
    const q = (comunicado.quantidade ?? "").trim();
    const emM3 = /m[³3]/i.test(`${comunicado.volumes ?? ""} ${q}`);
    const numero = q.replace(/\s*m[³3].*$/i, "");
    return {
      produto,
      volumes: "Nihil",
      quantidade: !q ? null : emM3 ? `${m3Limpo(numero)} m³` : /^[\d.]+$/.test(q) ? `${q} ${unidadeDoProduto(produto)}` : quantidadeDetalhada(q),
    };
  }

  // 1) Comunicado de embalagens (paletes, kits, caixas): produto e quantidade vêm dele.
  if (comunicado?.produto && (ehEmbalagem(comunicado.produto) || (!comM3.length && curva.totalM3 == null))) {
    const volumes = normalizarProdutoComunicado(comunicado.produto);
    const q = (comunicado.quantidade ?? "").trim();
    const soNumero = /^[\d.]+$/.test(q);
    return {
      produto: "Madeira reflorestada",
      volumes,
      quantidade: !q ? null : soNumero ? `${q} ${unidadeDoProduto(volumes)}` : quantidadeDetalhada(q),
    };
  }

  // Kits de paletes (Maxi): 3.5 "Paletes de madeira" / soma das unidades.
  if (comM3.length && regra.kitEhAqf && comM3.some((p) => /\bKIT\b/.test(up(p.descricao)))) {
    const unidades = comM3.reduce((s, p) => s + p.quantidade, 0);
    return { produto: "Madeira reflorestada", volumes: "Paletes de madeira", quantidade: `${unidades} unidades` };
  }

  // 2) Skids/suportes.
  if (comM3.length && SUPORTES.test(up(texto))) {
    const pecas = comM3.reduce((s, p) => s + p.quantidade, 0);
    const total = curva.totalM3 ?? comM3.reduce((s, p) => s + (p.m3 ?? 0), 0);
    return regra.suportesEmPecas
      ? { produto: "Madeira para suportes", volumes: `${pecas} peças`, quantidade: `${m3BR(total)} m³` }
      : { produto: "Madeira reflorestada", volumes: "Suportes de madeira", quantidade: `${pecas} unidades` };
  }

  // 3) Tabela de produtos com m³ (SV580).
  if (comM3.length) {
    const unidade = empresa.unidadeVolumes || regra.unidadeVolumes || "Fardos";
    // Contagem de fardos: citada no texto ("5 fardos", "48 GRADES") ou na coluna de
    // quantidade, somando todas as linhas (21 + 5 + 1 = 27 fardos), quando é contagem de
    // verdade: volume unitário de fardo (até 5 m³). "1" com dezenas de m³ não é contagem -> "Nihil".
    // Céu Azul: o nº de fardos vai solto na linha de baixo do produto ("Madeira serrada de pinus" /
    // "64"); sem ele na curva, vale o do comunicado ("64 fardos - 85,000 m³").
    const soltos = comM3.length === 1 ? comM3[0].descricao.match(/[a-zà-ú]\s+(\d{1,3})\s*$/i)?.[1] : undefined;
    const citados = fardos(texto) ?? (soltos ? parseInt(soltos, 10) : null) ?? fardos(`${comunicado?.quantidade ?? ""} ${comunicado?.volumes ?? ""}`);
    const ehContagem = comM3.every((p) => p.quantidade >= 1 && (p.m3 ?? 0) / p.quantidade <= 5);
    const pecas = comM3.reduce((s, p) => s + p.quantidade, 0);
    const volumes = citados != null ? `${citados} ${unidade}` : ehContagem ? `${pecas} ${unidade}` : "Nihil";
    const total = curva.totalM3 ?? comM3.reduce((s, p) => s + (p.m3 ?? 0), 0);
    // Bitola: a da curva; sem ela, a do comunicado ("Madeira serrada de pinus 16 mm").
    let produto = descricaoSerrada(texto);
    if (!/\d\s*mm/i.test(produto) && comunicado?.produto && /\d\s*mm/i.test(comunicado.produto)) {
      produto = descricaoSerrada(`${texto.replace(/\s+\d{1,3}\s*$/, "")} ${comunicado.produto}`);
    }
    return { produto, volumes, quantidade: `${m3BR(total)} m³` };
  }

  // 3b) Embalagens item a item na curva ("CAIXAS com 62 peças - …", "Palete com 475 peças",
  //     "Madeira de Pinus com 7000 Pcs"): cada material com a sua quantidade (TLP, MD, Madeico, Madeval).
  if (!comM3.length && curva.totalM3 == null) {
    const itens = itensDaCurva(texto, regra);
    if (itens.length) {
      const nomes = itens.map((i) => i.nome);
      const lista = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} e ${xs[xs.length - 1]}` : xs[0]);
      const volumes = `${lista(nomes)} de madeira`;
      const especies = ["pinus", "eucalipto"].filter((s) => new RegExp(s, "i").test(curva.descricao ?? ""));
      const total = itens.reduce((s, i) => s + i.n, 0);
      const pecas = curva.produtos.reduce((s, p) => s + p.quantidade, 0);
      if (pecas && pecas !== total) avisos.push(`A soma dos materiais (${total}) não bate com o total de peças da curva (${pecas}): confira a quantidade.`);
      return {
        produto: regra.madeiraEmRipas && especies.length ? `Madeira reflorestada de ${lista(especies)}` : "Madeira reflorestada",
        volumes: volumes.charAt(0).toUpperCase() + volumes.slice(1),
        quantidade: lista(itens.map((i) => `${i.n} ${i.nome}`)),
      };
    }
  }

  // 4) Digisystem sem tabela: paletes contados em peças/unidades.
  if (curva.produtos.length && curva.totalM3 == null) {
    const nome = normalizarProdutoComunicado(curva.descricao ?? curva.produtos[0].descricao);
    return {
      produto: "Madeira reflorestada",
      volumes: nome,
      quantidade: `${curva.produtos[0].quantidade} ${unidadeDoProduto(nome)}`,
    };
  }

  // Mahild (Salamoni): só m³ e espécie; bitola e fardos são digitados.
  if (curva.sistema === "Mahild") {
    avisos.push("A curva Mahild não traz bitola nem fardos: complete a descrição (mm) e os volumes.");
    return {
      produto: descricaoSerrada(texto),
      volumes: null,
      quantidade: curva.totalM3 != null ? `${m3BR(curva.totalM3)} m³` : null,
    };
  }

  // 5) Digisystem com m³ escrito na descrição/bitola ("com 85 M3", "54m³", "Volume total: 19,064m³").
  if (curva.totalM3 != null) {
    const nFardos = fardos(texto);
    const volumes = nFardos != null ? `${nFardos} ${empresa.unidadeVolumes || regra.unidadeVolumes || "Fardos"}` : "Nihil";
    if (tipo === "AQF" && (!empresa.tratamentos.includes("KD") || regra.prestadora) && curva.descricao && /MADEIRA/.test(up(curva.descricao))) {
      // Empresas só HT que fazem embalagem (LG, MART) e prestadoras (Exata): a descrição da curva, m³ como escrito.
      return { produto: frasePropria(curva.descricao), volumes, quantidade: `${m3Limpo(curva.m3Bruto ?? String(curva.totalM3))} m³` };
    }
    return { produto: descricaoSerrada(texto), volumes, quantidade: `${m3BR(curva.totalM3)} m³` };
  }

  avisos.push("Esta curva não traz produto nem cubagem: preencha descrição, volumes e quantidade (planilha do cliente).");
  return { produto: null, volumes: null, quantidade: null };
}

/** Ano (2 dígitos) + semana ISO do ano: "01/09/2026" -> "2636". */
export function anoSemana(data: string): string {
  const [d, m, a] = data.split("/").map(Number);
  const dt = new Date(Date.UTC(a, m - 1, d));
  const diaSemana = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - diaSemana); // quinta-feira da mesma semana
  const inicioAno = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const semana = Math.ceil(((dt.getTime() - inicioAno.getTime()) / 86400000 + 1) / 7);
  return `${String(dt.getUTCFullYear()).slice(2)}${String(semana).padStart(2, "0")}`;
}

/** "4-43" -> "4-043" */
const loteTres = (lote: string) => lote.replace(/^(\d+)-(\d{1,2})$/, (_, a: string, b: string) => `${a}-${b.padStart(3, "0")}`);

export function montarCertificado(e: EntradaCertificado, tipo: TipoTratamento): CertificadoMontado {
  const { curva, empresa, comunicado } = e;
  const regra = regraDe(empresa);
  const avisos: string[] = [];
  const modelo = modeloPara(empresa, tipo);
  const arq = lerNomeArquivo(e.nomeArquivo);

  // Datas: KD usa o ciclo inteiro; HT/AQF usa a janela do tratamento.
  const usaCiclo = tipo === "KD" || !curva.htInicio;
  const inicio = usaCiclo ? curva.cicloInicio : curva.htInicio;
  const fimHT = curva.htFim && regra.ajusteFimMin ? somarMinutos(curva.htFim, regra.ajusteFimMin) : curva.htFim;
  const fim = usaCiclo ? curva.cicloFim : fimHT;
  const duracaoMin = usaCiclo ? curva.cicloDuracaoMin : curva.htDuracaoMin;
  const duracaoTexto =
    usaCiclo && curva.duracaoFixa
      ? curva.duracaoFixa
      : duracaoMin == null
        ? null
        : usaCiclo || regra.duracaoHtEmHM
          ? duracaoHM(duracaoMin)
          : `${duracaoMin}${regra.minSemEspaco ? "" : " "}min`;
  if (tipo !== "KD" && !curva.htInicio) {
    avisos.push("A curva não marca o período do tratamento térmico: as datas usadas são as do ciclo inteiro.");
  }
  if (usaCiclo && curva.fimEstimado) {
    avisos.push("A curva foi impressa antes do fim da secagem: o término foi estimado (início + tempo total). Confira.");
  }
  if (!inicio || !fim) avisos.push("Não foi possível ler início/término na curva — preencha as datas.");
  if (curva.relatoriosSomados) {
    avisos.push(`A curva tem ${curva.relatoriosSomados} relatórios do mesmo ciclo (mais de uma página de produtos): bitolas e m³ foram somados. Confira.`);
  }

  const temperatura =
    curva.temperatura != null && duracaoTexto ? `${tempBR(curva.temperatura)}°C / Duração: ${duracaoTexto}` : null;
  if (!temperatura) avisos.push("Temperatura/duração não encontradas na curva.");

  const montadoProduto = montarProduto(e, tipo, avisos);
  const { quantidade } = montadoProduto;
  let { volumes } = montadoProduto;
  let produto = regra.produto ?? montadoProduto.produto;
  // Rio Timbó: a curva quase nunca traz a bitola; o padrão é 17 mm (o operador corrige se for outra).
  if (regra.bitolaPadraoMm && produto && /serrad/i.test(produto) && !/\d\s*mm/i.test(produto)) {
    produto = `${produto} ${String(regra.bitolaPadraoMm).replace(".", ",")} mm`;
    avisos.push(`A curva não traz a bitola: usei ${regra.bitolaPadraoMm} mm (padrão da empresa). Confira.`);
  }
  // MD: "Paletes" -> "Paletes de madeira".
  if (regra.embalagemDeMadeira && volumes && ehEmbalagem(volumes) && !/madeira/i.test(volumes)) {
    volumes = `${volumes.replace(/\bpalete\b/i, "Paletes")} de madeira`;
  }
  // "1.234,5 m³" (milhar) ou "46.1106 m³" (ponto decimal da curva)
  const q = (quantidade ?? "").replace(/\s*m³.*$/, "");
  const m3 = parseFloat(q.includes(",") ? q.replace(/\./g, "").replace(",", ".") : q);
  if (/m³/.test(quantidade ?? "") && m3 > 400) avisos.push(`Quantidade de ${quantidade} parece alta — confira (pode ser erro de leitura).`);

  // Nº do comunicado ou da programação mensal (MM/AAAA do início).
  let numComunicado: string | null = null;
  if (comunicado?.numero) numComunicado = comunicado.numero;
  else if (empresa.documento === "comunicado" || regra.prestadora) {
    avisos.push("Esta empresa usa comunicado por tratamento: envie o PDF do comunicado ou digite o número.");
  } else if (inicio && regra.programacaoTrimestral) {
    const dia = diaSemComunicado(inicio.data);
    if (dia) avisos.push(`Tratamento em ${dia}: esta empresa precisa de comunicado próprio — envie o PDF ou digite o número.`);
    else {
      const [, mes, ano] = inicio.data.split("/");
      numComunicado = `${String(Math.ceil(parseInt(mes, 10) / 3)).padStart(2, "0")}/${ano}`; // 3º trimestre -> "03/2026"
      avisos.push("Programação trimestral: se for o 3º tratamento do dia (ou mais), use comunicado.");
    }
  } else if (inicio) {
    numComunicado = inicio.data.slice(3); // "21/09/2026" -> "09/2026"
  }
  const doMes = (p: string) => regra.programacaoDoMes?.[p] ?? p;
  if (numComunicado && !comunicado?.numero) numComunicado = doMes(numComunicado);
  // Secagem que atravessa o mês (ou o trimestre): vale a programação do mês do INÍCIO da curva
  // (decisão de 01/10/2026); o aviso lembra que o operador pode trocar se precisar.
  // AQF começa e termina no mesmo dia (vale a data da janela HT): só a secagem atravessa o mês.
  const fimCiclo = tipo === "AQF" ? inicio : (curva.cicloFim ?? fim);
  if (numComunicado && !comunicado?.numero && inicio && fimCiclo && empresa.documento !== "comunicado" && !regra.prestadora) {
    const periodo = (data: string) => {
      const [, mes, ano] = data.split("/");
      return regra.programacaoTrimestral
        ? `${String(Math.ceil(parseInt(mes, 10) / 3)).padStart(2, "0")}/${ano}`
        : doMes(`${mes}/${ano}`);
    };
    const doInicio = numComunicado;
    const doFim = periodo(fimCiclo.data);
    if (doFim !== doInicio) {
      avisos.push(
        `O ciclo começou em ${inicio.data} e terminou em ${fimCiclo.data}: está na programação do início (${doInicio}). ` +
          `Se for lançar na ${doFim}, troque no campo do comunicado/programação.`
      );
    }
  }

  let lote = arq.lote ?? curva.lote ?? curva.ciclo;
  if (lote && regra.loteTresDigitos) lote = loteTres(lote);
  // Ciclo com 3 dígitos e lote = nº do ciclo ("16"): o lote acompanha ("016").
  if (lote && regra.cicloTresDigitos && /^\d{1,2}$/.test(lote)) lote = lote.padStart(3, "0");
  if (lote && regra.loteSemHifen) lote = lote.replace(/^(\d+)-(\d+)$/, "$1$2");
  if (regra.loteAnoSemana && inicio) lote = anoSemana(inicio.data);
  if (arq.loteInformado) {
    // Lote informado no nome do arquivo ("165 GM 1-446(833)") vale sobre as outras regras.
    lote = arq.loteInformado;
  } else if (regra.loteSequencial) {
    const ultimo = parseInt(e.ultimoLote ?? "", 10);
    if (Number.isFinite(ultimo)) lote = String(ultimo + 1);
    else {
      lote = null;
      avisos.push("Lote desta empresa: coloque no fim do nome da curva, ex.: \"165 GM 1-446(833)\", ou digite o lote.");
    }
  }

  const ano = inicio?.data.slice(6) ?? String(new Date().getFullYear());
  let numero = arq.numero ? `${arq.numero}/${ano}` : "";
  if (regra.numeroEhLote && lote) numero = lote;
  if (regra.loteEhNumero && numero) lote = numero;
  if (!numero) avisos.push("Informe o número do certificado (não veio no nome do arquivo da curva).");

  // Credenciada: tomador "Nihil", a não ser que o comunicado traga outra empresa (os dados dela vêm de
  // Cadastros > Cadastro de terceiros).
  const tomadorOutro =
    (empresa.modalidade === "Credenciada" || regra.prestadora) &&
    comunicado?.tomadorCnpj &&
    soDigitos(comunicado.tomadorCnpj) !== soDigitos(empresa.cnpj);
  const salvo = tomadorOutro ? e.tomadores?.[soDigitos(comunicado!.tomadorCnpj)] : undefined;
  if (tomadorOutro && !salvo) {
    avisos.push("O comunicado traz outro tomador: preencha endereço, telefone e e-mail dele (fica salvo para as próximas vezes).");
  }
  // Tomador escrito sem CNPJ legível: não sai "Nihil" calado.
  if ((empresa.modalidade === "Credenciada" || regra.prestadora) && comunicado?.tomadorNome && !comunicado.tomadorCnpj && !/^(nihil|n\/?a|-+)$/i.test(comunicado.tomadorNome.trim())) {
    avisos.push(`Não consegui ler o CNPJ do tomador no comunicado (“${comunicado.tomadorNome}”): o 2. saiu Nihil, preencha os dados do tomador.`);
  }

  // Filial que emite em nome da matriz (Inexport Capivari): prestador = matriz, tomador = a filial.
  const matriz = regra.prestadorCnpj
    ? (e.empresas ?? []).find((x) => soDigitos(x.cnpj) === soDigitos(regra.prestadorCnpj!))
    : undefined;
  if (regra.prestadorCnpj && !matriz) avisos.push("Não achei a matriz no cadastro: confira os dados do prestador (1.x).");
  const prestador = matriz ?? empresa;
  // Secagem com tomador próprio (Madeval -> Resimad): os dados vêm do Cadastro de terceiros.
  const secagemPara = regra.tomadorSecagemCnpj && tipo !== "AQF" && !tomadorOutro ? e.tomadores?.[soDigitos(regra.tomadorSecagemCnpj)] : undefined;
  if (regra.tomadorSecagemCnpj && tipo !== "AQF" && !tomadorOutro && !secagemPara) {
    avisos.push("A secagem desta empresa vai para um tomador fixo que não está no Cadastro de terceiros: preencha os dados do tomador (2.x).");
  }
  // Tomador fixo (Reis -> São Gabriel) ou a própria filial; sem isso, o do comunicado ou "Nihil".
  const fixo: Tomador | null = secagemPara
    ? { razao: secagemPara.razao, cnpj: secagemPara.cnpj, endereco: secagemPara.endereco ?? "", telefone: secagemPara.telefone ?? "", email: secagemPara.email ?? "" }
    : matriz
    ? { razao: empresa.razaoSocial, cnpj: empresa.cnpj, endereco: empresa.endereco ?? "", telefone: empresa.telefone ?? "", email: regra.email ?? empresa.email ?? "" }
    : regra.tomadorFixo && !tomadorOutro
      ? {
          razao: regra.tomadorFixo.razao,
          cnpj: regra.tomadorFixo.cnpj,
          endereco: regra.tomadorFixo.endereco || empresa.endereco || "",
          telefone: regra.tomadorFixo.telefone || empresa.telefone || "",
          email: regra.tomadorFixo.email || regra.email || empresa.email || "",
        }
      : null;

  if (regra.prestadora && comunicado && !comunicado.endereco) {
    avisos.push("O comunicado não traz o endereço do local do tratamento: preencha o 3.2 (o endereço do cadastro do cliente é o da sede, do 2.3).");
  }

  const valores: ValoresCertificado = {
    numero,
    razao: prestador.razaoSocial,
    cnpj: prestador.cnpj,
    crea: prestador.crea,
    endereco: snMinusculo(prestador.endereco),
    telefone: prestador.telefone,
    email: matriz ? matriz.email : (regra.email ?? empresa.email),
    regMapa: prestador.regMapa,
    tomRazao: fixo ? fixo.razao : tomadorOutro ? (salvo?.razao ?? comunicado!.tomadorNome) : "Nihil",
    tomCnpj: fixo ? fixo.cnpj : tomadorOutro ? (salvo?.cnpj ?? comunicado!.tomadorCnpj) : "Nihil",
    tomEndereco: snMinusculo(fixo ? fixo.endereco : tomadorOutro ? (salvo?.endereco ?? "") : "Nihil"),
    tomTelefone: fixo ? fixo.telefone : tomadorOutro ? (salvo?.telefone ?? "") : "Nihil",
    tomEmail: fixo ? fixo.email : tomadorOutro ? (salvo?.email ?? "") : "Nihil",
    comunicado: numComunicado,
    // Prestadora trata na casa do cliente: 3.2 é sempre o endereço do comunicado (o cliente pode ter mais de
    // um local no mesmo CNPJ); o da sede (cadastro) só vai no 2.3. Credenciada que trata em outro lugar
    // (Biolog na HL Paletes; o cadastro tem o escritório): o local do comunicado. Mesmo lugar escrito de
    // outro jeito (AGK "Sala2"): fica o do cadastro, que é o que vai nos certificados.
    enderecoTrat: snMinusculo(regra.prestadora
      ? (comunicado?.endereco ?? null)
      : empresa.modalidade === "Credenciada" && comunicado?.endereco && !mesmoLocal(comunicado.endereco, empresa.endereco)
        ? comunicado.endereco
        : empresa.endereco),
    destino: regra.destino ?? "Estoque",
    produto,
    volumes,
    quantidade,
    lote,
    ciclo: cicloDoCertificado(curva, empresa, regra),
    marcas: "Nihil",
    modalidade: tipo === "AQF" ? "AQF - HT" : tipo,
    dataInicio: inicio?.data ?? null,
    horaInicio: inicio ? horaFmt(inicio.hora) : null,
    dataFim: fim?.data ?? null,
    horaFim: fim ? horaFmt(fim.hora) : null,
    temperatura,
    // Município - UF do local do tratamento (3.2); prestadora: o do cliente (Mann móvel: o dela, Curitiba - PR).
    local:
      regra.localEmissao ||
      localDoEndereco(regra.prestadora && !regra.localDoPrestador ? (comunicado?.endereco ?? salvo?.endereco ?? null) : null) ||
      localDoEndereco(empresa.endereco),
  };
  return { modelo, valores, avisos, inicio, duracaoTexto };
}
