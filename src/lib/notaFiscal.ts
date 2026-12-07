// Leitura do DANFE (PDF da nota fiscal de venda): destinatário, itens e os lotes da observação
// ("421 UN LOTE/UR 716, 229 UN LOTE/UR 717"). Base da declaração de tratamento da LG.

export interface ItemNota {
  descricao: string;
  quantidade: number;
  unidade: string;
}

export interface LoteNota {
  lote: string;
  quantidade: number | null;
}

export interface NotaFiscal {
  numero: string | null;
  emissao: string | null;
  destinatario: {
    razao: string | null;
    cnpj: string | null;
    endereco: string | null;
    bairro: string | null;
    cep: string | null;
    municipio: string | null;
    uf: string | null;
  };
  itens: ItemNota[];
  lotes: LoteNota[];
  observacao: string | null;
  /** Quem emitiu a nota (o cliente da Mann Unidade Volante é o exportador). */
  emitente?: { razao: string | null; cnpj: string | null };
  /** Ciclos escritos na nota ("CICLO MANN 0249" na observação ou na descrição do item). */
  ciclos?: string[];
  /** Lote mês/ano da remessa ("LOTE 10/26", "LOTES 09/26 E 10/26") — Pinustan. */
  loteRemessa?: string | null;
  /** Quantidade de cada ciclo escrita na nota ("200 - PALLETS … - CICLO: 1013" -> { "1013": "200 paletes" }). */
  qtdPorCiclo?: Record<string, string>;
}

/**
 * Quantidade por ciclo na observação, uma linha por ciclo (Paletes Maringá): "200 - PALLETS DE MADEIRA COM
 * TRATAMENTO HT - CICLO: 1013 - CERTIFICADO: 444/2026".
 */
export function quantidadesPorCiclo(texto: string): Record<string, string> {
  const out: Record<string, string> = {};
  // Para cada "CICLO: 1013", o "200 - PALLETS…" logo antes dele (depois do ciclo anterior); a observação pode
  // vir numa linha só, então o "444/2026" do certificado anterior não pode ser tomado pela quantidade.
  let desde = 0;
  for (const m of texto.matchAll(/\bCICLO\s*(?:N[º°o.]*)?\s*:?\s*(\d{1,5})\b/gi)) {
    const trecho = texto.slice(desde, m.index);
    desde = m.index! + m[0].length;
    const q = [...trecho.matchAll(/(?<![\d.,/])(\d[\d.]*)\s*(?:UN\.?|UNID\.?|unidades?)?\s*[-–]\s*([A-Za-zÀ-ú][^-–]*)/g)].pop();
    const c = String(parseInt(m[1], 10));
    if (!q || out[c] || !+q[1].replace(/\./g, "")) continue;
    const d = q[2].toLowerCase();
    const unidade = /pal+et/.test(d) ? "paletes" : /kit/.test(d) ? "kits" : /caixa/.test(d) ? "caixas" : /engradad/.test(d) ? "engradados" : "unidades";
    out[c] = `${q[1].replace(/\./g, "")} ${unidade}`;
  }
  return out;
}

/** "LOTE 10/26", "LOTE: 09/26 E 10/26", "LOTES 09/26, 10/26" -> "10/26" / "09/26 e 10/26" (só mês/ano). */
export function loteMesAno(texto: string): string | null {
  const m = texto.match(/\bLOTES?\s*(?:N[º°o.]*)?\s*:?\s*(\d{2}\/\d{2}(?:\s*(?:\be\b|,|;|&)\s*\d{2}\/\d{2})*)(?!\d|\/\d)/i);
  if (!m) return null;
  const ls = m[1].split(/\s*(?:\be\b|,|;|&)\s*/i).filter(Boolean);
  return ls.length > 1 ? `${ls.slice(0, -1).join(", ")} e ${ls[ls.length - 1]}` : ls[0];
}

const num = (s: string) => parseFloat(s.replace(/\./g, "").replace(",", "."));

/** Valor logo abaixo do rótulo do DANFE ("RAZÃO SOCIAL\nBRF S.A."). */
function abaixo(t: string, rotulo: RegExp): string | null {
  const m = t.match(new RegExp(`${rotulo.source}\\s*\\n([^\\n]+)`, "i"));
  const v = m?.[1].replace(/\s+-\s*\.?\s*$/, "").trim();
  return v || null;
}

/**
 * Lotes da observação: "600 UN LOTE/UR 715", "421 UN LOTE/UR 716, 229 UN LOTE/UR 717", "LOTE/UR 715/716",
 * e com o tipo do palete no meio (LG, dez/2026): "300 UN PLES -LOTE/UR 839".
 */
export function lotesDaObservacao(obs: string): LoteNota[] {
  const out: LoteNota[] = [];
  const re = /(?:(\d[\d.]*)\s*UN\.?\s*(?:(?!LOTE)[A-Z][A-Z0-9]{1,10}\s*)?-?\s*)?LOTES?\s*\/?\s*(?:UR)?\s*:?\s*(\d+(?:\s*(?:\/|\be\b|;)\s*\d+)*)/gi;
  for (const m of obs.matchAll(re)) {
    // "lote:10/26" (Pinustan) é mês/ano, não os lotes 10 e 26: fica para o loteMesAno.
    const mesAno = m[2].trim().match(/^(\d{2})\s*\/\s*(\d{2})$/);
    const anoAtual = new Date().getFullYear() % 100;
    if (mesAno && +mesAno[1] >= 1 && +mesAno[1] <= 12 && Math.abs(+mesAno[2] - anoAtual) <= 1 && !m[1]) continue;
    const lotes = m[2].split(/\s*(?:\/|\be\b|;)\s*/i).filter(Boolean);
    const q = m[1] ? num(m[1]) : null;
    for (const l of lotes) out.push({ lote: String(parseInt(l, 10)), quantidade: lotes.length === 1 ? q : null });
  }
  return out;
}

/**
 * Nº da nota pela chave de acesso (44 dígitos: UF, AAMM, CNPJ, modelo 55, série, nº com 9 dígitos…),
 * quando o DANFE não traz "Nº 27905 Série" (Madeico: "000.027.905").
 */
function numeroDaChave(plano: string): string | null {
  for (const m of plano.matchAll(/\b(?:\d{4}\s?){10}\d{4}\b/g)) {
    const c = m[0].replace(/\s/g, "");
    if (c.length === 44 && c.slice(20, 22) === "55") return String(parseInt(c.slice(25, 34), 10));
  }
  return null;
}

export function lerNotaFiscal(texto: string): NotaFiscal | null {
  const t = texto.replace(/[ \t]+/g, " ");
  // Print de um pedaço do DANFE (só o quadro do destinatário) também é nota.
  if (!/DANFE|NF-e|DESTINAT[ÁA]RIO\s*\/\s*REMETENTE/i.test(t)) return null;
  // O 1º "RAZÃO SOCIAL" sozinho na linha é o do destinatário (o do transportador vem com "FRETE").
  const iDest = t.search(/DESTINAT[ÁA]RIO\s*\/\s*REMETENTE/i);
  const dest = iDest >= 0 ? t.slice(iDest) : t;
  // Print/foto (OCR): os rótulos saem tortos ("CNP) / CPF") e o nome pode nem ter rótulo; a linha do
  // destinatário é a 1ª com CNPJ depois de "DESTINATÁRIO": o nome antes do CNPJ.
  const linhaCnpj = iDest >= 0 ? dest.split("\n").slice(1).find((l) => /\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/.test(l)) : undefined;
  const mOcr = linhaCnpj?.match(/^(.*?)\s*(\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})/);
  const razaoOcr = mOcr?.[1].replace(/^[^A-ZÀ-Ú]+/, "").replace(/[\s|:;,.-]+$/, "").trim();
  const ocr = { razao: razaoOcr && /[A-ZÀ-Ú]{3,}.*\s.*[A-ZÀ-Ú]{2,}/.test(razaoOcr) ? razaoOcr : null, cnpj: mOcr?.[2] ?? null };
  const plano = t.replace(/\s+/g, " ");
  const obs =
    plano.match(/Inf\. Contribuinte:\s*([\s\S]*?)(?:\s*Trib aprox|\s*RESERVADO AO FISCO|$)/i)?.[1]?.trim() ||
    plano.match(/INFORMA[ÇC][ÕO]ES COMPLEMENTARES\s*([\s\S]*?)RESERVADO AO FISCO/i)?.[1]?.trim() ||
    // Madeico: os rótulos "INFORMAÇÕES COMPLEMENTARES RESERVADO AO FISCO" juntos e o texto depois do quadro do ISSQN.
    plano.match(/INFORMA[ÇC][ÕO]ES COMPLEMENTARES\s+RESERVADO AO FISCO\s+(?:.*C[ÁA]LCULO DO ISSQN\s*)?([\s\S]+)$/i)?.[1]?.replace(/\s*--\s*\d+ of \d+\s*--\s*$/, "").trim() ||
    null;

  // Itens: "141 PALLET MADEIRA 980X1170X135MM ME PLES02 44152000 000 6.101 UN 650,00 37,68 …"
  const iItens = plano.search(/DESCRI[ÇC][ÃA]O DO PRODUTO\s*\/\s*SERVI[ÇC]O/i);
  const blocoItens = iItens >= 0 ? plano.slice(iItens).replace(/^.*?IPI\s+ALIQ\.\s+ICMS\s+ALIQ\.\s+IPI\s*/i, "") : "";
  const itens: ItemNota[] = [];
  for (const m of blocoItens.matchAll(/(?:^|\s)\d{1,8}\s+(.+?)\s+(\d{8})\s+\d{3}\s+\d\.\d{3}\s+([A-Z]{1,4}\.?)\s+([\d.]+,\d{2,4})/g)) {
    itens.push({ descricao: m[1].replace(/\s*\|\s*/g, " ").trim(), quantidade: num(m[4]), unidade: m[3].replace(".", "") });
  }
  // Outro layout: código, NCM, CST, CFOP (sem ponto), unidade, quantidade… e a descrição no fim da linha
  // ("2940-014 44152000 051 5101 PC 100,0000 68,33 … 19.50 Pallet 1000 x 1200 HT Ped 4551417535").
  // Madeico: NCM, CST, CFOP, unidade, valor unitário, valor total… e, depois dos tabs, a descrição, o
  // código e a quantidade no fim ("44152000 051 5101 PC 63,1100 7.573,20 … 0 %\tPALETE … HT\t0864-01 120").
  // Vale só se quantidade x unitário = total.
  if (!itens.length) {
    for (const l of texto.split("\n")) {
      const m = l.match(/\b\d{8}\s+\d{3}\s+\d{4}\s+([A-Z]{1,4})\.?\s+([\d.]+,\d{2,4})\s+([\d.]+,\d{2})\s.*?\t\s*(.+?)\s*\t\s*\S+\s+(\d[\d.]*(?:,\d+)?)\s*$/);
      if (m && Math.abs(num(m[5]) * num(m[2]) - num(m[3])) < 0.05) itens.push({ descricao: m[4].trim(), quantidade: num(m[5]), unidade: m[1] });
    }
  }
  // Paletes Maringá: NCM, CST, unidade, quantidade, unitário, total… e a descrição na linha de baixo
  // ("57 44152000 000 qt 400 49,0000 19.600,00 19,5 0 5102 …" ↵ "PALLET DE MADEIRA C/ TRATAMENTO HT …").
  // Vale só se quantidade x unitário = total.
  if (!itens.length) {
    const ls = texto.split("\n");
    ls.forEach((l, i) => {
      const m = l.match(/\b\d{8}\s+\d{3}\s+([A-Za-z]{1,4})\.?\s+(\d[\d.]*(?:,\d+)?)\s+([\d.]+,\d{2,4})\s+([\d.]+,\d{2})\b/);
      if (m && Math.abs(num(m[2]) * num(m[3]) - num(m[4])) < 0.05) {
        const desc = (ls[i + 1] ?? "").replace(/\s*-\s*$/, "").trim();
        itens.push({ descricao: desc, quantidade: num(m[2]), unidade: m[1].toUpperCase() });
      }
    });
  }
  // Pinustan: código com pontos e NCM com pontos ("4.2.0005 PALLET 1000X1200MM Pedido Cliente: …/10 OC: …
  // 4415.20.00 051 5101 PC 600,0000 59,1600 35.496,00 …"). Vale só se quantidade x unitário = total.
  if (!itens.length) {
    const re = /(?:^|\s)\d[\d.-]{0,14}\s+(.+?)\s+\d{4}\.\d{2}\.\d{2}\s+\d{3}\s+\d\.?\d{3}\s+([A-Z]{1,4})\.?\s+([\d.]+,\d{2,4})\s+([\d.]+,\d{2,4})\s+([\d.]+,\d{2})\b/g;
    for (const m of (blocoItens || plano).matchAll(re)) {
      if (Math.abs(num(m[3]) * num(m[4]) - num(m[5])) < 0.05)
        itens.push({ descricao: m[1].replace(/\bOC\s*:\s*\d+\s*/gi, "").replace(/\s+Pedido Cliente\s*:.*$/i, "").trim(), quantidade: num(m[3]), unidade: m[2] });
    }
  }
  // V&R (Simples Nacional, CSOSN com 4 dígitos): descrição, tab, código, NCM, CSOSN, CFOP, unidade,
  // quantidade, unitário, total ("PALETE MADEIRA PINUS , FACE UNICA ;\tXWDNPAL100120I 44152000 0101 5101
  // PC 200 146,05 29.210,00 …"). Vale só se quantidade x unitário = total.
  if (!itens.length) {
    for (const l of texto.split("\n")) {
      const m = l.match(/^(.+?)\s*\t\s*\S+\s+\d{8}\s+\d{4}\s+\d{4}\s+([A-Z]{1,4})\.?\s+(\d[\d.]*(?:,\d+)?)\s+([\d.]+,\d{2,4})\s+([\d.]+,\d{2})\b/);
      if (m && Math.abs(num(m[3]) * num(m[4]) - num(m[5])) < 0.05) itens.push({ descricao: m[1].replace(/[\s;,]+$/, "").trim(), quantidade: num(m[3]), unidade: m[2] });
    }
  }
  // Layout da reforma tributária (LG, dez/2026: colunas de IBS/CBS): cada item em várias linhas —
  // descrição ("PALLET MADEIRA 980X1170X135MM ME" ↵ "PLES02"), "[CÓD 141] [NCM 44152000] …", "CST… 000",
  // "CFOP.. 6101 300,00" (a quantidade) e "[UN] 37,68 11.304,00" (unidade, unitário, total). Vale só se
  // quantidade x unitário = total. O "[UN]" às vezes fica sozinho na linha, com unitário e total na de baixo
  // ("[UN]" ↵ "51,75 39.019,50 ICMS…", NF 6983), ou no fim da linha do CFOP.
  if (!itens.length) {
    const ls = texto.split("\n").map((l) => l.replace(/[ \t]+/g, " ").trim());
    let inicio = 0;
    ls.forEach((l, i) => {
      // Fim do item anterior (última linha dos tributos) ou o cabeçalho da tabela.
      if (/^IBS MUN\b/i.test(l) || /VLR\s+UNIT/i.test(l)) inicio = i + 1;
      const q = l.match(/^CFOP\.*\s*\d\.?\d{3}\s+(\d[\d.]*,\d{2,4})(?:\s+(\[[A-Z]{1,4}\]))?$/i);
      const seguinte = `${q?.[2] ?? ""} ${ls[i + 1] ?? ""} ${/^\[[A-Z]{1,4}\]$/i.test(ls[i + 1] ?? "") ? (ls[i + 2] ?? "") : ""}`.trim();
      const v = q && seguinte.match(/^\[([A-Z]{1,4})\]\s+([\d.]+,\d{2,10})\s+([\d.]+,\d{2})\b/i);
      if (!q || !v || Math.abs(num(q[1]) * num(v[2]) - num(v[3])) >= 0.05) return;
      const iCod = ls.slice(inicio, i).findIndex((x) => /^\[C[ÓO]D\b/i.test(x));
      const desc = ls.slice(inicio, iCod >= 0 ? inicio + iCod : i).filter((x) => x && !/^(CST|DESCRI[ÇC][ÃA]O DO PRODUTO)\b/i.test(x)).join(" ");
      itens.push({ descricao: desc.trim(), quantidade: num(q[1]), unidade: v[1].toUpperCase() });
      inicio = i + 2;
    });
  }
  if (!itens.length) {
    for (const l of t.split("\n")) {
      const m = l.match(/\b(\d{8})\s+\d{3}\s+\d{4}\s+([A-Z]{1,4})\.?\s+([\d.]+,\d{2,4})\s+((?:[\d.,]+\s+)*)(.*)$/);
      if (m && m[5].trim()) itens.push({ descricao: m[5].trim(), quantidade: num(m[3]), unidade: m[2] });
    }
  }

  return {
    numero: plano.match(/N[º°o]\.?:?\s*(\d{1,9})\s+S[ée]rie/i)?.[1] ?? numeroDaChave(plano),
    emissao:
      // No print (OCR) a linha de baixo traz nome, CNPJ e data juntos: fica só a data.
      // Embaixo do rótulo pode vir outro rótulo ("DATA DE SAÍDA/ENTRADA", V&R): aí vale a 1ª data depois dele.
      ((v) => (v && /\d{2}\/\d{2}\/\d{4}/.test(v) ? v.match(/\d{2}\/\d{2}\/\d{4}/)![0] : v && /^DATA\b/i.test(v) ? null : v))(abaixo(dest, /DATA D[AE] EMISS[ÃA]O/)) ??
      plano.match(/Emiss[ãa]o:\s*(\d{2}\/\d{2}\/\d{4})/i)?.[1] ??
      // "DATA EMISSÃO\nDATA ENTRADA/SAIDA\n26/10/2026": a 1ª data depois do rótulo.
      dest.match(/DATA\s+(?:DE\s+)?EMISS[ÃA]O[\s\S]{0,120}?(\d{2}\/\d{2}\/\d{4})/i)?.[1] ??
      null,
    destinatario: {
      // Código da filial colado no fim do nome ("COMPANHIA PROVIDENCIA INDUSTRIA E COMERCIO 201", Pinustan) sai.
      // Nome e CNPJ na mesma linha ("IMIFABI TALCO S/A 24.809.672/0001-00", V&R): o CNPJ sai do nome.
      razao: ((r) => (r && !/CNP[J)]|CPF|DATA DE/i.test(r) ? r.replace(/\s+\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$/, "").replace(/\s+\d{1,4}$/, "") : (ocr.razao ?? r)))(abaixo(dest, /RAZ[ÃA]O SOCIAL(?! FRETE)/)),
      cnpj:
        ((c) => (c && /\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/.test(c) ? c : null))(abaixo(dest, /CNPJ\s*\/\s*CPF/)) ??
        abaixo(dest, /RAZ[ÃA]O SOCIAL(?! FRETE)/)?.match(/\s(\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})$/)?.[1] ??
        abaixo(dest, /CNPJ\s*\/\s*CPF/) ??
        ocr.cnpj,
      endereco: abaixo(dest, /ENDERE[ÇC]O/),
      bairro: abaixo(dest, /BAIRRO\s*\/\s*DISTRITO/),
      cep: abaixo(dest, /\bCEP/),
      municipio: abaixo(dest, /MUNIC[ÍI]PIO/),
      uf: abaixo(dest, /\bUF/)?.match(/^[A-Z]{2}$/)?.[0] ?? null,
    },
    itens,
    lotes: obs ? lotesDaObservacao(obs) : [],
    observacao: obs,
    emitente: { razao: plano.match(/RECEBEMOS DE\s+(.+?)\s+OS PRODUTOS/i)?.[1]?.trim() ?? null, cnpj: null },
    // Ciclo na observação/itens; o código da curva (UR…) vale em qualquer lugar da nota (a Maxi escreve
    // "CICLO DE TRATAMENTO SKIDS UR010164SC180826" nos dados adicionais).
    qtdPorCiclo: quantidadesPorCiclo(obs ?? ""),
    ciclos: [...new Set([...ciclosDoTexto(`${obs ?? ""} ${itens.map((i) => i.descricao).join(" ")}`), ...(plano.match(/\bUR\d{6}[A-Z]{2}\d{6}\b/g) ?? [])])],
    loteRemessa: loteMesAno(`${obs ?? ""} ${itens.map((i) => i.descricao).join(" ")}`) ?? loteMesAno(plano),
  };
}

export interface CartaCorrecao {
  numeroNf: string | null; // "6317" (sem os zeros da frente)
  chave: string | null; // chave de acesso da NF (44 dígitos)
  sequencia: string | null; // nº da correção
  correcao: string;
  lotes: LoteNota[];
}

/**
 * Carta de Correção Eletrônica (DACCe) da nota: o texto da correção ("650 UN LOTE/UR 720") troca os
 * lotes da nota. O texto vem entre o quadro de condições de uso e "DESCRIÇÃO DA CORREÇÃO".
 */
export function lerCartaCorrecao(texto: string): CartaCorrecao | null {
  if (!/Carta de Corre[çc][ãa]o|DACCe/i.test(texto)) return null;
  const t = texto.replace(/[ \t]+/g, " ");
  const numero = t.match(/N[º°o]\.?\s*0*(\d{1,9})\s*\n\s*S[ée]rie/i)?.[1] ?? t.match(/N[º°o]\.?\s*0*(\d{1,9})/i)?.[1] ?? null;
  const chave = t.replace(/\s+/g, " ").match(/((?:\d{4}\s?){11})/)?.[1].replace(/\s/g, "") ?? null;
  // Linhas que não são o modelo fixo do DACCe = a correção.
  const fixo =
    /^(N[º°o]|S[ée]rie|PROTOCOLO|CHAVE|CNPJ|DACCe|Documento Auxiliar|Carta de Corre|A Carta de Corre|de erro ocorrido|I+ ?-|presta[çc][ãa]o|III|CONDI[ÇC][ÕO]ES|DESCRI[ÇC][ÃA]O DA CORRE|N[ÚU]MERO CORRE|DATA E HORA|--|\d{4} \d{4} \d{4}|\d{14,}$|\d{12,} - \d{2}\/)/i;
  const linhas = t.split("\n").map((l) => l.trim()).filter((l) => l && !fixo.test(l));
  const correcao = linhas.join(" ").trim();
  return {
    numeroNf: numero ? String(parseInt(numero, 10)) : null,
    chave: chave && chave.length === 44 ? chave : null,
    sequencia: t.match(/N[ÚU]MERO CORRE[ÇC][ÃA]O:\s*(\d+)/i)?.[1] ?? null,
    correcao,
    lotes: lotesDaObservacao(correcao),
  };
}

/** Ciclos escritos no texto: "CICLO MANN 0249", "Ciclo 249", "CICLO: 870" (sem os zeros da frente). */
export function ciclosDoTexto(texto: string): string[] {
  const out: string[] = [];
  for (const m of texto.matchAll(/\bCICLOS?\s*(?:MANN)?\s*[:#nNº°.]*\s*(\d{1,5}(?:\s*(?:[,/e]|\be\b)\s*\d{1,5})*)/gi)) {
    for (const n of m[1].split(/\s*(?:[,/]|\be\b)\s*/)) {
      const c = String(parseInt(n, 10));
      if (n && c !== "NaN" && !out.includes(c)) out.push(c);
    }
  }
  // "Ciclo de tratamento: 2-460 / 1-180" (V&R, madeira tratada pela CHS): estufa-ciclo.
  const grupoEc = String.raw`(?:\d{1,2}\s*-\s*\d{1,5}|\d{1,5})`;
  const reTrat = new RegExp(String.raw`\bCICLOS?\s+(?:DE\s+)?TRATAMENTO\s*[:.]?\s*(${grupoEc}(?:\s*(?:[,/;]|\be\b)\s*${grupoEc})*)`, "gi");
  for (const m of texto.matchAll(reTrat)) {
    for (const grupo of m[1].split(/\s*(?:[,/;]|\be\b)\s*/)) {
      const ec = grupo.match(/^(\d{1,2})\s*-\s*(\d{1,5})$/);
      const c = ec ? `${+ec[1]}-${+ec[2]}` : String(parseInt(grupo, 10));
      if (c && !c.includes("NaN") && !out.includes(c)) out.push(c);
    }
  }
  // "MATERIAL TRATADO REFERENTE A UR: 553-573" (Madeico): os ciclos 553 e 573. "ur:02-329/03-302/01-655"
  // (Pinustan): estufa-ciclo — estufa 02 ciclo 329, estufa 03 ciclo 302… (a estufa tem 1 ou 2 dígitos).
  for (const m of texto.matchAll(/\bUR\s*:\s*(\d{1,5}(?:\s*(?:[-,/]|\be\b)\s*\d{1,5})*)/gi)) {
    for (const grupo of m[1].split(/\s*(?:[,/]|\be\b)\s*/)) {
      const ec = grupo.match(/^(\d{1,2})\s*-\s*(\d{2,5})$/);
      const ns = ec ? [`${+ec[1]}-${+ec[2]}`] : grupo.split(/\s*-\s*/).map((n) => String(parseInt(n, 10)));
      for (const c of ns) if (c && !c.includes("NaN") && !out.includes(c)) out.push(c);
    }
  }
  // Código da curva (UR + estufa + lote + UF + data): "CICLO DE TRATAMENTO SKIDS UR010164SC180826" (Maxi).
  for (const m of texto.matchAll(/\bUR\d{6}[A-Z]{2}\d{6}\b/g)) if (!out.includes(m[0])) out.push(m[0]);
  return out;
}

/** Junta a leitura por posição (DANFE em caixas) com a do texto: a da posição vale quando achou. */
export function juntarDanfe(
  nf: NotaFiscal,
  pos: { numero: string | null; emitente: { razao: string | null; cnpj: string | null }; destinatario: NotaFiscal["destinatario"] } | null
): NotaFiscal {
  if (!pos) return nf;
  const d = Object.fromEntries(
    Object.entries(nf.destinatario).map(([k, v]) => [k, (pos.destinatario as Record<string, string | null>)[k]?.replace(/\s+-\s*\.?\s*$/, "") || v])
  ) as NotaFiscal["destinatario"];
  // Nome e CNPJ na mesma caixa ("IMIFABI TALCO S/A 24.809.672/0001-00", V&R): separa.
  const cnpjNoNome = d.razao?.match(/\s(\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})$/)?.[1];
  if (cnpjNoNome) {
    d.razao = d.razao!.slice(0, -cnpjNoNome.length).trim();
    if (!/\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/.test(d.cnpj ?? "")) d.cnpj = cnpjNoNome;
  }
  return {
    ...nf,
    numero: nf.numero ?? pos.numero,
    destinatario: d,
    emitente: { razao: pos.emitente.razao ?? nf.emitente?.razao ?? null, cnpj: pos.emitente.cnpj ?? nf.emitente?.cnpj ?? null },
  };
}
