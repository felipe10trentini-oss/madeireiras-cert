"use client";

import { useEffect, useState } from "react";

const CHAVE = "recarregou-por-erro";
// Página aberta durante uma publicação: o navegador pede um arquivo da versão antiga, que não existe mais.
const VERSAO_ANTIGA = /ChunkLoadError|Loading chunk|Failed to load chunk|dynamically imported module|importing a module script/i;

/** Erro inesperado na página: mostra o motivo (para o print servir) e recarrega sozinha se for versão antiga. */
export function TelaErro({ error }: { error: Error & { digest?: string } }) {
  const [copiado, setCopiado] = useState(false);
  const detalhe = [`${error.name}: ${error.message}`, error.digest ? `digest ${error.digest}` : "", (error.stack ?? "").split("\n").slice(0, 8).join("\n")]
    .filter(Boolean)
    .join("\n");

  useEffect(() => {
    console.error(error);
    if (!VERSAO_ANTIGA.test(`${error.name} ${error.message}`)) return;
    try {
      // Uma vez por minuto no máximo: não fica recarregando sem parar.
      if (Date.now() - +(sessionStorage.getItem(CHAVE) ?? 0) < 60_000) return;
      sessionStorage.setItem(CHAVE, String(Date.now()));
      window.location.reload();
    } catch {
      // sem sessionStorage: o operador recarrega no botão
    }
  }, [error]);

  return (
    <div className="alert-box critical" role="alert" style={{ maxWidth: 760, margin: "24px auto" }}>
      <h4>A página parou por um erro</h4>
      <p style={{ margin: "0 0 10px" }}>Clique em Recarregar. Se o erro voltar, mande um print desta tela.</p>
      <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontSize: 12, margin: "0 0 12px" }}>{detalhe}</pre>
      <div className="actions">
        <button type="button" className="btn primary" onClick={() => window.location.reload()}>
          Recarregar
        </button>
        <button type="button" className="btn" onClick={() => void navigator.clipboard.writeText(detalhe).then(() => setCopiado(true), () => undefined)}>
          {copiado ? "Copiado" : "Copiar o erro"}
        </button>
      </div>
    </div>
  );
}
