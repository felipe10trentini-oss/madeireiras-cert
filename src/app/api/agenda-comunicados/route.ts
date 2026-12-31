import { NextResponse } from "next/server";
import { comunicadoValendo, linkDoComunicado, partesDoNumero } from "@/lib/comunicadoLink";
import { CONTROLES, semAcento } from "@/lib/controleCj";
import { comControleCj } from "@/lib/controleCjDb";

export const runtime = "nodejs";

// Comunicados da Mann Móvel para o Agendamento HT do Controle Geral (outro site e outro banco), só leitura. Quem
// pede manda a sessão do Controle Geral; aqui ela é conferida lá mesmo: só passa quem enxerga a agenda. A chave
// abaixo é a pública do Controle Geral (a mesma que está na página dele).
const GERAL = "https://vjbyyjfmilmeyzeiinxf.supabase.co";
const CHAVE_PUBLICA = "sb_publishable_HgnI-KSEvq1PJet6fmrV_g_MRf6HK4M";
const ORIGENS = ["https://controle-geral-mann-exata.vercel.app", "https://controle-glp.vercel.app", ...(process.env.NODE_ENV === "development" ? ["http://localhost:4173"] : [])];

function cors(req: Request): Record<string, string> {
  const o = req.headers.get("origin") ?? "";
  return { Vary: "Origin", "Cache-Control": "no-store", ...(ORIGENS.includes(o) ? { "Access-Control-Allow-Origin": o, "Access-Control-Allow-Headers": "Authorization", "Access-Control-Allow-Methods": "GET" } : {}) };
}

async function veAgenda(req: Request): Promise<boolean> {
  const auth = req.headers.get("authorization") ?? "";
  // Sessão de pessoa (JWT); a chave pública sozinha não serve.
  if (!/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(auth)) return false;
  const r = await fetch(`${GERAL}/rest/v1/ht_agendamentos?select=id&limit=1`, { headers: { apikey: CHAVE_PUBLICA, Authorization: auth }, cache: "no-store", signal: AbortSignal.timeout(8000) });
  if (!r.ok) return false;
  const linhas = await r.json();
  return Array.isArray(linhas) && linhas.length > 0;
}

export function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: cors(req) });
}

/** ?data=2027-01-04 -> os comunicados emitidos para tratamentos do dia. */
export async function GET(req: Request) {
  const headers = cors(req);
  const url = new URL(req.url);
  const m = (url.searchParams.get("data") ?? "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return NextResponse.json({ error: "Informe a data." }, { status: 400, headers });
  try {
    if (!(await veAgenda(req))) return NextResponse.json({ error: "Sem acesso ao Agendamento HT." }, { status: 401, headers });
    const controle = await comControleCj(CONTROLES.mann);
    const doDia = controle.linhas.filter((l) => l.numero && l.data === `${m[3]}/${m[2]}/${m[1]}`);
    const comunicados = await Promise.all(
      doDia.map(async (l) => {
        const p = partesDoNumero(l.numero);
        const c = p && (await comunicadoValendo(...p));
        const e = controle.empresas.find((x) => semAcento(x.empresa) === semAcento(l.empresa));
        return {
          numero: l.retificacao ? `${l.numero}-${l.retificacao}` : l.numero,
          situacao: l.situacao,
          // Muda a cada emissão, alteração ou correção: serve para saber se o operador recebeu a última.
          versao: c ? `${c.atual.numero} ${c.atual.emitidoEm}` : l.numero,
          link: p && c ? linkDoComunicado(url.origin, ...p, c.original, m[0]) : null,
          cliente: l.empresa,
          razao: e?.nome ?? "",
          cnpj: e?.cnpj ?? "",
          endereco: e?.endereco ?? "",
          contato: e?.contato ?? "",
          telefone: e?.telefoneResp || e?.telefone || "",
          horario: l.horario,
          cidade: l.local,
          material: l.material,
          quantidade: l.quantidade,
          placa: l.veiculo ?? "",
        };
      })
    );
    return NextResponse.json({ comunicados }, { headers });
  } catch (err) {
    console.error("Falha ao listar os comunicados para a agenda", err);
    return NextResponse.json({ error: "Não consegui ler os comunicados agora." }, { status: 503, headers });
  }
}
