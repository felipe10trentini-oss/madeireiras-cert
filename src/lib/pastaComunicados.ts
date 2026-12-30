// Último comunicado emitido, lido da pasta da empresa no computador (a "Madeireiras 2" do OneDrive): o
// navegador (Chrome/Edge) lê os nomes dos PDFs "COMUNICADO 363-2026- MADEPALLETE….pdf" e o número do Excel
// "COMUNICADO 001-2026….xlsx" da pasta da empresa. Assim o número segue certo mesmo quando alguém emitiu
// pelo Excel ou no outro computador. O PDF gerado é salvo na mesma pasta (o OneDrive leva para o outro
// computador). A pasta escolhida fica lembrada neste navegador (IndexedDB); nada sai do computador.
// Roda no navegador.
import { lerModeloComunicado } from "./comunicadoModelo";
import type { Madeireira } from "./madeireiras";
import { relatorioDaEmpresa } from "./relatorioSei";

// Tipos mínimos da File System Access API (não estão em todos os "lib" do TypeScript).
interface Entrada {
  kind: "file" | "directory";
  name: string;
}
export interface Pasta extends Entrada {
  kind: "directory";
  values(): AsyncIterable<Entrada>;
  getFileHandle(nome: string, o?: { create?: boolean }): Promise<Arquivo>;
  getDirectoryHandle(nome: string, o?: { create?: boolean }): Promise<Pasta>;
  queryPermission?(o: { mode: Modo }): Promise<PermissionState>;
  requestPermission?(o: { mode: Modo }): Promise<PermissionState>;
}
type Modo = "read" | "readwrite";
interface Arquivo extends Entrada {
  kind: "file";
  getFile(): Promise<File>;
  createWritable?(): Promise<{ write(d: Uint8Array): Promise<void>; close(): Promise<void> }>;
}

export const pastaSuportada = () => typeof window !== "undefined" && "showDirectoryPicker" in window;

const BANCO = "comunicados";
function abrirBanco(): Promise<IDBDatabase> {
  return new Promise((ok, erro) => {
    const r = indexedDB.open(BANCO, 1);
    r.onupgradeneeded = () => r.result.createObjectStore("pasta");
    r.onsuccess = () => ok(r.result);
    r.onerror = () => erro(r.error);
  });
}

/** Pasta lembrada neste navegador (ou null). */
export async function pastaLembrada(): Promise<Pasta | null> {
  try {
    const db = await abrirBanco();
    return await new Promise((ok) => {
      const r = db.transaction("pasta").objectStore("pasta").get("raiz");
      r.onsuccess = () => ok((r.result as Pasta) ?? null);
      r.onerror = () => ok(null);
    });
  } catch {
    return null;
  }
}

/** Pede ao usuário a pasta "Madeireiras 2" e lembra dela. */
export async function escolherPasta(): Promise<Pasta | null> {
  const w = window as unknown as { showDirectoryPicker(o: object): Promise<Pasta> };
  const p = await w.showDirectoryPicker({ id: "madeireiras", mode: "readwrite" });
  try {
    const db = await abrirBanco();
    db.transaction("pasta", "readwrite").objectStore("pasta").put(p, "raiz");
  } catch {
    // sem IndexedDB: vale só nesta visita
  }
  return p;
}

/** "granted" quando já pode ler e gravar; "prompt" pede um clique (o navegador exige) para liberar. */
export async function permissao(p: Pasta, pedir = false): Promise<PermissionState> {
  try {
    if (pedir && p.requestPermission) return await p.requestPermission({ mode: "readwrite" });
    return (await p.queryPermission?.({ mode: "readwrite" })) ?? "granted";
  } catch {
    return "denied";
  }
}

/** "363/2026" -> [2026, 363] para comparar. */
const chaveNumero = (n: string | null | undefined): [number, number] | null => {
  const m = (n ?? "").match(/(\d{1,5})\s*[/-]\s*(\d{2,4})/);
  if (!m) return null;
  return [m[2].length === 2 ? 2000 + +m[2] : +m[2], +m[1]];
};

/** O maior de dois números de comunicado ("363/2026" > "362/2026"; ano novo ganha). */
export function maiorNumero(a: string | null | undefined, b: string | null | undefined): string | null {
  const ka = chaveNumero(a);
  const kb = chaveNumero(b);
  if (!ka) return kb ? b! : null;
  if (!kb) return a!;
  return kb[0] > ka[0] || (kb[0] === ka[0] && kb[1] > ka[1]) ? b! : a!;
}

/** O maior nº de um ano entre vários ("2104/2026", "002/2027" -> em 2026, "2104/2026"); sem sufixo. */
export function ultimoDoAno(ano: number, numeros: (string | null | undefined)[]): string | null {
  return numeros
    .filter((n) => chaveNumero(n)?.[0] === ano)
    .map((n) => n!.trim().replace(/\s*-\s*[A-Z]{1,4}\d*$/i, ""))
    .reduce<string | null>((m, n) => maiorNumero(m, n), null);
}

export interface UltimoDaPasta {
  pasta: string;
  numero: string | null;
  arquivo: string | null;
  /** Maior nº visto de cada ano (em dezembro saem comunicados deste ano e do próximo). */
  porAno: Record<number, string>;
  /** Onde salvar o próximo PDF: a subpasta do último comunicado (ex.: "Comunicados") ou a da empresa. */
  destino: Pasta;
  /** Caminho do destino a partir da pasta da empresa, para mostrar ("Madeval/Comunicados"). */
  caminhoDestino: string;
  /** Nomes dos PDFs de comunicado vistos (para saber se um nº já foi retificado: "-A", "-A2"…). */
  nomes: string[];
  /** O Excel de comunicado da empresa na pasta ("COMUNICADO 001-2026- MADEPALLETE- BR-PR0940.xlsx"). */
  excel: Arquivo | null;
}

/**
 * Acha a pasta da empresa (pelo nome, como no Controle de Curvas) e o maior número de comunicado nela e nas
 * subpastas (até 2 níveis: "Comunicados", "Caminhao 0649"). PDFs pelo nome; o Excel pelo número de dentro.
 */
export async function ultimoDaPasta(raiz: Pasta, empresa: Madeireira): Promise<UltimoDaPasta | null> {
  const subpastas: Pasta[] = [];
  for await (const e of raiz.values()) if (e.kind === "directory") subpastas.push(e as Pasta);
  const achada = relatorioDaEmpresa(
    empresa,
    subpastas.map((p) => ({ empresa: p.name, pasta: p.name, relatorio: p.name }))
  );
  const pasta = achada && subpastas.find((p) => p.name === achada.numero);
  if (!pasta) return null;
  let melhor: string | null = null;
  let arquivo: string | null = null;
  let destino: Pasta = pasta;
  let caminhoDestino = pasta.name;
  const nomes: string[] = [];
  let excel: Arquivo | null = null;
  const anoAtual = new Date().getFullYear();
  const porAno: Record<number, string> = {};
  // Onde está o PDF de nº mais alto entre o ano passado e o próximo: em janeiro, antes do primeiro
  // comunicado do ano, o novo vai para a mesma pasta do último de dezembro.
  let maisNovo: string | null = null;
  const olhar = async (dir: Pasta, nivel: number, caminho: string) => {
    for await (const e of dir.values()) {
      if (e.kind === "directory") {
        if (nivel < 2) await olhar(e as Pasta, nivel + 1, `${caminho}/${e.name}`);
        continue;
      }
      if (/^~\$/.test(e.name) || !/^COMUNICADO\b/i.test(e.name)) continue;
      let numero: string | null = null;
      if (/\.pdf$/i.test(e.name)) {
        nomes.push(e.name);
        const m = e.name.match(/^COMUNICADO\s*(?:N[º°o]\s*)?(\d{1,5})\s*[-_]\s*(\d{4}|\d{2})(?!\d)/i);
        if (m) numero = `${m[1]}/${m[2].length === 2 ? `20${m[2]}` : m[2]}`;
      } else if (/\.xlsx$/i.test(e.name)) {
        // O Excel da empresa: o da pasta dela (não os antigos das subpastas).
        if (nivel === 1 && !excel) excel = e as Arquivo;
        // O Excel modelo fica com o último emitido dentro (o nome é sempre "001").
        try {
          const f = await (e as Arquivo).getFile();
          numero = (await lerModeloComunicado(await f.arrayBuffer())).campos.numero?.valor ?? null;
        } catch {
          numero = null;
        }
      }
      const ano = chaveNumero(numero)?.[0];
      if (!numero || !ano || ano < anoAtual - 1 || ano > anoAtual + 1) continue;
      porAno[ano] = maiorNumero(porAno[ano], numero)!;
      // O PDF do próximo vai para onde estão os PDFs (o Excel modelo pode estar noutro lugar).
      const pastaDeOutroAno = ano < anoAtual && /\b20\d{2}\b/.test(caminho);
      if (/\.pdf$/i.test(e.name) && !pastaDeOutroAno && maiorNumero(maisNovo, numero) === numero && numero !== maisNovo) {
        maisNovo = numero;
        destino = dir;
        caminhoDestino = caminho;
      }
      // O último do ano corrente (PDFs antigos de outros anos não atrapalham).
      if (ano === anoAtual && maiorNumero(melhor, numero) === numero && numero !== melhor) {
        melhor = numero;
        arquivo = e.name;
      }
    }
  };
  await olhar(pasta, 1, pasta.name);
  return { pasta: pasta.name, numero: melhor, arquivo, porAno, destino, caminhoDestino, nomes, excel };
}

const MESES_PASTA = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

/**
 * Pasta dos comunicados do mês da Mann Móvel ("Mann Caminhões Matriz 765/Certificados Mestres + …/2027/
 * 1- Janeiro/Comunicados"). Ano ou mês que ainda não tem pasta é criado com o nome no padrão das outras.
 */
export async function pastaDoMesMann(raiz: Pasta, data: string): Promise<{ destino: Pasta; caminho: string } | null> {
  const [, mes, ano] = data.split("/").map(Number);
  if (!mes || !ano) return null;
  const achar = async (dir: Pasta, re: RegExp) => {
    for await (const e of dir.values()) if (e.kind === "directory" && re.test(e.name)) return e as Pasta;
    return null;
  };
  const empresa = await achar(raiz, /^Mann Caminh/i);
  const mestres = empresa && (await achar(empresa, /^Certificados Mestres/i));
  if (!mestres) return null;
  const doAno = (await achar(mestres, new RegExp(`^${ano}$`))) ?? (await mestres.getDirectoryHandle(String(ano), { create: true }));
  const doMes = (await achar(doAno, new RegExp(`^0?${mes}\\s*[-.]`))) ?? (await doAno.getDirectoryHandle(`${mes}- ${MESES_PASTA[mes - 1]}`, { create: true }));
  const destino = (await achar(doMes, /^Comunicados?$/i)) ?? (await doMes.getDirectoryHandle("Comunicados", { create: true }));
  return { destino, caminho: `${ano}/${doMes.name}/${destino.name}` };
}

/**
 * Atualiza o Excel da empresa na pasta (lê, aplica `mudar` e grava por cima). Falha se ele estiver aberto
 * no Excel (o arquivo fica travado): quem chama avisa.
 */
export async function atualizarExcelDaPasta(arq: Arquivo, mudar: (bytes: Uint8Array) => Promise<Uint8Array>): Promise<void> {
  if (!arq.createWritable) throw new Error("Este navegador não grava na pasta.");
  const atual = new Uint8Array(await (await arq.getFile()).arrayBuffer());
  const novo = await mudar(atual);
  const w = await arq.createWritable();
  await w.write(novo);
  await w.close();
}

/** Salva o PDF na pasta. Não sobrescreve: um arquivo com o mesmo nome fica como está ("existe"). */
export async function salvarNaPasta(dir: Pasta, nome: string, bytes: Uint8Array, substituir = false): Promise<"salvo" | "existe"> {
  if (!substituir)
    try {
      await dir.getFileHandle(nome);
      return "existe";
    } catch {
      // não existe: cria
    }
  const arq = await dir.getFileHandle(nome, { create: true });
  if (!arq.createWritable) throw new Error("Este navegador não grava na pasta.");
  const w = await arq.createWritable();
  await w.write(bytes);
  await w.close();
  return "salvo";
}
