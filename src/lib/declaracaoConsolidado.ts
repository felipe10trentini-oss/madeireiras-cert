// Declaração a partir do certificado consolidado (Madepar): o próprio certificado traz o comprador, os
// volumes, as notas (marcas distintivas) e, no Demonstrativo de Rastreabilidade, os ciclos. Não precisa de
// nota fiscal, BL nem dos certificados mestres.
import { lerDR } from "./certificadoMestre";
import { dadosIniciais, emOrdemDeData, type DadosDeclaracao } from "./declaracao";
import type { Madeireira } from "./madeireiras";

export const CNPJ_MADEPAR = "83418434000133";

const soDigitos = (s: string) => s.replace(/\D/g, "");
const semNihil = (s: string) => (/^nihil\.?$/i.test(s.trim()) ? "" : s.trim());

export interface Consolidado {
  numero: string; // "2026/031-C-Retificado"
  cnpj: string;
  comprador: string;
  cnpjComprador: string;
  enderecoTrat: string;
  destino: string;
  produto: string;
  volumes: string;
  quantidade: string;
  marcas: string;
  texto: string;
}

export function lerConsolidado(texto: string): Consolidado | null {
  const t = texto.replace(/-- \d+ of \d+ --/g, " ").replace(/\s+/g, " ").trim();
  const numero = t.match(/Certificado de Tratamento Consolidado:\s*(\d{4}\/\d{1,4}-C(?:\s*-\s*Retificad[oa]\d*)?)/i)?.[1]?.replace(/\s+/g, "");
  const iComp = t.search(/Dados do Comprador/i);
  if (!numero || iComp < 0) return null;
  const iTrat = iComp + Math.max(0, t.slice(iComp).search(/Dados do Tratamento Fitossanit/i));
  const campo = (re: RegExp, desde: number) => {
    const m = re.exec(t.slice(desde));
    if (!m) return "";
    const resto = t.slice(desde + m.index + m[0].length);
    const f = /\s\d\.\d{1,2}\.\s+[A-ZÀ-Ý]|\s\d\.\s+(?:Dados|Local)|\sCertificado TFQ/.exec(resto);
    return semNihil(f ? resto.slice(0, f.index) : resto.slice(0, 200));
  };
  return {
    numero,
    cnpj: t.slice(0, iComp).match(/CNPJ:\s*([\d./-]{18})/i)?.[1] ?? "",
    comprador: campo(/Raz[ãa]o social:/i, iComp),
    cnpjComprador: soDigitos(campo(/CNPJ:/i, iComp)),
    enderecoTrat: campo(/fins quarenten[áa]rios:(?=\s*(?:Rua|Rod|Av|Estr|BR|R\.))/i, iTrat),
    destino: campo(/Destino:/i, iTrat),
    produto: campo(/Descri[çc][ãa]o do\(?s?\)? produto\(?s?\)?:/i, iTrat),
    volumes: campo(/descri[çc][ãa]o dos volumes:/i, iTrat),
    quantidade: campo(/Quantidade de produto tratado:/i, iTrat),
    marcas: campo(/Marcas distintivas:/i, iTrat),
    texto,
  };
}

/** Comprador com CNPJ (Mow Brazil) é quem exporta; o de fora (Ryme Italia) é o importador. */
export function declaracaoDoConsolidado(
  c: Consolidado,
  empresa: Madeireira | null,
  hoje: string
): { dados: DadosDeclaracao; avisos: string[]; arquivo: string } {
  const avisos: string[] = [];
  const brasileiro = c.cnpjComprador.length === 14;
  const base = dadosIniciais([], empresa, hoje);
  const dr = lerDR(c.texto);
  const linhas = emOrdemDeData(
    (dr?.linhas ?? []).map((l) => ({
      certificado: l.certificado === l.lote ? "" : l.certificado,
      ciclo: l.ciclo,
      lote: l.lote,
      inicio: `${l.dataInicio} ${l.horaInicio}`,
      fim: `${l.dataFim} ${l.horaFim}`,
      tipo: l.tipo === "KD" ? ("KD" as const) : ("HT" as const),
      temperatura: l.temperatura.replace(/\D.*$/, ""),
      duracao: l.duracao,
      quantidade: "",
    }))
  );
  if (!linhas.length) avisos.push("Não achei os ciclos (Demonstrativo de Rastreabilidade) neste PDF: preencha o tratamento.");
  // "NF's 90905; 90916" / "NFe 90083": são as notas; outra coisa fica como marca.
  const notas = /\bNF/i.test(c.marcas) ? (c.marcas.match(/\d{4,}/g) ?? []) : [];
  const m3 = c.quantidade ? ` (${c.quantidade.replace(/\s*m[³3]/i, " m³")})` : "";
  const fardos = c.volumes.match(/^([\d.]+)\s*fardos?(?:\s*\/\s*bundles)?$/i);
  const volumes = c.volumes ? (fardos ? `${fardos[1]} Fardos de madeira/ wooden bundles${m3}` : `${c.volumes}${m3}`) : c.quantidade;
  if (!volumes) avisos.push("Não achei a quantidade no certificado: preencha.");
  if (!c.comprador) avisos.push("Não achei o comprador no certificado: preencha.");
  const dados: DadosDeclaracao = {
    ...base,
    exportador: brasileiro && c.comprador ? c.comprador : base.exportador,
    importador: brasileiro ? "" : c.comprador,
    nfe: notas.join(", "),
    marcas: notas.length ? "" : c.marcas,
    volumes,
    produto: /pinus/i.test(c.produto) ? "Madeira serrada de pinus / Pine sawn wood" : c.produto,
    origem: "Brasil / Brazil",
    destino: c.destino,
    sujeito: "fardos",
    localTratamento: c.enderecoTrat || base.localTratamento,
    linhas,
    umidade: dr?.linhas.find((l) => /\d/.test(l.umidade))?.umidade ?? "",
    observacao: `Certificado consolidado / Consolidated certificate: ${c.numero}`,
  };
  const curto = c.comprador.split(" ").slice(0, 2).join(" ").toUpperCase();
  return { dados, avisos, arquivo: `DECL. ${c.numero.replace(/\//g, "-")}${curto ? ` ${curto}` : ""}.docx` };
}
