import { NextResponse } from "next/server";
import { lerSessao, respostaNaoAutorizado } from "@/lib/auth";
import { juntarDR, type LinhaDR } from "@/lib/planilhaDR";
import { getSupabaseServerClient } from "@/lib/supabaseServer";
import { soDigitos } from "@/lib/util";

export const runtime = "nodejs";

/**
 * Última planilha DR (aba DADOS já lida no navegador) da empresa que monta a declaração por nota + DR
 * (LG Logística): "declaracoes/<cnpj>/dr.json" na pasta privada do Supabase. Soltar a DR de novo
 * atualiza os lotes dela; os lotes que só estavam na anterior ficam.
 */
const pasta = () => getSupabaseServerClient().storage.from("declaracoes");

interface Salvo {
  nome: string;
  atualizado: string;
  linhas: LinhaDR[];
}

/** DR guardada; null = ainda não há. Falha de leitura lança (para o PUT não apagar os lotes antigos). */
async function lerSalvo(cnpj: string): Promise<Salvo | null> {
  const { data: arqs, error } = await pasta().list(cnpj, { limit: 100 });
  if (error) throw new Error(error.message);
  if (!arqs?.some((a) => a.name === "dr.json")) return null;
  const { data, error: e } = await pasta().download(`${cnpj}/dr.json`);
  if (e || !data) throw new Error(e?.message ?? "sem conteúdo");
  try {
    return JSON.parse(await data.text()) as Salvo;
  } catch {
    return null; // arquivo estragado: a próxima DR regrava
  }
}

const falhou = (e: unknown, msg: string) => {
  console.error(msg, e instanceof Error ? e.message : e);
  return NextResponse.json({ error: msg }, { status: 503 });
};

export async function GET(req: Request) {
  if (!lerSessao(req)) return respostaNaoAutorizado();
  const cnpj = soDigitos(new URL(req.url).searchParams.get("cnpj") ?? "");
  if (cnpj.length !== 14) return NextResponse.json({ error: "Informe o CNPJ." }, { status: 400 });
  try {
    const s = await lerSalvo(cnpj);
    return NextResponse.json({ salvo: !!s, ...(s ?? {}) }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return falhou(e, "Não foi possível abrir a DR guardada.");
  }
}

const txt = (v: unknown, max = 60) => (typeof v === "string" ? v.slice(0, max) : "");

/** Salva { cnpj, nome, linhas } e devolve a DR completa (nova + lotes que só estavam na anterior). */
export async function PUT(req: Request) {
  if (!lerSessao(req)) return respostaNaoAutorizado();
  const b = (await req.json().catch(() => null)) as { cnpj?: unknown; nome?: unknown; linhas?: unknown } | null;
  const cnpj = soDigitos(typeof b?.cnpj === "string" ? b.cnpj : "");
  if (cnpj.length !== 14 || !Array.isArray(b?.linhas) || !b.linhas.length || b.linhas.length > 20000) {
    return NextResponse.json({ error: "Envie o CNPJ e os lotes da DR." }, { status: 400 });
  }
  const novas: LinhaDR[] = (b.linhas as Record<string, unknown>[]).map((l) => ({
    lote: txt(l?.lote, 20),
    processo: txt(l?.processo),
    ciclo: txt(l?.ciclo),
    dataInicio: txt(l?.dataInicio, 20),
    horaInicio: txt(l?.horaInicio, 20),
    dataFim: txt(l?.dataFim, 20),
    horaFim: txt(l?.horaFim, 20),
    tipo: txt(l?.tipo, 20),
    umidade: txt(l?.umidade, 30),
    temperatura: txt(l?.temperatura, 30),
    duracao: txt(l?.duracao, 30),
    certificado: txt(l?.certificado),
    material: txt(l?.material, 160),
  }));
  try {
    const linhas = juntarDR((await lerSalvo(cnpj))?.linhas ?? [], novas);
    const salvo: Salvo = { nome: txt(b.nome, 200) || "DR.xlsx", atualizado: new Date().toISOString(), linhas };
    const up = await pasta().upload(`${cnpj}/dr.json`, Buffer.from(JSON.stringify(salvo)), { contentType: "application/json", upsert: true });
    if (up.error) throw new Error(up.error.message);
    return NextResponse.json({ ok: true, ...salvo });
  } catch (e) {
    return falhou(e, "Não foi possível guardar a DR.");
  }
}
