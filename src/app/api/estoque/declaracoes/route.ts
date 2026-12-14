import { NextResponse } from "next/server";
import { lerSessao, respostaNaoAutorizado } from "@/lib/auth";
import { nomePdf, pdfDaDeclaracao } from "@/lib/declaracaoServidor";
import { lerDeclaracao, marcarDeclaracao, pastaDeclaracoes } from "@/lib/estoqueDb";
import { soDigitos } from "@/lib/util";

export const runtime = "nodejs";

/** PDF de uma declaração (?cnpj=&id=) — a equipe confere o que o cliente emitiu. */
export async function GET(req: Request) {
  if (!lerSessao(req)) return respostaNaoAutorizado();
  const u = new URL(req.url).searchParams;
  const cnpj = soDigitos(u.get("cnpj"));
  const id = Number(u.get("id"));
  if (cnpj.length !== 14 || !Number.isInteger(id)) return NextResponse.json({ error: "Pedido inválido." }, { status: 400 });
  try {
    const r = await lerDeclaracao(cnpj, id);
    if (!r) return NextResponse.json({ error: "Declaração não encontrada." }, { status: 404 });
    const guardado = r.pdfPath ? (await pastaDeclaracoes().download(r.pdfPath)).data : null;
    const pdf = guardado ? new Uint8Array(await guardado.arrayBuffer()) : await pdfDaDeclaracao(cnpj, r.dados);
    return new NextResponse(Buffer.from(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(nomePdf(r.dados))}`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "Não foi possível abrir o PDF." }, { status: 503 });
  }
}

/** Marcar como revisada ou cancelar (só a equipe cancela; o saldo volta para o ciclo). */
export async function PATCH(req: Request) {
  const s = lerSessao(req);
  if (!s) return respostaNaoAutorizado();
  const b = (await req.json().catch(() => null)) as { cnpj?: unknown; id?: unknown; acao?: unknown; motivo?: unknown } | null;
  const cnpj = soDigitos(typeof b?.cnpj === "string" ? b.cnpj : "");
  const id = Number(b?.id);
  const acao = b?.acao === "cancelar" ? "cancelar" : b?.acao === "revisar" ? "revisar" : null;
  if (cnpj.length !== 14 || !Number.isInteger(id) || !acao) return NextResponse.json({ error: "Pedido inválido." }, { status: 400 });
  if (acao === "cancelar" && !(typeof b?.motivo === "string" && b.motivo.trim())) {
    return NextResponse.json({ error: "Informe o motivo do cancelamento." }, { status: 400 });
  }
  try {
    await marcarDeclaracao(cnpj, id, acao, s.login, typeof b?.motivo === "string" ? b.motivo : undefined);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "Não foi possível atualizar a declaração." }, { status: 503 });
  }
}
