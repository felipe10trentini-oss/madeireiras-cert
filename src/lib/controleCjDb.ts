// Gravação do controle da CJ na pasta privada: "declaracoes/<cnpj>/controle/00000012.json", uma versão nova a
// cada mudança. A versão é criada sem sobrescrever: se dois computadores mexem ao mesmo tempo, o segundo relê e
// aplica a mudança por cima, sem perder a do outro. Ficam guardadas as últimas 60 versões. Só no servidor.
import { randomUUID } from "node:crypto";
import { ANO_MODELO_NOVO } from "./comunicado2027Texto";
import { CNPJ_CJ, linhaDoEmitido, type EstadoCj, type LinhaCj } from "./controleCj";
import { getSupabaseServerClient } from "./supabaseServer";

const PASTA = `${CNPJ_CJ}/controle`;
const GUARDAR = 60;
const pasta = () => getSupabaseServerClient().storage.from("declaracoes");
const nome = (v: number) => `${PASTA}/${String(v).padStart(8, "0")}.json`;

async function baixarJson<T>(caminho: string): Promise<T> {
  const { data, error } = await pasta().download(caminho);
  if (error || !data) throw error ?? new Error(`Não li ${caminho}`);
  return JSON.parse(await data.text()) as T;
}

async function lerVersao(): Promise<{ versao: number; estado: EstadoCj }> {
  const { data, error } = await pasta().list(PASTA, { limit: 5, sortBy: { column: "name", order: "desc" } });
  if (error) throw error;
  const ultimo = (data ?? []).map((x) => x.name).filter((n) => /^\d{8}\.json$/.test(n))[0];
  if (!ultimo) return { versao: 0, estado: { linhas: [], empresas: [] } };
  const versao = parseInt(ultimo, 10);
  return { versao, estado: await baixarJson<EstadoCj>(nome(versao)) };
}

/** Comunicados da CJ emitidos no modelo novo ("001/2027", "001/2027-C"), de todos os anos. */
async function lerEmitidos(): Promise<string[]> {
  const ate = new Date().getFullYear() + 1;
  const anos = Array.from({ length: Math.max(1, ate - ANO_MODELO_NOVO + 1) }, (_, i) => ANO_MODELO_NOVO + i);
  const listas = await Promise.all(
    anos.map(async (ano) => {
      const out: string[] = [];
      for (let offset = 0; ; offset += 1000) {
        const { data, error } = await pasta().list(`${CNPJ_CJ}/comunicados/${ano}`, { limit: 1000, offset, sortBy: { column: "name", order: "asc" } });
        if (error) throw error;
        for (const x of data ?? []) {
          const m = x.name.match(/^(\d{5})(-[A-Z]{1,4}\d*)?\.json$/);
          if (m) out.push(`${String(+m[1]).padStart(3, "0")}/${ano}${m[2] ?? ""}`);
        }
        if ((data ?? []).length < 1000) return out;
      }
    })
  );
  return listas.flat();
}

const lerRegistro = (numero: string) => {
  const m = numero.match(/^(\d+)\/(\d{4})(-\w+)?$/)!;
  return baixarJson<{ valores?: Record<string, string>; emitidoEm?: string }>(`${CNPJ_CJ}/comunicados/${m[2]}/${m[1].padStart(5, "0")}${m[3] ?? ""}.json`);
};
/**
 * Tira do registro o comunicado e as alterações e cancelamentos dele ("001/2027", "001/2027-C"): o nº volta a
 * ficar livre. Uma cópia de cada um fica em "…/anteriores/".
 */
export async function descartarRegistros(numeros: string[]): Promise<void> {
  const arquivos = numeros.map((x) => {
    const m = x.match(/^(\d+)\/(\d{4})(-\w+)?$/)!;
    return { x, dir: `${CNPJ_CJ}/comunicados/${m[2]}`, arq: `${m[1].padStart(5, "0")}${m[3] ?? ""}` };
  });
  for (const { x, dir, arq } of arquivos) {
    const g = await pasta().upload(`${dir}/anteriores/${arq}_${Date.now()}.json`, Buffer.from(JSON.stringify(await lerRegistro(x))), { contentType: "application/json" });
    if (g.error) throw g.error;
  }
  const r = await pasta().remove(arquivos.map((a) => `${a.dir}/${a.arq}.json`));
  if (r.error) throw r.error;
  const sobrou = (await lerEmitidos()).filter((n) => numeros.includes(n));
  if (sobrou.length) throw new Error(`O registro não foi apagado: ${sobrou.join(", ")}`);
}
const ehCancelamento = (sufixo: string) => /^A?C\d*$/.test(sufixo);

/**
 * Traz para o controle o que saiu pela aba Comunicados: comunicado feito por lá vira linha; alteração atualiza a
 * linha e cancelamento marca como cancelada. Diz se mudou alguma coisa.
 */
async function conciliar(estado: EstadoCj, emitidos: string[]): Promise<boolean> {
  let mudou = false;
  const linhaDe = new Map(estado.linhas.filter((l) => l.numero).map((l) => [l.numero, l]));
  const sufixos = new Map<string, string[]>();
  for (const n of emitidos) {
    const [base, suf] = n.split("-");
    if (suf) sufixos.set(base, [...(sufixos.get(base) ?? []), suf]);
  }
  const faltam = emitidos.filter((n) => !n.includes("-") && !linhaDe.has(n));
  for (const [n, r] of await Promise.all(faltam.map(async (n) => [n, await lerRegistro(n)] as const))) {
    const l: LinhaCj = { id: randomUUID(), numero: n, ...linhaDoEmitido(r.valores ?? {}, estado.linhas, estado.empresas), operador: "", situacao: "comunicado", ciclo: "", certificado: "", serie: "", nfe: "" };
    estado.linhas.push(l);
    linhaDe.set(n, l);
    mudou = true;
  }
  for (const [base, lista] of sufixos) {
    const l = linhaDe.get(base);
    if (!l) continue;
    const cancela = lista.find(ehCancelamento);
    if (cancela) {
      if (l.situacao === "cancelado" && l.retificacao === cancela) continue;
      l.situacao = "cancelado";
      l.retificacao = cancela;
      mudou = true;
      continue;
    }
    const ultimo = [...lista].sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true })).pop()!;
    if (l.retificacao === ultimo) continue;
    // Nos campos que o comunicado não traz, fica o que já estava na linha.
    const novo = linhaDoEmitido((await lerRegistro(`${base}-${ultimo}`)).valores ?? {}, estado.linhas, estado.empresas);
    for (const [k, v] of Object.entries(novo)) if (v) l[k as keyof typeof novo] = v;
    l.retificacao = ultimo;
    mudou = true;
  }
  return mudou;
}

export interface RespostaCj extends EstadoCj {
  emitidos: string[];
}

/**
 * Lê o controle em dia e, com `mudar`, aplica e grava. `mudar` pode rodar mais de uma vez (quando outro
 * computador gravou no meio): recebe sempre o estado mais novo. Lançar erro em `mudar` não grava nada.
 */
export async function comControleCj(mudar?: (estado: EstadoCj, emitidos: string[]) => void): Promise<RespostaCj> {
  let falha: unknown = null;
  for (let t = 0; t < 6; t++) {
    const [{ versao, estado }, emitidos] = await Promise.all([lerVersao(), lerEmitidos()]);
    const mudou = await conciliar(estado, emitidos);
    if (mudar) mudar(estado, emitidos);
    else if (!mudou) return { ...estado, emitidos };
    const up = await pasta().upload(nome(versao + 1), Buffer.from(JSON.stringify(estado)), { contentType: "application/json", upsert: false });
    if (!up.error) {
      if (versao + 1 > GUARDAR) await pasta().remove([nome(versao + 1 - GUARDAR)]).catch(() => null);
      return { ...estado, emitidos };
    }
    falha = up.error;
    await new Promise((ok) => setTimeout(ok, 80 + Math.random() * 200));
  }
  throw falha;
}
