// Controle de tratamentos da CJ Tedeski e da Mann Móvel no site (substitui a aba CONTROLE da
// "Controle_Tratamentos_CJ.xlsx" e a aba Serviços da "Serviços Móvel HT 0765.xlsx" de 2027 em diante): a programação é lançada uma vez e o comunicado sai dela. Os de 2026 são o histórico importado
// da planilha, só para consulta. Aqui ficam os tipos e as regras (sem rede), usados na tela e no servidor.
import { ANO_MODELO_NOVO, anoDoNumero } from "./comunicado2027Texto";
import type { CampoComunicado } from "./comunicadoModelo";
import { cidadeDoEndereco, CNPJ_MANN_MOVEL } from "./relatorioMannMovel";

export const CNPJ_CJ = "13273758000145";

export interface ConfigControle {
  id: "cj" | "mann";
  cnpj: string;
  /** Como a empresa aparece nos textos: "da CJ", "da Mann". */
  nome: string;
  titulo: string;
  /** "Empresa" na CJ, "Cliente" na Mann. */
  rotulo: string;
  rotuloPlural: string;
  /** Mann Móvel: veículo, total de peças, saldo da declaração, sufixos da tabela dela e pasta por mês. */
  mann: boolean;
  planilha: { arquivo: string; aba: RegExp; empresa: RegExp };
  nomePdf: (numero: string, local: string) => string;
}
export const CONTROLES: Record<ConfigControle["id"], ConfigControle> = {
  cj: {
    id: "cj",
    cnpj: CNPJ_CJ,
    nome: "CJ",
    titulo: "Controle CJ Tedeski",
    rotulo: "Empresa",
    rotuloPlural: "Empresas",
    mann: false,
    planilha: { arquivo: "Controle_Tratamentos_CJ.xlsx", aba: /^controle$/i, empresa: /^empresa$/ },
    // Como já está na pasta da CJ: "COMUNICADO 566-2026 - CJ Tedeski (salto).pdf".
    nomePdf: (numero, local) => `COMUNICADO ${numero.replace("/", "-")} - CJ Tedeski (${local.toLowerCase().replace(/[\\/:*?"<>|]/g, " ").trim()}).pdf`,
  },
  mann: {
    id: "mann",
    cnpj: CNPJ_MANN_MOVEL,
    nome: "Mann",
    titulo: "Controle Mann Móvel",
    rotulo: "Cliente",
    rotuloPlural: "Clientes",
    mann: true,
    planilha: { arquivo: "COMUNICADO 001-2026- MANN (BR-PR0765).xlsx", aba: /^base$/i, empresa: /^cliente$/ },
    // Como nas pastas do mês: "COMUNICADO 1600-2026-AQ MANN (BR-PR0765).pdf".
    nomePdf: (numero) => `COMUNICADO ${numero.replace("/", "-")} MANN (BR-PR0765).pdf`,
  },
};
export const controleDe = (id: unknown): ConfigControle | null => (id === "cj" || id === "mann" ? CONTROLES[id] : null);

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
  /** Mann: placa, total de peças (vazio = a soma da quantidade) e o que falta declarar (vazio = o total). */
  veiculo?: string;
  total?: string;
  declaracao?: string;
  /** Sufixo da última alteração/cancelamento emitidos ("A", "C"). */
  retificacao?: string;
  /** Sufixos já trazidos do registro ("AH,AQ"). */
  retificacoes?: string;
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
  /** Mann: o resto da aba DADOS. */
  contratante?: string;
  contato?: string;
  telefoneResp?: string;
  obs?: string;
}

export interface EstadoCj {
  linhas: LinhaCj[];
  empresas: EmpresaCj[];
}

/** Campos digitados no lançamento (travam depois do comunicado) e os que se completam depois do tratamento. */
export const CAMPOS_PROGRAMACAO = ["data", "horario", "empresa", "local", "material", "quantidade", "unidade"] as const;
export const CAMPOS_DEPOIS = ["operador", "ciclo", "certificado", "serie", "nfe", "veiculo", "total", "declaracao"] as const;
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

/** "150 paletes e 42 kits caixas (composto por 42 bases…)" -> 192: o que está entre parênteses compõe o kit. */
export const totalPecas = (quantidade: string): number =>
  (quantidade.replace(/\([^)]*\)?/g, " ").match(/\d[\d.]*/g) ?? []).reduce((s, x) => s + (parseInt(x.replace(/\./g, ""), 10) || 0), 0);
export const totalDa = (l: LinhaCj): string => l.total || String(totalPecas(l.quantidade) || "");

/** Placa usada por último na unidade ("Unidade 1" -> "ATU0J29"). */
export const veiculoDa = (unidade: string, linhas: LinhaCj[]): string =>
  linhas.filter((l) => l.veiculo && semAcento(l.unidade) === semAcento(unidade)).sort(porTempo).pop()?.veiculo ?? "";

/** Valores do comunicado de uma linha, no estilo da planilha da empresa. */
export function valoresDaLinha(l: LinhaCj, e: EmpresaCj, duracao: string, cfg: ConfigControle): Partial<Record<CampoComunicado, string>> {
  if (cfg.mann)
    return {
      numero: l.numero,
      aviso: l.numero,
      tomador: `${e.nome} - CNPJ: ${e.cnpj}`,
      local: e.endereco,
      cidade: l.local,
      interessado: l.empresa,
      produto: l.material,
      unidade: l.unidade,
      quantidade: l.quantidade,
      data: l.data,
      horario: horarioCj(l.horario) ?? l.horario,
      duracao,
      temperatura: "56°C",
    };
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
export function linhaDoEmitido(v: Partial<Record<CampoComunicado, string>>, linhas: LinhaCj[], empresas: EmpresaCj[], cfg: ConfigControle): Pick<LinhaCj, (typeof CAMPOS_PROGRAMACAO)[number]> {
  // Volta à grafia já usada no controle ("ELOPACK FILIAL" -> "Elopack filial").
  const como = (s: string, usados: string[]) => usados.find((u) => semAcento(u) === semAcento(s)) ?? s;
  const digitos = (s: string) => s.replace(/\D/g, "");
  const cnpj = digitos((v.tomador ?? "").match(/\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}/)?.[0] ?? "");
  const doCnpj = empresas.filter((e) => cnpj && digitos(e.cnpj) === cnpj);
  // Na Mann o mesmo CNPJ pode ter mais de um pátio: vale o do endereço do comunicado.
  const empresa = empresas.find((e) => semAcento(e.empresa) === semAcento(v.interessado ?? "")) ?? doCnpj.find((e) => semAcento(e.endereco) === semAcento(v.local ?? "")) ?? doCnpj[0];
  return {
    data: v.data ?? "",
    horario: horarioCj(v.horario ?? "") ?? v.horario ?? "",
    empresa: empresa?.empresa ?? v.interessado ?? (cfg.mann ? (v.tomador ?? "").split(/;|\s+-\s+CNPJ/i)[0].trim() : v.tomador) ?? "",
    local: como(v.cidade || (cfg.mann ? cidadeDoEndereco(v.local) : ""), linhas.map((l) => l.local)),
    material: como(v.produto ?? "", linhas.map((l) => l.material)),
    quantidade: v.quantidade ?? "",
    unidade: como((v.unidade ?? "").replace(/^C[ÂA]MA?E?RA\s+/i, ""), linhas.map((l) => l.unidade)),
  };
}
