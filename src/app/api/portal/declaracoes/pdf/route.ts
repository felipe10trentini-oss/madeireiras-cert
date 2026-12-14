import { NextResponse } from "next/server";
import { respostaNaoAutorizado } from "@/lib/auth";
import { nomePdf, pdfDaDeclaracao } from "@/lib/declaracaoServidor";
import { lerDeclaracao, pastaDeclaracoes } from "@/lib/estoqueDb";
import { lerSessaoPortal } from "@/lib/portalAuth";

export const runtime = "nodejs";

/** Baixa de novo o PDF de uma declaração da empresa logada (?id=). */
export async function GET(req: Request) {
  const s = lerSessaoPortal(req);
  if (!s) return respostaNaoAutorizado();
  const id = Number(new URL(req.url).searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Informe a declaração." }, { status: 400 });
  try {
    const r = await lerDeclaracao(s.cnpj, id);
    if (!r) return NextResponse.json({ error: "Declaração não encontrada." }, { status: 404 });
    if (r.d.canceladaEm) return NextResponse.json({ error: "Declaração cancelada pela MANN." }, { status: 410 });
    const guardado = r.pdfPath ? (await pastaDeclaracoes().download(r.pdfPath)).data : null;
    const pdf = guardado ? new Uint8Array(await guardado.arrayBuffer()) : await pdfDaDeclaracao(s.cnpj, r.dados);
    return new NextResponse(Buffer.from(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(nomePdf(r.dados))}`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "Não foi possível abrir o PDF." }, { status: 503 });
  }
}
