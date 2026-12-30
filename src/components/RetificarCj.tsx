"use client";

// Alteração ou cancelamento de um comunicado, aberto da linha do controle (CJ ou Mann). Alteração: "-A", "-A2"…
// na CJ; na Mann, a tabela dela ("-AH" horário, "-AM" material, "-AQ" quantidade, "-AU" unidade…). Cancelamento:
// "-C" nas duas (é assim em todos os PDFs da Mann). O original fica no registro.
import { useState } from "react";
import { situacaoDe } from "@/lib/comunicado2027Pdf";
import type { CampoComunicado } from "@/lib/comunicadoModelo";
import { motivoPadrao, partirNumero, sufixoRetificacao, type TipoRetificacao } from "@/lib/comunicadoRetificacao";
import type { ComunicadoEmitido } from "@/lib/comunicadosEmitidos";
import { horarioCj } from "@/lib/controleCj";

/** "PALETES DE MADEIRA" -> "Paletes de madeira", como na lista. */
const frase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();

interface Props {
  /** O comunicado como está valendo (o original ou a última alteração). */
  atual: ComunicadoEmitido;
  emitidos: string[];
  materiais: string;
  unidades: string;
  mann: boolean;
  ocupado: boolean;
  onGerar: (c: ComunicadoEmitido) => void;
  onFechar: () => void;
}

const UNIDADE: [CampoComunicado, string, string] = ["unidade", "Unidade", "unidade volante"];
const TODOS: [CampoComunicado, string, string][] = [
  ["produto", "Material", "produto"],
  ["quantidade", "Quantidade", "quantidade"],
  ["horario", "Horário", "horário"],
];

export function RetificarCj({ atual, emitidos, materiais, unidades, mann, ocupado, onGerar, onFechar }: Props) {
  const [tipo, setTipo] = useState<TipoRetificacao>("alteracao");
  const [novos, setNovos] = useState<Partial<Record<CampoComunicado, string>>>({});
  const [obs, setObs] = useState<string | null>(null);

  const CAMPOS = mann ? [...TODOS, UNIDADE] : TODOS;
  const v = { ...atual.valores, produto: mann ? (atual.valores.produto ?? "") : frase(atual.valores.produto ?? "") };
  const valor = (c: CampoComunicado) => {
    const t = (novos[c] ?? v[c] ?? "").trim();
    return c === "horario" ? (horarioCj(t) ?? t) : t;
  };
  const igual = (c: CampoComunicado) => valor(c).toLowerCase() === (v[c] ?? "").trim().toLowerCase();
  const mudou = tipo === "alteracao" ? CAMPOS.filter(([c]) => !igual(c)) : [];
  const { base } = partirNumero(atual.numero);
  const sufixos = emitidos.map(partirNumero).filter((e) => e.base === base && e.sufixo).map((e) => e.sufixo);
  const numero = `${base}-${sufixoRetificacao(tipo, sufixos, { mann: mann && tipo === "alteracao", mudou: mudou.map(([c]) => c) })}`;
  const motivo = obs ?? motivoPadrao(tipo, mudou.map(([c]) => c), mann && tipo === "alteracao");
  const erro =
    tipo === "alteracao" && !mudou.length
      ? `Mude o material, a quantidade${mann ? ", o horário ou a unidade" : " ou o horário"}.`
      : tipo === "alteracao" && (!valor("produto") || !/\d/.test(valor("quantidade")) || !horarioCj(valor("horario")) || (mann && !valor("unidade")))
        ? "Confira o material, a quantidade e o horário."
        : !motivo.trim()
          ? "Escreva o motivo."
          : null;

  function gerar() {
    const valores = { ...atual.valores, numero, observacao: motivo.trim() };
    for (const [c] of mudou) valores[c] = c === "produto" && !mann ? valor(c).toUpperCase() : valor(c);
    const umaLinha = (s: string | undefined) => (s ?? "").trim().replace(/\s*\n\s*/g, " / ") || "-";
    onGerar({
      numero,
      situacao: situacaoDe(numero),
      valores,
      referencia: { numero: atual.numero, mudancas: mudou.map(([c, , nome]) => `${nome} de ${umaLinha(v[c])} para ${umaLinha(valor(c))}`) },
      emitidoEm: new Date().toISOString(),
    });
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={`Retificar o comunicado ${atual.numero}`}>
      <div className="modal">
        <h3>Retificar o comunicado {atual.numero}</h3>
        <p className="hint" style={{ fontSize: 13 }}>
          {v.interessado} · {v.cidade} · {v.data} {v.horario} · {v.unidade}
        </p>
        <div className="actions" style={{ margin: "12px 0" }} role="radiogroup" aria-label="Tipo">
          {(
            [
              ["alteracao", "Alteração"],
              ["cancelamento", "Cancelamento"],
            ] as const
          ).map(([t, nome]) => (
            <button key={t} type="button" role="radio" aria-checked={tipo === t} className={`btn${tipo === t ? " primary" : ""}`} onClick={() => { setTipo(t); setObs(null); }}>
              {nome}
            </button>
          ))}
          <span className="hint" style={{ fontSize: 13 }}>
            Sai como <b className="mono">{numero}</b>
          </span>
        </div>
        <div className="form-grid tres">
          {tipo === "alteracao" &&
            CAMPOS.map(([c, rotulo]) => (
              <div className="field" key={c}>
                <label htmlFor={`cj-ret-${c}`}>
                  {rotulo}
                  {!igual(c) ? <span className="badge pago" style={{ marginLeft: 6 }}>alterado</span> : null}
                </label>
                <input id={`cj-ret-${c}`} type="text" list={c === "produto" ? materiais : c === "unidade" ? unidades : undefined} value={novos[c] ?? v[c] ?? ""} onChange={(e) => setNovos((n) => ({ ...n, [c]: e.target.value }))} />
              </div>
            ))}
          <div className="field full">
            <label htmlFor="cj-ret-obs">Motivo (vai na observação do comunicado)</label>
            <input id="cj-ret-obs" type="text" value={motivo} onChange={(e) => setObs(e.target.value)} />
          </div>
        </div>
        <p className="hint" style={{ fontSize: 12.5 }}>
          {tipo === "alteracao" ? `Mudou a data${mann ? " ou o cliente" : ", a empresa ou a unidade"}? Cancele este e lance outro.` : "O número não é reaproveitado: o próximo comunicado segue a sequência."}
        </p>
        <div className="form-actions">
          {erro && <span className="hint" style={{ marginRight: "auto", alignSelf: "center" }}>{erro}</span>}
          <button type="button" className="btn" disabled={ocupado} onClick={onFechar}>
            Voltar
          </button>
          <button type="button" className={`btn ${tipo === "cancelamento" ? "danger" : "primary"}`} disabled={ocupado || !!erro} onClick={gerar}>
            {ocupado ? "Gerando…" : tipo === "alteracao" ? "Gerar a alteração (PDF)" : "Gerar o cancelamento (PDF)"}
          </button>
        </div>
      </div>
    </div>
  );
}
