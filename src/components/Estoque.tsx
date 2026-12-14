"use client";

import { useCallback, useEffect, useState } from "react";
import { lerEstoqueDoRelatorio, qtdBR, type CicloEstoque, type CicloImportado, type DeclaracaoEmitida } from "@/lib/estoque";
import type { MadeireiraSalva } from "@/lib/madeireirasDb";
import { cabecalhoSenha } from "@/lib/senhaEquipe";
import { soDigitos } from "@/lib/util";

// Aba Estoque (equipe): saldo de cada ciclo das empresas que usam o portal de declarações, carga
// pelo relatório do MAPA e a revisão das declarações que o cliente emitiu fora do expediente.

const CNPJ_MAXI = "21495060000283";

export function Estoque({ senha, sair }: { senha: string; sair: () => void }) {
  const [empresas, setEmpresas] = useState<MadeireiraSalva[]>([]);
  const [cnpj, setCnpj] = useState(CNPJ_MAXI);
  const [ciclos, setCiclos] = useState<CicloEstoque[] | null>(null);
  const [decls, setDecls] = useState<DeclaracaoEmitida[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [lido, setLido] = useState<{ nome: string; ciclos: CicloImportado[]; desdobrados: number } | null>(null);
  const [soSaldo, setSoSaldo] = useState(true);

  const pedir = useCallback(
    async (url: string, init?: RequestInit) => {
      const r = await fetch(url, { ...init, headers: { ...cabecalhoSenha(senha), ...(init?.headers ?? {}) }, cache: "no-store" });
      if (r.status === 401) sair();
      return r;
    },
    [senha, sair]
  );

  useEffect(() => {
    pedir("/api/madeireiras")
      .then((r) => r.json())
      .then((j) => setEmpresas(j.empresas ?? []))
      .catch(() => undefined);
  }, [pedir]);

  const carregar = useCallback(async () => {
    const r = await pedir(`/api/estoque?cnpj=${cnpj}`);
    const j = await r.json().catch(() => ({}));
    setErro(null);
    if (!r.ok) {
      setErro(j.error ?? "Não foi possível ler o estoque.");
      setCiclos([]);
      return;
    }
    setCiclos(j.ciclos);
    setDecls(j.declaracoes);
  }, [cnpj, pedir]);

  useEffect(() => {
    // Depois do render (a leitura é assíncrona; nada muda de estado antes da resposta).
    void Promise.resolve().then(carregar);
  }, [carregar]);

  async function lerArquivo(file?: File) {
    if (!file) return;
    setErro(null);
    try {
      const r = await lerEstoqueDoRelatorio(await file.arrayBuffer());
      setLido({ nome: file.name, ...r });
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não consegui ler o relatório.");
    }
  }

  async function importar() {
    if (!lido) return;
    const r = await pedir("/api/estoque", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cnpj, ciclos: lido.ciclos }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return setErro(j.error ?? "Não foi possível importar.");
    setAviso(`Estoque atualizado: ${j.novos} ciclos novos, ${j.atualizados} atualizados.`);
    setLido(null);
    await carregar();
  }

  async function bloquear(c: CicloEstoque) {
    await pedir("/api/estoque", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cnpj, id: c.id, bloqueado: !c.bloqueado }) });
    await carregar();
  }

  async function marcar(d: DeclaracaoEmitida, acao: "revisar" | "cancelar") {
    let motivo: string | null = null;
    if (acao === "cancelar") {
      motivo = window.prompt(`Cancelar a declaração NF-e ${d.nfe} (${qtdBR(d.quantidade)} do ciclo ${d.certificado})? O saldo volta para o ciclo.\n\nMotivo:`);
      if (!motivo?.trim()) return;
    }
    const r = await pedir("/api/estoque/declaracoes", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cnpj, id: d.id, acao, motivo }) });
    if (!r.ok) setErro((await r.json().catch(() => ({}))).error ?? "Não foi possível atualizar.");
    await carregar();
  }

  async function verPdf(d: DeclaracaoEmitida) {
    const r = await pedir(`/api/estoque/declaracoes?cnpj=${cnpj}&id=${d.id}`);
    if (!r.ok) return setErro((await r.json().catch(() => ({}))).error ?? "Não foi possível abrir o PDF.");
    const url = URL.createObjectURL(await r.blob());
    window.open(url, "_blank");
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  const visiveis = (ciclos ?? []).filter((c) => !soSaldo || c.saldo > 0);
  const pendentes = decls.filter((d) => d.origem === "portal" && !d.revisadaEm && !d.canceladaEm).length;
  const empresa = empresas.find((e) => soDigitos(e.cnpj) === cnpj);

  return (
    <div className="view">
      <section className="card" style={{ marginBottom: 18 }}>
        <div style={{ display: "flex", gap: 16, alignItems: "end", flexWrap: "wrap" }}>
          <div className="field" style={{ minWidth: 260 }}>
            <label htmlFor="est-emp">Empresa</label>
            <select id="est-emp" value={cnpj} onChange={(e) => setCnpj(e.target.value)}>
              {!empresas.length && <option value={CNPJ_MAXI}>Maxi</option>}
              {empresas.map((e) => (
                <option key={e.cnpj} value={soDigitos(e.cnpj)}>
                  {e.apelido}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="est-rel">Relatório do MAPA (.xlsx) — abas TÉRMICO e C.T. Desdobrados</label>
            <input id="est-rel" type="file" accept=".xlsx" onChange={(e) => void lerArquivo(e.target.files?.[0])} />
          </div>
          <a href="/portal" target="_blank" rel="noreferrer" style={{ marginLeft: "auto", fontSize: 13 }}>
            Abrir o portal do cliente ↗
          </a>
        </div>
        {lido && (
          <div style={{ marginTop: 14, padding: 12, background: "var(--surface-2)", borderRadius: 8, fontSize: 14 }}>
            <b>{lido.nome}</b>: {lido.ciclos.length} certificados mestres, {lido.desdobrados} desdobrados já emitidos. Saldo total:{" "}
            {qtdBR(lido.ciclos.reduce((a, c) => a + Math.max(0, c.quantidade - c.consumoAnterior), 0))}.{" "}
            <button className="btn" onClick={() => void importar()} style={{ marginLeft: 8 }}>
              Importar para {empresa?.apelido ?? "a empresa"}
            </button>{" "}
            <button className="btn" onClick={() => setLido(null)}>
              Descartar
            </button>
          </div>
        )}
        {erro && <p style={{ color: "var(--bad)", marginBottom: 0 }}>{erro}</p>}
        {aviso && <p style={{ color: "var(--good)", marginBottom: 0 }}>{aviso}</p>}
      </section>

      <section className="card" style={{ marginBottom: 18 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h2 style={{ fontSize: 20, margin: 0 }}>Declarações emitidas {pendentes > 0 && <span className="badge">{pendentes} a revisar</span>}</h2>
        </div>
        {decls.length === 0 ? (
          <p className="lead">Nenhuma declaração ainda.</p>
        ) : (
          <table className="tabela-estoque">
            <thead>
              <tr>
                <th>Emitida</th>
                <th>Por</th>
                <th>NF-e</th>
                <th>Exportador</th>
                <th>Ciclo</th>
                <th style={{ textAlign: "right" }}>Qtd.</th>
                <th>Situação</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {decls.map((d) => (
                <tr key={d.id} style={d.canceladaEm ? { opacity: 0.5 } : undefined}>
                  <td>{new Date(d.criadaEm).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</td>
                  <td>{d.origem === "portal" ? `portal (${d.emitidoPor})` : d.emitidoPor}</td>
                  <td className="mono">{d.nfe}</td>
                  <td>{d.exportador}</td>
                  <td className="mono">{d.certificado}</td>
                  <td className="mono" style={{ textAlign: "right" }}>
                    {qtdBR(d.quantidade)}
                  </td>
                  <td>
                    {d.canceladaEm ? `cancelada por ${d.canceladaPor}${d.motivo ? `: ${d.motivo}` : ""}` : d.revisadaEm ? `revisada (${d.revisadaPor})` : <b style={{ color: "var(--warn)" }}>a revisar</b>}
                  </td>
                  <td style={{ whiteSpace: "nowrap", textAlign: "right" }}>
                    <button className="btn" onClick={() => void verPdf(d)}>
                      PDF
                    </button>{" "}
                    {!d.canceladaEm && !d.revisadaEm && (
                      <button className="btn" onClick={() => void marcar(d, "revisar")}>
                        Revisada
                      </button>
                    )}{" "}
                    {!d.canceladaEm && (
                      <button className="btn" onClick={() => void marcar(d, "cancelar")}>
                        Cancelar
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <h2 style={{ fontSize: 20, margin: 0 }}>Estoque por ciclo</h2>
          <label style={{ fontSize: 13 }}>
            <input type="checkbox" checked={soSaldo} onChange={(e) => setSoSaldo(e.target.checked)} /> só com saldo
          </label>
        </div>
        {ciclos == null ? (
          <p className="lead">Carregando…</p>
        ) : visiveis.length === 0 ? (
          <p className="lead">Nenhum ciclo{soSaldo ? " com saldo" : ""}. Carregue o relatório do MAPA da empresa acima.</p>
        ) : (
          <table className="tabela-estoque">
            <thead>
              <tr>
                <th>Certificado</th>
                <th>Ciclo</th>
                <th>Tratamento</th>
                <th>Produto</th>
                <th style={{ textAlign: "right" }}>Tratado</th>
                <th style={{ textAlign: "right" }}>Desdobrados</th>
                <th style={{ textAlign: "right" }}>Declarado</th>
                <th style={{ textAlign: "right" }}>Saldo</th>
                <th>Portal</th>
              </tr>
            </thead>
            <tbody>
              {visiveis.map((c) => (
                <tr key={c.id}>
                  <td className="mono">{c.certificado}</td>
                  <td className="mono">{c.ciclo}</td>
                  <td>
                    {c.dataTratamento} · {c.modalidade}
                  </td>
                  <td>{c.produto}</td>
                  <td className="mono" style={{ textAlign: "right" }}>
                    {qtdBR(c.quantidade)} {c.unidade.toLowerCase()}
                  </td>
                  <td className="mono" style={{ textAlign: "right" }}>
                    {qtdBR(c.consumoAnterior)}
                  </td>
                  <td className="mono" style={{ textAlign: "right" }}>
                    {qtdBR(c.declarado)}
                  </td>
                  <td className="mono" style={{ textAlign: "right", fontWeight: 600, color: c.saldo <= 0 ? "var(--bad)" : undefined }}>
                    {qtdBR(c.saldo)}
                  </td>
                  <td>
                    <button className="btn" onClick={() => void bloquear(c)} title={c.bloqueado ? "O cliente não vê este ciclo" : "O cliente pode declarar deste ciclo"}>
                      {c.bloqueado ? "Bloqueado" : "Liberado"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
