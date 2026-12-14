// Declaração em PDF gerada no servidor (portal dos clientes): o MESMO layout da aba Declarações
// (gerarPdfPadrao, com a tabela do tratamento), com o logo/timbre do Word modelo da empresa e a
// assinatura do RT guardada no site. O PDF fica guardado para a equipe revisar.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { localDoEndereco } from "./certificado";
import type { CicloEstoque } from "./estoque";
import { ehSecagem } from "./estoque";
import { type DadosDeclaracao, type LinhaTratamento, type Sujeito } from "./declaracao";
import {
  ativosDoModelo,
  comAssinaturaRt,
  completarTimbre,
  COR_PADRAO,
  corDosPixels,
  gerarPdfPadrao,
  type AtivosModelo,
  type FontesPdf,
} from "./declaracaoLgPdf";
import { listarMadeireiras, type MadeireiraSalva } from "./madeireirasDb";
import { pastaDeclaracoes } from "./estoqueDb";
import { rtCompleto } from "./responsaveis";
import { chaveNome, soDigitos } from "./util";

export async function empresaDoCnpj(cnpj: string): Promise<MadeireiraSalva | null> {
  return (await listarMadeireiras()).find((e) => soDigitos(e.cnpj) === cnpj) ?? null;
}

let fontes: FontesPdf | null = null;
async function fontesPdf(): Promise<FontesPdf> {
  if (fontes) return fontes;
  const dir = path.join(process.cwd(), "public", "fontes");
  const ler = async (n: string) => new Uint8Array(await readFile(path.join(dir, n)));
  const [r, b, ti, i] = await Promise.all([
    ler("arimo-latin-400-normal.woff"),
    ler("arimo-latin-700-normal.woff"),
    ler("tinos-latin-400-italic.woff"),
    ler("arimo-latin-400-italic.woff"),
  ]);
  fontes = { r, b, ti, i };
  return fontes;
}

async function corDoLogoServidor(png: Uint8Array | null): Promise<[number, number, number]> {
  if (!png) return COR_PADRAO;
  try {
    const img = await loadImage(Buffer.from(png));
    const k = Math.min(1, 120 / Math.max(img.width, img.height));
    const c = createCanvas(Math.max(1, Math.round(img.width * k)), Math.max(1, Math.round(img.height * k)));
    const g = c.getContext("2d");
    g.drawImage(img, 0, 0, c.width, c.height);
    return corDosPixels(g.getImageData(0, 0, c.width, c.height).data) ?? COR_PADRAO;
  } catch {
    return COR_PADRAO;
  }
}

export interface Visual {
  ativos: AtivosModelo;
  cor: [number, number, number];
  empresa: MadeireiraSalva;
}

// Logo, timbre, assinatura e cor por empresa, guardados por alguns minutos (cada emissão não baixa tudo de novo).
const cache = new Map<string, { em: number; v: Visual }>();

/** Logo/timbre do Word modelo + assinatura do RT + cor do logo da empresa. */
export async function visualDaEmpresa(cnpj: string): Promise<Visual> {
  const c = cache.get(cnpj);
  if (c && Date.now() - c.em < 10 * 60 * 1000) return c.v;
  const empresa = await empresaDoCnpj(cnpj);
  if (!empresa) throw new Error("Empresa não cadastrada.");
  const { data: modelo } = await pastaDeclaracoes().download(`${cnpj}/modelo.docx`);
  if (!modelo) throw new Error("A MANN ainda não carregou o modelo de declaração desta empresa.");
  const doWord = await ativosDoModelo(new Uint8Array(await modelo.arrayBuffer()));
  const rt = rtCompleto(empresa.rt);
  let ass = null;
  if (rt) {
    const k = chaveNome(rt).replace(/[^A-Z0-9]/gi, "").slice(0, 80);
    const [{ data: img }, { data: js }] = await Promise.all([pastaDeclaracoes().download(`assinaturas/${k}.png`), pastaDeclaracoes().download(`assinaturas/${k}.json`)]);
    if (img) {
      const info = js ? (JSON.parse(await js.text()) as { nome?: string; crea?: string }) : {};
      ass = { imagem: new Uint8Array(await img.arrayBuffer()), nome: info.nome || rt, crea: info.crea ?? "" };
    }
  }
  const ativos = comAssinaturaRt(completarTimbre(doWord, empresa, rt), ass);
  const v = { ativos, cor: await corDoLogoServidor(ativos.logo), empresa };
  cache.set(cnpj, { em: Date.now(), v });
  return v;
}

/** "03/10/2026" + "08h24m" + 39 min -> "03/10/2026 09h03m". */
function termino(data: string, hora: string, minutos: number | null): string {
  const d = data.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  const h = hora.match(/^(\d{1,2})h(\d{2})m$/);
  if (!d || !h || !minutos) return "";
  const t = new Date(Date.UTC(+d[3], +d[2] - 1, +d[1], +h[1], +h[2]) + minutos * 60000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(t.getUTCDate())}/${p(t.getUTCMonth() + 1)}/${t.getUTCFullYear()} ${p(t.getUTCHours())}h${p(t.getUTCMinutes())}m`;
}

/** Linha da tabela do tratamento a partir do ciclo do estoque. */
export function linhaDoCiclo(c: CicloEstoque, quantidade: string): LinhaTratamento {
  return {
    certificado: c.certificado,
    ciclo: c.ciclo,
    lote: c.lote,
    inicio: [c.dataTratamento, c.hora].filter(Boolean).join(" "),
    fim: termino(c.dataTratamento, c.hora, c.minutos),
    tipo: ehSecagem(c) ? "KD" : "HT",
    temperatura: c.temperatura || "56",
    duracao: c.minutos ? `${c.minutos} min` : "",
    quantidade,
  };
}

/** O que o cliente preenche no portal. */
export interface PedidoPortal {
  estoqueId: number;
  quantidade: number;
  sujeito: Sujeito;
  exportador: string;
  enderecoExportador: string;
  importador: string;
  destinatario: string;
  nfe: string;
  fatura: string;
  booking: string;
  bl: string;
  container: string;
  navio: string;
  pesoLiquido: string;
  pesoBruto: string;
  destino: string;
  observacao: string;
}

const ROTULO: Record<Sujeito, { pt: string; en: string }> = {
  paletes: { pt: "Paletes de madeira", en: "Wooden pallets" },
  suportes: { pt: "Suportes de madeira", en: "Wooden skids" },
  caixas: { pt: "Caixas de madeira", en: "Wooden boxes" },
  fardos: { pt: "Fardos de madeira serrada", en: "Bundles of sawn wood" },
  material: { pt: "Material de madeira", en: "Wooden material" },
};

export function rotuloQuantidade(qtd: number, s: Sujeito): string {
  const r = ROTULO[s];
  return `${qtd.toLocaleString("pt-BR")} ${r.pt.toLowerCase()} / ${r.en.toLowerCase()}`;
}

const hojeSP = () => new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

/** Monta a declaração (DadosDeclaracao) do pedido do portal. */
export function montarDeclaracao(p: PedidoPortal, ciclo: CicloEstoque, empresa: MadeireiraSalva): DadosDeclaracao {
  const qtd = rotuloQuantidade(p.quantidade, p.sujeito);
  return {
    exportador: p.exportador,
    enderecoExportador: p.enderecoExportador,
    importador: p.importador,
    destinatario: p.destinatario,
    fatura: p.fatura,
    nfe: p.nfe,
    booking: p.booking,
    bl: p.bl,
    container: p.container,
    navio: p.navio,
    marcas: "",
    produto: ROTULO[p.sujeito].pt + " / " + ROTULO[p.sujeito].en,
    volumes: qtd,
    pesoLiquido: p.pesoLiquido,
    pesoBruto: p.pesoBruto,
    origem: "Brasil / Brazil",
    destino: p.destino,
    comunicado: "",
    localTratamento: empresa.endereco ?? "",
    sujeito: p.sujeito,
    linhas: [linhaDoCiclo(ciclo, qtd)],
    umidade: "18%",
    observacao: p.observacao,
    localEmissao: localDoEndereco(empresa.endereco) || "",
    data: hojeSP(),
    rt: rtCompleto(empresa.rt) ?? "",
    creaRt: "",
    regMapa: empresa.regMapa ?? "",
    textoPt: "",
    textoEn: "",
  };
}

export async function pdfDaDeclaracao(cnpj: string, d: DadosDeclaracao): Promise<Uint8Array> {
  const [v, f] = await Promise.all([visualDaEmpresa(cnpj), fontesPdf()]);
  return gerarPdfPadrao(d, v.ativos, f, { cor: v.cor, geral: true, tabela: true });
}

/** "DECL. MOW BRAZIL NFE 10805.pdf" */
export function nomePdf(d: DadosDeclaracao): string {
  const curto = d.exportador.replace(/\b(ltda|s\.?\/?a\.?|eireli|me|epp|co)\b\.?/gi, " ").replace(/\s+/g, " ").trim().split(" ").slice(0, 2).join(" ");
  const ref = d.nfe ? `NFE ${d.nfe}` : d.fatura || d.booking || "";
  return `DECL. ${curto.toUpperCase() || "DECLARACAO"}${ref ? ` ${ref}` : ""}`.replace(/[\\/:*?"<>|]/g, "-").trim() + ".pdf";
}
