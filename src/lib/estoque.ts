// Estoque das declarações por ciclo (certificado mestre): o que o cliente ainda pode declarar.
// Saldo = quantidade tratada - consumo anterior (desdobrados já emitidos) - declarações não canceladas.
// Tipos e leitura do relatório do MAPA (roda no navegador); o banco fica em estoqueDb.ts.
import { data as dataXlsx, horaDe } from "./planilhaDR";
import { abrirXlsx, linhasDaAba, loteDoCodigo, type LinhaAba } from "./relatorioMapa";
import { minutosDe } from "./declaracao";

export interface CicloEstoque {
  id: number;
  empresaCnpj: string;
  certificado: string;
  ciclo: string;
  lote: string;
  modalidade: string;
  produto: string;
  dataTratamento: string;
  hora: string;
  minutos: number | null;
  temperatura: string;
  quantidade: number;
  unidade: string;
  consumoAnterior: number;
  declarado: number;
  saldo: number;
  origem: string;
  bloqueado: boolean;
}

export interface DeclaracaoEmitida {
  id: number;
  empresaCnpj: string;
  certificado: string;
  ciclo: string;
  quantidade: number;
  exportador: string;
  nfe: string;
  origem: "portal" | "equipe";
  emitidoPor: string;
  criadaEm: string;
  revisadaEm: string | null;
  revisadaPor: string | null;
  canceladaEm: string | null;
  canceladaPor: string | null;
  motivo: string | null;
}

/** Linha para importar no estoque (do relatório). */
export interface CicloImportado {
  certificado: string;
  ciclo: string;
  lote: string;
  modalidade: string;
  produto: string;
  dataTratamento: string;
  hora: string;
  minutos: number | null;
  temperatura: string;
  quantidade: number;
  unidade: string;
  consumoAnterior: number;
}

/** "3.100", "3100", "65,5" -> número. */
export function numero(s: string | number | null | undefined): number {
  if (typeof s === "number") return s;
  const t = (s ?? "").trim();
  if (!t) return 0;
  // Do XML do Excel vem "3100" ou "65.5"; digitado vem "3.100" ou "65,5".
  const n = /,/.test(t) ? parseFloat(t.replace(/\./g, "").replace(",", ".")) : /^\d{1,3}(\.\d{3})+$/.test(t) ? parseFloat(t.replace(/\./g, "")) : parseFloat(t);
  return Number.isFinite(n) ? n : 0;
}

export const qtdBR = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 3 });

const limpo = (s: string) => s.replace(/\s+/g, " ").trim();

function cabecalho(linhas: LinhaAba[], ...exigir: RegExp[]) {
  return linhas.slice(0, 25).find((l) => {
    const t = Object.values(l.cel).join(" | ");
    return exigir.every((re) => re.test(t));
  });
}

/**
 * Relatório do MAPA da empresa (.xlsx): da aba TÉRMICO a quantidade tratada de cada certificado
 * mestre, e da aba "C.T. Desdobrados" o que já saiu em desdobrados (consumo anterior ao portal).
 */
export async function lerEstoqueDoRelatorio(bytes: ArrayBuffer | Uint8Array): Promise<{ ciclos: CicloImportado[]; desdobrados: number }> {
  const x = await abrirXlsx(bytes);
  const abaT = x.abas.find((a) => /t[ée]rmico/i.test(a.nome));
  if (!abaT) throw new Error("Não achei a aba TÉRMICO: é o relatório do MAPA da empresa?");
  const linhas = await linhasDaAba(x.zip, x.rels, x.textos, abaT);
  const cab = cabecalho(linhas, /ciclo de tratamento/i, /certificado de tratamento/i);
  if (!cab) throw new Error("Não achei o cabeçalho da aba TÉRMICO.");
  const achar = (re: RegExp) => {
    const k = Object.entries(cab.cel).find(([, t]) => re.test(limpo(t)));
    return k ? +k[0] : null;
  };
  const col = {
    produto: achar(/^produto tratado/i),
    volumes: achar(/^n[úu]mero de volumes/i),
    quantidade: achar(/^quantidade de produto tratado/i),
    data: achar(/^data do tratamento/i),
    hora: achar(/^hor[áa]rio do in[íi]cio/i),
    modalidade: achar(/^modalidade/i),
    ciclo: achar(/^n[úu]mero do ciclo/i),
    temperatura: achar(/^temperatura/i),
    duracao: achar(/^dura[çc][ãa]o/i),
    lote: achar(/^lote\b/i),
    certificado: achar(/^n[º°o.]*\s*do certificado de tratamento/i),
  };
  if (col.certificado == null || col.ciclo == null) throw new Error("A aba TÉRMICO mudou: não achei o ciclo ou o nº do certificado.");
  if (col.quantidade == null && col.volumes == null) throw new Error("A aba TÉRMICO não tem a coluna da quantidade tratada.");
  const de = (cel: Record<number, string>, c: number | null) => (c == null ? "" : (cel[c] ?? "").trim());
  // "Unidade" logo depois da coluna da quantidade.
  const unidadeDe = (c: number | null) => (c != null && /^unidade/i.test(limpo(cab.cel[c + 1] ?? "")) ? c + 1 : null);
  const colUnQ = unidadeDe(col.quantidade);
  const colUnV = unidadeDe(col.volumes);

  // Desdobrados já emitidos, somados por certificado original.
  const consumo = new Map<string, number>();
  let desdobrados = 0;
  const abaD = x.abas.find((a) => /desdobrad/i.test(a.nome));
  if (abaD) {
    const ld = await linhasDaAba(x.zip, x.rels, x.textos, abaD);
    const cd = cabecalho(ld, /certificado desdobrado/i, /quantidade/i);
    if (cd) {
      const ents = Object.entries(cd.cel).map(([c, t]) => [+c, limpo(t)] as const);
      const cOrig = ents.find(([, t]) => /original/i.test(t))?.[0] ?? 1;
      const cDesd = ents.find(([, t]) => /^n[º°o.]*\s*do certificado desdobrado/i.test(t))?.[0];
      const cQtd = ents.filter(([, t]) => /^quantidade/i.test(t)).at(-1)?.[0];
      if (cDesd != null && cQtd != null) {
        for (const { n, cel } of ld) {
          if (n <= cd.n) continue;
          const orig = de(cel, cOrig);
          if (!/^\d{1,5}\/\d{4}$/.test(orig) || !de(cel, cDesd)) continue;
          consumo.set(orig, (consumo.get(orig) ?? 0) + numero(de(cel, cQtd)));
          desdobrados++;
        }
      }
    }
  }

  const ciclos: CicloImportado[] = [];
  for (const { n, cel } of linhas) {
    if (n <= cab.n) continue;
    const certificado = de(cel, col.certificado);
    const ciclo = de(cel, col.ciclo);
    if (!/^\d{1,5}\/\d{4}$/.test(certificado) || !ciclo) continue;
    // Quantidade tratada; sem ela (secagem antiga), o nº de volumes.
    const q = numero(de(cel, col.quantidade));
    const usarVolumes = !q && col.volumes != null;
    const dur = de(cel, col.duracao);
    const min = /^\d+(\.\d+)?$/.test(dur) ? (parseFloat(dur) < 1 ? Math.round(parseFloat(dur) * 1440) : Math.round(parseFloat(dur))) : minutosDe(dur);
    ciclos.push({
      certificado,
      ciclo,
      lote: de(cel, col.lote).replace(/\.0+$/, "") || loteDoCodigo(ciclo),
      modalidade: de(cel, col.modalidade),
      produto: de(cel, col.produto),
      dataTratamento: dataXlsx(de(cel, col.data)),
      hora: horaDe(de(cel, col.hora)),
      minutos: min,
      temperatura: de(cel, col.temperatura).replace(/\s*°?\s*C$/i, "") || "56",
      quantidade: usarVolumes ? numero(de(cel, col.volumes)) : q,
      unidade: usarVolumes ? de(cel, colUnV) : de(cel, colUnQ),
      consumoAnterior: consumo.get(certificado) ?? 0,
    });
  }
  return { ciclos, desdobrados };
}

/** Ciclo de paletes/suportes (AQF) ou de madeira serrada (secagem). */
export const ehSecagem = (c: { modalidade: string }) => /secagem|KD/i.test(c.modalidade) && !/AQF/i.test(c.modalidade);

/** Empresas que só declaram embalagens pelo portal: os ciclos de secagem não aparecem para elas (Maxi, 14/12/2026). */
const PORTAL_SEM_SECAGEM = new Set(["21495060000283"]);

/** O ciclo aparece no portal da empresa? (a equipe continua vendo todos na aba Estoque) */
export const noPortal = (cnpj: string, c: { modalidade: string; bloqueado: boolean }) =>
  !c.bloqueado && !(PORTAL_SEM_SECAGEM.has(cnpj) && ehSecagem(c));
