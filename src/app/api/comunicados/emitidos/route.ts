import { NextResponse } from "next/server";
import { lerSessao, respostaNaoAutorizado } from "@/lib/auth";
import { ANO_MODELO_NOVO } from "@/lib/comunicado2027Texto";
import { getSupabaseServerClient } from "@/lib/supabaseServer";
import { soDigitos } from "@/lib/util";

export const runtime = "nodejs";

/**
 * Comunicados emitidos no modelo novo (2027 em diante), um arquivo por comunicado na pasta privada:
 * "declaracoes/<cnpj>/comunicados/<ano>/00001-A.json". Como o arquivo é criado sem sobrescrever, dois
 * computadores não emitem o mesmo nº ao mesmo tempo. Reemitir o mesmo nº (com confirmação) guarda o anterior
 * em "…/anteriores/".
 */
const pasta = () => getSupabaseServerClient().storage.from("declaracoes");
const NUMERO = /^(\d{1,5})\/(\d{4})(?:-([A-Z]{1,4}\d{0,3}))?$/;

const CAMPOS = ["numero", "tomador", "aviso", "local", "unidade", "destino", "produto", "volumes", "quantidade", "marcas", "modalidade", "data", "horario", "duracao", "temperatura", "observacao", "interessado", "cidade"];
const txt = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

function partes(numero: string) {
  const m = numero.match(NUMERO);
  if (!m || +m[2] < ANO_MODELO_NOVO) return null;
  return { ano: m[2], base: m[1].padStart(5, "0"), sufixo: m[3] ?? "" };
}
const arquivo = (cnpj: string, p: { ano: string; base: string; sufixo: string }) => `${cnpj}/comunicados/${p.ano}/${p.base}${p.sufixo ? `-${p.sufixo}` : ""}.json`;

async function baixar(caminho: string): Promise<Record<string, unknown> | null> {
  const { data } = await pasta().download(caminho);
  if (!data) return null;
  try {
    return JSON.parse(await data.text());
  } catch {
    return null;
  }
}

/** Nomes dos arquivos do ano (todos, em páginas de 1000), do maior nº para o menor. */
async function nomesDoAno(cnpj: string, ano: string): Promise<string[]> {
  const nomes: string[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await pasta().list(`${cnpj}/comunicados/${ano}`, { limit: 1000, offset, sortBy: { column: "name", order: "desc" } });
    if (error) throw error;
    nomes.push(...(data ?? []).map((x) => x.name).filter((n) => /^\d{5}(?:-[A-Z]{1,4}\d*)?\.json$/.test(n)));
    if ((data ?? []).length < 1000) return nomes;
  }
}

export async function GET(req: Request) {
  if (!lerSessao(req)) return respostaNaoAutorizado();
  const q = new URL(req.url).searchParams;
  const cnpj = soDigitos(q.get("cnpj") ?? "");
  if (cnpj.length !== 14) return NextResponse.json({ error: "Informe o CNPJ." }, { status: 400 });
  const semCache = { headers: { "Cache-Control": "no-store" } };
  try {
    const numero = q.get("numero");
    if (numero != null) {
      const p = partes(numero.trim().toUpperCase());
      const comunicado = p && (await baixar(arquivo(cnpj, p)));
      return comunicado ? NextResponse.json({ comunicado }, semCache) : NextResponse.json({ error: `Não achei o comunicado ${numero.slice(0, 20)}.` }, { status: 404 });
    }
    const ano = q.get("ano") ?? "";
    if (!/^\d{4}$/.test(ano)) return NextResponse.json({ error: "Informe o ano." }, { status: 400 });
    const nomes = await nomesDoAno(cnpj, ano);
    const original = nomes.find((n) => !n.includes("-"));
    const numeros = nomes.map((n) => {
      const [, base, sufixo] = n.match(/^(\d+)(-\w+)?\.json$/)!;
      return `${String(+base).padStart(3, "0")}/${ano}${sufixo ?? ""}`;
    });
    return NextResponse.json({ numeros, ultimo: original ? await baixar(`${cnpj}/comunicados/${ano}/${original}`) : null }, semCache);
  } catch (err) {
    console.error("Falha ao ler os comunicados emitidos", err);
    return NextResponse.json({ error: "Não consegui ler os comunicados já emitidos." }, { status: 503 });
  }
}

export async function POST(req: Request) {
  if (!lerSessao(req)) return respostaNaoAutorizado();
  const b = (await req.json().catch(() => null)) as { cnpj?: unknown; comunicados?: unknown; substituir?: unknown } | null;
  const cnpj = soDigitos(typeof b?.cnpj === "string" ? b.cnpj : "");
  if (cnpj.length !== 14) return NextResponse.json({ error: "Informe o CNPJ." }, { status: 400 });
  const lista = Array.isArray(b?.comunicados) ? (b.comunicados as Record<string, unknown>[]).slice(0, 60) : [];
  const itens = lista.map((c) => {
    const numero = txt(c?.numero, 30).trim().toUpperCase();
    const p = partes(numero);
    const v = (c?.valores ?? {}) as Record<string, unknown>;
    const ref = c?.referencia as { numero?: unknown; mudancas?: unknown } | null | undefined;
    return {
      caminho: p ? arquivo(cnpj, p) : null,
      dados: {
        numero,
        situacao: ["emitido", "alteracao", "cancelado"].includes(c?.situacao as string) ? c.situacao : "emitido",
        valores: Object.fromEntries(CAMPOS.filter((k) => typeof v[k] === "string").map((k) => [k, txt(v[k], 2000)])),
        referencia: ref ? { numero: txt(ref.numero, 30), mudancas: Array.isArray(ref.mudancas) ? ref.mudancas.slice(0, 10).map((m) => txt(m, 300)) : [] } : null,
        emitidoEm: new Date().toISOString(),
      },
    };
  });
  if (!itens.length || itens.some((i) => !i.caminho)) return NextResponse.json({ error: "Número de comunicado inválido (use 001/2027)." }, { status: 400 });
  if (new Set(itens.map((i) => i.caminho)).size !== itens.length) return NextResponse.json({ error: "Há dois comunicados com o mesmo número: corrija antes de gerar." }, { status: 400 });
  const json = (d: unknown) => Buffer.from(JSON.stringify(d));
  const tipo = { contentType: "application/json" };
  const criados: string[] = [];
  try {
    const antigos = await Promise.all(itens.map((i) => baixar(i.caminho!)));
    const repetidos = itens.filter((_, k) => antigos[k]).map((i) => i.dados.numero);
    if (repetidos.length && b?.substituir !== true) return NextResponse.json({ error: "Número já emitido.", repetidos }, { status: 409 });
    for (const [k, i] of itens.entries()) {
      const antigo = antigos[k];
      if (antigo) {
        const guarda = i.caminho!.replace(/([^/]+)\.json$/, `anteriores/$1_${Date.now()}.json`);
        const g = await pasta().upload(guarda, json(antigo), tipo);
        if (g.error) throw g.error;
      }
      const up = await pasta().upload(i.caminho!, json(i.dados), { ...tipo, upsert: !!antigo });
      if (up.error) {
        // Outro computador emitiu o mesmo nº neste instante: desfaz os que este pedido acabou de criar.
        const existe = !antigo && (await baixar(i.caminho!));
        if (!existe) throw up.error;
        if (criados.length) await pasta().remove(criados);
        return NextResponse.json({ error: "Número já emitido.", repetidos: [i.dados.numero] }, { status: 409 });
      }
      if (!antigo) criados.push(i.caminho!);
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Falha ao registrar o comunicado", err);
    if (criados.length) await pasta().remove(criados).catch(() => null);
    return NextResponse.json({ error: "Não consegui registrar o comunicado: nada foi gerado." }, { status: 503 });
  }
}
