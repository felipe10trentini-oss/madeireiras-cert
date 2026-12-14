// Estoque das declarações no banco (só no servidor). Ver estoque.ts.
import type { CicloEstoque, CicloImportado, DeclaracaoEmitida } from "./estoque";
import type { DadosDeclaracao } from "./declaracao";
import { getSupabaseServerClient } from "./supabaseServer";

const db = () => getSupabaseServerClient();
export const pastaDeclaracoes = () => getSupabaseServerClient().storage.from("declaracoes");

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

const deCiclo = (r: Row): CicloEstoque => ({
  id: r.id,
  empresaCnpj: r.empresa_cnpj,
  certificado: r.certificado,
  ciclo: r.ciclo,
  lote: r.lote ?? "",
  modalidade: r.modalidade ?? "",
  produto: r.produto ?? "",
  dataTratamento: r.data_tratamento ?? "",
  hora: r.hora ?? "",
  minutos: r.minutos,
  temperatura: r.temperatura ?? "",
  quantidade: Number(r.quantidade),
  unidade: r.unidade ?? "",
  consumoAnterior: Number(r.consumo_anterior),
  declarado: Number(r.declarado ?? 0),
  saldo: Number(r.saldo ?? r.quantidade),
  origem: r.origem,
  bloqueado: !!r.bloqueado,
});

const deDeclaracao = (r: Row): DeclaracaoEmitida => ({
  id: r.id,
  empresaCnpj: r.empresa_cnpj,
  certificado: r.certificado,
  ciclo: r.ciclo,
  quantidade: Number(r.quantidade),
  exportador: r.exportador ?? "",
  nfe: r.nfe ?? "",
  origem: r.origem,
  emitidoPor: r.emitido_por,
  criadaEm: r.created_at,
  revisadaEm: r.revisada_em,
  revisadaPor: r.revisada_por,
  canceladaEm: r.cancelada_em,
  canceladaPor: r.cancelada_por,
  motivo: r.motivo_cancelamento,
});

/** "07/11/2026" -> "20261107" para ordenar. */
const ordem = (d: string) => d.split("/").reverse().join("");

export async function listarCiclos(cnpj: string): Promise<CicloEstoque[]> {
  const { data, error } = await db().from("estoque_saldos").select("*").eq("empresa_cnpj", cnpj);
  if (error) throw new Error(error.message);
  return (data ?? []).map(deCiclo).sort((a, b) => ordem(b.dataTratamento).localeCompare(ordem(a.dataTratamento)) || b.certificado.localeCompare(a.certificado));
}

export async function lerCiclo(cnpj: string, id: number): Promise<CicloEstoque | null> {
  const { data, error } = await db().from("estoque_saldos").select("*").eq("empresa_cnpj", cnpj).eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? deCiclo(data) : null;
}

/**
 * Grava os ciclos lidos do relatório. Ciclo novo entra inteiro; ciclo que já existe tem a quantidade e
 * o consumo anterior atualizados (o relatório é a referência), sem mexer nas declarações já feitas.
 */
export async function importarCiclos(cnpj: string, ciclos: CicloImportado[]): Promise<{ novos: number; atualizados: number }> {
  const { data: atuais, error } = await db().from("estoque_ciclos").select("certificado").eq("empresa_cnpj", cnpj);
  if (error) throw new Error(error.message);
  const ja = new Set((atuais ?? []).map((r) => r.certificado as string));
  const rows = ciclos.map((c) => ({
    empresa_cnpj: cnpj,
    certificado: c.certificado,
    ciclo: c.ciclo,
    lote: c.lote,
    modalidade: c.modalidade,
    produto: c.produto,
    data_tratamento: c.dataTratamento,
    hora: c.hora,
    minutos: c.minutos,
    temperatura: c.temperatura,
    quantidade: c.quantidade,
    unidade: c.unidade,
    consumo_anterior: c.consumoAnterior,
    origem: "relatorio",
    atualizado_em: new Date().toISOString(),
  }));
  if (rows.length) {
    const up = await db().from("estoque_ciclos").upsert(rows, { onConflict: "empresa_cnpj,certificado" });
    if (up.error) throw new Error(up.error.message);
  }
  const novos = ciclos.filter((c) => !ja.has(c.certificado)).length;
  return { novos, atualizados: ciclos.length - novos };
}

export async function alterarCiclo(cnpj: string, id: number, mud: { bloqueado?: boolean; consumoAnterior?: number }): Promise<void> {
  const patch: Row = { atualizado_em: new Date().toISOString() };
  if (mud.bloqueado != null) patch.bloqueado = mud.bloqueado;
  if (mud.consumoAnterior != null) patch.consumo_anterior = mud.consumoAnterior;
  const { error } = await db().from("estoque_ciclos").update(patch).eq("empresa_cnpj", cnpj).eq("id", id);
  if (error) throw new Error(error.message);
}

export class SaldoInsuficiente extends Error {
  constructor(public saldo: number) {
    super(`Saldo insuficiente: o ciclo tem ${saldo.toLocaleString("pt-BR")} disponível.`);
  }
}

/** Emissão atômica (função emitir_declaracao no banco): trava o ciclo, confere o saldo e grava. */
export async function registrarDeclaracao(args: {
  cnpj: string;
  estoqueId: number;
  quantidade: number;
  dados: DadosDeclaracao;
  origem: "portal" | "equipe";
  emitidoPor: string;
}): Promise<{ id: number; saldo: number }> {
  const { data, error } = await db().rpc("emitir_declaracao", {
    p_empresa_cnpj: args.cnpj,
    p_estoque_id: args.estoqueId,
    p_quantidade: args.quantidade,
    p_exportador: args.dados.exportador.slice(0, 200),
    p_nfe: args.dados.nfe.slice(0, 40),
    p_dados: args.dados,
    p_origem: args.origem,
    p_emitido_por: args.emitidoPor,
  });
  if (error) {
    const m = error.message;
    const saldo = m.match(/SALDO_INSUFICIENTE:([\d.]+)/)?.[1];
    if (saldo != null) throw new SaldoInsuficiente(Number(saldo));
    if (/CICLO_BLOQUEADO/.test(m)) throw new Error("Este ciclo foi bloqueado pela MANN: fale com a equipe.");
    if (/CICLO_INEXISTENTE/.test(m)) throw new Error("Ciclo não encontrado.");
    if (/QUANTIDADE_INVALIDA/.test(m)) throw new Error("Informe uma quantidade maior que zero.");
    throw new Error(m);
  }
  const r = (Array.isArray(data) ? data[0] : data) as { id: number; saldo: number };
  return { id: Number(r.id), saldo: Number(r.saldo) };
}

export async function guardarPdf(cnpj: string, id: number, pdf: Uint8Array): Promise<string | null> {
  const path = `${cnpj}/emitidas/${id}.pdf`;
  const up = await pastaDeclaracoes().upload(path, Buffer.from(pdf), { contentType: "application/pdf", upsert: true });
  if (up.error) {
    console.error("Falha ao guardar o PDF da declaração", up.error.message);
    return null;
  }
  await db().from("declaracoes_estoque").update({ pdf_path: path }).eq("id", id);
  return path;
}

export async function listarDeclaracoes(cnpj: string, limite = 200): Promise<DeclaracaoEmitida[]> {
  const { data, error } = await db().from("declaracoes_estoque").select("*").eq("empresa_cnpj", cnpj).order("created_at", { ascending: false }).limit(limite);
  if (error) throw new Error(error.message);
  return (data ?? []).map(deDeclaracao);
}

/** Declaração com os dados e o caminho do PDF (só da empresa informada). */
export async function lerDeclaracao(cnpj: string, id: number): Promise<{ d: DeclaracaoEmitida; dados: DadosDeclaracao; pdfPath: string | null } | null> {
  const { data, error } = await db().from("declaracoes_estoque").select("*").eq("empresa_cnpj", cnpj).eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? { d: deDeclaracao(data), dados: data.dados as DadosDeclaracao, pdfPath: data.pdf_path } : null;
}

/** Revisar (conferida pela equipe) ou cancelar (o saldo volta para o ciclo). */
export async function marcarDeclaracao(cnpj: string, id: number, acao: "revisar" | "cancelar", por: string, motivo?: string): Promise<void> {
  const agora = new Date().toISOString();
  const patch: Row =
    acao === "revisar" ? { revisada_em: agora, revisada_por: por } : { cancelada_em: agora, cancelada_por: por, motivo_cancelamento: (motivo ?? "").slice(0, 300) || null };
  let q = db().from("declaracoes_estoque").update(patch).eq("empresa_cnpj", cnpj).eq("id", id);
  if (acao === "cancelar") q = q.is("cancelada_em", null);
  const { error } = await q;
  if (error) throw new Error(error.message);
}

/** Empresas com estoque (para a tela da equipe). */
export async function empresasComEstoque(): Promise<string[]> {
  const { data, error } = await db().from("estoque_ciclos").select("empresa_cnpj");
  if (error) throw new Error(error.message);
  return [...new Set((data ?? []).map((r) => r.empresa_cnpj as string))];
}
