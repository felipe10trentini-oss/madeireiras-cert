// Leitura do comunicado de 2027 (modelo único do site, ver comunicado2027Pdf.ts): os campos ficam em quadros
// com o rótulo em cima do valor. Aqui o texto do PDF volta para os rótulos por extenso do comunicado de
// sempre ("Quantidade: 420"), que o certificado, o relatório e a retificação já sabem ler.

/** Primeiro ano do modelo novo: os números de 2026 (e as retificações deles) ficam no Excel de cada empresa. */
export const ANO_MODELO_NOVO = 2027;

/** Ano do nº do comunicado ("001/2027-A" -> 2027), ou null. */
export function anoDoNumero(numero: string | null | undefined): number | null {
  const m = (numero ?? "").match(/\d{1,5}\s*[/-]\s*(\d{4}|\d{2})(?!\d)/);
  return m ? (m[1].length === 2 ? 2000 + +m[1] : +m[1]) : null;
}
export const ehModeloNovo = (numero: string | null | undefined) => (anoDoNumero(numero) ?? 0) >= ANO_MODELO_NOVO;

/** Rótulos dos quadros do PDF de 2027 e o rótulo por extenso de cada um. */
export const QUADROS_2027 = {
  tomador: ["Tomador de serviço", "Razão Social / CNPJ (tomador de serviço)"],
  cnpj: ["CNPJ do tomador", ""],
  local: ["Local de realização do tratamento", "Endereço do local de realização do tratamento"],
  destino: ["Destino", "Destino"],
  aviso: ["Nº do aviso", "Número do aviso"],
  unidade: ["Unidade volante", "Unidade volante"],
  produto: ["Produto a ser tratado", "Produto a ser tratado"],
  volumes: ["Volumes", "Nº e descrição dos volumes"],
  quantidade: ["Quantidade", "Quantidade"],
  // Só com mais de um item; é a soma da quantidade, então não volta como campo na leitura.
  total: ["Total de material", ""],
  marcas: ["Marcas distintivas", "Marcas distintivas"],
  modalidade: ["Modalidade", "Modalidade de tratamento"],
  data: ["Início", "Data do início do tratamento"],
  horario: ["Horário", "Horário do início do tratamento"],
  duracao: ["Duração", "Duração do tratamento"],
  temperatura: ["Temperatura", "Temperatura"],
} as const;
/** O quadro da unidade na CJ, que também tem câmara fixa ("CAMERA FIXA SALTO"). */
export const ROTULO_CAMARA = "Unidade de tratamento";
export type Quadro2027 = keyof typeof QUADROS_2027;

const VAZIO = /^[-–—]?$/;

/** Texto do PDF de 2027 com os rótulos por extenso, um campo por linha; null quando não é o modelo novo. */
export function textoDo2027(texto: string): string | null {
  const linhas = texto.replace(/\r/g, "").split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  const quadros = Object.entries(QUADROS_2027) as [Quadro2027, readonly [string, string]][];
  if (!["Comunicado de tratamento", QUADROS_2027.tomador[0], QUADROS_2027.local[0], QUADROS_2027.data[0]].every((r) => linhas.includes(r))) return null;
  const v: Partial<Record<Quadro2027, string[]>> = {};
  let numero = "";
  let obs: string[] | null = null;
  let atual: Quadro2027 | null = null;
  for (const l of linhas) {
    // Fim dos campos: o rodapé dos primeiros comunicados, o carimbo dos cancelados ou o fim da página.
    if (/^Emitido em \d/.test(l) || l === "CANCELADO" || /^-- \d+ of/.test(l)) break;
    numero ||= l.match(/^(\d{1,5}\/\d{4}(?:-[A-Z]{1,4}\d*)?)\b/)?.[1] ?? "";
    const q = quadros.find(([k, [r]]) => (r === l || (k === "unidade" && l === ROTULO_CAMARA)) && !v[k]);
    if (q) v[(atual = q[0])] = [];
    else if (/^Obs\.:/.test(l)) {
      obs = [l.replace(/^Obs\.:\s*/, "")];
      atual = null;
    } else if (obs) obs.push(l);
    else if (atual) v[atual]!.push(l);
  }
  const valor = (k: Quadro2027) => {
    const t = (v[k] ?? []).join(k === "quantidade" ? "\n" : " ").trim();
    return VAZIO.test(t) ? "" : t;
  };
  const out = [`Comunicado de tratamento nº: ${numero}`];
  for (const [k, [, extenso]] of quadros) {
    if (!extenso || !v[k]) continue;
    const cnpj = k === "tomador" ? valor("cnpj") : "";
    out.push(`${extenso}: ${valor(k)}${cnpj ? ` - CNPJ: ${cnpj}` : ""}`);
  }
  const o = (obs ?? []).join(" ").trim();
  if (!VAZIO.test(o)) out.push(`Observação: ${o}`);
  return out.join("\n");
}
