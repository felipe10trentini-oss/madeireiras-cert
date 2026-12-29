"use client";

// Retificação de um comunicado já emitido: o operador solta o PDF (ou o Excel) do comunicado, escolhe
// alteração ou cancelamento, muda nº/produto/quantidade/horário e escreve o motivo. O site gera o
// comunicado retificado no modelo da empresa (idêntico ao Excel), com o sufixo no nº e a observação na
// última linha, e salva na pasta da empresa.
import { useState } from "react";
import { comObservacao, lerModeloComunicado, preencherComunicado, ROTULOS_COMUNICADO, type CampoComunicado, type ModeloComunicado } from "@/lib/comunicadoModelo";
import { situacaoDe } from "@/lib/comunicado2027Pdf";
import { ehModeloNovo } from "@/lib/comunicado2027Texto";
import { lerEmitido, pdfDoComunicado, registrarPerguntando } from "@/lib/comunicadosEmitidos";
import {
  CAMPOS_RETIFICAVEIS,
  CAMPOS_RETIFICAVEIS_MANN,
  lerComunicadoDoTexto,
  motivoPadrao,
  nomeComunicado,
  partirNumero,
  sufixoMann,
  sufixoRetificacao,
  sufixosNosNomes,
  type TipoRetificacao,
} from "@/lib/comunicadoRetificacao";
import { baixarFontes } from "@/lib/declaracaoLgPdf";
import { excelParaPdf } from "@/lib/excelPdf";
import type { MadeireiraSalva } from "@/lib/madeireirasDb";
import { salvarNaPasta, type UltimoDaPasta } from "@/lib/pastaComunicados";
import { cabecalhoSenha } from "@/lib/senhaEquipe";
import { soDigitos } from "@/lib/util";
import { SoltarArquivos } from "./SoltarArquivos";

type Valores = Partial<Record<CampoComunicado, string>>;

interface Props {
  senha: string;
  sair: () => void;
  empresa: MadeireiraSalva;
  modelo: ModeloComunicado;
  /** Excel modelo da empresa (layout do comunicado). */
  bytesModelo: Uint8Array;
  nomeModelo: string | null;
  /** Mann Móvel: nº = aviso, sufixos da tabela da aba AVISO. */
  mann: boolean;
  /** Pasta da empresa ligada (onde salvar), ou null para baixar. */
  pasta: UltimoDaPasta | null;
  /** Números já emitidos no modelo novo (2027 em diante), do maior para o menor. */
  emitidos: string[];
  /** Nome do PDF no padrão da empresa (com a cidade, na CJ). */
  nomeDoPdf: (numero: string, cidade?: string) => string;
  /** Retificação do modelo novo registrada. */
  onRegistrado: (numero: string) => void;
  onToast: (msg: string) => void;
}

const ROTULO = Object.fromEntries(ROTULOS_COMUNICADO.map(([c, , r]) => [c, r])) as Record<CampoComunicado, string>;

const NOME_CURTO: Partial<Record<CampoComunicado, string>> = { unidade: "unidade volante", produto: "produto", quantidade: "quantidade", horario: "horário" };

function baixar(bytes: Uint8Array, nome: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function RetificarComunicado({ senha, sair, empresa, modelo, bytesModelo, nomeModelo, mann, pasta, emitidos, nomeDoPdf, onRegistrado, onToast }: Props) {
  const [aberto, setAberto] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [arquivo, setArquivo] = useState<string | null>(null);
  const [orig, setOrig] = useState<Valores | null>(null);
  const [novos, setNovos] = useState<Valores>({});
  const [tipo, setTipo] = useState<TipoRetificacao>("alteracao");
  const [obs, setObs] = useState<string | null>(null);
  const [numeroManual, setNumeroManual] = useState<string | null>(null);
  // Retificação pronta: fica o resultado na tela, com o botão para fazer outra.
  const [feito, setFeito] = useState<string | null>(null);

  const editaveis = mann ? CAMPOS_RETIFICAVEIS_MANN : CAMPOS_RETIFICAVEIS;
  const campos = editaveis.filter((c) => modelo.campos[c]);
  const mudou = tipo === "alteracao" && orig ? campos.filter((c) => (novos[c] ?? orig[c] ?? "").trim() !== (orig[c] ?? "").trim()) : [];
  const { base, sufixo: sufixoAtual } = partirNumero(orig?.numero ?? "");
  // O ano do nº decide: 2027 em diante sai no modelo do site e fica no registro; antes, no Excel da empresa.
  const novo = ehModeloNovo(base);
  const doRegistro = emitidos.map(partirNumero).filter((e) => e.sufixo && +e.base.split("/")[0] === +base.split("/")[0] && e.base.split("/")[1] === base.split("/")[1]);
  const existentes = [...(sufixoAtual ? [sufixoAtual] : []), ...(pasta ? sufixosNosNomes(pasta.nomes, base) : []), ...doRegistro.map((e) => e.sufixo)];
  const sufixo = orig ? sufixoRetificacao(tipo, existentes, { mann, mudou }) : "";
  const numero = numeroManual ?? (orig ? `${base}-${sufixo}` : "");
  const motivo = obs ?? motivoPadrao(tipo, mudou, mann);
  // Campos que não estavam no arquivo: ficam como no modelo (último comunicado) — o operador confere.
  const faltando = orig ? (Object.keys(modelo.campos) as CampoComunicado[]).filter((c) => c !== "observacao" && !(novo && c === "aviso") && !orig[c]?.trim()) : [];

  function limpar() {
    setArquivo(null);
    setOrig(null);
    setNovos({});
    setTipo("alteracao");
    setObs(null);
    setNumeroManual(null);
    setFeito(null);
  }

  async function ler(files: File[]) {
    const f = files.find((x) => /\.(pdf|xlsx)$/i.test(x.name));
    if (!f) return onToast("Solte o PDF (ou o Excel) do comunicado a retificar.");
    setOcupado(true);
    try {
      let v: Valores;
      if (/\.xlsx$/i.test(f.name)) {
        const m = await lerModeloComunicado(new Uint8Array(await f.arrayBuffer()));
        v = Object.fromEntries(Object.values(m.campos).map((c) => [c!.campo, c!.valor]));
      } else {
        const form = new FormData();
        form.append("arquivo", f);
        const res = await fetch("/api/comunicados/ler", { method: "POST", headers: cabecalhoSenha(senha), body: form });
        if (res.status === 401) return sair();
        const j = await res.json().catch(() => ({}));
        if (!res.ok) return onToast(j.error ?? `Não consegui ler ${f.name}.`);
        v = lerComunicadoDoTexto(j.texto ?? "");
      }
      if (!v.numero?.trim()) return onToast("Não achei o “Comunicado de tratamento nº” neste arquivo.");
      limpar();
      setArquivo(f.name);
      setOrig(v);
    } catch (e) {
      onToast(e instanceof Error ? e.message : "Não consegui ler o arquivo.");
    } finally {
      setOcupado(false);
    }
  }

  /** Comunicado do modelo novo: os dados vêm do registro do site, sem precisar do PDF. */
  async function abrirEmitido(n: string) {
    setOcupado(true);
    try {
      const c = await lerEmitido(senha, soDigitos(empresa.cnpj), n);
      limpar();
      setArquivo("registro do site");
      setOrig({ ...c.valores, numero: c.numero });
    } catch (e) {
      onToast(e instanceof Error ? e.message : "Não consegui abrir o comunicado.");
    } finally {
      setOcupado(false);
    }
  }

  async function salvar() {
    if (!orig) return;
    if (tipo === "alteracao" && !mudou.length) return onToast("Nada mudou: altere o produto, a quantidade ou o horário (ou escolha cancelamento).");
    if (!motivo.trim()) return onToast("Escreva o motivo na observação.");
    if (mann && tipo === "alteracao" && !sufixoMann(mudou)) onToast("Essa combinação não está na tabela de sufixos da Mann: confira o nº.");
    setOcupado(true);
    try {
      const doModelo = Object.fromEntries(Object.values(modelo.campos).map((c) => [c!.campo, c!.valor])) as Valores;
      const valores: Valores = {};
      for (const c of Object.keys(modelo.campos) as CampoComunicado[]) valores[c] = orig[c]?.trim() ? orig[c] : (doModelo[c] ?? "");
      if (tipo === "alteracao") for (const c of campos) if (novos[c] != null) valores[c] = novos[c];
      valores.numero = numero.trim();
      delete valores.observacao;
      let pdf: Uint8Array;
      if (novo) {
        if (mann) valores.aviso = valores.numero;
        const umaLinha = (s: string | undefined) => (s ?? "").trim().replace(/\s*\n\s*/g, " / ") || "-";
        const referencia = { numero: orig.numero!.trim(), mudancas: mudou.map((c) => `${NOME_CURTO[c] ?? ROTULO[c]} de ${umaLinha(orig[c])} para ${umaLinha(novos[c])}`) };
        const registro = { numero: valores.numero, situacao: situacaoDe(valores.numero), valores: { ...valores, observacao: motivo.trim() }, referencia, emitidoEm: new Date().toISOString() };
        pdf = await pdfDoComunicado(empresa, modelo, bytesModelo, registro);
        if (!(await registrarPerguntando(senha, soDigitos(empresa.cnpj), [registro]))) return;
        onRegistrado(valores.numero);
      } else {
        let xlsx = await preencherComunicado(bytesModelo, modelo, valores);
        xlsx = await comObservacao(xlsx, modelo, motivo.trim());
        const celulas = Object.values(modelo.campos).map((c) => c!.celula);
        pdf = await excelParaPdf(xlsx, await baixarFontes(), { aba: modelo.aba, ajustar: celulas });
      }
      const nome = novo ? nomeDoPdf(valores.numero, valores.cidade) : nomeComunicado(nomeModelo, valores.numero, empresa.apelido).replace(/\.xlsx$/i, ".pdf");
      let onde = "";
      if (pasta) {
        try {
          onde = (await salvarNaPasta(pasta.destino, nome, pdf)) === "salvo" ? `salvo em “${pasta.caminhoDestino}”` : "";
          if (!onde) {
            baixar(pdf, nome);
            onde = "já existia um arquivo com esse nome na pasta (não sobrescrevi): baixei";
          } else pasta.nomes.push(nome);
        } catch {
          baixar(pdf, nome);
          onde = "não consegui gravar na pasta: baixei";
        }
      } else {
        baixar(pdf, nome);
        onde = "baixado (ligue a pasta da empresa para salvar direto lá)";
      }
      const resultado = `Comunicado ${valores.numero} retificado — ${onde}.`;
      onToast(resultado);
      limpar();
      setFeito(resultado);
    } catch (e) {
      onToast(e instanceof Error ? e.message : "Não foi possível gerar a retificação.");
    } finally {
      setOcupado(false);
    }
  }

  if (!aberto) {
    return (
      <div className="toolbar" style={{ marginBottom: 14 }}>
        {/* Borda vermelha para destacar (pedido em 30/10/2026). */}
        <button type="button" className="btn" style={{ border: "2px solid var(--bad)" }} onClick={() => setAberto(true)}>
          Retificar um comunicado
        </button>
        <span className="hint">Alteração (-A{mann ? "H, -AM…" : ", -A2…"}) ou cancelamento (-{mann ? "AC" : "C"}) de um comunicado já emitido.</span>
      </div>
    );
  }

  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <div className="toolbar" style={{ marginBottom: 6 }}>
        <div className="kpi-label" style={{ margin: 0 }}>
          Retificação de comunicado
        </div>
        <div className="spacer" />
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => {
            limpar();
            setAberto(false);
          }}
        >
          Fechar
        </button>
      </div>

      {feito ? (
        <div className="actions">
          <span className="badge pago">Pronto</span>
          <span>{feito}</span>
          <button type="button" className="btn primary" onClick={limpar}>
            Fazer outra
          </button>
        </div>
      ) : !orig ? (
        <>
        {emitidos.length > 0 && (
          <div className="field" style={{ marginBottom: 10 }}>
            <label htmlFor="ret-emitido">Emitido no modelo novo (2027 em diante): escolha o número</label>
            <select id="ret-emitido" value="" disabled={ocupado} onChange={(e) => e.target.value && void abrirEmitido(e.target.value)}>
              <option value="">— escolha —</option>
              {emitidos.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>
        )}
        <SoltarArquivos
          titulo={ocupado ? "Lendo o comunicado…" : "Arraste o comunicado que será retificado"}
          dica={
            <>
              O <b>PDF</b> do comunicado emitido (ou o <b>Excel</b> dele). O site lê os campos, você muda o que precisa e ele gera o retificado no
              modelo de {empresa.apelido}, com o sufixo no nº e a observação na última linha.
            </>
          }
          accept=".pdf,.xlsx"
          ocupado={ocupado}
          onArquivos={(fs) => void ler(fs)}
        />
        </>
      ) : (
        <>
          <p className="hint" style={{ marginTop: 0 }}>
            Arquivo: <b>{arquivo}</b> · nº {orig.numero} · {orig.data} {orig.horario}
            {orig.tomador ? ` · ${orig.tomador}` : ""}{" "}
            <button type="button" className="link" onClick={limpar}>
              trocar
            </button>
          </p>
          {faltando.length > 0 && (
            <div className="alert-box">
              <h4>Confira</h4>
              <ul>
                <li>Não achei no arquivo: {faltando.map((c) => ROTULO[c]).join(", ")}. Ficaram como no último comunicado da empresa.</li>
              </ul>
            </div>
          )}
          <div className="actions" style={{ marginBottom: 10 }}>
            <label>
              <input type="radio" name="ret-tipo" checked={tipo === "alteracao"} onChange={() => { setTipo("alteracao"); setObs(null); setNumeroManual(null); }} /> Alteração
            </label>
            <label style={{ marginLeft: 14 }}>
              <input type="radio" name="ret-tipo" checked={tipo === "cancelamento"} onChange={() => { setTipo("cancelamento"); setObs(null); setNumeroManual(null); }} /> Cancelamento
            </label>
          </div>
          <div className="form-grid tres">
            <div className="field">
              <label htmlFor="ret-numero">{ROTULO.numero}</label>
              <input id="ret-numero" value={numero} onChange={(e) => setNumeroManual(e.target.value)} />
            </div>
            {tipo === "alteracao" &&
              campos.map((c) => (
                <div className={`field${c === "quantidade" || c === "produto" ? " full" : ""}`} key={c}>
                  <label htmlFor={`ret-${c}`}>
                    {ROTULO[c]}
                    {mudou.includes(c) ? <span className="badge pago" style={{ marginLeft: 6 }}>alterado</span> : null}
                  </label>
                  {c === "quantidade" ? (
                    <textarea
                      id={`ret-${c}`}
                      rows={Math.max(1, (novos[c] ?? orig[c] ?? "").split("\n").length)}
                      value={novos[c] ?? orig[c] ?? ""}
                      onChange={(e) => setNovos((v) => ({ ...v, [c]: e.target.value }))}
                      style={{ width: "100%", resize: "vertical" }}
                    />
                  ) : (
                    <input id={`ret-${c}`} value={novos[c] ?? orig[c] ?? ""} onChange={(e) => setNovos((v) => ({ ...v, [c]: e.target.value }))} />
                  )}
                </div>
              ))}
            <div className="field full">
              <label htmlFor="ret-obs">Observação (motivo, vai na última linha como “Obs: …”)</label>
              <input id="ret-obs" value={motivo} onChange={(e) => setObs(e.target.value)} placeholder="Ex.: Alteração de horário" />
            </div>
          </div>
          <div className="actions" style={{ marginTop: 10 }}>
            <button type="button" className="btn primary" disabled={ocupado} onClick={() => void salvar()}>
              {ocupado ? "Gerando…" : "Salvar retificação"}
            </button>
            <button type="button" className="btn" disabled={ocupado} onClick={limpar}>
              Fazer outra
            </button>
            <span className="hint">
              {pasta ? `Salva em “${pasta.caminhoDestino}” como ${novo ? nomeDoPdf(numero || "0/0", orig.cidade) : nomeComunicado(nomeModelo, numero || "0/0", empresa.apelido).replace(/\.xlsx$/i, ".pdf")}.` : "Sem a pasta ligada, o PDF é baixado."} O
              número do próximo comunicado não muda.
            </span>
          </div>
        </>
      )}
    </div>
  );
}
