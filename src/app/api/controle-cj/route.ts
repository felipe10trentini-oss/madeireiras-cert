import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { lerSessao, respostaNaoAutorizado } from "@/lib/auth";
import { ANO_MODELO_NOVO } from "@/lib/comunicado2027Texto";
import { anoDaData, CAMPOS_DEPOIS, CAMPOS_PROGRAMACAO, controleDe, erroDaLinha, horarioCj, numerar, semAcento, ultimosUsados, veiculoDa, type CampoCj, type EmpresaCj, type EstadoCj, type LinhaCj, type SituacaoCj } from "@/lib/controleCj";
import { comControleCj, descartarRegistros } from "@/lib/controleCjDb";

export const runtime = "nodejs";

/** Recusa que o operador entende (volta como 400 com a mensagem). */
class Recusa extends Error {}

const txt = (v: unknown, max = 200) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const semCache = { headers: { "Cache-Control": "no-store" } };
const TODOS = [...CAMPOS_PROGRAMACAO, ...CAMPOS_DEPOIS];
const campos = (o: Record<string, unknown>) => Object.fromEntries(TODOS.map((k) => [k, txt(o?.[k])])) as Record<CampoCj, string>;
const lista = (v: unknown, max: number) => (Array.isArray(v) ? (v.slice(0, max) as Record<string, unknown>[]) : []);

function empresasDe(v: unknown): EmpresaCj[] {
  const out = lista(v, 1000).map((e) => ({ empresa: txt(e?.empresa, 80), nome: txt(e?.nome), cnpj: txt(e?.cnpj, 20), endereco: txt(e?.endereco, 300), email: txt(e?.email, 120), telefone: txt(e?.telefone, 60), contratante: txt(e?.contratante, 300), contato: txt(e?.contato, 120), telefoneResp: txt(e?.telefoneResp, 60), obs: txt(e?.obs) })).filter((e) => e.empresa);
  if (new Set(out.map((e) => semAcento(e.empresa))).size !== out.length) throw new Recusa("Há dois cadastros com o mesmo nome curto.");
  return out;
}

const linhasDe = (estado: EstadoCj, ids: Set<string>) => {
  const ls = estado.linhas.filter((l) => ids.has(l.id));
  if (!ls.length || ls.length !== ids.size) throw new Recusa("Alguma linha mudou em outro computador: confira a lista atualizada.");
  if (ls.some((l) => anoDaData(l.data) < ANO_MODELO_NOVO)) throw new Recusa("Os tratamentos de 2026 são só para consulta: altere na planilha e importe de novo.");
  return ls;
};

/** O controle pedido em ?controle=cj|mann. */
const controleDo = (req: Request) => controleDe(new URL(req.url).searchParams.get("controle") ?? "cj");
const semControle = () => NextResponse.json({ error: "Controle inválido." }, { status: 400 });

export async function GET(req: Request) {
  if (!lerSessao(req)) return respostaNaoAutorizado();
  const cfg = controleDo(req);
  if (!cfg) return semControle();
  try {
    return NextResponse.json(await comControleCj(cfg), semCache);
  } catch (err) {
    console.error(`Falha ao ler o controle da ${cfg.nome}`, err);
    return NextResponse.json({ error: `Não consegui ler o controle da ${cfg.nome}.` }, { status: 503 });
  }
}

/** { acao: "lancar" | "editar" | "excluir" | "comunicar" | "desfazer" | "corrigir" | "descartar" | "empresas" | "importar", … } */
export async function POST(req: Request) {
  const sessao = lerSessao(req);
  if (!sessao) return respostaNaoAutorizado();
  const cfg = controleDo(req);
  if (!cfg) return semControle();
  const b = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const por = sessao.nome;
  const ids = new Set(Array.isArray(b.ids) ? b.ids.filter((x): x is string => typeof x === "string").slice(0, 60) : []);
  try {
    let mudar: (e: EstadoCj, emitidos: string[]) => void;
    if (b.acao === "lancar") {
      const novas = lista(b.linhas, 60).map((o): LinhaCj => {
        const c = campos(o);
        const erro = erroDaLinha(c);
        if (erro) throw new Recusa(`${c.data} ${c.horario}: ${erro}.`);
        return { ...c, id: randomUUID(), numero: "", horario: horarioCj(c.horario)!, situacao: "pendente", ciclo: "", certificado: "", por };
      });
      if (!novas.length) throw new Recusa("Nenhum tratamento para lançar.");
      mudar = (e) => void e.linhas.push(...novas);
    } else if (b.acao === "editar") {
      const pedidos = (b.campos ?? {}) as Record<string, unknown>;
      const situacao = b.situacao as SituacaoCj | undefined;
      mudar = (e) => {
        const [l] = linhasDe(e, new Set([txt(b.id, 60)]));
        const novos = Object.fromEntries(TODOS.filter((k) => typeof pedidos[k] === "string").map((k) => [k, txt(pedidos[k])])) as Partial<Record<CampoCj, string>>;
        if (novos.horario) novos.horario = horarioCj(novos.horario) ?? novos.horario;
        if (l.situacao !== "pendente" && CAMPOS_PROGRAMACAO.some((k) => novos[k] != null && novos[k] !== l[k])) throw new Recusa(`O comunicado ${l.numero} já saiu: use Retificar na linha dele.`);
        Object.assign(l, novos, { por });
        if (l.situacao === "pendente") {
          const erro = erroDaLinha(l);
          if (erro) throw new Recusa(`Não salvei: ${erro}.`);
        }
        if (situacao === "nao_executado" || situacao === "comunicado") {
          if (l.situacao !== "comunicado" && l.situacao !== "nao_executado") throw new Recusa("Só um tratamento já comunicado pode ser marcado como não executado.");
          l.situacao = situacao;
        }
      };
    } else if (b.acao === "corrigir") {
      // Comunicado que saiu errado e não foi peticionado: muda a linha e mantém o número (o PDF é refeito na tela).
      const pedidos = (b.campos ?? {}) as Record<string, unknown>;
      mudar = (e) => {
        const [l] = linhasDe(e, new Set([txt(b.id, 60)]));
        if (l.situacao !== "comunicado" || l.retificacao) throw new Recusa(`O ${l.numero} já foi retificado ou cancelado: use Retificar.`);
        if (l.certificado) throw new Recusa(`O ${l.numero} já tem certificado: não dá para corrigir.`);
        const novos = Object.fromEntries((["data", "horario", "unidade", "material", "quantidade"] as const).filter((k) => typeof pedidos[k] === "string").map((k) => [k, txt(pedidos[k])])) as Partial<Record<CampoCj, string>>;
        if (novos.horario) novos.horario = horarioCj(novos.horario) ?? novos.horario;
        const erro = erroDaLinha({ ...l, ...novos });
        if (erro) throw new Recusa(`Não corrigi: ${erro}.`);
        if (novos.data && anoDaData(novos.data) !== anoDaData(l.data)) throw new Recusa("O ano não pode mudar: o número é do ano do tratamento.");
        if (cfg.mann && novos.quantidade && novos.quantidade !== l.quantidade) l.total = "";
        if (cfg.mann && novos.unidade && novos.unidade !== l.unidade) l.veiculo = veiculoDa(novos.unidade, e.linhas);
        Object.assign(l, novos, { por });
      };
    } else if (b.acao === "excluir") {
      mudar = (e) => {
        if (linhasDe(e, ids).some((l) => l.situacao !== "pendente")) throw new Recusa("O comunicado já saiu: use Retificar na linha dele.");
        e.linhas = e.linhas.filter((l) => !ids.has(l.id));
      };
    } else if (b.acao === "comunicar") {
      // Reserva os números antes de gerar os PDFs.
      mudar = (e, emitidos) => {
        const ls = linhasDe(e, ids);
        if (ls.some((l) => l.situacao !== "pendente")) throw new Recusa("Algum destes comunicados já saiu em outro computador: confira a lista atualizada.");
        const numeros = numerar(e.linhas, emitidos, ids);
        for (const l of ls) Object.assign(l, { numero: numeros.get(l.id)!, situacao: "comunicado", por });
      };
    } else if (b.acao === "desfazer") {
      // Os PDFs não saíram: devolve os números, menos os que chegaram a ser registrados.
      mudar = (e, emitidos) => {
        for (const l of e.linhas) if (ids.has(l.id) && l.situacao === "comunicado" && !emitidos.includes(l.numero)) Object.assign(l, { numero: "", situacao: "pendente" });
      };
    } else if (b.acao === "descartar") {
      const numero = txt(b.numero, 20);
      const conferir = (e: EstadoCj, emitidos: string[]) => {
        const u = ultimosUsados(e.linhas, emitidos).find((x) => x.numero === numero);
        if (!u) throw new Recusa(`O ${numero} não é o último número usado: confira a lista atualizada.`);
        if (u.linha?.certificado) throw new Recusa(`O ${numero} já tem certificado: não dá para descartar.`);
        return u;
      };
      const antes = await comControleCj(cfg);
      const { variantes } = conferir(antes, antes.emitidos);
      if (variantes.length) await descartarRegistros(cfg, variantes);
      mudar = (e) => void (e.linhas = e.linhas.filter((l) => l.numero !== numero || !!l.certificado));
    } else if (b.acao === "empresas") {
      const empresas = empresasDe(b.empresas);
      mudar = (e) => void (e.empresas = empresas);
    } else if (b.acao === "importar") {
      const empresas = empresasDe(b.empresas);
      const antigas = lista(b.linhas, 5000).map((o): LinhaCj => {
        const s = o.situacao as SituacaoCj;
        return { ...campos(o), id: randomUUID(), numero: txt(o.numero, 30), situacao: ["cancelado", "nao_executado"].includes(s) ? s : "comunicado" };
      });
      if (!antigas.length) throw new Recusa("Não achei tratamentos de 2026 na planilha.");
      if (antigas.some((l) => !anoDaData(l.data) || anoDaData(l.data) >= ANO_MODELO_NOVO)) throw new Recusa("A importação é só do histórico até 2026.");
      mudar = (e) => {
        // Troca só o histórico; o que foi lançado no site fica. Empresa já cadastrada no site não muda.
        e.linhas = [...antigas, ...e.linhas.filter((l) => anoDaData(l.data) >= ANO_MODELO_NOVO)];
        e.empresas = [...e.empresas, ...empresas.filter((n) => !e.empresas.some((x) => semAcento(x.empresa) === semAcento(n.empresa)))];
      };
    } else return NextResponse.json({ error: "Pedido inválido." }, { status: 400 });
    return NextResponse.json(await comControleCj(cfg, mudar), semCache);
  } catch (err) {
    if (err instanceof Recusa) return NextResponse.json({ error: err.message }, { status: 400 });
    console.error(`Falha ao gravar o controle da ${cfg.nome}`, err);
    return NextResponse.json({ error: `Não consegui gravar o controle da ${cfg.nome}: nada mudou.` }, { status: 503 });
  }
}
