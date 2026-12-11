// Armazenamento das programações na pasta privada "declaracoes" do Supabase (fora do repositório, que é
// público). Um arquivo por empresa, sem lista compartilhada (duas gravações seguidas numa lista única se
// atropelavam quando o armazenamento devolvia uma cópia antiga):
//   programacoes/resumos/<empresa>.json   o modelo sem as imagens (a lista da tela)
//   programacoes/modelos/<empresa>.json   o modelo completo, com logo e mapas
//   programacoes/meses/<ano>-<mês>/<empresa>.json   o que foi gravado no mês
// Só no servidor.
import { getSupabaseServerClient } from "./supabaseServer";
import { arquivoModelo, INICIO, mesAnterior, type DadosMes, type MesEmpresa, type ModeloProgramacao, type ResumoModelo } from "./programacao";
import { pad2 } from "./util";

const pasta = () => getSupabaseServerClient().storage.from("declaracoes");
const JSON_T = "application/json";

async function lerJson<T>(caminho: string): Promise<T | null> {
  const { data } = await pasta().download(caminho);
  if (!data) return null;
  try {
    return JSON.parse(await data.text()) as T;
  } catch {
    return null;
  }
}

async function gravarJson(caminho: string, v: unknown): Promise<void> {
  // sem cache: a leitura logo depois tem que ver o que acabou de ser gravado
  const up = await pasta().upload(caminho, Buffer.from(JSON.stringify(v)), { contentType: JSON_T, upsert: true, cacheControl: "0" });
  if (up.error) throw up.error;
}

/** Todos os .json de uma pasta, lidos em paralelo. */
async function lerPasta<T>(dir: string): Promise<T[]> {
  const nomes: string[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await pasta().list(dir, { limit: 1000, offset });
    if (error) throw error;
    nomes.push(...(data ?? []).map((a) => a.name).filter((n) => n.endsWith(".json")));
    if (!data || data.length < 1000) break;
  }
  const lidos = await Promise.all(nomes.map((n) => lerJson<T>(`${dir}/${n}`)));
  return lidos.filter((x): x is NonNullable<typeof x> => x != null) as T[];
}

const dirMes = (ano: number, mes: number) => `programacoes/meses/${ano}-${pad2(mes)}`;

export async function lerIndice(): Promise<ResumoModelo[]> {
  const lista = (await lerPasta<ResumoModelo>("programacoes/resumos")).filter((r) => r.versao === 2);
  return lista.sort((a, b) => a.chave.localeCompare(b.chave, "pt-BR"));
}

export async function lerModelo(chave: string): Promise<ModeloProgramacao | null> {
  return lerJson<ModeloProgramacao>(`programacoes/modelos/${arquivoModelo(chave)}`);
}

/** Grava o modelo completo e o resumo (a mesma empresa é trocada). */
export async function gravarModelo(m: ModeloProgramacao): Promise<void> {
  await gravarJson(`programacoes/modelos/${arquivoModelo(m.chave)}`, m);
  const { imagens: _, ...resumo } = m;
  void _;
  await gravarJson(`programacoes/resumos/${arquivoModelo(m.chave)}`, resumo);
}

export async function lerMes(ano: number, mes: number): Promise<DadosMes> {
  const out: DadosMes = {};
  for (const v of await lerPasta<MesEmpresa & { chave?: string }>(dirMes(ano, mes))) {
    if (!v.chave) continue;
    const { chave, ...resto } = v;
    out[chave] = resto;
  }
  return out;
}

/**
 * O que vale como "mês anterior" para cada empresa: o último mês gravado antes deste (até 12 meses
 * para trás, sem passar do início das programações pelo site).
 */
export async function lerAnterior(ano: number, mes: number): Promise<DadosMes> {
  const meses: { ano: number; mes: number }[] = [];
  let p = mesAnterior(ano, mes);
  while (meses.length < 12 && (p.ano > INICIO.ano || (p.ano === INICIO.ano && p.mes >= INICIO.mes))) {
    meses.push(p);
    p = mesAnterior(p.ano, p.mes);
  }
  const dados = await Promise.all(meses.map((m) => lerMes(m.ano, m.mes)));
  const out: DadosMes = {};
  // Do mais antigo para o mais novo: o mais recente de cada empresa fica.
  for (const d of dados.reverse()) Object.assign(out, d);
  return out;
}

/** Grava os valores de uma empresa no mês (arquivo só dela). */
export async function gravarMesEmpresa(ano: number, mes: number, chave: string, v: MesEmpresa): Promise<void> {
  await gravarJson(`${dirMes(ano, mes)}/${arquivoModelo(chave)}`, { chave, ...v });
}
