import { NextResponse } from "next/server";
import { respostaNaoAutorizado } from "@/lib/auth";
import { noPortal } from "@/lib/estoque";
import { listarCiclos } from "@/lib/estoqueDb";
import { lerSessaoPortal } from "@/lib/portalAuth";

export const runtime = "nodejs";

/** Ciclos da empresa logada que ainda têm saldo (o portal só mostra estes). */
export async function GET(req: Request) {
  const s = lerSessaoPortal(req);
  if (!s) return respostaNaoAutorizado();
  try {
    const ciclos = (await listarCiclos(s.cnpj))
      .filter((c) => noPortal(s.cnpj, c) && c.saldo > 0)
      .map((c) => ({
        id: c.id,
        certificado: c.certificado,
        ciclo: c.ciclo,
        lote: c.lote,
        modalidade: c.modalidade,
        produto: c.produto,
        dataTratamento: c.dataTratamento,
        quantidade: c.quantidade,
        unidade: c.unidade,
        saldo: c.saldo,
      }));
    return NextResponse.json({ ciclos }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "Não foi possível ler o estoque." }, { status: 503 });
  }
}
