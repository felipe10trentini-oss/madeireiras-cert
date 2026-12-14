// Relatório mensal do MAPA da empresa (RELATÓRIOS 2025\<EMPRESA> - 2026.xlsx, aba TÉRMICO): uma linha
// por tratamento, com ciclo, nº do certificado, data, temperatura e duração. As declarações do modelo
// padrão (todas menos a LG) só precisam do mês do tratamento, então o relatório basta no lugar dos
// certificados mestres. Lido direto do XML do .xlsx, no navegador.
import JSZip from "jszip";
import { minutosDe, type LinhaTratamento } from "./declaracao";
import { colunaDe, data, desescapar, horaDe } from "./planilhaDR";

export interface LinhaRelatorio {
  ciclo: string; // "249", "UR010993PR191026"
  lote: string; // do código da curva (UR010993PR191026 -> "993"); senão vazio
  certificado: string; // "425/2026"
  data: string; // dd/mm/aaaa
  hora: string; // 13h20m
  modalidade: string; // AQF, HT, KD…
  temperatura: string; // "56"
  minutos: number | null;
  local: string; // cidade
  volumes: string; // "200"
  unidadeVolumes: string; // "Unidades", "PALETES"
  produto: string;
  tomador: string;
  tomadorCnpj: string;
  /** "Identificação da unidade de tratamento": na Mann, a placa do veículo. */
  unidade?: string;
  /** Relatório de fabricação (V&R, aba Venda): a nota de venda; o lote dela está em `lote` ("40-26"). */
  nfVenda?: string;
}

const dig = (s: string) => s.replace(/\D/g, "");

/** Lote dentro do código da curva: "UR010993PR191026" -> "993" (UR + nº da estufa + lote + UF + data). */
export function loteDoCodigo(ciclo: string): string {
  return ciclo.match(/^UR\d{2}0*(\d+)[A-Z]{2}\d{6}$/i)?.[1] ?? "";
}

export type LinhaAba = { n: number; cel: Record<number, string> };

/** Abre o .xlsx: nomes das abas e os textos compartilhados, para ler abas com `linhasDaAba`. */
export async function abrirXlsx(bytes: ArrayBuffer | Uint8Array) {
  const zip = await JSZip.loadAsync(bytes);
  const wb = (await zip.file("xl/workbook.xml")?.async("string")) ?? "";
  const rels = (await zip.file("xl/_rels/workbook.xml.rels")?.async("string")) ?? "";
  const abas = [...wb.matchAll(/<sheet [^>]*name="([^"]+)"[^>]*r:id="(\w+)"/g)].map((m) => ({ nome: desescapar(m[1]), id: m[2] }));
  const sst = (await zip.file("xl/sharedStrings.xml")?.async("string")) ?? "";
  const textos = [...sst.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => desescapar([...m[1].matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((t) => t[1]).join("")));
  return { zip, rels, abas, textos };
}

/** Linhas de uma aba da planilha (célula por coluna, 1 = A). */
export async function linhasDaAba(zip: JSZip, rels: string, textos: string[], aba: { nome: string; id: string }): Promise<LinhaAba[]> {
  const alvo = rels.match(new RegExp(`Id="${aba.id}"[^>]*Target="([^"]+)"`))?.[1] ?? rels.match(new RegExp(`Target="([^"]+)"[^>]*Id="${aba.id}"`))?.[1];
  const xml = alvo ? await zip.file(`xl/${alvo.replace(/^\/?xl\//, "")}`)?.async("string") : null;
  if (!xml) throw new Error(`Não consegui abrir a aba ${aba.nome}.`);
  const linhas: LinhaAba[] = [];
  for (const linha of xml.matchAll(/<row [^>]*r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)) {
    const cel: Record<number, string> = {};
    for (const c of linha[2].matchAll(/<c r="([A-Z]+\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const v = c[3]?.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? c[3]?.match(/<t[^>]*>([^<]*)<\/t>/)?.[1];
      if (v == null) continue;
      cel[colunaDe(c[1])] = (/t="s"/.test(c[2]) ? (textos[+v] ?? "") : desescapar(v)).trim();
    }
    linhas.push({ n: +linha[1], cel });
  }
  return linhas;
}

/**
 * Relatório de fabricação de embalagens com madeira tratada (V&R: abas Compra, Confecção e Venda, sem
 * TÉRMICO): da aba Venda, a nota de venda e o lote ("2733" -> "40-26"), para o "Nº do lote" da declaração.
 */
function vendasDaAba(linhas: LinhaAba[]): LinhaRelatorio[] {
  const cab = linhas.slice(0, 20).find((l) => {
    const t = Object.values(l.cel).join(" | ");
    return /nota fiscal de venda/i.test(t) && /\blote\b/i.test(t);
  });
  if (!cab) throw new Error("Não achei o cabeçalho da aba Venda (“Nota Fiscal de Venda”, “Lote”).");
  const achar = (re: RegExp) => {
    const k = Object.entries(cab.cel).find(([, t]) => re.test(t.replace(/\s+/g, " ").trim()));
    return k ? +k[0] : null;
  };
  const col = {
    data: achar(/^data da venda/i),
    nf: achar(/^nota fiscal de venda/i),
    comprador: achar(/^raz[ãa]o social do comprador/i),
    produto: achar(/^tipo de produto/i),
    lote: achar(/^lote\b/i),
    quantidade: achar(/^quantidade/i),
    unidade: achar(/^unidade/i),
  };
  const de = (cel: Record<number, string>, c: number | null) => (c == null ? "" : (cel[c] ?? ""));
  // "01/10/26" (ano com 2 algarismos) ou data do Excel.
  const dataVenda = (s: string) => {
    const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2})$/);
    return m ? `${m[1].padStart(2, "0")}/${m[2].padStart(2, "0")}/20${m[3]}` : data(s);
  };
  const out: LinhaRelatorio[] = [];
  for (const { n, cel } of linhas) {
    if (n <= cab.n) continue;
    const nf = dig(de(cel, col.nf));
    const lote = de(cel, col.lote).trim();
    if (!nf || !lote) continue;
    out.push({
      ciclo: "",
      lote,
      certificado: "",
      data: dataVenda(de(cel, col.data)),
      hora: "",
      modalidade: "Venda",
      temperatura: "",
      minutos: null,
      local: "",
      volumes: de(cel, col.quantidade),
      unidadeVolumes: de(cel, col.unidade),
      produto: de(cel, col.produto),
      tomador: de(cel, col.comprador),
      tomadorCnpj: "",
      nfVenda: String(parseInt(nf, 10)),
    });
  }
  return out;
}

/** Lê a aba TÉRMICO do relatório (as colunas pelo nome do cabeçalho: o modelo do MAPA muda de ano em ano). */
export async function lerRelatorioTermico(bytes: ArrayBuffer | Uint8Array): Promise<LinhaRelatorio[]> {
  const zip = await JSZip.loadAsync(bytes);
  const wb = (await zip.file("xl/workbook.xml")?.async("string")) ?? "";
  const rels = (await zip.file("xl/_rels/workbook.xml.rels")?.async("string")) ?? "";
  const abas = [...wb.matchAll(/<sheet [^>]*name="([^"]+)"[^>]*r:id="(\w+)"/g)].map((m) => ({ nome: desescapar(m[1]), id: m[2] }));
  const sst = (await zip.file("xl/sharedStrings.xml")?.async("string")) ?? "";
  const textos = [...sst.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => desescapar([...m[1].matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((t) => t[1]).join("")));
  const aba = abas.find((a) => /t[ée]rmico/i.test(a.nome));
  if (!aba) {
    const venda = abas.find((a) => /^venda/i.test(a.nome.trim()));
    if (venda) return vendasDaAba(await linhasDaAba(zip, rels, textos, venda));
    throw new Error("Não achei a aba TÉRMICO: é o relatório mensal do MAPA da empresa?");
  }
  const linhas = await linhasDaAba(zip, rels, textos, aba);

  // O modelo muda de ano em ano e entre cadastradas e credenciadas (as cadastradas não têm o tomador e
  // têm a coluna "Lote"): as colunas são achadas pelo cabeçalho, não pela posição.
  const cab = linhas.slice(0, 20).find((l) => {
    const t = Object.values(l.cel).join(" | ");
    return /ciclo de tratamento/i.test(t) && /certificado de tratamento/i.test(t);
  });
  if (!cab) throw new Error("Não achei o cabeçalho da aba TÉRMICO (“Número do Ciclo de Tratamento”, “Nº do Certificado de Tratamento”).");
  const achar = (re: RegExp, depois = 0) => {
    const k = Object.entries(cab.cel).find(([c, t]) => +c > depois && re.test(t.replace(/\s+/g, " ").trim()));
    return k ? +k[0] : null;
  };
  const col = {
    tomador: achar(/^nome da empresa tomadora/i),
    tomadorCnpj: achar(/^cnpj da empresa tomadora/i),
    produto: achar(/^produto tratado/i),
    volumes: achar(/^n[úu]mero de volumes/i),
    data: achar(/^data do tratamento/i),
    hora: achar(/^hor[áa]rio do in[íi]cio/i),
    local: achar(/^local do tratamento/i),
    modalidade: achar(/^modalidade/i),
    unidade: achar(/^identifica[çc][ãa]o da unidade/i),
    ciclo: achar(/^n[úu]mero do ciclo/i),
    temperatura: achar(/^temperatura/i),
    duracao: achar(/^dura[çc][ãa]o/i),
    lote: achar(/^lote\b/i),
    certificado: achar(/^n[º°o.]*\s*do certificado de tratamento/i),
  };
  const faltam = (["ciclo", "certificado", "data"] as const).filter((k) => col[k] == null);
  if (faltam.length) throw new Error(`A aba TÉRMICO mudou: não achei a coluna ${faltam.map((k) => ({ ciclo: "do ciclo", certificado: "do nº do certificado", data: "da data do tratamento" })[k]).join(", ")}.`);
  // "Unidade" logo depois do nº de volumes.
  const colUnidade = col.volumes != null && /^unidade/i.test(cab.cel[col.volumes + 1] ?? "") ? col.volumes + 1 : null;
  const de = (cel: Record<number, string>, c: number | null) => (c == null ? "" : (cel[c] ?? ""));

  const out: LinhaRelatorio[] = [];
  for (const { n, cel } of linhas) {
    if (n <= cab.n) continue;
    const certificado = de(cel, col.certificado);
    const ciclo = de(cel, col.ciclo);
    // "123/2026" ou estufa-ciclo "2-540" (Pinustan); "não realizado", "cancelado", meses sem tratamento ficam fora.
    if (!(/^\d{1,5}\/\d{4}/.test(certificado) || /^\d{1,3}\s*-\s*\d{1,5}$/.test(certificado)) || !ciclo) continue;
    const dur = de(cel, col.duracao);
    const min = /^\d+(\.\d+)?$/.test(dur)
      ? // número: minutos ("32") ou fração de dia (hora do Excel)
        parseFloat(dur) < 1
        ? Math.round(parseFloat(dur) * 1440)
        : Math.round(parseFloat(dur))
      : minutosDe(dur);
    out.push({
      ciclo,
      lote: de(cel, col.lote).replace(/\.0+$/, "") || loteDoCodigo(ciclo),
      certificado,
      data: data(de(cel, col.data)),
      hora: horaDe(de(cel, col.hora)),
      modalidade: de(cel, col.modalidade),
      temperatura: de(cel, col.temperatura).replace(/\s*°?\s*C$/i, ""),
      minutos: min,
      local: de(cel, col.local),
      volumes: de(cel, col.volumes),
      unidadeVolumes: de(cel, colUnidade),
      produto: de(cel, col.produto),
      tomador: de(cel, col.tomador),
      tomadorCnpj: dig(de(cel, col.tomadorCnpj)),
      unidade: de(cel, col.unidade),
    });
  }
  return out;
}

const semZeros = (c: string) => (/^\d+$/.test(c) ? String(parseInt(c, 10)) : c.toUpperCase());

const chave = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

/** "1-326" -> estufa 1, ciclo 326 (só números, para não confundir com o código da curva). */
export function estufaCiclo(s: string): { estufa: string; ciclo: string } | null {
  const m = s.trim().match(/^(\d{1,3})\s*-\s*(\d{1,5})$/);
  return m ? { estufa: m[1], ciclo: m[2] } : null;
}

/**
 * Linhas do relatório do ciclo (ou lote) pedido. Aceita ciclo + cliente ("508 Rio Claro", "964 Madex"):
 * o mesmo nº de ciclo se repete entre as unidades (os 5 veículos da Mann), e o cliente separa. E estufa-ciclo
 * ("1-326"): empresa com mais de uma estufa (Madeval), a estufa na "Identificação da unidade de tratamento".
 */
export function linhasDoCiclo(rel: LinhaRelatorio[], ciclo: string): LinhaRelatorio[] {
  const [num, ...resto] = ciclo.trim().split(/\s+/);
  const estufa = estufaCiclo(num ?? "");
  const c = semZeros(estufa?.ciclo ?? num ?? "");
  // Estufa-ciclo também no lote/certificado ("2-540") ou no código da curva (UR + estufa 2 dígitos + ciclo 4
  // dígitos: "UR020540PR050126"), como no relatório da Pinustan.
  const alvo = estufa ? `${+estufa.estufa}-${+estufa.ciclo}` : null;
  const ec = (s: string | undefined) => {
    const m = (s ?? "").trim().match(/^(\d{1,3})\s*-\s*(\d{1,5})$/) ?? (s ?? "").trim().match(/^UR(\d{2})(\d{4})[A-Z]{2}\d{6}$/i);
    return m ? `${+m[1]}-${+m[2]}` : null;
  };
  // A mesma linha em dois relatórios (o do mês repete o acumulado do ano) conta uma vez só.
  const todas = rel
    .filter(
      (l) =>
        !l.nfVenda && (
        ((semZeros(l.ciclo) === c || (l.lote && l.lote === c)) && (!estufa || semZeros((l.unidade ?? "").trim()) === semZeros(estufa.estufa))) ||
        (alvo != null && (ec(l.lote) === alvo || ec(l.certificado) === alvo || ec(l.ciclo) === alvo)))
    )
    .filter((l, i, xs) => xs.findIndex((x) => x.certificado === l.certificado && x.ciclo === l.ciclo && x.unidade === l.unidade) === i);
  const filtro = chave(resto.join(" "));
  if (!filtro) return todas;
  const doCliente = todas.filter((l) => chave(l.tomador).includes(filtro) || filtro.split(" ").every((p) => chave(l.tomador).includes(p)));
  return doCliente.length ? doCliente : todas;
}

/**
 * O ciclo se repete (cada unidade/caminhão da Mann tem a sua contagem): fica a linha do tomador da
 * remessa (pelo CNPJ ou pelo nome) e, empatando, a mais recente.
 */
export function escolherLinha(cands: LinhaRelatorio[], tomador: { cnpj?: string | null; nome?: string | null }): LinhaRelatorio | null {
  if (!cands.length) return null;
  const chave = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().split(/\s+/)[0] ?? "";
  const quando = (l: LinhaRelatorio) => l.data.split("/").reverse().join("") + l.hora;
  const porCnpj = tomador.cnpj ? cands.filter((l) => l.tomadorCnpj && l.tomadorCnpj === dig(tomador.cnpj!)) : [];
  const porNome = tomador.nome ? cands.filter((l) => l.tomador && chave(l.tomador) === chave(tomador.nome!)) : [];
  const base = porCnpj.length ? porCnpj : porNome.length ? porNome : cands;
  return [...base].sort((a, b) => quando(b).localeCompare(quando(a)))[0];
}

/** "03/10/2026" + "08h24m" + 31 min -> "03/10/2026 08h55m" (virando o dia, a data acompanha). */
function terminoDe(data: string, hora: string, minutos: number | null): string {
  const d = data.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  const h = hora.match(/^(\d{1,2})h(\d{2})m$/);
  if (!d || !h || !minutos) return "";
  const t = new Date(Date.UTC(+d[3], +d[2] - 1, +d[1], +h[1], +h[2]) + minutos * 60000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(t.getUTCDate())}/${p(t.getUTCMonth() + 1)}/${t.getUTCFullYear()} ${p(t.getUTCHours())}h${p(t.getUTCMinutes())}m`;
}

/** Linha do tratamento da declaração a partir da linha do relatório. */
export function linhaDoRelatorio(l: LinhaRelatorio): LinhaTratamento {
  const unidade = /^unidades?$/i.test(l.unidadeVolumes) || !l.unidadeVolumes ? (l.produto.split(/\s+/)[0] ?? "") : l.unidadeVolumes;
  return {
    certificado: l.certificado,
    ciclo: l.ciclo,
    lote: l.lote,
    inicio: [l.data, l.hora].filter(Boolean).join(" "),
    fim: terminoDe(l.data, l.hora, l.minutos),
    tipo: /KD/i.test(l.modalidade) ? "KD" : "HT",
    temperatura: l.temperatura || "56",
    duracao: l.minutos ? `${l.minutos} min` : "",
    quantidade: l.volumes ? `${l.volumes} ${unidade.toLowerCase()}`.trim() : "",
  };
}
