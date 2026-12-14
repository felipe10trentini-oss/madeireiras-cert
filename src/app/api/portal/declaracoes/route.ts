import { NextResponse } from "next/server";
import { respostaNaoAutorizado } from "@/lib/auth";
import { OPCOES_SUJEITO, type Sujeito } from "@/lib/declaracao";
import { montarDeclaracao, nomePdf, pdfDaDeclaracao, visualDaEmpresa, type PedidoPortal } from "@/lib/declaracaoServidor";
import { noPortal } from "@/lib/estoque";
import { guardarPdf, lerCiclo, listarDeclaracoes, registrarDeclaracao, SaldoInsuficiente } from "@/lib/estoqueDb";
import { lerSessaoPortal } from "@/lib/portalAuth";

export const runtime = "nodejs";

/** Declarações já emitidas pela empresa logada (as canceladas aparecem como canceladas). */
export async function GET(req: Request) {
  const s = lerSessaoPortal(req);
  if (!s) return respostaNaoAutorizado();
  try {
    const lista = (await listarDeclaracoes(s.cnpj, 100)).map((d) => ({
      id: d.id,
      certificado: d.certificado,
      ciclo: d.ciclo,
      quantidade: d.quantidade,
      exportador: d.exportador,
      nfe: d.nfe,
      criadaEm: d.criadaEm,
      cancelada: !!d.canceladaEm,
    }));
    return NextResponse.json({ declaracoes: lista }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "Não foi possível ler as declarações." }, { status: 503 });
  }
}

const txt = (v: unknown, max = 200) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const SUJEITOS = new Set(OPCOES_SUJEITO.map((o) => o.k));

/** Emite: confere o saldo (trava no banco), grava, gera o PDF e devolve o arquivo. */
export async function POST(req: Request) {
  const s = lerSessaoPortal(req);
  if (!s) return respostaNaoAutorizado();
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b) return NextResponse.json({ error: "Pedido inválido." }, { status: 400 });

  const quantidade = Number(b.quantidade);
  const p: PedidoPortal = {
    estoqueId: Number(b.estoqueId),
    quantidade,
    sujeito: (SUJEITOS.has(b.sujeito as Sujeito) ? b.sujeito : "paletes") as Sujeito,
    exportador: txt(b.exportador),
    enderecoExportador: txt(b.enderecoExportador, 300),
    importador: txt(b.importador),
    destinatario: txt(b.destinatario),
    nfe: txt(b.nfe, 40),
    fatura: txt(b.fatura, 60),
    booking: txt(b.booking, 60),
    bl: txt(b.bl, 60),
    container: txt(b.container, 200),
    navio: txt(b.navio, 120),
    pesoLiquido: txt(b.pesoLiquido, 40),
    pesoBruto: txt(b.pesoBruto, 40),
    destino: txt(b.destino, 160),
    observacao: txt(b.observacao, 400),
  };
  const faltam = [
    !Number.isInteger(p.estoqueId) || p.estoqueId <= 0 ? "o ciclo" : "",
    !Number.isInteger(quantidade) || quantidade <= 0 ? "a quantidade (número inteiro)" : "",
    !p.exportador ? "o exportador" : "",
    !p.nfe ? "a NF-e" : "",
    !p.destino ? "o destino" : "",
  ].filter(Boolean);
  if (faltam.length) return NextResponse.json({ error: `Preencha ${faltam.join(", ")}.` }, { status: 400 });

  try {
    const ciclo = await lerCiclo(s.cnpj, p.estoqueId);
    if (!ciclo || !noPortal(s.cnpj, ciclo)) return NextResponse.json({ error: "Ciclo não disponível." }, { status: 404 });
    // Pré-conferência para responder rápido; a trava de verdade é a do banco (registrarDeclaracao).
    if (quantidade > ciclo.saldo) {
      return NextResponse.json({ error: `Saldo insuficiente: o ciclo ${ciclo.certificado} tem ${ciclo.saldo.toLocaleString("pt-BR")} disponível.`, saldo: ciclo.saldo }, { status: 409 });
    }
    const { empresa } = await visualDaEmpresa(s.cnpj);
    const dados = montarDeclaracao(p, ciclo, empresa);
    // Gera o PDF antes de gravar: se o PDF falhar, nada é descontado.
    const pdf = await pdfDaDeclaracao(s.cnpj, dados);
    const r = await registrarDeclaracao({ cnpj: s.cnpj, estoqueId: p.estoqueId, quantidade, dados, origem: "portal", emitidoPor: s.login });
    await guardarPdf(s.cnpj, r.id, pdf);
    return NextResponse.json({ id: r.id, saldo: r.saldo, nome: nomePdf(dados), pdf: Buffer.from(pdf).toString("base64") });
  } catch (err) {
    if (err instanceof SaldoInsuficiente) return NextResponse.json({ error: err.message, saldo: err.saldo }, { status: 409 });
    console.error(err);
    return NextResponse.json({ error: err instanceof Error ? err.message : "Não foi possível emitir." }, { status: 503 });
  }
}
