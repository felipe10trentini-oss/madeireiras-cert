"use client";

// Correção de um comunicado que saiu errado e ainda NÃO foi peticionado: muda os dados e refaz o PDF com o mesmo
// número. Se já foi enviado ao SEI, o caminho é o Retificar.
import { useState } from "react";
import { anoDaData, erroDaLinha, horarioCj, type LinhaCj } from "@/lib/controleCj";

export const CAMPOS_CORRECAO = ["data", "horario", "unidade", "material", "quantidade"] as const;
export type Correcao = Partial<Record<(typeof CAMPOS_CORRECAO)[number], string>>;
const ROTULOS = { data: "Data", horario: "Horário", unidade: "Unidade", material: "Material", quantidade: "Quantidade" };

interface Props {
  linha: LinhaCj;
  listas: { unidade: string; material: string };
  ocupado: boolean;
  onGerar: (l: LinhaCj, mudou: Correcao) => void;
  onFechar: () => void;
}

export function CorrigirCj({ linha, listas, ocupado, onGerar, onFechar }: Props) {
  const [novos, setNovos] = useState<Correcao>({});
  const valor = (k: (typeof CAMPOS_CORRECAO)[number]) => {
    const t = (novos[k] ?? linha[k]).trim();
    return k === "horario" ? (horarioCj(t) ?? t) : t;
  };
  const mudou: Correcao = Object.fromEntries(CAMPOS_CORRECAO.filter((k) => valor(k) !== linha[k].trim()).map((k) => [k, valor(k)]));
  const falta = erroDaLinha({ ...linha, ...mudou });
  const erro = !Object.keys(mudou).length
    ? "Mude o que está errado."
    : falta
      ? `Confira: ${falta}.`
      : anoDaData(valor("data")) !== anoDaData(linha.data)
        ? "O ano não pode mudar: o número é do ano do tratamento."
        : null;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={`Corrigir o comunicado ${linha.numero}`}>
      <div className="modal">
        <h3>Corrigir o comunicado {linha.numero}</h3>
        <p className="hint" style={{ fontSize: 13 }}>
          {linha.empresa} · {linha.local}. O PDF sai de novo com o <b>mesmo número</b>.
        </p>
        <div className="alert-box">
          <h4>Só se ainda não foi peticionado</h4>
          <ul>
            <li>Se o {linha.numero} já foi enviado ao SEI, volte e use Retificar.</li>
          </ul>
        </div>
        <div className="form-grid tres">
          {CAMPOS_CORRECAO.map((k) => (
            <div className="field" key={k}>
              <label htmlFor={`cj-cor-${k}`}>
                {ROTULOS[k]}
                {mudou[k] != null ? <span className="badge pago" style={{ marginLeft: 6 }}>alterado</span> : null}
              </label>
              <input id={`cj-cor-${k}`} type="text" list={k === "unidade" || k === "material" ? listas[k] : undefined} value={novos[k] ?? linha[k]} onChange={(e) => setNovos((n) => ({ ...n, [k]: e.target.value }))} />
            </div>
          ))}
        </div>
        <div className="form-actions">
          {erro && <span className="hint" style={{ marginRight: "auto", alignSelf: "center" }}>{erro}</span>}
          <button type="button" className="btn" disabled={ocupado} onClick={onFechar}>
            Voltar
          </button>
          <button type="button" className="btn primary" disabled={ocupado || !!erro} onClick={() => onGerar(linha, mudou)}>
            {ocupado ? "Gerando…" : "Corrigir e gerar o PDF"}
          </button>
        </div>
      </div>
    </div>
  );
}
