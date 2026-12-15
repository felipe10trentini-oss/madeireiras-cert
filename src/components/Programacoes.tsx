"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { baixarFontes, type FontesPdf } from "@/lib/declaracaoLgPdf";
import { escolherPasta, pastaLembrada, pastaSuportada, permissao, salvarNaPasta, type Pasta } from "@/lib/pastaComunicados";
import {
  comMes,
  cronogramaTrimestral,
  entraNoMes,
  INICIO,
  limparModelo,
  m3Texto,
  MESES,
  nomeArquivo,
  partesEditaveis,
  totaisDasTabelas,
  totalM3,
  valoresDoMes,
  type BlocoTab,
  type DadosMes,
  type ModeloProgramacao,
  type ResumoModelo,
} from "@/lib/programacao";
import { gerarPdfProgramacao } from "@/lib/programacaoPdf";
import { cabecalhoSenha, type SessaoCliente } from "@/lib/senhaEquipe";
import { pad2 } from "@/lib/util";

interface Props {
  senha: string;
  sair: () => void;
  sessao: SessaoCliente;
}

type Filtro = "todas" | "pendentes" | "conferidas" | "geradas";
type PastaComSub = Pasta & { getDirectoryHandle(nome: string, o?: { create?: boolean }): Promise<PastaComSub> };

/** Mês que a equipe prepara agora: o seguinte ao de hoje (as programações saem por volta do dia 17). */
function mesPadrao(): { ano: number; mes: number } {
  const h = new Date();
  let ano = h.getFullYear();
  let mes = h.getMonth() + 2;
  if (mes > 12) {
    mes = 1;
    ano++;
  }
  return ano < INICIO.ano ? { ...INICIO } : { ano, mes };
}

function baixar(bytes: Uint8Array, nome: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}


export function Programacoes({ senha, sair, sessao }: Props) {
  const [{ ano, mes }, setMes] = useState(mesPadrao);
  const [modelos, setModelos] = useState<ResumoModelo[] | null>(null);
  const [doMes, setDoMes] = useState<DadosMes>({});
  const [anterior, setAnterior] = useState<DadosMes>({});
  /** Edições ainda não gravadas: chave → câmara → valores. */
  const [edicao, setEdicao] = useState<Record<string, Record<string, string>>>({});
  const [filtro, setFiltro] = useState<Filtro>("todas");
  const [busca, setBusca] = useState("");
  const [aberta, setAberta] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [pasta, setPasta] = useState<{ p: Pasta; ok: boolean } | null>(null);
  const [fontes, setFontes] = useState<FontesPdf | null>(null);
  const podeCadastrar = sessao.perfil === "master" || !!sessao.acessos?.madeireiras;

  const api = useCallback(
    async (url: string, init?: RequestInit) => {
      const r = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...cabecalhoSenha(senha), ...(init?.headers ?? {}) } });
      if (r.status === 401) {
        sair();
        throw new Error("Sessão expirada.");
      }
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error ?? "Falha na comunicação com o servidor.");
      return d;
    },
    [senha, sair]
  );

  const carregar = useCallback(async () => {
    setErro(null);
    try {
      const d = await api(`/api/programacoes?ano=${ano}&mes=${mes}`);
      setModelos(((d.modelos ?? []) as ResumoModelo[]).filter((m) => entraNoMes(m, mes)));
      setDoMes(d.mes ?? {});
      setAnterior(d.anterior ?? {});
      setEdicao({});
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível carregar.");
    }
  }, [api, ano, mes]);

  useEffect(() => {
    // carrega o mês escolhido (dados do servidor)
    void carregar();
  }, [carregar]);

  useEffect(() => {
    void pastaLembrada().then(async (p) => p && setPasta({ p, ok: (await permissao(p)) === "granted" }));
  }, [api]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 7000);
    return () => clearTimeout(t);
  }, [toast]);

  /** Valores em vigor (gravado no mês → mês anterior → dezembro/2026) + a edição em curso. */
  const valores = useCallback(
    (m: ResumoModelo) => {
      const base = valoresDoMes(m, doMes[m.chave], anterior[m.chave]);
      return { ...base, ...(edicao[m.chave] ?? {}) };
    },
    [doMes, anterior, edicao]
  );
  const valoresAnteriores = useCallback((m: ResumoModelo) => valoresDoMes(m, undefined, anterior[m.chave]), [anterior]);

  /** O cronograma do trimestre (MART), para mostrar quantos dias e tratamentos saem no PDF. */
  const trimestre = (m: ResumoModelo, v: Record<string, string>) => {
    const b = m.blocos.find((x): x is BlocoTab => x.t === "tab" && !!x.trimestral);
    return b ? cronogramaTrimestral(b, v, ano, mes) : null;
  };

  const status = (m: ResumoModelo) => (doMes[m.chave]?.gerado ? "gerada" : doMes[m.chave]?.conferido ? "conferida" : "pendente");

  const lista = useMemo(() => {
    const b = busca.trim().toLowerCase();
    return (modelos ?? []).filter((m) => {
      if (b && !`${m.chave} ${m.regMapa}`.toLowerCase().includes(b)) return false;
      const s = doMes[m.chave]?.gerado ? "geradas" : doMes[m.chave]?.conferido ? "conferidas" : "pendentes";
      return filtro === "todas" || filtro === s;
    });
  }, [modelos, busca, filtro, doMes]);

  const contagem = useMemo(() => {
    const ms = modelos ?? [];
    return {
      total: ms.length,
      conferidas: ms.filter((m) => doMes[m.chave]?.conferido).length,
      geradas: ms.filter((m) => doMes[m.chave]?.gerado).length,
    };
  }, [modelos, doMes]);
  const m3Mes = useMemo(() => (modelos ?? []).reduce((s, m) => s + totalM3(m, valores(m)), 0), [modelos, valores]);
  const m3Ant = useMemo(() => (modelos ?? []).reduce((s, m) => s + totalM3(m, valoresAnteriores(m)), 0), [modelos, valoresAnteriores]);

  function editar(chave: string, id: string, v: string) {
    setEdicao((e) => ({ ...e, [chave]: { ...(e[chave] ?? {}), [id]: v } }));
  }

  async function gravar(m: ResumoModelo, o: { gerado?: boolean } = {}) {
    const v = valores(m);
    const d = await api("/api/programacoes", { method: "PUT", body: JSON.stringify({ ano, mes, chave: m.chave, valores: v, conferido: true, gerado: o.gerado }) });
    setDoMes((x) => ({ ...x, [m.chave]: d.valor }));
    setEdicao((e) => {
      const { [m.chave]: _, ...resto } = e;
      void _;
      return resto;
    });
  }

  /** Salvar: grava o mês (conferido) e já gera o PDF direto na pasta da empresa (troca o do mesmo mês). */
  async function salvar(m: ResumoModelo) {
    setOcupado(m.chave);
    try {
      await gravar(m);
    } catch (e) {
      setOcupado(null);
      return setToast(e instanceof Error ? e.message : "Não foi possível gravar.");
    }
    setOcupado(null);
    if (!pastaSuportada()) return setToast(`${m.chave}: ${MESES[mes - 1]} conferido. Para salvar o PDF na pasta, abra o site no Chrome ou no Edge.`);
    await gerarTodas(m, true);
  }

  async function repetirPendentes() {
    const pend = (modelos ?? []).filter((m) => !doMes[m.chave]?.conferido && !edicao[m.chave]);
    if (!pend.length) return setToast("Nenhuma empresa pendente sem alteração.");
    if (!confirm(`Repetir as quantidades do mês anterior em ${pend.length} empresa(s) pendente(s) e marcar como conferidas?`)) return;
    setOcupado("repetir");
    let ok = 0;
    for (const m of pend) {
      try {
        await gravar(m);
        ok++;
      } catch {
        // segue para a próxima; o toast mostra quantas foram
      }
    }
    setOcupado(null);
    setToast(`${ok} de ${pend.length} empresa(s) repetidas e conferidas.`);
  }

  async function ligarPasta(): Promise<Pasta | null> {
    try {
      if (pasta && !pasta.ok) {
        const ok = (await permissao(pasta.p, true)) === "granted";
        setPasta({ p: pasta.p, ok });
        if (!ok) setToast("Sem permissão para gravar na pasta.");
        return ok ? pasta.p : null;
      }
      if (pasta?.ok) return pasta.p;
      const p = await escolherPasta();
      if (p) setPasta({ p, ok: true });
      return p;
    } catch {
      return null; // cancelou a escolha
    }
  }

  async function pdfDe(chave: string): Promise<{ bytes: Uint8Array; nome: string; modelo: ModeloProgramacao }> {
    const resumo = modelos!.find((m) => m.chave === chave)!;
    const [{ modelo }, f] = (await Promise.all([api(`/api/programacoes/modelo?chave=${encodeURIComponent(chave)}`), fontes ?? baixarFontes()])) as [{ modelo: ModeloProgramacao }, FontesPdf];
    if (!fontes) setFontes(f);
    const bytes = await gerarPdfProgramacao({ modelo, ano, mes, valores: valores(resumo) }, f);
    return { bytes, nome: nomeArquivo(modelo, ano, mes), modelo };
  }

  async function verPdf(m: ResumoModelo) {
    setOcupado(m.chave);
    try {
      const { bytes, nome } = await pdfDe(m.chave);
      baixar(bytes, nome);
    } catch (e) {
      setToast(e instanceof Error ? e.message : "Não foi possível gerar o PDF.");
    } finally {
      setOcupado(null);
    }
  }

  /** Pasta de destino: <empresa>/<pasta das programações>/<ano>, criando o que faltar (menos a da empresa). */
  async function destino(raiz: Pasta, m: ModeloProgramacao): Promise<{ dir: Pasta; caminho: string }> {
    const r = raiz as PastaComSub;
    const sub = async (d: PastaComSub, nome: string) => {
      try {
        return await d.getDirectoryHandle(nome);
      } catch {
        return null;
      }
    };
    // a "Madeireiras 2" (normal), a pasta acima dela, ou a própria pasta da empresa
    let dir: PastaComSub | null = (await sub(r, m.chave)) ?? (r.name === m.chave ? r : null);
    if (!dir) {
      const m2 = await sub(r, "Madeireiras 2");
      if (m2) dir = await sub(m2, m.chave);
    }
    if (!dir) throw new Error(`pasta “${m.chave}” não encontrada dentro de “${raiz.name}”. Clique em “Trocar pasta” e escolha a “Madeireiras 2”.`);
    const partes = [...m.pasta.split("/").filter(Boolean), ...(m.porAno ? [String(ano)] : [])];
    for (const p of partes) dir = await dir.getDirectoryHandle(p, { create: true });
    return { dir, caminho: [m.chave, ...partes].join("/") };
  }

  async function gerarTodas(soEsta?: ResumoModelo, substituir = false) {
    if (!pastaSuportada()) return setToast("Para salvar nas pastas, abra o site no Chrome ou no Edge.");
    const alvo = soEsta ? [soEsta] : (modelos ?? []).filter((m) => doMes[m.chave]?.conferido && !doMes[m.chave]?.gerado);
    if (!alvo.length) return setToast("Nenhuma programação conferida esperando o PDF. Confira (ou repita) as empresas primeiro.");
    const raiz = await ligarPasta();
    if (!raiz) return;
    setOcupado(soEsta ? soEsta.chave : "gerar");
    const falhas: string[] = [];
    const existentes: string[] = [];
    let salvos = 0;
    let ultimo = "";
    for (const m of alvo) {
      try {
        const { bytes, nome, modelo } = await pdfDe(m.chave);
        const { dir, caminho } = await destino(raiz, modelo);
        const r = await salvarNaPasta(dir, nome, bytes, substituir);
        if (r === "existe") existentes.push(`${caminho}/${nome}`);
        else {
          salvos++;
          ultimo = `${caminho}/${nome}`;
        }
        await gravar(m, { gerado: true });
      } catch (e) {
        falhas.push(`${m.chave}: ${e instanceof Error ? e.message : "erro"}`);
      }
    }
    setOcupado(null);
    const partes = [soEsta && salvos === 1 ? `PDF salvo em ${ultimo}.` : `${salvos} PDF(s) salvos nas pastas.`];
    if (existentes.length) partes.push(`${existentes.length} já existia(m) e ficaram como estavam (apague o antigo para gerar de novo): ${existentes.slice(0, 3).join("; ")}${existentes.length > 3 ? "…" : ""}`);
    if (falhas.length) partes.push(`Falharam: ${falhas.slice(0, 4).join("; ")}${falhas.length > 4 ? "…" : ""}`);
    setToast(partes.join(" "));
  }

  async function importar(arq: File) {
    setOcupado("importar");
    try {
      const d = JSON.parse(await arq.text()) as { modelos?: unknown[] };
      const lista = (d.modelos ?? []).map(limparModelo).filter((m): m is ModeloProgramacao => !!m);
      if (!lista.length) throw new Error("Arquivo sem empresas.");
      let ok = 0;
      const falhas: string[] = [];
      for (const m of lista) {
        setToast(`Importando ${ok + falhas.length + 1} de ${lista.length}: ${m.chave}…`);
        try {
          await api("/api/programacoes/modelo", { method: "PUT", body: JSON.stringify({ modelo: m }) });
          ok++;
        } catch (e) {
          falhas.push(`${m.chave} (${e instanceof Error ? e.message : "erro"})`);
        }
      }
      setToast(`${ok} empresa(s) importadas.${falhas.length ? ` Falharam: ${falhas.join("; ")}` : ""}`);
      await carregar();
    } catch (e) {
      setToast(e instanceof Error ? e.message : "Não foi possível ler o arquivo.");
    } finally {
      setOcupado(null);
    }
  }

  const ant = { ano: mes === 1 ? ano - 1 : ano, mes: mes === 1 ? 12 : mes - 1 };
  const rotAnt = `${MESES[ant.mes - 1].slice(0, 3)}/${ant.ano}`;
  const rotMes = `${MESES[mes - 1].slice(0, 3)}/${ano}`;
  const mudarMes = (delta: number) =>
    setMes(({ ano: a, mes: m }) => {
      let n = m + delta;
      let y = a;
      if (n < 1) {
        n = 12;
        y--;
      } else if (n > 12) {
        n = 1;
        y++;
      }
      return y < INICIO.ano ? { ano: a, mes: m } : { ano: y, mes: n };
    });
  const pendentesGerar = (modelos ?? []).filter((m) => doMes[m.chave]?.conferido && !doMes[m.chave]?.gerado).length;

  return (
    <div className="view">
      <div className="toolbar" style={{ alignItems: "center" }}>
        <button type="button" className="btn" onClick={() => mudarMes(-1)} disabled={ano === INICIO.ano && mes === INICIO.mes} aria-label="Mês anterior">
          ‹
        </button>
        <div style={{ fontSize: 20, fontWeight: 700, minWidth: 190, textAlign: "center" }}>
          {pad2(mes)}/{ano} · {MESES[mes - 1][0].toUpperCase() + MESES[mes - 1].slice(1)}
        </div>
        <button type="button" className="btn" onClick={() => mudarMes(1)} aria-label="Próximo mês">
          ›
        </button>
        <div className="spacer" style={{ flex: 1 }} />
        <button type="button" className="btn" onClick={() => void repetirPendentes()} disabled={!!ocupado || !modelos?.length}>
          Repetir {rotAnt} nas pendentes
        </button>
        <button type="button" className="btn primary" onClick={() => void gerarTodas()} disabled={!!ocupado || !pendentesGerar}>
          {ocupado === "gerar" ? "Gerando…" : `Gerar PDFs e salvar nas pastas (${pendentesGerar})`}
        </button>
      </div>

      {erro && (
        <div className="alert-box critical" role="alert">
          <h4>Não foi possível carregar</h4>
          <ul>
            <li>{erro}</li>
          </ul>
        </div>
      )}

      <div className="grid kpis cinco">
        <div className="card">
          <div className="kpi-label">Empresas</div>
          <div className="kpi-valor">{contagem.total}</div>
          <div className="kpi-sub">MART só no 1º mês do trimestre; Berneck fica fora</div>
        </div>
        <div className="card">
          <div className="kpi-label">Conferidas</div>
          <div className="kpi-valor">{contagem.conferidas}</div>
          <div className="kpi-sub">{contagem.total - contagem.conferidas} pendente(s)</div>
        </div>
        <div className="card">
          <div className="kpi-label">PDF salvo</div>
          <div className="kpi-valor">{contagem.geradas}</div>
          <div className="kpi-sub">{pendentesGerar} esperando o PDF</div>
        </div>
        <div className="card">
          <div className="kpi-label">Total {rotMes}</div>
          <div className="kpi-valor">{m3Texto(m3Mes)} m³</div>
          <div className="kpi-sub">
            {rotAnt}: {m3Texto(m3Ant)} m³
          </div>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 14 }}>
        <div className="filtros">
          <div className="field">
            <label htmlFor="busca-prog">Buscar</label>
            <input id="busca-prog" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Empresa ou registro" />
          </div>
          <div className="field">
            <label htmlFor="filtro-prog">Situação</label>
            <select id="filtro-prog" value={filtro} onChange={(e) => setFiltro(e.target.value as Filtro)}>
              <option value="todas">Todas</option>
              <option value="pendentes">Pendentes</option>
              <option value="conferidas">Conferidas (sem PDF)</option>
              <option value="geradas">PDF salvo</option>
            </select>
          </div>
          <div className="spacer" style={{ flex: 1 }} />
          <span className="hint">
            {!pastaSuportada()
              ? "Para salvar nas pastas, use o Chrome ou o Edge."
              : pasta?.ok
                ? `Salvando em: ${pasta.p.name}`
                : "Ao gerar, o site pede a pasta “Madeireiras 2” e salva em <empresa>/Programação…/<ano>."}
          </span>
          {pastaSuportada() && (
            <button
              type="button"
              className="btn btn-sm"
              disabled={!!ocupado}
              onClick={async () => {
                try {
                  const p = await escolherPasta();
                  if (p) {
                    setPasta({ p, ok: true });
                    setToast(`Pasta escolhida: ${p.name}`);
                  }
                } catch {
                  // cancelou
                }
              }}
            >
              {pasta ? "Trocar pasta" : "Escolher pasta"}
            </button>
          )}
          {podeCadastrar && (
            <label className="btn btn-sm" style={{ cursor: "pointer" }}>
              {ocupado === "importar" ? "Importando…" : "Importar cadastro (.json)"}
              <input
                type="file"
                accept=".json,application/json"
                hidden
                disabled={!!ocupado}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) void importar(f);
                }}
              />
            </label>
          )}
        </div>
      </div>

      {modelos && !modelos.length && (
        <div className="alert-box" role="status">
          <h4>Nenhuma empresa no cadastro das programações</h4>
          <ul>
            <li>{podeCadastrar ? "Use “Importar cadastro (.json)” com o arquivo preparado das empresas." : "Peça a quem tem acesso aos Cadastros para importar o cadastro."}</li>
          </ul>
        </div>
      )}

      <div className="table-wrap">
        <table className="dados">
          <thead>
            <tr>
              <th>Empresa</th>
              <th>Registro</th>
              <th style={{ textAlign: "right" }}>{rotAnt} (m³)</th>
              <th style={{ textAlign: "right" }}>{rotMes} (m³)</th>
              <th>Situação</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {!modelos && (
              <tr>
                <td colSpan={6} className="empty-row">
                  Carregando…
                </td>
              </tr>
            )}
            {modelos && !lista.length && modelos.length > 0 && (
              <tr>
                <td colSpan={6} className="empty-row">
                  Nenhuma empresa neste filtro.
                </td>
              </tr>
            )}
            {lista.map((m) => {
              const v = valores(m);
              const va = valoresAnteriores(m);
              const s = status(m);
              const editada = !!edicao[m.chave];
              const mudou = Object.keys(v).some((id) => v[id] !== va[id]);
              const grupos = aberta === m.chave ? partesEditaveis(m) : [];
              const totais = aberta === m.chave ? totaisDasTabelas(m, v) : {};
              const aberto = aberta === m.chave;
              return [
                <tr key={m.chave} style={{ cursor: "pointer" }} onClick={() => setAberta(aberto ? null : m.chave)}>
                  <td style={{ fontWeight: 600 }}>
                    {aberto ? "▾" : "▸"} {m.chave}
                    {m.trimestral && <span className="hint"> · trimestral</span>}
                  </td>
                  <td className="mono">{m.regMapa}</td>
                  <td style={{ textAlign: "right" }} className="mono">
                    {m.trimestral ? "—" : m3Texto(totalM3(m, va))}
                  </td>
                  <td style={{ textAlign: "right", fontWeight: 600 }} className="mono">
                    {m.trimestral ? `${trimestre(m, v)?.linhas.length ?? 0} tratamentos` : m3Texto(totalM3(m, v))}
                    {mudou && <span className="hint"> · alterado</span>}
                  </td>
                  <td>
                    {editada ? (
                      <span className="badge pendente">não salvo</span>
                    ) : s === "gerada" ? (
                      <span className="badge pago">PDF salvo</span>
                    ) : s === "conferida" ? (
                      <span className="badge marca">conferida</span>
                    ) : (
                      <span className="badge pendente">pendente</span>
                    )}
                  </td>
                  <td style={{ textAlign: "right" }} onClick={(e) => e.stopPropagation()}>
                    <button type="button" className="btn btn-sm" disabled={!!ocupado} onClick={() => void verPdf(m)} title="Baixa o PDF para conferir">
                      {ocupado === m.chave ? "…" : "Ver PDF"}
                    </button>
                  </td>
                </tr>,
                aberto && (
                  <tr key={`${m.chave}-det`}>
                    <td colSpan={6} style={{ whiteSpace: "normal", background: "var(--surface-2)" }}>
                      {!grupos.length && <p className="hint">Este documento não tem partes marcadas para mudar por mês (só o mês do título).</p>}
                      {(() => {
                        // a tabela do cronograma primeiro; os textos que mudam (cronograma, volumes) ficam recolhidos
                        const temTabela = grupos.some((g) => g.tabela);
                        const render = (lista: typeof grupos) => lista.map((g, gi) => (
                        <div key={gi} style={{ marginBottom: 12 }}>
                          <div style={{ fontWeight: 600, margin: "4px 0 6px" }}>{comMes(g.titulo, ano, mes) || "Cronograma"}</div>
                          {g.tabela ? (
                            <table className="dados" style={{ background: "var(--surface)" }}>
                              <thead>
                                <tr>
                                  {g.tabela.linhas[0]?.map((c, ci) => (
                                    <th key={ci}>{c.texto}</th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {g.tabela.linhas.slice(1).map((l, ri) => (
                                  <tr key={ri}>
                                    {l.map((c, ci) => {
                                      const k = `${g.tabela!.id}:${ri + 1}:${ci}`;
                                      if (!(k in v)) return <td key={ci} style={k in totais ? { fontWeight: 700 } : undefined}>{totais[k] ?? c.texto}</td>;
                                      return (
                                        <td key={ci}>
                                          <input
                                            value={v[k]}
                                            onChange={(e) => editar(m.chave, k, e.target.value)}
                                            aria-label={`${l[0]?.texto ?? ""} ${g.tabela!.linhas[0]?.[ci]?.texto ?? ""}`}
                                            title={`${rotAnt}: ${va[k]}`}
                                            style={{ maxWidth: 160, fontWeight: v[k] !== va[k] ? 700 : undefined }}
                                          />
                                          {v[k] !== va[k] && <div className="hint">antes: {va[k]}</div>}
                                        </td>
                                      );
                                    })}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          ) : (
                            <div style={{ display: "grid", gap: 6 }}>
                              {g.partes.map((pt) => (
                                <div key={pt.chave} style={{ display: "flex", gap: 8, alignItems: "baseline" }}>
                                  <span className="mono" style={{ minWidth: 28 }}>
                                    {pt.rotulo}
                                  </span>
                                  <div style={{ flex: 1 }}>
                                    <input
                                      value={v[pt.chave]}
                                      onChange={(e) => editar(m.chave, pt.chave, e.target.value)}
                                      aria-label={pt.original}
                                      style={{ width: "100%", fontWeight: v[pt.chave] !== va[pt.chave] ? 700 : undefined }}
                                    />
                                    {v[pt.chave] !== va[pt.chave] && <div className="hint">antes: {va[pt.chave]}</div>}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      ));
                        if (!temTabela) return render(grupos);
                        const textos = grupos.filter((g) => !g.tabela);
                        return (
                          <>
                            {render(grupos.filter((g) => g.tabela))}
                            {textos.length > 0 && (
                              <details style={{ marginBottom: 12 }}>
                                <summary className="hint" style={{ cursor: "pointer" }}>Outros textos do documento (cronograma, volumes) — abrir só se mudar</summary>
                                <div style={{ marginTop: 8 }}>{render(textos)}</div>
                              </details>
                            )}
                          </>
                        );
                      })()}
                      {m.trimestral && (() => {
                        const c = trimestre(m, v);
                        if (!c) return null;
                        return (
                          <div className="hint" style={{ marginBottom: 12 }}>
                            {c.dias} dias, {c.linhas.length} tratamentos no trimestre. Ficam fora: {c.fora.join("; ") || "nenhum feriado"}.
                            {c.avisos.map((a) => <div key={a} style={{ fontWeight: 700 }}>{a}</div>)}
                          </div>
                        );
                      })()}
                      <div className="actions" style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                        <button type="button" className="btn primary btn-sm" disabled={!!ocupado} onClick={() => void salvar(m)}>
                          {editada ? "Salvar e gerar PDF na pasta" : s === "pendente" ? m.trimestral ? "Conferida e salvar PDF na pasta" : `Conferida (igual a ${rotAnt}) e salvar PDF na pasta` : "Salvar e gerar PDF de novo"}
                        </button>
                        {editada && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() =>
                              setEdicao((e) => {
                                const { [m.chave]: _, ...r } = e;
                                void _;
                                return r;
                              })
                            }
                          >
                            Desfazer
                          </button>
                        )}
                        <span className="hint">
                          Arquivo: {[m.chave, m.pasta, m.porAno ? String(ano) : ""].filter(Boolean).join(" / ")} / {nomeArquivo(m, ano, mes)}
                          {doMes[m.chave]?.por ? ` · por ${doMes[m.chave]!.por}` : ""}
                        </span>
                      </div>
                    </td>
                  </tr>
                ),
              ];
            })}
          </tbody>
        </table>
      </div>

      {toast && (
        <div id="toast-host" role="status">
          <div className="toast">{toast}</div>
        </div>
      )}
    </div>
  );
}
