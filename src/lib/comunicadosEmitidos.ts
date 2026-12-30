// Registro dos comunicados de 2027 em diante (o modelo novo do site): cada um fica guardado inteiro, com as
// alterações e os cancelamentos, e o original nunca some. O mesmo nº não sai duas vezes sem confirmar.
// Roda no navegador; a API é /api/comunicados/emitidos.
import { cabecalhoDe, gerarComunicado2027, logoDoModelo, type Situacao, type ValoresComunicado } from "./comunicado2027Pdf";
import type { ModeloComunicado } from "./comunicadoModelo";
import { corDoLogoComunicado } from "./corComunicado";
import { baixarFontes } from "./declaracaoLgPdf";
import type { Madeireira } from "./madeireiras";
import { cabecalhoSenha } from "./senhaEquipe";
import { soDigitos } from "./util";

export interface ComunicadoEmitido {
  numero: string; // "001/2027", "001/2027-A"
  situacao: Situacao;
  valores: ValoresComunicado;
  /** Nas retificações: o nº retificado e o que mudou. */
  referencia?: { numero: string; mudancas: string[] } | null;
  emitidoEm: string; // ISO
}

const API = "/api/comunicados/emitidos";

async function pedir<T>(senha: string, url: string, init?: RequestInit): Promise<{ status: number; j: T & { error?: string } }> {
  const r = await fetch(url, { ...init, headers: { ...cabecalhoSenha(senha), ...(init?.body ? { "Content-Type": "application/json" } : {}) }, cache: "no-store" });
  return { status: r.status, j: await r.json().catch(() => ({})) };
}

/** Números já emitidos no ano (do maior para o menor) e o último original, inteiro. */
export async function listarEmitidos(senha: string, cnpj: string, ano: number): Promise<{ numeros: string[]; ultimo: ComunicadoEmitido | null }> {
  const { status, j } = await pedir<{ numeros?: string[]; ultimo?: ComunicadoEmitido | null }>(senha, `${API}?cnpj=${cnpj}&ano=${ano}`);
  if (status !== 200) throw new Error(j.error ?? "Não consegui ler os comunicados já emitidos.");
  return { numeros: j.numeros ?? [], ultimo: j.ultimo ?? null };
}

export async function lerEmitido(senha: string, cnpj: string, numero: string): Promise<ComunicadoEmitido> {
  const { status, j } = await pedir<{ comunicado?: ComunicadoEmitido }>(senha, `${API}?cnpj=${cnpj}&numero=${encodeURIComponent(numero)}`);
  if (status !== 200 || !j.comunicado) throw new Error(j.error ?? `Não achei o comunicado ${numero}.`);
  return j.comunicado;
}

/** Registra os comunicados. `repetidos`: números que já existiam (nada foi gravado; pede confirmação). */
export async function registrarEmitidos(senha: string, cnpj: string, comunicados: ComunicadoEmitido[], substituir = false): Promise<{ repetidos: string[] }> {
  const { status, j } = await pedir<{ repetidos?: string[] }>(senha, API, { method: "POST", body: JSON.stringify({ cnpj, comunicados, substituir }) });
  if (status === 409 && j.repetidos?.length) return { repetidos: j.repetidos };
  if (status !== 200) throw new Error(j.error ?? "Não consegui registrar o comunicado: nada foi gerado.");
  return { repetidos: [] };
}

/** PDF de um comunicado no modelo novo, com o logo do Excel da empresa e os dados do cadastro. */
export async function pdfDoComunicado(
  empresa: Madeireira,
  modelo: ModeloComunicado,
  bytesModelo: Uint8Array,
  c: Pick<ComunicadoEmitido, "valores" | "referencia">
): Promise<Uint8Array> {
  const [fontes, logo] = await Promise.all([baixarFontes(), logoDoModelo(bytesModelo, modelo.aba)]);
  const cnpj = soDigitos(empresa.cnpj).replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
  const dados = { cabecalho: cabecalhoDe(modelo, { ...empresa, cnpj }), regMapa: empresa.regMapa || modelo.registro, logo, cor: await corDoLogoComunicado(logo) };
  return gerarComunicado2027({ empresa: dados, valores: c.valores, referencia: c.referencia, emitidoEm: new Date() }, fontes);
}

/** Registra, perguntando antes de repetir um nº já emitido. false = o operador desistiu (nada foi gravado). */
export async function registrarPerguntando(senha: string, cnpj: string, comunicados: ComunicadoEmitido[]): Promise<boolean> {
  const { repetidos } = await registrarEmitidos(senha, cnpj, comunicados);
  if (!repetidos.length) return true;
  if (!window.confirm(`Já emitido: ${repetidos.join(", ")}. Emitir de novo com o mesmo número? (O anterior fica guardado no histórico.)`)) return false;
  await registrarEmitidos(senha, cnpj, comunicados, true);
  return true;
}
