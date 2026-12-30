// Controle da CJ em Excel, com as mesmas colunas da aba CONTROLE da planilha dela. Roda no navegador.
import { horarioCj, type EstadoCj } from "./controleCj";

export async function excelDoControle({ linhas, empresas }: EstadoCj): Promise<Uint8Array> {
  const { default: ExcelJS } = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  const cab = (ws: import("exceljs").Worksheet) => {
    ws.getRow(1).font = { bold: true };
    ws.views = [{ state: "frozen", ySplit: 1 }];
  };
  const numero = (s: string) => (/^\d{1,9}$/.test(s) && !/^0\d/.test(s) ? +s : s);
  const ws = wb.addWorksheet("CONTROLE");
  ws.columns = [["Aviso", 14], ["Data", 12], ["Horário", 10], ["Empresa", 18], ["Local", 14], ["Material Tratado", 30], ["Quant.", 10], ["Operador", 14], ["Unidade", 18], ["Ciclo", 16], ["Cert.", 16], ["Nº de série", 14], ["Nfe", 10]].map(([header, width]) => ({ header: header as string, width: width as number }));
  for (const l of linhas) {
    const [d, m, a] = l.data.split("/").map(Number);
    const h = horarioCj(l.horario)?.match(/^(\d{2})h(\d{2})/);
    const r = ws.addRow([l.numero, new Date(Date.UTC(a, m - 1, d)), h ? (+h[1] * 60 + +h[2]) / 1440 : l.horario, l.empresa, l.local, l.material, numero(l.quantidade), l.operador, l.unidade, numero(l.ciclo), numero(l.certificado), l.serie, numero(l.nfe)]);
    r.getCell(2).numFmt = "dd/mm/yyyy";
    r.getCell(3).numFmt = "hh:mm";
    if (l.situacao === "pendente") r.font = { color: { argb: "FFFF0000" } };
    if (l.situacao === "cancelado" && !l.ciclo) r.getCell(10).value = "CANCELADO";
    if (l.situacao === "nao_executado" && !l.ciclo) r.getCell(10).value = "NÃO EXECUTADO";
  }
  cab(ws);
  const wd = wb.addWorksheet("DADOS");
  wd.columns = [["Empresa", 18], ["Nome", 48], ["CNPJ", 22], ["Endereço", 70]].map(([header, width]) => ({ header: header as string, width: width as number }));
  for (const e of empresas) wd.addRow([e.empresa, e.nome, e.cnpj, e.endereco]);
  cab(wd);
  return new Uint8Array(await wb.xlsx.writeBuffer());
}
