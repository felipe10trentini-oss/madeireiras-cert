import { NextResponse } from "next/server";
import { lerSessao, podeAcessar, respostaNaoAutorizado } from "@/lib/auth";
import { limparModelo } from "@/lib/programacao";
import { gravarModelo, lerModelo } from "@/lib/programacoesDb";

export const runtime = "nodejs";

/** O modelo completo de uma empresa, com logo e mapa (para gerar o PDF). ?chave=Ponte%20Alta */
export async function GET(req: Request) {
  if (!lerSessao(req)) return respostaNaoAutorizado();
  const chave = (new URL(req.url).searchParams.get("chave") ?? "").slice(0, 120);
  if (!chave) return NextResponse.json({ error: "Informe a empresa." }, { status: 400 });
  const modelo = await lerModelo(chave);
  if (!modelo) return NextResponse.json({ error: "Empresa sem cadastro de programação." }, { status: 404 });
  return NextResponse.json({ modelo }, { headers: { "Cache-Control": "no-store" } });
}

/** { modelo }: grava ou troca o cadastro de uma empresa (importação ou edição). Pede a permissão de Cadastros. */
export async function PUT(req: Request) {
  if (!podeAcessar(req, "madeireiras")) return respostaNaoAutorizado("Sem permissão para mudar o cadastro das programações.");
  const b = (await req.json().catch(() => null)) as { modelo?: unknown } | null;
  const modelo = limparModelo(b?.modelo);
  if (!modelo) return NextResponse.json({ error: "Cadastro incompleto (empresa e locais)." }, { status: 400 });
  const tam = (modelo.logo?.dados.length ?? 0) + (modelo.mapa?.dados.length ?? 0);
  if (tam > 4 * 1024 * 1024) return NextResponse.json({ error: "Imagens muito grandes (máx. 3 MB)." }, { status: 413 });
  try {
    await gravarModelo(modelo);
    return NextResponse.json({ ok: true, chave: modelo.chave });
  } catch (err) {
    console.error("Falha ao gravar o cadastro da programação", err);
    return NextResponse.json({ error: "Não foi possível gravar." }, { status: 503 });
  }
}
