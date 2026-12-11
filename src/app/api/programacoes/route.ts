import { NextResponse } from "next/server";
import { lerSessao, respostaNaoAutorizado } from "@/lib/auth";
import { mesValido, type MesEmpresa, type ValorCamara } from "@/lib/programacao";
import { gravarMesEmpresa, lerAnterior, lerIndice, lerMes } from "@/lib/programacoesDb";

export const runtime = "nodejs";

const txt = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Os modelos (sem imagens), as quantidades do mês e as do mês anterior. ?ano=2027&mes=1 */
export async function GET(req: Request) {
  if (!lerSessao(req)) return respostaNaoAutorizado();
  const p = new URL(req.url).searchParams;
  const ano = Number(p.get("ano"));
  const mes = Number(p.get("mes"));
  if (!mesValido(ano, mes)) return NextResponse.json({ error: "Mês inválido." }, { status: 400 });
  try {
    const [modelos, doMes, anterior] = await Promise.all([lerIndice(), lerMes(ano, mes), lerAnterior(ano, mes)]);
    return NextResponse.json({ modelos, mes: doMes, anterior }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("Falha ao ler as programações", err);
    return NextResponse.json({ error: "Não foi possível ler as programações." }, { status: 503 });
  }
}

/** { ano, mes, chave, camaras: { "0.1": { quantidade, volumes?, ciclos? } }, conferido, gerado? } */
export async function PUT(req: Request) {
  const sessao = lerSessao(req);
  if (!sessao) return respostaNaoAutorizado();
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const ano = Number(b?.ano);
  const mes = Number(b?.mes);
  const chave = txt(b?.chave, 120);
  if (!mesValido(ano, mes) || !chave) return NextResponse.json({ error: "Dados incompletos." }, { status: 400 });
  const camaras: Record<string, ValorCamara> = {};
  if (b?.camaras && typeof b.camaras === "object") {
    for (const [id, v] of Object.entries(b.camaras as Record<string, Record<string, unknown>>).slice(0, 200)) {
      if (!/^\d{1,2}\.\d{1,2}$/.test(id) || !v) continue;
      camaras[id] = { quantidade: txt(v.quantidade, 40), ...(v.volumes != null ? { volumes: txt(v.volumes, 120) } : {}), ...(v.ciclos != null ? { ciclos: txt(v.ciclos, 120) } : {}) };
    }
  }
  const valor: MesEmpresa = {
    camaras,
    conferido: b?.conferido === true,
    atualizado: new Date().toISOString(),
    por: sessao.nome,
    // Gravar de novo sem gerar tira a marca do PDF (os valores podem ter mudado: gerar outra vez).
    gerado: b?.gerado === true ? new Date().toISOString() : undefined,
  };
  try {
    await gravarMesEmpresa(ano, mes, chave, valor);
    return NextResponse.json({ ok: true, valor });
  } catch (err) {
    console.error("Falha ao gravar a programação", err);
    return NextResponse.json({ error: "Não foi possível gravar." }, { status: 503 });
  }
}
