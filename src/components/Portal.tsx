"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type FormEvent } from "react";
import s from "./Portal.module.css";

// Portal de declarações dos clientes (fora do expediente da MANN). Cada empresa entra com o seu
// login e vê só o que é dela, com o logo e a cor do seu modelo de declaração. A declaração só sai
// se o ciclo tiver saldo; o PDF sai na hora e a equipe da MANN revisa depois.

interface Sessao {
  token: string;
  nome: string;
}
interface Visual {
  nome: string;
  razaoSocial: string;
  regMapa: string | null;
  logo: string | null;
  cor: [number, number, number] | null;
}
interface Ciclo {
  id: number;
  certificado: string;
  ciclo: string;
  lote: string;
  modalidade: string;
  produto: string;
  dataTratamento: string;
  quantidade: number;
  unidade: string;
  saldo: number;
}
interface Emitida {
  id: number;
  certificado: string;
  ciclo: string;
  quantidade: number;
  exportador: string;
  nfe: string;
  criadaEm: string;
  cancelada: boolean;
}

// ---------- sessão no navegador ----------
const CHAVE = "portal-declaracoes";
let memoria: string | null = null;
const lerBruto = () => {
  try {
    return localStorage.getItem(CHAVE);
  } catch {
    return memoria;
  }
};
let ultimoBruto: string | null = null;
let ultimaSessao: Sessao | null = null;
function lerSessao(): Sessao | null {
  const b = lerBruto();
  if (b !== ultimoBruto) {
    ultimoBruto = b;
    try {
      ultimaSessao = b ? (JSON.parse(b) as Sessao) : null;
    } catch {
      ultimaSessao = null;
    }
  }
  return ultimaSessao;
}
const assinar = (cb: () => void) => {
  window.addEventListener("portal-sessao", cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener("portal-sessao", cb);
    window.removeEventListener("storage", cb);
  };
};
function gravarSessao(x: Sessao | null) {
  const b = x ? JSON.stringify(x) : null;
  try {
    if (b) localStorage.setItem(CHAVE, b);
    else localStorage.removeItem(CHAVE);
  } catch {
    memoria = b;
  }
  window.dispatchEvent(new Event("portal-sessao"));
}

const qtd = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const un = (u: string) => (/^unidades?$/i.test(u) ? "un." : u);

/** Logos da MANN e da EXATA (o portal segue as cores dos sistemas da MANN). */
function LogosMann({ classe }: { classe: string }) {
  return (
    <div className={classe}>
      <Image src="/logo-mann.png" alt="MANN Tratamentos Fitossanitários" width={91} height={30} priority />
      <Image src="/logo-exata.png" alt="EXATA Ambiental" width={60} height={30} priority />
    </div>
  );
}

function baixarPdf(bytes: Uint8Array, nome: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
const deB64 = (b: string) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0));

export function Portal() {
  const sessao = useSyncExternalStore(assinar, lerSessao, () => null);
  const pronto = useSyncExternalStore(() => () => {}, () => true, () => false);
  if (!pronto) return null;
  return sessao ? <Area sessao={sessao} /> : <Login />;
}

function Login() {
  const [login, setLogin] = useState("");
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [indo, setIndo] = useState(false);

  async function entrar(e: FormEvent) {
    e.preventDefault();
    setIndo(true);
    setErro(null);
    try {
      const r = await fetch("/api/portal/auth", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ login, senha }) });
      const j = await r.json().catch(() => ({}));
      if (r.ok) gravarSessao({ token: j.token, nome: j.sessao?.nome ?? login });
      else setErro(j.error ?? "Login ou senha incorretos.");
    } catch {
      setErro("Sem conexão com o servidor.");
    } finally {
      setIndo(false);
    }
  }

  return (
    <div className={s.pagina}>
      <form className={`${s.cartao} ${s.login}`} onSubmit={entrar}>
        <LogosMann classe={s.loginLogos} />
        <h2>Portal de declarações</h2>
        <p className={s.sub}>Declarações de tratamento fitossanitário · MANN Tratamentos Fitossanitários</p>
        {erro && <div className={`${s.aviso} ${s.avisoErro}`}>{erro}</div>}
        <div className={s.campo} style={{ marginBottom: 12 }}>
          <label htmlFor="pl">Login</label>
          <input id="pl" value={login} onChange={(e) => setLogin(e.target.value)} autoComplete="username" autoFocus />
        </div>
        <div className={s.campo}>
          <label htmlFor="ps">Senha</label>
          <input id="ps" type="password" value={senha} onChange={(e) => setSenha(e.target.value)} autoComplete="current-password" />
        </div>
        <div className={s.acoes}>
          <button className={s.botao} disabled={indo || !login || !senha}>
            {indo ? "Entrando…" : "Entrar"}
          </button>
        </div>
      </form>
    </div>
  );
}

const VAZIO = {
  estoqueId: "",
  quantidade: "",
  sujeito: "paletes",
  exportador: "",
  enderecoExportador: "",
  importador: "",
  destinatario: "",
  nfe: "",
  fatura: "",
  booking: "",
  bl: "",
  container: "",
  navio: "",
  pesoLiquido: "",
  pesoBruto: "",
  destino: "",
  observacao: "",
};
type Form = typeof VAZIO;

function Area({ sessao }: { sessao: Sessao }) {
  const [visual, setVisual] = useState<Visual | null>(null);
  const [ciclos, setCiclos] = useState<Ciclo[] | null>(null);
  const [emitidas, setEmitidas] = useState<Emitida[]>([]);
  const [f, setF] = useState<Form>(VAZIO);
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [confirmar, setConfirmar] = useState(false);
  const [emitindo, setEmitindo] = useState(false);
  const cab = useMemo(() => ({ Authorization: `Bearer ${sessao.token}` }), [sessao.token]);

  const sair = useCallback(() => gravarSessao(null), []);
  const pedir = useCallback(
    async (url: string, init?: RequestInit) => {
      const r = await fetch(url, { ...init, headers: { ...cab, ...(init?.headers ?? {}) }, cache: "no-store" });
      if (r.status === 401) {
        sair();
        throw new Error("Sessão expirada: entre de novo.");
      }
      return r;
    },
    [cab, sair]
  );

  const recarregar = useCallback(async () => {
    const [rc, rd] = await Promise.all([pedir("/api/portal/ciclos"), pedir("/api/portal/declaracoes")]);
    const jc = await rc.json().catch(() => ({}));
    const jd = await rd.json().catch(() => ({}));
    if (!rc.ok) throw new Error(jc.error ?? "Não foi possível ler os ciclos.");
    setCiclos(jc.ciclos ?? []);
    setEmitidas(jd.declaracoes ?? []);
  }, [pedir]);

  useEffect(() => {
    let vivo = true;
    pedir("/api/portal/auth")
      .then((r) => r.json())
      .then((j) => vivo && setVisual(j))
      .catch(() => undefined);
    Promise.resolve()
      .then(recarregar)
      .catch((e) => vivo && setErro(e instanceof Error ? e.message : "Erro ao carregar."));
    return () => {
      vivo = false;
    };
  }, [pedir, recarregar]);

  const ciclo = ciclos?.find((c) => String(c.id) === f.estoqueId) ?? null;
  const q = Number(f.quantidade);
  const qtdValida = Number.isInteger(q) && q > 0;
  const acimaDoSaldo = !!ciclo && qtdValida && q > ciclo.saldo;
  const faltam = [!ciclo && "ciclo", !qtdValida && "quantidade", !f.exportador.trim() && "exportador", !f.nfe.trim() && "NF-e", !f.destino.trim() && "destino"].filter(Boolean) as string[];
  const podeEmitir = !faltam.length && !acimaDoSaldo && !emitindo;
  // Exportadores das declarações anteriores (o cliente costuma repetir).
  const exportadores = [...new Set(emitidas.map((e) => e.exportador).filter(Boolean))];

  const muda = (k: keyof Form) => (e: { target: { value: string } }) => {
    const v = e.target.value;
    setF((x) => {
      const novo = { ...x, [k]: v };
      // Material sugerido pelo ciclo: secagem = fardos; AQF segue o que estava (paletes/suportes).
      if (k === "estoqueId") {
        const c = ciclos?.find((y) => String(y.id) === v);
        if (c && /secagem|KD/i.test(c.modalidade)) novo.sujeito = "fardos";
        else if (x.sujeito === "fardos") novo.sujeito = "paletes";
      }
      return novo;
    });
    setOk(null);
  };

  async function emitir() {
    setEmitindo(true);
    setErro(null);
    try {
      const r = await pedir("/api/portal/declaracoes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...f, estoqueId: Number(f.estoqueId), quantidade: q }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? "Não foi possível emitir.");
      baixarPdf(deB64(j.pdf), j.nome);
      setOk(`Declaração emitida (${j.nome}). Saldo restante do ciclo ${ciclo?.certificado}: ${qtd(j.saldo)}.`);
      setF({ ...VAZIO, sujeito: f.sujeito });
      await recarregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível emitir.");
      await recarregar().catch(() => undefined);
    } finally {
      setEmitindo(false);
      setConfirmar(false);
    }
  }

  async function baixarDeNovo(d: Emitida) {
    try {
      const r = await pedir(`/api/portal/declaracoes/pdf?id=${d.id}`);
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? "Não foi possível baixar.");
      const nome = decodeURIComponent(r.headers.get("Content-Disposition")?.match(/filename\*=UTF-8''([^;]+)/)?.[1] ?? `declaracao-${d.id}.pdf`);
      baixarPdf(new Uint8Array(await r.arrayBuffer()), nome);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível baixar.");
    }
  }

  return (
    <div className={s.pagina}>
      <header className={s.topo}>
        <LogosMann classe={s.logos} />
        <div className={s.marca}>
          <h1>{visual?.razaoSocial ?? sessao.nome}</h1>
          <span>Portal de declarações de tratamento fitossanitário{visual?.regMapa ? ` · Registro MAPA ${visual.regMapa}` : ""}</span>
        </div>
        <div className={s.usuario}>
          <span>{sessao.nome}</span>
          <button className={s.botaoLeve} onClick={sair}>
            Sair
          </button>
        </div>
      </header>

      <div className={s.conteudo}>
        <section className={s.cartao}>
          <h2>Nova declaração</h2>
          <p className={s.sub}>Escolha o ciclo e preencha os dados da remessa. A quantidade é descontada do saldo do ciclo.</p>
          {erro && <div className={`${s.aviso} ${s.avisoErro}`}>{erro}</div>}
          {ok && <div className={`${s.aviso} ${s.avisoOk}`}>{ok}</div>}

          <div className={s.grade}>
            <div className={`${s.campo} ${s.cheio}`}>
              <label htmlFor="c-ciclo">
                Ciclo de tratamento <em>*</em>
              </label>
              <select id="c-ciclo" value={f.estoqueId} onChange={muda("estoqueId")}>
                <option value="">{ciclos == null ? "Carregando…" : ciclos.length ? "Selecione o ciclo" : "Nenhum ciclo com saldo"}</option>
                {ciclos?.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.certificado} · {c.ciclo} · {c.dataTratamento} · saldo {qtd(c.saldo)} {un(c.unidade)}
                  </option>
                ))}
              </select>
            </div>

            {ciclo && (
              <div className={`${s.saldoBox} ${s.cheio}`}>
                <div>
                  <div style={{ fontSize: 13 }}>
                    {ciclo.produto} · {ciclo.modalidade} · tratado em {ciclo.dataTratamento}
                  </div>
                  <div className={s.dica}>
                    Tratado: {qtd(ciclo.quantidade)} {un(ciclo.unidade)}
                  </div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div className={s.dica} style={{ marginTop: 0 }}>
                    Saldo disponível
                  </div>
                  <strong>
                    {qtd(ciclo.saldo)} {un(ciclo.unidade)}
                  </strong>
                </div>
              </div>
            )}

            <div className={s.campo}>
              <label htmlFor="c-qtd">
                Quantidade <em>*</em>
              </label>
              <input id="c-qtd" inputMode="numeric" value={f.quantidade} onChange={(e) => muda("quantidade")({ target: { value: e.target.value.replace(/\D/g, "") } })} placeholder="ex.: 40" />
              {acimaDoSaldo && <div className={s.erroCampo}>Acima do saldo do ciclo ({qtd(ciclo!.saldo)}). Escolha outro ciclo ou diminua a quantidade.</div>}
            </div>
            <div className={s.campo}>
              <label htmlFor="c-suj">Material</label>
              <select id="c-suj" value={f.sujeito} onChange={muda("sujeito")}>
                <option value="paletes">Paletes de madeira</option>
                <option value="suportes">Suportes de madeira (skids)</option>
                <option value="caixas">Caixas de madeira</option>
                <option value="fardos">Fardos de madeira serrada</option>
              </select>
            </div>

            <div className={`${s.campo} ${s.cheio}`}>
              <label htmlFor="c-exp">
                Exportador / Shipper <em>*</em>
              </label>
              <input id="c-exp" list="c-exps" value={f.exportador} onChange={muda("exportador")} placeholder="Razão social do exportador" />
              <datalist id="c-exps">
                {exportadores.map((x) => (
                  <option key={x} value={x} />
                ))}
              </datalist>
            </div>
            <div className={s.campo}>
              <label htmlFor="c-imp">Importador / Importer</label>
              <input id="c-imp" value={f.importador} onChange={muda("importador")} placeholder="ex.: To Order" />
            </div>
            <div className={s.campo}>
              <label htmlFor="c-dest">
                Destino / Destination <em>*</em>
              </label>
              <input id="c-dest" value={f.destino} onChange={muda("destino")} placeholder="ex.: Livorno, Italy" />
            </div>
            <div className={s.campo}>
              <label htmlFor="c-nf">
                NF-e <em>*</em>
              </label>
              <input id="c-nf" value={f.nfe} onChange={muda("nfe")} placeholder="ex.: 10805" />
            </div>
            <div className={s.campo}>
              <label htmlFor="c-inv">Invoice</label>
              <input id="c-inv" value={f.fatura} onChange={muda("fatura")} />
            </div>
            <div className={s.campo}>
              <label htmlFor="c-bk">Booking</label>
              <input id="c-bk" value={f.booking} onChange={muda("booking")} />
            </div>
            <div className={s.campo}>
              <label htmlFor="c-nav">Navio / Vessel</label>
              <input id="c-nav" value={f.navio} onChange={muda("navio")} />
            </div>
            <div className={s.campo}>
              <label htmlFor="c-pl">Peso líquido</label>
              <input id="c-pl" value={f.pesoLiquido} onChange={muda("pesoLiquido")} placeholder="ex.: 23.636,600 Kgs" />
            </div>
            <div className={s.campo}>
              <label htmlFor="c-pb">Peso bruto</label>
              <input id="c-pb" value={f.pesoBruto} onChange={muda("pesoBruto")} placeholder="ex.: 23.662,000 Kgs" />
            </div>
            <div className={`${s.campo} ${s.cheio}`}>
              <label htmlFor="c-cont">Contêiner</label>
              <input id="c-cont" value={f.container} onChange={muda("container")} />
            </div>
          </div>

          <div className={s.acoes}>
            {faltam.length > 0 && <span className={s.dica}>Falta: {faltam.join(", ")}</span>}
            <button className={s.botao} disabled={!podeEmitir} onClick={() => setConfirmar(true)}>
              Emitir declaração
            </button>
          </div>
        </section>

        <div>
          <section className={s.cartao}>
            <h2>Ciclos com saldo</h2>
            <p className={s.sub}>Quando o saldo acaba, o ciclo sai da lista.</p>
            {ciclos?.length === 0 && <div className={s.vazio}>Nenhum ciclo com saldo no momento. Fale com a MANN.</div>}
            {ciclos?.map((c) => (
              <div key={c.id} className={s.ciclo}>
                <div className={s.cicloTopo}>
                  <span>
                    <b>{c.certificado}</b> · {c.dataTratamento}
                  </span>
                  <span>
                    {qtd(c.saldo)} / {qtd(c.quantidade)} {un(c.unidade)}
                  </span>
                </div>
                <div className={s.barra}>
                  <i style={{ width: `${Math.max(2, Math.min(100, (c.saldo / c.quantidade) * 100))}%` }} />
                </div>
                <div className={s.cicloInfo}>
                  {c.ciclo} · {c.produto} · {c.modalidade}
                </div>
              </div>
            ))}
          </section>

          <section className={s.cartao}>
            <h2>Declarações emitidas</h2>
            {emitidas.length === 0 ? (
              <div className={s.vazio}>Nenhuma declaração emitida pelo portal ainda.</div>
            ) : (
              <table className={s.tabela}>
                <thead>
                  <tr>
                    <th>Data</th>
                    <th>NF-e</th>
                    <th>Ciclo</th>
                    <th>Qtd.</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {emitidas.map((d) => (
                    <tr key={d.id} className={d.cancelada ? s.cancelada : undefined} title={d.cancelada ? "Cancelada pela MANN" : d.exportador}>
                      <td>{new Date(d.criadaEm).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</td>
                      <td>{d.nfe}</td>
                      <td>{d.certificado}</td>
                      <td>{qtd(d.quantidade)}</td>
                      <td style={{ textAlign: "right" }}>
                        {d.cancelada ? (
                          "cancelada"
                        ) : (
                          <button className={s.botaoLeve} onClick={() => void baixarDeNovo(d)}>
                            PDF
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>
      </div>
      <p className={s.rodape}>Declarações emitidas pelo portal ficam registradas e são conferidas pela MANN Tratamentos Fitossanitários.</p>

      {confirmar && ciclo && (
        <div className={s.fundoModal} role="dialog" aria-modal="true">
          <div className={s.modal}>
            <h3>Confirmar emissão</h3>
            <dl className={s.resumo}>
              <dt>Ciclo</dt>
              <dd>
                {ciclo.certificado} · {ciclo.ciclo}
              </dd>
              <dt>Quantidade</dt>
              <dd>{qtd(q)}</dd>
              <dt>Saldo depois</dt>
              <dd>{qtd(ciclo.saldo - q)}</dd>
              <dt>Exportador</dt>
              <dd>{f.exportador}</dd>
              <dt>NF-e</dt>
              <dd>{f.nfe}</dd>
              <dt>Destino</dt>
              <dd>{f.destino}</dd>
            </dl>
            <p className={s.dica} style={{ marginTop: 12 }}>
              Depois de emitida, só a MANN pode cancelar a declaração.
            </p>
            <div className={s.acoes}>
              <button className={s.botaoLeve} onClick={() => setConfirmar(false)} disabled={emitindo}>
                Voltar
              </button>
              <button className={s.botao} onClick={() => void emitir()} disabled={emitindo}>
                {emitindo ? "Emitindo…" : "Confirmar e baixar PDF"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
