// Controle de tratamentos da CJ Tedeski no site (substitui a aba CONTROLE da "Controle_Tratamentos_CJ.xlsx" de
// 2027 em diante): a programação é lançada uma vez e o comunicado sai dela. Os de 2026 são o histórico importado
// da planilha, só para consulta. Aqui ficam os tipos e as regras (sem rede), usados na tela e no servidor.
import { ANO_MODELO_NOVO, anoDoNumero } from "./comunicado2027Texto";
import type { CampoComunicado } from "./comunicadoModelo";

export const CNPJ_CJ = "13273758000145";

export type SituacaoCj = "pendente" | "comunicado" | "cancelado" | "nao_executado";

export interface LinhaCj {
  id: string;
  /** Nº do aviso; vazio enquanto o comunicado não sai (o nº só é dado na emissão, para não sobrar buraco). */
  numero: string;
  data: string; // "04/01/2027"
  horario: string; // "08h00m"
  empresa: string; // nome curto: "Elopack filial"
  local: string;
  material: string;
  quantidade: string;
  operador: string;
  unidade: string; // "Fixa Salto", "Móvel DWI3H89"
  situacao: SituacaoCj;
  ciclo: string;
  certificado: string;
  serie: string;
  nfe: string;
  /** Sufixo da última alteração/cancelamento emitidos ("A", "C"). */
  retificacao?: string;
  /** Quem mexeu por último. */
  por?: string;
}

export interface EmpresaCj {
  empresa: string; // nome curto
  nome: string; // razão social
  cnpj: string;
  endereco: string;
  email?: string;
  telefone?: string;
}

export interface EstadoCj {
  linhas: LinhaCj[];
  empresas: EmpresaCj[];
}

/** Campos digitados no lançamento (travam depois do comunicado) e os que se completam depois do tratamento. */
export const CAMPOS_PROGRAMACAO = ["data", "horario", "empresa", "local", "material", "quantidade", "unidade"] as const;
export const CAMPOS_DEPOIS = ["operador", "ciclo", "certificado", "serie", "nfe"] as const;
export type CampoCj = (typeof CAMPOS_PROGRAMACAO)[number] | (typeof CAMPOS_DEPOIS)[number];

const p2 = (n: number | string) => String(n).padStart(2, "0");
export const semAcento = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/** "04/01/2027" que existe no calendário. */
export function dataValida(d: string): boolean {
  const m = d.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return false;
  const x = new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]));
  return x.getUTCMonth() === +m[2] - 1 && x.getUTCDate() === +m[1];
}
export const anoDaData = (d: string) => +(d.match(/\/(\d{4})$/)?.[1] ?? 0);

/** "8", "8h", "8:30", "08h30m", "830" -> "08h30m"; null se não é horário. */
export function horarioCj(t: string): string | null {
  const m = t.trim().match(/^(\d{1,2})(?:\s*(?:[:h.]|hs|hrs)\s*(\d{2})?\s*(?:m|min|h)?)?$/i) ?? t.trim().match(/^(\d{1,2})(\d{2})$/);
  if (!m || +m[1] > 23 || +(m[2] ?? 0) > 59) return null;
  return `${p2(m[1])}h${m[2] ?? "00"}m`;
}

/** "8h, 11h, 14h, 20h e 23h30" -> os horários; `erros`: o que não deu para ler. */
export function horariosDoTexto(t: string): { horarios: string[]; erros: string[] } {
  const horarios: string[] = [];
  const erros: string[] = [];
  for (const parte of t.split(/[,;/\n]+|\s+e\s+|\s+/i).map((x) => x.trim()).filter((x) => x && !/^(e|às|as)$/i.test(x))) {
    const h = horarioCj(parte);
    if (h) horarios.push(h);
    else erros.push(parte);
  }
  return { horarios, erros };
}

const chaveTempo = (l: Pick<LinhaCj, "data" | "horario">) => l.data.split("/").reverse().join("") + (horarioCj(l.horario) ?? "99");
/** Ordem do tratamento: data e horário. */
export const porTempo = (a: LinhaCj, b: LinhaCj) => chaveTempo(a).localeCompare(chaveTempo(b));

const numeroBase = (n: string) => n.replace(/-.*$/, "");
/** Maior nº original já usado no ano, entre o controle e os comunicados emitidos no site. */
export function ultimoNumeroCj(linhas: LinhaCj[], emitidos: string[], ano: number): number {
  return [...linhas.map((l) => l.numero), ...emitidos].filter((n) => anoDoNumero(numeroBase(n)) === ano).reduce((m, n) => Math.max(m, +n.split("/")[0] || 0), 0);
}
export const numeroCj = (n: number, ano: number) => `${String(n).padStart(3, "0")}/${ano}`;

/**
 * Ordem dos pendentes, que é a da numeração: por dia e, no dia, uma unidade de cada vez (na ordem em que foram
 * lançadas: todos os de Salto, depois os de Botucatu), pelo horário.
 */
export function pendentesEmOrdem(linhas: LinhaCj[]): LinhaCj[] {
  const ps = linhas.filter((l) => l.situacao === "pendente");
  const dia = (l: LinhaCj) => l.data.split("/").reverse().join("");
  const grupo = new Map<string, number>();
  for (const l of ps) if (!grupo.has(dia(l) + semAcento(l.unidade))) grupo.set(dia(l) + semAcento(l.unidade), grupo.size);
  return ps.sort((a, b) => dia(a).localeCompare(dia(b)) || grupo.get(dia(a) + semAcento(a.unidade))! - grupo.get(dia(b) + semAcento(b.unidade))! || porTempo(a, b));
}

/** Nº que cada linha recebe se as escolhidas saírem agora (cada ano na sua sequência). */
export function numerar(linhas: LinhaCj[], emitidos: string[], ids: Set<string>): Map<string, string> {
  const out = new Map<string, string>();
  const ultimo: Record<number, number> = {};
  for (const l of pendentesEmOrdem(linhas).filter((x) => ids.has(x.id))) {
    const ano = anoDaData(l.data);
    ultimo[ano] = (ultimo[ano] ?? ultimoNumeroCj(linhas, emitidos, ano)) + 1;
    out.set(l.id, numeroCj(ultimo[ano], ano));
  }
  return out;
}

/** O último nº usado em cada ano do site, do mais novo para o mais antigo: só ele pode ser descartado, para não sobrar buraco. */
export function ultimosUsados(linhas: LinhaCj[], emitidos: string[]): { numero: string; variantes: string[]; linha?: LinhaCj }[] {
  const anos = new Set([...linhas.map((l) => l.numero), ...emitidos].map((n) => anoDoNumero(numeroBase(n)) ?? 0).filter((a) => a >= ANO_MODELO_NOVO));
  return [...anos].sort((a, b) => b - a).map((ano) => {
    const numero = numeroCj(ultimoNumeroCj(linhas, emitidos, ano), ano);
    return { numero, variantes: emitidos.filter((n) => numeroBase(n) === numero), linha: linhas.find((l) => l.numero === numero) };
  });
}

/** O que impede lançar a linha, ou null. */
export function erroDaLinha(l: Pick<LinhaCj, (typeof CAMPOS_PROGRAMACAO)[number]>): string | null {
  if (!dataValida(l.data)) return "data inválida";
  if (anoDaData(l.data) < ANO_MODELO_NOVO) return `os de ${anoDaData(l.data)} continuam na planilha`;
  if (!horarioCj(l.horario)) return "horário inválido";
  if (!l.empresa.trim()) return "falta a empresa";
  if (!l.unidade.trim()) return "falta a unidade";
  if (!l.material.trim()) return "falta o material";
  if (!/\d/.test(l.quantidade)) return "falta a quantidade";
  return null;
}

/** Outro tratamento na mesma unidade, dia e horário. */
export function repetido(l: Pick<LinhaCj, "data" | "horario" | "unidade"> & { id?: string }, linhas: LinhaCj[]): LinhaCj | undefined {
  const h = horarioCj(l.horario);
  return linhas.find((x) => x.id !== l.id && x.data === l.data && h != null && horarioCj(x.horario) === h && semAcento(x.unidade) === semAcento(l.unidade) && (x.situacao === "pendente" || x.situacao === "comunicado"));
}

/** Valores do comunicado de uma linha, no estilo da planilha da CJ. */
export function valoresDaLinha(l: LinhaCj, e: EmpresaCj, duracao: string): Partial<Record<CampoComunicado, string>> {
  return {
    numero: l.numero,
    tomador: `${e.nome} - CNPJ: ${e.cnpj}`,
    local: e.endereco,
    cidade: l.local.toUpperCase(),
    interessado: l.empresa.toUpperCase(),
    produto: l.material.toUpperCase(),
    unidade: `CAMERA ${l.unidade.toUpperCase()}`,
    quantidade: l.quantidade,
    data: l.data,
    horario: horarioCj(l.horario) ?? l.horario,
    duracao,
    temperatura: "56°C",
  };
}

/** Dados de um comunicado emitido (aba Comunicados) trazidos para a linha do controle. */
export function linhaDoEmitido(v: Partial<Record<CampoComunicado, string>>, linhas: LinhaCj[], empresas: EmpresaCj[]): Pick<LinhaCj, (typeof CAMPOS_PROGRAMACAO)[number]> {
  // Volta à grafia já usada no controle ("ELOPACK FILIAL" -> "Elopack filial").
  const como = (s: string, usados: string[]) => usados.find((u) => semAcento(u) === semAcento(s)) ?? s;
  const digitos = (s: string) => s.replace(/\D/g, "");
  const cnpj = digitos((v.tomador ?? "").match(/\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}/)?.[0] ?? "");
  const empresa = empresas.find((e) => semAcento(e.empresa) === semAcento(v.interessado ?? "")) ?? empresas.find((e) => cnpj && digitos(e.cnpj) === cnpj);
  return {
    data: v.data ?? "",
    horario: horarioCj(v.horario ?? "") ?? v.horario ?? "",
    empresa: empresa?.empresa ?? v.interessado ?? v.tomador ?? "",
    local: como(v.cidade ?? "", linhas.map((l) => l.local)),
    material: como(v.produto ?? "", linhas.map((l) => l.material)),
    quantidade: v.quantidade ?? "",
    unidade: como((v.unidade ?? "").replace(/^C[ÂA]MA?E?RA\s+/i, ""), linhas.map((l) => l.unidade)),
  };
}

/** Nome do PDF como já está na pasta da CJ: "COMUNICADO 566-2026 - CJ Tedeski (salto).pdf". */
export const nomePdfCj = (numero: string, local: string) => `COMUNICADO ${numero.replace("/", "-")} - CJ Tedeski (${local.toLowerCase().replace(/[\\/:*?"<>|]/g, " ").trim()}).pdf`;
