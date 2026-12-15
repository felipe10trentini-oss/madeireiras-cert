// Leitura do certificado mestre já emitido (PDF do SEI) — base do certificado desdobrado — e do
// PDF do Demonstrativo de Rastreabilidade (DR) — base do consolidado. Os rótulos variam de
// numeração entre os modelos (cadastrada 2.x, credenciada 3.x), então a busca é pelo texto.

export interface CertificadoMestre {
  numero: string | null; // "089/2026"
  processo: string | null; // processo SEI do mestre (rodapé): "21034.033948/2026-71"
  razao: string | null;
  cnpj: string | null;
  crea: string | null;
  endereco: string | null;
  telefone: string | null;
  email: string | null;
  regMapa: string | null;
  comunicado: string | null;
  enderecoTrat: string | null;
  destino: string | null;
  produto: string | null;
  volumes: string | null;
  quantidade: string | null;
  lote: string | null;
  ciclo: string | null;
  modalidade: string | null; // texto do certificado: "...: ar quente forçado: AQF - HT"
  dataInicio: string | null;
  horaInicio: string | null;
  dataFim: string | null;
  horaFim: string | null;
  temperatura: string | null; // "56°C / Duração: 32 min"
  local: string | null;
}

/** Texto do PDF numa linha só, sem as quebras do layout (que cortam rótulos ao meio). */
function achatar(texto: string): string {
  return texto
    .replace(/-- \d+ of \d+ --/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Onde o valor de um campo termina: no próximo rótulo numerado ("3.7. Número"), na seção seguinte
// ("4. Local de emissão") ou no rodapé do SEI.
const FIM = /\s(?:\d{1,2}\.\d{1,2}\.?\s+[A-ZÁÉÍÓÚÂÊÔÇ]|\d\.\s+(?:Local|Dados)|Certificado\s*-?\s*TFQ|-\s*DECLARO|Obs:)/;

function campo(t: string, rotulo: RegExp, desde = 0): string | null {
  const m = rotulo.exec(t.slice(desde));
  if (!m) return null;
  const ini = desde + m.index + m[0].length;
  const resto = t.slice(ini);
  const f = FIM.exec(resto);
  const v = (f ? resto.slice(0, f.index) : resto.slice(0, 300)).trim();
  return v || null;
}

export function lerCertificadoMestre(texto: string): CertificadoMestre | null {
  const t = achatar(texto);
  // Modelo antigo, da própria empresa, em português/inglês (Pinustan até jan/2025): "No DO LOTE/LOT NUMBER".
  if (/DESCRIPTION OF THE CONSIGNMENT/i.test(t) && !/Quarenten[áa]rios:/i.test(t)) return lerMestreBilingue(texto);
  // "089/2026" ou, na Pinustan, o próprio lote ("11-298").
  // Mestre retificado: "174/2025 - Retificado" ou "055/2026-Retificado" -> "174/2025-Retificado"
  // (o desdobrado fica "174/2025-Retificado-36"); "Retificado2" mantém o número. O "1." depois é a seção.
  const mNum = t.match(/Quarenten[áa]rios:\s*(\d[\w./-]*?)(\s*[-–]?\s*Retificad[oa](?:[-\s]?(\d+)(?!\s*\.))?)?(?=\s|$)/i);
  const numero = mNum ? `${mNum[1]}${mNum[2] ? `-Retificado${mNum[3] ?? ""}` : ""}` : null;
  if (!numero && !/Certificado de Tratamento Fitossanit/i.test(t)) return null;
  // Seção do tomador e do tratamento começam depois dos dados da empresa.
  const iTrat = Math.max(0, t.search(/Dados do Tratamento Fitossanit/i));
  // O PDF às vezes corta o ano ("02/09/202"): completa com o ano do número ou de outra data.
  const ano = t.match(/\d{1,2}\/\d{1,2}\/(\d{4})/)?.[1] ?? numero?.match(/\/(\d{4})/)?.[1] ?? null;
  const datas = (rotulo: RegExp) => {
    const m = campo(t, rotulo, iTrat)?.match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
    if (!m) return null;
    const a = m[3].length === 4 ? m[3] : (ano ?? m[3]);
    return `${m[1].padStart(2, "0")}/${m[2].padStart(2, "0")}/${a}`;
  };
  // "15h31" (sem o "m") também vale.
  const hora = (rotulo: RegExp) => campo(t, rotulo, iTrat)?.match(/(\d{2}h\d{2})m?/)?.[1]?.concat("m") ?? null;
  return {
    numero,
    processo: t.match(/Certificado TFQ[^()]*\(\d+\)\s*SEI\s*(\d{5}\.\d{6}\/\d{4}-\d{2})/i)?.[1] ?? t.match(/Processo nº\s*(\d{5}\.\d{6}\/\d{4}-\d{2})/i)?.[1] ?? null,
    razao: campo(t, /Raz[ãa]o social:/i),
    cnpj: t.match(/CNPJ:\s*(\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})/i)?.[1] ?? null,
    crea: campo(t, /registro no CREA:/i),
    endereco: campo(t, /\d\.\d\.\s*Endere[çc]o(?: completo com CEP)?:/i),
    telefone: campo(t, /Telefone:/i),
    email: campo(t, /Endere[çc]o\s+eletr[ôo]nico:/i),
    regMapa: campo(t, /junto ao MAPA:/i),
    comunicado: campo(t, /Comunicado de Tratamento:/i, iTrat),
    enderecoTrat: campo(t, /realizado o tratamento fitossanit[áa]rio com fins quarenten[áa]rios:/i, iTrat),
    destino: campo(t, /Destino:/i, iTrat),
    produto: campo(t, /Descri[çc][ãa]o do produto:/i, iTrat),
    volumes: campo(t, /descri[çc][ãa]o dos volumes:/i, iTrat),
    quantidade: campo(t, /Quantidade de produto tratado:/i, iTrat),
    lote: campo(t, /N[úu]mero do lote:/i, iTrat),
    ciclo: campo(t, /Ciclo de Tratamento:/i, iTrat),
    modalidade: campo(t, /Modalidade de Tratamento:/i, iTrat),
    dataInicio: datas(/Data d[eo] in[íi]cio do tratamento:/i),
    horaInicio: hora(/Hor[áa]rio do in[íi]cio do tratamento:/i),
    dataFim: datas(/Data do t[ée]rmino do tratamento:/i),
    horaFim: hora(/Hor[áa]rio do t[ée]rmino do tratamento:/i),
    temperatura: campo(t, /\d\.\d{1,2}\.\s*Temperatura:/i, iTrat),
    local: campo(t, /Local de emiss[ãa]o:/i, iTrat),
  };
}

/** "BOCAIÚVA DO SUL" -> "Bocaiúva do Sul". */
function nomeProprio(x: string): string {
  return x.toLowerCase().replace(/(^|[\s/-])(\p{L})/gu, (m, sep, l) => sep + l.toUpperCase()).replace(/\b(D[aeo]s?|E)\b/g, (w) => w.toLowerCase());
}

/** Primeira letra maiúscula, resto minúsculo: "MADEIRA REFLORESTADA DE PINUS" -> "Madeira reflorestada de pinus". */
const frase = (x: string) => (x ? x[0].toUpperCase() + x.slice(1).toLowerCase() : x);

/**
 * Certificado antigo, emitido no modelo da própria empresa (português/inglês, rótulos "QUANTIDADE/QUANTITY:",
 * tabela "KD 56°C 08/09/2023 / 11h55m 11/09/2023 / 06h10m 66h15m" e o número no pé: "Nº 3;133").
 * Sem processo SEI. O lote é câmara-ciclo, tirado do código do ciclo (UR030133PR… -> "3-133").
 */
function lerMestreBilingue(texto: string): CertificadoMestre | null {
  const t = achatar(texto);
  const linhas = texto.split(/\r?\n/).map((l) => l.replace(/\s+/g, " ").trim());
  const valor = (re: RegExp) => {
    const m = re.exec(t);
    return m ? m[1].trim() : null;
  };
  const nNum = t.match(/N[º°o]\s*(\d{1,3}\s*[;,\-–/]\s*\d{1,4})(?=\s|$)/g)?.pop();
  const numBruto = nNum?.replace(/^N[º°o]\s*/, "").replace(/\s+/g, "") ?? null;
  const numero = numBruto ? numBruto.replace(/[;,–]/g, "-") : null;
  const ciclo = t.match(/\b(UR\d{6}[A-Z]{2}\d{5,6})\b/)?.[1] ?? null;
  const mc = ciclo?.match(/^UR(\d{2})(\d{4})/);
  const lote = mc ? `${+mc[1]}-${+mc[2]}` : numero;
  const linCompleta = t.match(/\b(KD|HT|AQF)\s+(\d{2,3})\s*°\s*C\s+(\d{1,2}\/\d{1,2}\/\d{2,4})\s*\/?\s*(\d{1,2}h?\d{2}m?)\s+(\d{1,2}\/\d{1,2}\/\d{2,4})\s*\/?\s*(\d{1,2}h?\d{2}m?)\s+(\d+\s*h\s*\d+\s*m?|\d+\s*min|\d+\s*m\b)/i);
  const linParcial = linCompleta ? null : t.match(/\b(KD|HT|AQF)\s+(\d{2,3})\s*°\s*C\s+(\d{1,2}\/\d{1,2}\/\d{2,4})\s*\/?\s*(\d{1,2}h?\d{2}m?)\s+(\d+\s*h\s*\d+\s*m?)/i);
  // Célula do término fora da linha da tabela (no texto do PDF, vai para o fim da página): "09/08/2024 / 07h07m".
  const fimSolto = linParcial
    ? [...t.matchAll(/(\d{1,2}\/\d{1,2}\/\d{4})\s*\/\s*(\d{1,2}h?\d{2}m?)/g)].find((x) => x.index !== t.indexOf(linParcial[3]) && x[1] + x[2] !== linParcial[3] + linParcial[4])
    : null;
  const lin: (string | undefined)[] | null = linCompleta ?? (linParcial ? [linParcial[0], linParcial[1], linParcial[2], linParcial[3], linParcial[4], fimSolto?.[1], fimSolto?.[2], linParcial[5]] : null);
  const hm = (h: string | undefined) => (h ? h.replace(/^(\d{1,2})h?(\d{2})m?$/i, (_, a, b) => `${a.padStart(2, "0")}h${b}m`) : null);
  const tipo = lin?.[1]?.toUpperCase() ?? null;
  const modalidade = tipo === "KD" ? "tratamento térmico por calor: secagem em estufa: KD" : tipo ? "tratamento térmico por calor: ar quente forçado: AQF - HT" : null;
  const com = valor(/TREATMENT NOTICE:\s*([\d./-]+)/i);
  const comunicado = com?.match(/^(\d{1,2})[./-](\d{2})$/) ? com.replace(/^(\d{1,2})[./-](\d{2})$/, (_, m, a) => `${m.padStart(2, "0")}/20${a}`) : com;
  const qtd = valor(/QUANTITY:\s*([\d.,]+\s*M\s*[³3])/i)?.replace(/\s*M\s*[³3]$/i, " m³") ?? null;
  const natureza = valor(/KIND OF PRODUCT:\s*(.*?)\s*\//i);
  // "22mm" ou "14 FARDOS 18x120x2,600mm" (aí a bitola é a primeira medida).
  const obs = valor(/REMARK:\s*(.*?)\s*LOCAL\/PLACE/i) ?? "";
  const bitola = obs.match(/(\d+(?:[.,]\d+)?)\s*x\s*\d/i)?.[1]?.concat(" mm") ?? (obs.match(/\d+(?:[.,]\d+)?\s*mm\b/gi)?.map((x) => x.replace(/\s*mm/i, " mm")).join("; ") || null);
  const iEnd = linhas.findIndex((l) => /Bairro:/i.test(l));
  const enderecoTrat = valor(/Place of Treatment:\s*(.*?)\s*OBSERVA[ÇC][ÃA]O/i);
  const localBruto = valor(/LOCAL\/PLACE:\s*(.*?)\s*[–-]\s*BRAZIL/i);
  const local = localBruto ? localBruto.split(/\s*[–-]\s*/).map((x, i) => (i ? x.toUpperCase() : nomeProprio(x))).join(" - ") : null;
  const reg = valor(/REGISTRO M\.?A\.?P\.?A\.?\s*:?\s*(BR\s*[–-]?\s*[A-Z]{2}\s*\d{4})/i);
  if (!numero && !ciclo) return null;
  return {
    numero,
    processo: null,
    razao: iEnd > 0 ? linhas[iEnd - 1] : null,
    cnpj: t.match(/CNPJ:\s*(\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})/i)?.[1] ?? null,
    crea: t.match(/Reg\.?\s*CREA:\s*(\d+)/i)?.[1] ?? null,
    endereco: enderecoTrat,
    telefone: t.match(/\(\d{2}\)\s*\d{4,5}-\d{4}/)?.[0] ?? null,
    email: t.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/)?.[0] ?? null,
    regMapa: reg ? reg.replace(/\s+/g, "").replace(/^BR[–-]?/, "BR-") : null,
    comunicado,
    enderecoTrat,
    destino: (() => { const d = valor(/DESTINATION:\s*(.*?)\s*TRANSPORTE/i); return d ? frase(d) : null; })(),
    produto: natureza ? `${frase(natureza)}${bitola ? ` ${bitola}` : ""}` : null,
    volumes: "Nihil",
    quantidade: qtd,
    lote,
    ciclo,
    modalidade,
    dataInicio: lin?.[3] ?? null,
    horaInicio: hm(lin?.[4]),
    dataFim: lin?.[5] ?? null,
    horaFim: hm(lin?.[6]),
    temperatura: lin ? `${lin[2]} °C / Duração: ${(lin[7] ?? "").replace(/(\d)\s*h\s*(\d)/i, "$1h$2").replace(/^(\d+)\s*m(?:in)?$/i, "$1 min")}` : null,
    local,
  };
}

// ---------- DR (Demonstrativo de Rastreabilidade) ----------

export interface LinhaDR {
  processo: string;
  ciclo: string;
  certificado: string;
  lote: string;
  dataInicio: string;
  horaInicio: string;
  dataFim: string;
  horaFim: string;
  tipo: string; // KD | HT
  umidade: string;
  temperatura: string;
  duracao: string;
}

export interface DemonstrativoRastreabilidade {
  numero: string | null; // "2026/389-C"
  empresa: string | null;
  cnpj: string | null;
  crea: string | null;
  telefone: string | null;
  endereco: string | null;
  email: string | null;
  regMapa: string | null;
  linhas: LinhaDR[];
}

export function lerDR(texto: string): DemonstrativoRastreabilidade | null {
  const t = achatar(texto);
  if (!/DEMONSTRATIVO DE RASTREABILIDADE/i.test(t)) return null;
  // "21034.032577/2026-19 UR061006PR190826 623/2026 6-1006 19/08/2026 22h24m 21/08/202 00h58m KD 18% 71 26h34m"
  // Linha: processo, depois 1 a 4 colunas de identificação (ciclo, nº do mestre, lote… — a
  // Pinustan não tem a do mestre, porque o nº do certificado é o próprio lote), datas/horários,
  // KD|HT|AQF, umidade e temperatura (a Explotec inverte a ordem) e duração. O processo pode vir
  // "Nihil" (Artemobili).
  // A duração pode faltar na linha: na DR da MD a coluna cai na 2ª página do PDF ("Duração do tratamento
  // 00h32m 00h32m …" depois das linhas). Sem o lookahead, o "\d+" pegava o começo do processo da linha
  // seguinte ("21050") e as outras linhas sumiam (consolidado 2026/083-C só com o 1º ciclo).
  const re =
    /(\d{5}\.\d{6}\/\d{4}-\d{2}|Nihil)((?:\s+(?!\d{1,2}\/\d{1,2}\/\d{2,4}\s)\S+){1,4})\s+(\d{1,2}\/\d{1,2}\/\d{2,4})\s+(\d{2}h\d{2}m)\s+(\d{1,2}\/\d{1,2}\/\d{2,4})\s+(\d{2}h\d{2}m)\s+(KD|HT|AQF)\s+(\S+)\s+(\S+)(?:\s+(\d+h\d+m(?:in)?|\d+(?![\d.\/])))?/gi;
  const duracoesSoltas = t.match(/Dura[çc][ãa]o do\s+tratamento\s+((?:\d+h\d+m(?:in)?\s*)+)/i)?.[1].match(/\d+h\d+m(?:in)?/gi) ?? [];
  const linhas: LinhaDR[] = [...t.matchAll(re)].map((m, i) => {
    const tempPrimeiro = /^\d+(?:[.,]\d+)?$/.test(m[8]) && !/^\d+(?:[.,]\d+)?$/.test(m[9]);
    const [umidade, temperatura] = tempPrimeiro ? [m[9], m[8]] : [m[8], m[9]];
    const ids = m[2].trim().split(/\s+/).filter((x) => x !== "-");
    const certificado = ids.find((x) => /^\d{1,4}\/\d{4}(?:-\w+)?$/.test(x)) ?? null;
    const ciclo = ids.find((x) => /^UR\w+$/i.test(x)) ?? ids[0];
    const lote = [...ids].reverse().find((x) => x !== certificado && x !== ciclo) ?? ids[ids.length - 1];
    return {
      processo: m[1],
      ciclo,
      certificado: certificado ?? lote,
      lote,
      dataInicio: m[3],
      horaInicio: m[4],
      dataFim: m[5],
      horaFim: m[6],
      tipo: m[7].toUpperCase(),
      umidade,
      temperatura,
      duracao: m[10] ?? duracoesSoltas[i] ?? "",
    };
  });
  return {
    // Também a DR bilíngue: "Consolidado / Consolidated Treatment Certificate Number:", "Endereço / Address:".
    // Há DRs com o rótulo digitado errado ("Consoliddo", "Desdobrado"): vale o "AAAA/NNN-C".
    numero:
      t.match(/Certificado de Tratamento Consolidado(?:\s*\/[^:]*)?:\s*(\d{4}\/\d{1,4}-C)/i)?.[1] ??
      t.match(/Certificate Number:\s*(\d{4}\/\d{1,4}-C)\b/i)?.[1] ??
      t.match(/Certificado de Tratamento[^:]{0,40}:\s*(\d{4}\/\d{1,4}-C)\b/i)?.[1] ??
      null,
    empresa: t.match(/Empresa(?:\s*\/\s*Corporate name)?:\s*(.+?)\s+Cnpj:/i)?.[1] ?? null,
    cnpj: t.match(/Cnpj:\s*(\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})/i)?.[1] ?? null,
    crea: t.match(/CREA:\s*(.+?)\s+Telefone/i)?.[1] ?? null,
    telefone: t.match(/Telefone(?:\s*\/\s*Telephone)?:\s*(.+?)\s+Endere[çc]o/i)?.[1] ?? null,
    endereco: t.match(/Endere[çc]o(?:\s*\/\s*Address)?:\s*(.+?)\s+E-mail:/i)?.[1] ?? null,
    email: t.match(/E-mail:\s*(\S+)/i)?.[1] ?? null,
    regMapa: t.match(/Registro MAPA(?:\s*\/\s*MAPA Registration)?:\s*(\S+)/i)?.[1] ?? null,
    linhas,
  };
}
