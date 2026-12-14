import { NextResponse } from "next/server";
import { respostaNaoAutorizado } from "@/lib/auth";
import { visualDaEmpresa } from "@/lib/declaracaoServidor";
import { assinarSessaoPortal, autenticarPortal, lerSessaoPortal } from "@/lib/portalAuth";

export const runtime = "nodejs";

/** Login da empresa no portal de declarações. */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => null)) as { login?: string; senha?: string } | null;
  if (!b?.login || !b.senha) return respostaNaoAutorizado("Informe login e senha.");
  try {
    const u = await autenticarPortal(String(b.login).slice(0, 80), String(b.senha).slice(0, 200));
    if (!u) return respostaNaoAutorizado("Login ou senha incorretos.");
    return NextResponse.json(assinarSessaoPortal(u));
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "Não foi possível verificar o login." }, { status: 503 });
  }
}

/** Quem está logado e a identidade visual da empresa (logo e cor do Word modelo). */
export async function GET(req: Request) {
  const s = lerSessaoPortal(req);
  if (!s) return respostaNaoAutorizado();
  try {
    const v = await visualDaEmpresa(s.cnpj);
    return NextResponse.json(
      {
        nome: s.nome,
        razaoSocial: v.empresa.razaoSocial,
        regMapa: v.empresa.regMapa,
        logo: v.ativos.logo ? Buffer.from(v.ativos.logo).toString("base64") : null,
        cor: v.cor,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error(err);
    return NextResponse.json({ nome: s.nome, razaoSocial: s.nome, regMapa: null, logo: null, cor: null });
  }
}
