// Planilha de clientes da MANN MÓVEL (aba DADOS da "COMUNICADO ...xlsx"): quem recebe o serviço
// (tomador). Lida no navegador, como as outras planilhas do projeto.
import ExcelJS from "exceljs";
import type { Tomador } from "./relatorio";
import { mesmoLocal } from "./certificado";
import { soDigitos } from "./util";

export interface LeituraClientes {
  clientes: Tomador[];
  /** Linhas sem nome ou sem CNPJ válido (14 dígitos). */
  ignoradas: number;
}

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

function texto(valor: ExcelJS.CellValue): string | null {
  if (valor == null) return null;
  if (typeof valor === "object") {
    if ("richText" in valor) return valor.richText.map((r) => r.text).join("").trim() || null;
    if ("text" in valor) return String(valor.text).trim() || null; // e-mail com hiperlink
    if ("result" in valor) return valor.result == null ? null : String(valor.result).trim() || null;
    return null;
  }
  const t = String(valor).trim();
  return t === "" ? null : t;
}

type CampoCliente = "apelido" | "nome" | "cnpj" | "endereco" | "email" | "telefone" | "enderecoEscritorio" | "enderecoTratamento" | "localTratamento";

const COLUNAS: Record<string, CampoCliente> = {
  cliente: "apelido",
  nome: "nome",
  cnpj: "cnpj",
  endereco: "endereco",
  "e-mail": "email",
  email: "email",
  telefone: "telefone",
  "endereco escritorio": "enderecoEscritorio",
  "endereco do escritorio": "enderecoEscritorio",
  "endereco do contratante": "enderecoEscritorio",
  "endereco contratante": "enderecoEscritorio",
  "endereco do tratamento": "enderecoTratamento",
  "endereco de tratamento": "enderecoTratamento",
  "local de tratamento": "localTratamento",
};

/** O tratamento é no endereço do contratante? Mesma rua e mesmo número (o CEP e o "Bairro" variam entre as colunas). */
function mesmoEndereco(a: string, b: string): boolean {
  const numero = (s: string) => s.replace(/CEP:?\s*[\d.]+-?\s*\d*/gi, " ").match(/\d+/)?.[0] ?? "";
  return mesmoLocal(a, b) && numero(a) === numero(b);
}

/** Lê a aba DADOS (ou a primeira) achando as colunas pelo cabeçalho. */
export async function lerPlanilhaClientes(buffer: ArrayBuffer | Buffer): Promise<LeituraClientes> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  const ws = wb.worksheets.find((w) => /^dados$/i.test(w.name.trim())) ?? wb.worksheets[0];
  if (!ws) throw new Error("A planilha não tem nenhuma aba.");

  let cabecalho = -1;
  const colunas = new Map<number, CampoCliente>();
  for (let r = 1; r <= Math.min(ws.rowCount, 15) && cabecalho < 0; r++) {
    const achadas = new Map<number, CampoCliente>();
    ws.getRow(r).eachCell((cell, col) => {
      const campo = COLUNAS[semAcento(texto(cell.value) ?? "")];
      if (campo) achadas.set(col, campo);
    });
    const campos = [...achadas.values()];
    if (campos.includes("cnpj") && campos.includes("nome")) {
      cabecalho = r;
      achadas.forEach((v, k) => colunas.set(k, v));
    }
  }
  if (cabecalho < 0) throw new Error('Não encontrei as colunas "Nome" e "CNPJ" no topo da planilha.');
  const tem = (c: CampoCliente) => [...colunas.values()].includes(c);
  // Sem isto os clientes entravam com o endereço vazio (títulos das colunas trocados na planilha).
  if (!tem("endereco") && !tem("enderecoEscritorio") && !tem("enderecoTratamento")) {
    throw new Error('Não encontrei a coluna do endereço: use "Endereço do contratante" e "Endereço do tratamento" no topo da planilha.');
  }

  // Mesmo CNPJ em mais de uma linha (outro local de tratamento: "Bobipar (novo endereço)", "ALR Toledo"):
  // o tomador é um só. 2.3 = endereço do escritório/sede (cartão CNPJ, com CEP) de qualquer uma das linhas
  // (as de "novo endereço" vêm sem ele); só sem nenhum escritório vale o local da 1ª linha. Telefone e
  // e-mail: o 1º preenchido. O local do tratamento (3.2) do certificado vem sempre do comunicado.
  // Coluna "Endereço do tratamento": vira o local de tratamento do cliente (comunicado e declaração) quando
  // é um só e não é o do contratante; com dois ou mais, o site não tem como escolher (fica como está).
  const porCnpj = new Map<string, Tomador & { escritorio: string; local: string; tratamentos: string[] }>();
  let ignoradas = 0;
  for (let r = cabecalho + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const d: Partial<Record<CampoCliente, string | null>> = {};
    colunas.forEach((campo, col) => {
      d[campo] = texto(row.getCell(col).value);
    });
    if (!d.nome && !d.cnpj) continue; // linha vazia
    const cnpj = soDigitos(d.cnpj);
    if (!d.nome || cnpj.length !== 14) {
      ignoradas++;
      continue;
    }
    // Vários telefones: o certificado separa com " / ".
    const telefone = (d.telefone ?? "").replace(/\s*\/\s*/g, " / ");
    const antes = porCnpj.get(cnpj);
    const tratamentos = [...(antes?.tratamentos ?? [])];
    const trat = (d.enderecoTratamento ?? "").replace(/\s+/g, " ");
    if (trat && !tratamentos.some((x) => mesmoEndereco(x, trat))) tratamentos.push(trat);
    porCnpj.set(cnpj, {
      razao: antes?.razao ?? d.nome,
      cnpj: antes?.cnpj ?? d.cnpj!,
      endereco: "",
      escritorio: antes?.escritorio || d.enderecoEscritorio || "",
      local: antes?.local || d.endereco || trat,
      tratamentos,
      telefone: antes?.telefone || telefone,
      email: antes?.email || d.email || "",
      // Só com a coluna "Local de tratamento" na planilha (sem ela, fica o já cadastrado).
      ...(tem("localTratamento") && { localTratamento: antes?.localTratamento || d.localTratamento || "" }),
    });
  }
  const clientes: Tomador[] = [...porCnpj.values()].map(({ escritorio, local, tratamentos, ...t }) => ({
    ...t,
    endereco: escritorio || local,
    ...(!t.localTratamento && escritorio && tratamentos.length === 1 && !mesmoEndereco(tratamentos[0], escritorio) && { localTratamento: tratamentos[0] }),
  }));
  return { clientes, ignoradas };
}
