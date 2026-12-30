// Controle da CJ em Excel, com as colunas e a formatação das abas CONTROLE e DADOS da planilha dela
// (Controle_Tratamentos_CJ.xlsx): cabeçalho colorido, traço grosso no fim de cada dia, cor por unidade e
// pendentes em vermelho. Roda no navegador.
import type { Border, BorderStyle, Style } from "exceljs";
import { horarioCj, pendentesEmOrdem, totalDa, type EstadoCj, type LinhaCj } from "./controleCj";

const traco = (style: BorderStyle): Partial<Border> => ({ style });
const bordas = (top: BorderStyle, bottom: BorderStyle, left: BorderStyle, right: BorderStyle) => ({ top: traco(top), bottom: traco(bottom), left: traco(left), right: traco(right) });
const fundo = (argb: string): Style["fill"] => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
const CENTRO = { horizontal: "center" } as const;
const FONTE = { name: "Aptos Narrow", size: 11 };
const BRANCO = { argb: "FFFFFFFF" };
const VERMELHO = { argb: "FFFF0000" };
const DATA = "mm-dd-yy"; // formato 14 do Excel: a data curta do computador (04/01/2027)
const HORA = "h:mm;@";

// Vermelho até a unidade, roxo no ciclo e azul do certificado em diante, como na planilha.
const [CAB, CAB_CICLO, CAB_CERT] = ["FFC00000", "FF78206E", "FF215F9A"];
const COLUNAS: [string, number, string][] = [
  ["Aviso", 14.14, CAB],
  ["Data", 13.5, CAB],
  ["Horário", 12.5, CAB],
  ["Empresa", 17.57, CAB],
  ["Local", 13.43, CAB],
  ["Material Tratado", 25, CAB],
  ["Quant.", 12.57, CAB],
  ["Operador", 14, CAB],
  ["Unidade", 17.5, CAB],
  ["Ciclo", 17.5, CAB_CICLO],
  ["Cert.", 13.43, CAB_CERT],
  ["Nº de série", 16, CAB_CERT],
  ["Nfe", 11.71, CAB_CERT],
];
const CICLO = 10;
const CORES_UNIDADE = [
  ["Fixa Salto", "FFBDD7EE", "FF1F4E79"],
  ["Móvel DWI3H89", "FFC6EFCE", "FF006100"],
  ["Móvel DXY4C73", "FFFFE699", "FF9C5700"],
];

const numero = (s: string) => (/^\d{1,9}$/.test(s) && !/^0\d/.test(s) ? +s : s);
const avisoDa = (l: LinhaCj) => (l.retificacao ? `${l.numero}-${l.retificacao}` : l.numero);
const dataDa = (l: LinhaCj) => {
  const [d, m, a] = l.data.split("/").map(Number);
  return new Date(Date.UTC(a, m - 1, d));
};
/** Na ordem dos avisos; os que ainda não têm nº ficam no fim. */
const emOrdem = (linhas: LinhaCj[]) => [
  ...linhas.filter((l) => l.situacao !== "pendente").sort((a, b) => a.numero.split("/")[1]?.localeCompare(b.numero.split("/")[1] ?? "") || a.numero.localeCompare(b.numero, "pt-BR", { numeric: true })),
  ...pendentesEmOrdem(linhas),
];

export async function excelDoControle({ linhas, empresas }: EstadoCj): Promise<Uint8Array> {
  const { default: ExcelJS } = await import("exceljs");
  const wb = new ExcelJS.Workbook();

  const ws = wb.addWorksheet("CONTROLE", { views: [{ state: "frozen", ySplit: 1, showGridLines: false, zoomScale: 110 }] });
  const ordenadas = emOrdem(linhas);
  const n = COLUNAS.length;
  // As laterais da coluna do ciclo e as da tabela são grossas.
  const lateral = (c: number): [BorderStyle, BorderStyle] => [c === 1 || c === CICLO || c === CICLO + 1 ? "medium" : "thin", c === n || c === CICLO || c === CICLO - 1 ? "medium" : "thin"];
  ws.columns = COLUNAS.map(([, width]) => ({ width }));
  const cab = ws.getRow(1);
  cab.height = 19.5;
  COLUNAS.forEach(([t, , cor], i) => {
    const x = cab.getCell(i + 1);
    x.value = t;
    x.font = { name: "Aptos Display", size: 14, bold: true, color: BRANCO };
    x.fill = fundo(cor);
    x.alignment = { horizontal: "center", vertical: "middle" };
    x.border = bordas("medium", "medium", ...lateral(i + 1));
  });
  ordenadas.forEach((l, i) => {
    const h = horarioCj(l.horario)?.match(/^(\d{2})h(\d{2})/);
    const ciclo = l.ciclo || (l.situacao === "cancelado" ? "CANCELADO" : l.situacao === "nao_executado" ? "NÃO EXECUTADO" : "");
    const r = ws.getRow(i + 2);
    r.values = [avisoDa(l), dataDa(l), h ? (+h[1] * 60 + +h[2]) / 1440 : l.horario, l.empresa, l.local, l.material, numero(l.quantidade), l.operador, l.unidade, numero(ciclo), numero(l.certificado), l.serie, numero(l.nfe)];
    const fimDoDia = ordenadas[i + 1]?.data !== l.data;
    for (let c = 1; c <= n; c++) {
      const x = r.getCell(c);
      x.font = { ...FONTE, ...(c === CICLO ? { bold: true } : {}), ...(l.situacao === "pendente" ? { color: VERMELHO } : {}) };
      x.alignment = CENTRO;
      x.border = bordas("thin", fimDoDia ? "medium" : "thin", ...lateral(c));
    }
    r.getCell(2).numFmt = DATA;
    r.getCell(3).numFmt = HORA;
  });
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(1, ordenadas.length + 1), column: n } };
  // Cor por unidade (da unidade ao nº de série), também nas linhas digitadas depois no Excel.
  ws.addConditionalFormatting({
    ref: `I2:L${Math.max(1000, ordenadas.length + 200)}`,
    rules: CORES_UNIDADE.map(([unidade, cor, tinta], i) => ({
      type: "expression",
      priority: i + 1,
      formulae: [`$I2="${unidade}"`],
      style: { fill: { type: "pattern", pattern: "solid", bgColor: { argb: cor } }, font: { bold: true, italic: false, color: { argb: tinta } } },
    })),
  });

  const wd = wb.addWorksheet("DADOS", { views: [{ showGridLines: false }] });
  wd.columns = [14.71, 47.14, 21.43, 68.29, 37.29, 15].map((width) => ({ width }));
  const dados = [["Empresa", "Nome", "CNPJ", "Endereço", "E-mail", "Telefone"], ...empresas.map((e) => [e.empresa, e.nome, e.cnpj, e.endereco, e.email ?? "", e.telefone ?? ""])];
  dados.forEach((valores, i) => {
    const r = wd.getRow(i + 1);
    r.values = valores;
    for (let c = 1; c <= 6; c++) {
      const x = r.getCell(c);
      x.font = i ? { ...FONTE, ...(c === 5 ? { color: { argb: "FF0000FF" } } : {}) } : { ...FONTE, bold: true, color: BRANCO };
      if (!i) x.fill = fundo("FF0E2841");
      x.alignment = CENTRO;
      x.border = bordas("thin", "thin", "thin", "thin");
    }
  });
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

const CAB_SALDO = "FF3A7C22";
const COLUNAS_MANN: [string, number, string][] = [
  ["Aviso", 19.3, CAB],
  ["Data", 15.9, CAB],
  ["Horário", 14.7, CAB],
  ["Cliente", 27.6, CAB],
  ["Local", 25.4, CAB],
  ["Material Tratado", 51.1, CAB],
  ["Quant.", 71.9, CAB],
  ["Total dos kits", 23.6, CAB],
  ["Operador", 24.4, CAB],
  ["Veículo", 19.3, CAB],
  ["Unidade", 14.7, CAB],
  ["Ciclo", 13.9, CAB_CICLO],
  ["Cert.", 18.1, CAB_CERT],
  ["Nfe", 13, CAB_CERT],
  ["Declaração", 14.9, CAB_SALDO],
];

/** O controle da Mann Móvel como a aba Serviços da "Serviços Móvel HT 0765.xlsx" e a aba DADOS do comunicado. */
export async function excelDaMann({ linhas, empresas }: EstadoCj): Promise<Uint8Array> {
  const { default: ExcelJS } = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Serviços", { views: [{ state: "frozen", ySplit: 1, zoomScale: 80 }] });
  const ordenadas = emOrdem(linhas);
  const n = COLUNAS_MANN.length;
  const lateral = (c: number): [BorderStyle, BorderStyle] => [[12, 13].includes(c) ? "medium" : "thin", [11, 12, 14, 15].includes(c) ? "medium" : "thin"];
  ws.columns = COLUNAS_MANN.map(([, width]) => ({ width }));
  const cab = ws.getRow(1);
  cab.height = 19.5;
  COLUNAS_MANN.forEach(([t, , cor], i) => {
    const x = cab.getCell(i + 1);
    x.value = t;
    x.font = { name: "Aptos Display", size: 14, bold: true, color: BRANCO };
    x.fill = fundo(cor);
    x.alignment = { horizontal: "center", vertical: "middle" };
    x.border = bordas("medium", "medium", i ? lateral(i + 1)[0] : "medium", lateral(i + 1)[1]);
  });
  ordenadas.forEach((l, i) => {
    const r = ws.getRow(i + 2);
    const cancelado = l.situacao === "cancelado";
    const total = totalDa(l);
    r.values = [
      avisoDa(l), dataDa(l), l.horario, l.empresa, l.local, l.material, numero(l.quantidade), numero(total), l.operador, l.veiculo ?? "", numero(l.unidade.replace(/^Unidade\s+/i, "")),
      numero(l.ciclo || (cancelado ? "-" : l.situacao === "nao_executado" ? "NÃO EXECUTADO" : "")), l.certificado || (cancelado ? "-" : ""), numero(l.nfe || (cancelado ? "cancelado" : "")),
      l.declaracao ? numero(l.declaracao) : { formula: `SUM(H${i + 2})`, result: +total || 0 },
    ];
    for (let c = 1; c <= n; c++) {
      const x = r.getCell(c);
      x.font = { ...FONTE, size: c === 14 ? 13 : 12, ...(c === 12 ? { bold: true } : {}), ...(l.situacao === "pendente" ? { color: VERMELHO } : {}) };
      x.alignment = CENTRO;
      x.border = bordas("thin", "thin", ...lateral(c));
    }
    r.getCell(2).numFmt = DATA;
    r.getCell(7).numFmt = r.getCell(8).numFmt = "#,##0";
    // Tratado e sem nota: amarelo, como na planilha.
    if (l.certificado && !l.nfe && !cancelado) r.getCell(14).fill = fundo("FFFFFF00");
  });
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(1, ordenadas.length + 1), column: n - 1 } };

  const wd = wb.addWorksheet("DADOS", { views: [{ state: "frozen", ySplit: 1, showGridLines: false, zoomScale: 80 }] });
  wd.columns = [25.1, 68.6, 19, 82.7, 44.6, 26.9, 104.1, 17.7, 18.4, 22].map((width) => ({ width }));
  const dados = [
    ["Cliente", "Nome", "CNPJ", "Endereço do tratamento", "E-mail", "Telefone", "Endereço do contratante", "Contato", "Telefone Resp.", "OBS"],
    ...empresas.map((e) => [e.empresa, e.nome, e.cnpj, e.endereco, e.email ?? "", e.telefone ?? "", e.contratante ?? "", e.contato ?? "", e.telefoneResp ?? "", e.obs ?? ""]),
  ];
  dados.forEach((valores, i) => {
    const r = wd.getRow(i + 1);
    r.values = valores;
    for (let c = 1; c <= 10; c++) {
      const x = r.getCell(c);
      const bloco = c <= 7 ? 0 : c <= 9 ? 1 : 2;
      x.font = { name: "Calibri", size: 11, ...(i ? {} : { bold: true, color: bloco === 2 ? VERMELHO : BRANCO }) };
      x.fill = fundo((i ? ["FFE3ECF8", "FFFDE9D9", "FFFFFEA8"] : ["FF1F497D", CAB, "FFFFFF00"])[bloco]);
      x.alignment = { horizontal: "center", vertical: "middle" };
    }
  });
  wd.autoFilter = { from: { row: 1, column: 1 }, to: { row: dados.length, column: 9 } };
  return new Uint8Array(await wb.xlsx.writeBuffer());
}
