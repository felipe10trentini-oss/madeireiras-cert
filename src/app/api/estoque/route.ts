import { NextResponse } from "next/server";
import { lerSessao, podeAcessar, respostaNaoAutorizado } from "@/lib/auth";
import type { CicloImportado } from "@/lib/estoque";
import { alterarCiclo, importarCiclos, listarCiclos, listarDeclaracoes } from "@/lib/estoqueDb";
import { soDigitos } from "@/lib/util";

export const runtime = "nodejs";

/** Estoque de uma empresa (ciclos com saldo) e as declarações emitidas — tela da equipe. */
export async function GET(req: Request) {
  if (!lerSessao(req)) return respostaNaoAutorizado();
  const cnpj = soDigitos(new URL(req.url).searchParams.get("cnpj"));
  if (cnpj.length !== 14) return NextResponse.json({ error: "Informe o CNPJ." }, { status: 400 });
  try {
    const [ciclos, declaracoes] = await Promise.all([listarCiclos(cnpj), listarDeclaracoes(cnpj)]);
    return NextResponse.json({ ciclos, declaracoes }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error(err);
    const m = err instanceof Error ? err.message : "";
    const semTabela = /estoque_saldos|does not exist|schema cache/i.test(m);
    return NextResponse.json({ error: semTabela ? "Falta rodar a migração 008 no Supabase (tabelas do estoque)." : "Não foi possível ler o estoque." }, { status: 503 });
  }
}

const txt = (v: unknown, max = 120) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0);

/** Importa os ciclos lidos do relatório do MAPA (só master ou quem tem acesso a Cadastros). */
export async function PUT(req: Request) {
  if (!podeAcessar(req, "madeireiras")) return respostaNaoAutorizado("Sem permissão para importar o estoque.");
  const b = (await req.json().catch(() => null)) as { cnpj?: unknown; ciclos?: unknown } | null;
  const cnpj = soDigitos(typeof b?.cnpj === "string" ? b.cnpj : "");
  if (cnpj.length !== 14 || !Array.isArray(b?.ciclos) || !b.ciclos.length || b.ciclos.length > 5000) {
    return NextResponse.json({ error: "Envie o CNPJ e os ciclos do relatório." }, { status: 400 });
  }
  const ciclos: CicloImportado[] = (b.ciclos as Record<string, unknown>[])
    .map((c) => ({
      certificado: txt(c.certificado, 20),
      ciclo: txt(c.ciclo, 40),
      lote: txt(c.lote, 20),
      modalidade: txt(c.modalidade, 40),
      produto: txt(c.produto, 160),
      dataTratamento: txt(c.dataTratamento, 10),
      hora: txt(c.hora, 10),
      minutos: typeof c.minutos === "number" && Number.isFinite(c.minutos) ? Math.round(c.minutos) : null,
      temperatura: txt(c.temperatura, 10),
      quantidade: num(c.quantidade),
      unidade: txt(c.unidade, 30),
      consumoAnterior: num(c.consumoAnterior),
    }))
    .filter((c) => c.certificado && c.ciclo && c.quantidade > 0);
  try {
    return NextResponse.json({ ok: true, ...(await importarCiclos(cnpj, ciclos)) });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "Não foi possível gravar o estoque." }, { status: 503 });
  }
}

/** Bloquear/liberar um ciclo no portal ou corrigir o consumo anterior. */
export async function PATCH(req: Request) {
  if (!podeAcessar(req, "madeireiras")) return respostaNaoAutorizado("Sem permissão para alterar o estoque.");
  const b = (await req.json().catch(() => null)) as { cnpj?: unknown; id?: unknown; bloqueado?: unknown; consumoAnterior?: unknown } | null;
  const cnpj = soDigitos(typeof b?.cnpj === "string" ? b.cnpj : "");
  const id = Number(b?.id);
  if (cnpj.length !== 14 || !Number.isInteger(id)) return NextResponse.json({ error: "Pedido inválido." }, { status: 400 });
  try {
    await alterarCiclo(cnpj, id, {
      bloqueado: typeof b?.bloqueado === "boolean" ? b.bloqueado : undefined,
      consumoAnterior: typeof b?.consumoAnterior === "number" && b.consumoAnterior >= 0 ? b.consumoAnterior : undefined,
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "Não foi possível alterar o ciclo." }, { status: 503 });
  }
}
