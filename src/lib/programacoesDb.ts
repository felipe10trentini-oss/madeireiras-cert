// Armazenamento das programações na pasta privada "declaracoes" do Supabase (fora do repositório, que é
// público): "programacoes/indice.json" (os modelos sem as imagens), "programacoes/modelos/<empresa>.json"
// (o modelo completo, com logo e mapa) e "programacoes/meses/<ano>-<mês>.json" (as quantidades do mês).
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
  const up = await pasta().upload(caminho, Buffer.from(JSON.stringify(v)), { contentType: JSON_T, upsert: true });
  if (up.error) throw up.error;
}

const caminhoMes = (ano: number, mes: number) => `programacoes/meses/${ano}-${pad2(mes)}.json`;

export async function lerIndice(): Promise<ResumoModelo[]> {
  // Só a versão 2 (documento completo); a importação antiga (resumo por câmara) fica de fora.
  return ((await lerJson<ResumoModelo[]>("programacoes/indice.json")) ?? []).filter((r) => r.versao === 2);
}

export async function lerModelo(chave: string): Promise<ModeloProgramacao | null> {
  return lerJson<ModeloProgramacao>(`programacoes/modelos/${arquivoModelo(chave)}`);
}

/** Grava o modelo completo e atualiza o índice (a mesma chave é trocada). */
export async function gravarModelo(m: ModeloProgramacao): Promise<void> {
  await gravarJson(`programacoes/modelos/${arquivoModelo(m.chave)}`, m);
  const { imagens: _, ...resumo } = m;
  void _;
  const indice = (await lerIndice()).filter((r) => r.chave !== m.chave && r.versao === 2);
  indice.push(resumo as ResumoModelo);
  indice.sort((a, b) => a.chave.localeCompare(b.chave, "pt-BR"));
  await gravarJson("programacoes/indice.json", indice);
}

export async function lerMes(ano: number, mes: number): Promise<DadosMes> {
  return (await lerJson<DadosMes>(caminhoMes(ano, mes))) ?? {};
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

/** Troca os valores de uma empresa no mês (lê o arquivo do mês na hora, para não perder o que outro gravou). */
export async function gravarMesEmpresa(ano: number, mes: number, chave: string, v: MesEmpresa): Promise<void> {
  const atual = await lerMes(ano, mes);
  atual[chave] = { ...atual[chave], ...v };
  await gravarJson(caminhoMes(ano, mes), atual);
}
