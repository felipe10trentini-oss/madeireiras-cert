// Link do comunicado para o operador (Mann Móvel): abre o PDF sem login até alguns dias depois do tratamento.
// O endereço leva o nº, a validade e uma assinatura que também prende o CNPJ do tomador: se o nº for descartado e
// sair para outro cliente, o link antigo deixa de abrir. O PDF é feito na hora com a última versão registrada
// (alteração ou cancelamento), então o link já enviado mostra sempre o que está valendo. Só no servidor.
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { createHmac, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { cabecalhoDe, gerarComunicado2027, logoDoModelo, type LogoComunicado } from "./comunicado2027Pdf";
import { lerModeloComunicado } from "./comunicadoModelo";
import type { ComunicadoEmitido } from "./comunicadosEmitidos";
import { corPredominante, type Cor } from "./corComunicado";
import { listarMadeireiras } from "./madeireirasDb";
import { CNPJ_MANN_MOVEL } from "./relatorioMannMovel";
import { getSupabaseServerClient } from "./supabaseServer";
import { soDigitos } from "./util";

const DIA = 86_400_000;
const DIAS_DEPOIS = 5;
const pasta = () => getSupabaseServerClient().storage.from("declaracoes");

function assinar(num: string, dia: string, tomador: string): string {
  const base = process.env.SESSION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base) throw new Error("Sem segredo para assinar o link.");
  const chave = createHmac("sha256", base).update("madeireiras-cert/link-comunicado").digest();
  return createHmac("sha256", chave).update(`${num}.${dia}.${tomador}`).digest("base64url").slice(0, 24);
}

/** CNPJ do tomador escrito no comunicado ("Nome - CNPJ: 00.000.000/0001-00"). */
const cnpjDoTomador = (c: ComunicadoEmitido) => soDigitos(c.valores.tomador?.match(/\d{2}\.?\d{3}\.?\d{3}\s*\/?\s*\d{4}\s*-?\s*\d{2}/)?.[0] ?? "");

async function ler(caminho: string): Promise<ComunicadoEmitido | null> {
  const { data } = await pasta().download(caminho);
  return data ? (JSON.parse(await data.text()) as ComunicadoEmitido) : null;
}

/** O comunicado original e a versão que está valendo (a última emitida); null se o nº não está registrado. */
export async function comunicadoValendo(ano: string, base: string): Promise<{ original: ComunicadoEmitido; atual: ComunicadoEmitido } | null> {
  const dir = `${CNPJ_MANN_MOVEL}/comunicados/${ano}`;
  const { data, error } = await pasta().list(dir, { limit: 100, search: base });
  if (error) throw error;
  const nomes = (data ?? []).map((x) => x.name).filter((n) => n.startsWith(base) && /^\d{5}(?:-[A-Z]{1,4}\d*)?\.json$/.test(n));
  const lidos = await Promise.all(nomes.map(async (n) => ({ n, c: await ler(`${dir}/${n}`) })));
  const original = lidos.find((x) => x.n === `${base}.json`)?.c;
  if (!original) return null;
  const atual = lidos.reduce((a, b) => (b.c && b.c.emitidoEm > a.emitidoEm ? b.c : a), original);
  return { original, atual };
}

/** "001/2027" -> ["2027", "00001"]. */
export function partesDoNumero(numero: string): [string, string] | null {
  const m = numero.match(/^(\d{1,5})\/(\d{4})$/);
  return m ? [m[2], m[1].padStart(5, "0")] : null;
}

/** Endereço do PDF, válido até 5 dias depois do tratamento (e nunca menos de 5 dias a partir de hoje). */
export function linkDoComunicado(origem: string, ano: string, base: string, original: ComunicadoEmitido, dataIso: string): string {
  const fim = Math.max(Date.now(), Date.parse(`${dataIso}T12:00:00-03:00`) || 0) + DIAS_DEPOIS * DIA;
  const dia = Math.ceil(fim / DIA).toString(36);
  const num = `${ano}${base}`;
  return `${origem}/c/${num}-${dia}-${assinar(num, dia, cnpjDoTomador(original))}`;
}

export type Aberto = { ok: true; comunicado: ComunicadoEmitido } | { ok: false; motivo: "invalido" | "vencido" };

export async function abrirLink(token: string): Promise<Aberto> {
  const m = token.match(/^(\d{4})(\d{5})-([0-9a-z]{3,5})-([\w-]{24})$/);
  if (!m) return { ok: false, motivo: "invalido" };
  const [, ano, base, dia, assinatura] = m;
  const c = await comunicadoValendo(ano, base);
  if (!c) return { ok: false, motivo: "invalido" };
  const certa = Buffer.from(assinar(`${ano}${base}`, dia, cnpjDoTomador(c.original)));
  if (!timingSafeEqual(certa, Buffer.from(assinatura))) return { ok: false, motivo: "invalido" };
  if (parseInt(dia, 36) * DIA < Date.now()) return { ok: false, motivo: "vencido" };
  return { ok: true, comunicado: c.atual };
}

/** A mesma conta de corDoLogoComunicado (navegador), com o canvas do servidor. */
async function corDoLogo(logo: LogoComunicado | null): Promise<Cor | null> {
  if (!logo) return null;
  try {
    const img = await loadImage(Buffer.from(logo.bytes));
    const { l, t, r, b } = logo.corte;
    const [w, h] = [img.width * (1 - l - r), img.height * (1 - t - b)];
    const k = Math.min(1, 200 / Math.max(w, h));
    const c = createCanvas(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
    const g = c.getContext("2d");
    g.drawImage(img, img.width * l, img.height * t, w, h, 0, 0, c.width, c.height);
    return corPredominante(g.getImageData(0, 0, c.width, c.height).data);
  } catch {
    return null;
  }
}

/** O PDF do comunicado da Mann Móvel, como o que sai na tela. */
export async function pdfNoServidor(c: ComunicadoEmitido): Promise<Uint8Array> {
  const fonte = async (n: string) => new Uint8Array(await readFile(path.join(process.cwd(), "public", "fontes", n)));
  const [empresas, arq, r, b, ti, i] = await Promise.all([
    listarMadeireiras(),
    pasta().download(`${CNPJ_MANN_MOVEL}/comunicado.xlsx`),
    fonte("arimo-latin-400-normal.woff"),
    fonte("arimo-latin-700-normal.woff"),
    fonte("tinos-latin-400-italic.woff"),
    fonte("arimo-latin-400-italic.woff"),
  ]);
  const empresa = empresas.find((e) => soDigitos(e.cnpj) === CNPJ_MANN_MOVEL);
  if (!empresa || !arq.data) throw new Error("Sem o cadastro ou o modelo do comunicado da Mann.");
  const bytes = new Uint8Array(await arq.data.arrayBuffer());
  const modelo = await lerModeloComunicado(bytes);
  const logo = await logoDoModelo(bytes, modelo.aba);
  const cnpj = CNPJ_MANN_MOVEL.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
  const dados = { cabecalho: cabecalhoDe(modelo, { ...empresa, cnpj }), regMapa: empresa.regMapa || modelo.registro, logo, cor: await corDoLogo(logo) };
  return gerarComunicado2027({ empresa: dados, valores: c.valores, referencia: c.referencia, emitidoEm: new Date(c.emitidoEm) }, { r, b, ti, i });
}
