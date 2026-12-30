"use client";

// Controle de tratamentos da CJ Tedeski e da Mann Móvel (`cfg` diz qual): lança a programação do dia uma vez, gera os comunicados dela e
// acompanha até o certificado. De 2027 em diante; os de 2026 ficam na planilha e aqui só servem para sugerir o
// preenchimento (não aparecem na tela nem no Excel).
import JSZip from "jszip";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ANO_MODELO_NOVO } from "@/lib/comunicado2027Texto";
import { lerModeloComunicado } from "@/lib/comunicadoModelo";
import { lerEmitido, pdfDoComunicado, registrarEmitidos, type ComunicadoEmitido } from "@/lib/comunicadosEmitidos";
import {
  anoDaData,
  erroDaLinha,
  horarioCj,
  horariosDoTexto,
  numerar,
  pendentesEmOrdem,
  porTempo,
  repetido,
  semAcento,
  totalDa,
  ultimosUsados,
  valoresDaLinha,
  veiculoDa,
  type CampoCj,
  type ConfigControle,
  type EmpresaCj,
  type EstadoCj,
  type LinhaCj,
  type SituacaoCj,
} from "@/lib/controleCj";
import { excelDaMann, excelDoControle } from "@/lib/controleCjExcel";
import type { MadeireiraSalva } from "@/lib/madeireirasDb";
import { escolherPasta, pastaDoMesMann, pastaLembrada, pastaSuportada, permissao, salvarNaPasta, ultimoDaPasta, type Pasta } from "@/lib/pastaComunicados";
import { lerPlanilhaCj } from "@/lib/planilhaCj";
import { cabecalhoSenha } from "@/lib/senhaEquipe";
import { soDigitos } from "@/lib/util";
import { CorrigirCj, type Correcao } from "./CorrigirCj";
import { RetificarCj } from "./RetificarCj";
import { SoltarArquivos } from "./SoltarArquivos";

const DURACAO = "32 min";
const PAGINA = 60;

type Rascunho = Pick<LinhaCj, "id" | "data" | "horario" | "empresa" | "local" | "material" | "quantidade" | "operador" | "unidade" | "veiculo">;
type Resposta = EstadoCj & { emitidos: string[] };

const SITUACOES: { id: string; nome: string; classe: string }[] = [
  { id: "pendente", nome: "Pendente", classe: "pendente" },
  { id: "comunicado", nome: "Comunicado", classe: "marca" },
  { id: "certificado", nome: "Certificado", classe: "pago" },
  { id: "nao_executado", nome: "Não executado", classe: "erro" },
  { id: "cancelado", nome: "Cancelado", classe: "erro" },
];
const situacaoDa = (l: LinhaCj) => (l.situacao === "comunicado" && l.certificado ? "certificado" : l.situacao);

const isoParaBr = (s: string) => s.split("-").reverse().join("/");
const brParaIso = (s: string) => (/^\d{2}\/\d{2}\/\d{4}$/.test(s) ? s.split("/").reverse().join("-") : "");
const DIAS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const diaDaSemana = (br: string) => DIAS[new Date(`${brParaIso(br)}T12:00:00`).getDay()] ?? "";
const distintos = (xs: string[]) => {
  const n = new Map<string, number>();
  for (const x of xs) if (x) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]).map(([x]) => x);
};
function baixar(bytes: Uint8Array, nome: string, tipo: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: tipo }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
/** Amanhã, mas nunca antes de 01/01/2027 (os de 2026 terminam na planilha). */
function dataInicial(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return iso < `${ANO_MODELO_NOVO}-01-01` ? `${ANO_MODELO_NOVO}-01-01` : iso;
}

/** Campo da tabela que grava ao sair dele (ou no Enter). */
function Celula({ valor, rotulo, largura, lista, onGravar }: { valor: string; rotulo: string; largura: number; lista?: string; onGravar: (v: string) => void }) {
  return (
    <input
      key={valor}
      type="text"
      aria-label={rotulo}
      defaultValue={valor}
      list={lista}
      style={{ width: largura, minWidth: 0, padding: "4px 6px" }}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      onBlur={(e) => e.target.value.trim() !== valor && onGravar(e.target.value.trim())}
    />
  );
}

export function ControleCj({ senha, sair, cfg }: { senha: string; sair: () => void; cfg: ConfigControle }) {
  const [dados, setDados] = useState<Resposta | null>(null);
  const [cadastro, setCadastro] = useState<MadeireiraSalva | null>(null);
  const [pasta, setPasta] = useState<{ p: Pasta; ok: boolean } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);

  const [form, setForm] = useState({ data: dataInicial(), empresa: "", unidade: "", local: "", material: "", quantidade: "", operador: "", veiculo: "", horarios: "" });
  const [rascunho, setRascunho] = useState<Rascunho[]>([]);
  const [fora, setFora] = useState<Set<string>>(new Set()); // pendentes desmarcados
  const [filtro, setFiltro] = useState({ mes: "", unidade: "", situacao: "", busca: "" });
  const [ver, setVer] = useState(PAGINA);
  const [retificando, setRetificando] = useState<ComunicadoEmitido | null>(null);
  const [corrigindo, setCorrigindo] = useState<LinhaCj | null>(null);
  const [buscaEmpresa, setBuscaEmpresa] = useState("");
  const [empresasEdit, setEmpresasEdit] = useState<EmpresaCj[] | null>(null);

  const api = useCallback(
    async (corpo?: object): Promise<Resposta> => {
      const r = await fetch(`/api/controle-cj?controle=${cfg.id}`, { method: corpo ? "POST" : "GET", headers: { ...cabecalhoSenha(senha), ...(corpo ? { "Content-Type": "application/json" } : {}) }, body: corpo ? JSON.stringify(corpo) : undefined, cache: "no-store" });
      if (r.status === 401) sair();
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? "Não consegui falar com o site.");
      return j as Resposta;
    },
    [senha, sair, cfg]
  );

  useEffect(() => {
    api()
      .then(setDados)
      .catch((e) => setErro(e instanceof Error ? e.message : `Não consegui ler o controle da ${cfg.nome}.`));
    fetch("/api/madeireiras", { headers: cabecalhoSenha(senha), cache: "no-store" })
      .then(async (r) => setCadastro((((await r.json()).empresas ?? []) as MadeireiraSalva[]).find((e) => soDigitos(e.cnpj) === cfg.cnpj) ?? null))
      .catch(() => null);
    if (pastaSuportada()) void pastaLembrada().then(async (p) => p && setPasta({ p, ok: (await permissao(p)) === "granted" }));
  }, [api, senha, cfg]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 7000);
    return () => clearTimeout(t);
  }, [toast]);

  const falhou = (e: unknown, padrao: string) => setToast(e instanceof Error ? e.message : padrao);

  /** Manda a mudança; se for recusada, relê (outro computador pode ter mexido). */
  async function mandar(corpo: object, ok?: string): Promise<Resposta | null> {
    setOcupado("Gravando…");
    try {
      const r = await api(corpo);
      setDados(r);
      if (ok) setToast(ok);
      return r;
    } catch (e) {
      falhou(e, "Não consegui gravar.");
      await api().then(setDados).catch(() => null);
      return null;
    } finally {
      setOcupado(null);
    }
  }

  const linhas = useMemo(() => dados?.linhas ?? [], [dados]);
  const empresas = dados?.empresas ?? [];
  const pendentes = useMemo(() => pendentesEmOrdem(linhas), [linhas]);
  const escolhidos = pendentes.filter((l) => !fora.has(l.id));
  const previstos = numerar(linhas, dados?.emitidos ?? [], new Set(escolhidos.map((l) => l.id)));
  const usados = ultimosUsados(linhas, dados?.emitidos ?? []);
  const opcoes = useMemo(
    () => ({ unidades: distintos(linhas.map((l) => l.unidade)), operadores: distintos(linhas.map((l) => l.operador)), materiais: distintos(linhas.map((l) => l.material)), locais: distintos(linhas.map((l) => l.local)) }),
    [linhas]
  );

  /** O último tratamento parecido, para já vir com unidade, local, material e quantidade. */
  const ultimoDe = (empresa: string, unidade?: string) => linhas.filter((l) => l.empresa === empresa && (!unidade || l.unidade === unidade)).sort(porTempo).pop();

  function escolherEmpresa(empresa: string) {
    const u = ultimoDe(empresa);
    setForm((f) => ({ ...f, empresa, ...(u ? { unidade: u.unidade, local: u.local, material: u.material, quantidade: u.quantidade, operador: u.operador, veiculo: u.veiculo ?? "" } : {}) }));
  }

  /** Na Mann, cada caminhão tem a sua placa e o seu operador. */
  function mudarUnidade(unidade: string) {
    const u = cfg.mann ? linhas.filter((l) => l.unidade === unidade).sort(porTempo).pop() : undefined;
    setForm((f) => ({ ...f, unidade, ...(u ? { operador: u.operador || f.operador, veiculo: veiculoDa(unidade, linhas) } : {}) }));
  }

  const dataBr = isoParaBr(form.data);
  // Último dia desta empresa/unidade antes da data escolhida, para repetir.
  const parecidas = linhas.filter((l) => (!cfg.mann || anoDaData(l.data) >= ANO_MODELO_NOVO) && (!form.empresa || l.empresa === form.empresa) && (!form.unidade || l.unidade === form.unidade) && l.situacao !== "cancelado" && brParaIso(l.data) < form.data).sort(porTempo);
  const ultimoDia = parecidas.length ? parecidas[parecidas.length - 1].data : null;

  function montar() {
    const { horarios, erros } = horariosDoTexto(form.horarios);
    if (erros.length) return setToast(`Não entendi o horário: ${erros.join(", ")}. Use 8h, 11h30, 20:00.`);
    if (!horarios.length) return setToast("Informe os horários (ex.: 8h, 11h, 14h).");
    const { data: _iso, horarios: _h, ...resto } = form;
    void _iso;
    void _h;
    const novas = horarios.map((horario): Rascunho => ({ ...resto, id: crypto.randomUUID(), data: dataBr, horario }));
    const falta = erroDaLinha(novas[0]);
    if (falta) return setToast(`Antes de montar: ${falta}.`);
    setRascunho((r) => [...r, ...novas]);
    setForm((f) => ({ ...f, horarios: "" }));
  }

  function repetirDia() {
    const doDia = parecidas.filter((l) => l.data === ultimoDia);
    setRascunho((r) => [
      ...r,
      ...doDia.map((l): Rascunho => ({ id: crypto.randomUUID(), data: dataBr, horario: horarioCj(l.horario) ?? l.horario, empresa: l.empresa, local: l.local, material: l.material, quantidade: l.quantidade, operador: l.operador, unidade: l.unidade, veiculo: l.veiculo ?? "" })),
    ]);
  }

  const mudarRascunho = (id: string, k: keyof Rascunho, v: string) => setRascunho((r) => r.map((x) => (x.id === id ? { ...x, [k]: v } : x)));

  async function lancar() {
    const ruim = rascunho.find((l) => erroDaLinha(l));
    if (ruim) return setToast(`${ruim.data} ${ruim.horario}: ${erroDaLinha(ruim)}.`);
    const choques = rascunho.filter((l) => repetido(l, linhas) || rascunho.some((o) => o.id !== l.id && o.data === l.data && horarioCj(o.horario) === horarioCj(l.horario) && semAcento(o.unidade) === semAcento(l.unidade)));
    if (choques.length && !window.confirm(`Já há tratamento na mesma unidade e horário: ${choques.map((l) => `${l.unidade} ${l.data} ${l.horario}`).join("; ")}. Lançar assim mesmo?`)) return;
    const n = rascunho.length;
    if (await mandar({ acao: "lancar", linhas: rascunho }, `${n} tratamento(s) lançado(s). Confira os pendentes e gere os comunicados.`)) setRascunho([]);
  }

  async function ligarPasta() {
    try {
      if (pasta && !pasta.ok) return setPasta({ p: pasta.p, ok: (await permissao(pasta.p, true)) === "granted" });
      const p = await escolherPasta();
      if (p) setPasta({ p, ok: true });
    } catch {
      // cancelou a escolha
    }
  }

  /** O Excel da empresa guardado no site: de onde saem o logo, a cor e o cabeçalho do comunicado. */
  async function lerModelo() {
    if (!cadastro) throw new Error(`Não consegui ler a ${cfg.nome} no cadastro do site: atualize a página (F5) e tente de novo.`);
    const r = await fetch(`/api/comunicados/modelo?cnpj=${cfg.cnpj}`, { headers: cabecalhoSenha(senha), cache: "no-store" });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error ?? `Não consegui ler o modelo do comunicado da ${cfg.nome}.`);
    if (!j.modelo) throw new Error(`O Excel de comunicado da ${cfg.nome} não está no site: carregue na aba Comunicados e tente de novo.`);
    const bytes = Uint8Array.from(atob(j.modelo), (c) => c.charCodeAt(0));
    return { cadastro, bytes, modelo: await lerModeloComunicado(bytes) };
  }

  /** Grava os PDFs na pasta da empresa (na Mann, a do mês do tratamento); os que não der, baixa. Devolve o que aconteceu. */
  async function entregar(pdfs: { nome: string; bytes: Uint8Array; data: string }[], liberada = pasta, trocar = false): Promise<string> {
    const salvos: string[] = [];
    let onde = "";
    let existiam = 0;
    if (liberada?.ok && cadastro) {
      try {
        const d = cfg.mann ? null : await ultimoDaPasta(liberada.p, cadastro);
        const ondes = new Set<string>();
        for (const p of pdfs) {
          const doMes = cfg.mann ? await pastaDoMesMann(liberada.p, p.data) : null;
          const destino = d?.destino ?? doMes?.destino;
          if (!destino) continue;
          if ((await salvarNaPasta(destino, p.nome, p.bytes, trocar)) === "salvo") {
            salvos.push(p.nome);
            ondes.add(d?.caminhoDestino ?? doMes!.caminho);
          } else existiam++;
          onde = [...ondes].join("”, “");
        }
      } catch {
        // sem acesso à pasta: baixa o que faltou
      }
    }
    const faltam = pdfs.filter((p) => !salvos.includes(p.nome));
    if (faltam.length === 1) baixar(faltam[0].bytes, faltam[0].nome, "application/pdf");
    else if (faltam.length) {
      const zip = new JSZip();
      for (const p of faltam) zip.file(p.nome, p.bytes);
      baixar(await zip.generateAsync({ type: "uint8array" }), `Comunicados ${cfg.nome}.zip`, "application/zip");
    }
    return [salvos.length ? `${salvos.length} salvo(s) na pasta “${onde}”` : "", faltam.length ? `${faltam.length} baixado(s)${existiam ? " (já havia PDF com esse nome na pasta; não troquei)" : ""}` : ""].filter(Boolean).join("; ");
  }

  async function gerar() {
    const ids = escolhidos.map((l) => l.id);
    if (!ids.length) return;
    const semDados = [...new Set(escolhidos.filter((l) => !empresas.some((e) => semAcento(e.empresa) === semAcento(l.empresa) && e.nome && e.cnpj && e.endereco)).map((l) => l.empresa))];
    if (semDados.length) return setToast(`Complete nome, CNPJ e endereço em “${cfg.rotuloPlural}”: ${semDados.join(", ")}.`);
    setOcupado("Gerando os comunicados…");
    let reservou = false;
    let registrou = false;
    try {
      const m = await lerModelo();
      // Reserva os números no site antes de fazer os PDFs (dois computadores não pegam o mesmo).
      const r = await api({ acao: "comunicar", ids });
      reservou = true;
      setDados(r);
      const feitas = r.linhas.filter((l) => ids.includes(l.id)).sort((a, b) => a.numero.localeCompare(b.numero, "pt-BR", { numeric: true }));
      const registros = feitas.map((l): ComunicadoEmitido => ({ numero: l.numero, situacao: "emitido", valores: valoresDaLinha(l, r.empresas.find((e) => semAcento(e.empresa) === semAcento(l.empresa))!, DURACAO, cfg), referencia: null, emitidoEm: new Date().toISOString() }));
      const pdfs = [];
      for (const [i, reg] of registros.entries()) pdfs.push({ nome: cfg.nomePdf(reg.numero, feitas[i].local), data: feitas[i].data, bytes: await pdfDoComunicado(m.cadastro, m.modelo, m.bytes, reg) });
      const { repetidos } = await registrarEmitidos(senha, cfg.cnpj, registros);
      if (repetidos.length) throw new Error(`O nº ${repetidos.join(", ")} acabou de sair pela aba Comunicados: gere de novo, com os números atualizados.`);
      registrou = true;
      setToast(`Comunicado(s) ${registros.map((x) => x.numero).join(", ")}: ${await entregar(pdfs)}.`);
    } catch (e) {
      falhou(e, "Não consegui gerar os comunicados.");
      if (reservou && !registrou) await api({ acao: "desfazer", ids }).catch(() => null);
      await api().then(setDados).catch(() => null);
    } finally {
      setOcupado(null);
    }
  }

  /** Faz de novo o PDF de um comunicado já emitido, igual ao registrado. */
  async function pdfDeNovo(l: LinhaCj) {
    setOcupado("Gerando o PDF…");
    try {
      const m = await lerModelo();
      const numero = l.retificacao ? `${l.numero}-${l.retificacao}` : l.numero;
      const c = await lerEmitido(senha, cfg.cnpj, numero);
      setToast(`Comunicado ${numero}: ${await entregar([{ nome: cfg.nomePdf(numero, l.local), data: l.data, bytes: await pdfDoComunicado(m.cadastro, m.modelo, m.bytes, c) }])}.`);
    } catch (e) {
      falhou(e, "Não consegui gerar o PDF.");
    } finally {
      setOcupado(null);
    }
  }

  /** Abre a alteração/cancelamento com o comunicado como está valendo. */
  async function abrirRetificacao(l: LinhaCj) {
    setOcupado("Abrindo o comunicado…");
    try {
      setRetificando(await lerEmitido(senha, cfg.cnpj, l.retificacao ? `${l.numero}-${l.retificacao}` : l.numero));
    } catch (e) {
      falhou(e, "Não consegui abrir o comunicado.");
    } finally {
      setOcupado(null);
    }
  }

  async function retificar(c: ComunicadoEmitido) {
    setOcupado("Gerando a retificação…");
    try {
      const m = await lerModelo();
      const pdf = await pdfDoComunicado(m.cadastro, m.modelo, m.bytes, c);
      const { repetidos } = await registrarEmitidos(senha, cfg.cnpj, [c]);
      if (repetidos.length) throw new Error(`O ${c.numero} já foi feito em outro computador: confira a lista atualizada.`);
      setRetificando(null);
      setToast(`Comunicado ${c.numero}: ${await entregar([{ nome: cfg.nomePdf(c.numero, c.valores.cidade ?? ""), data: c.valores.data ?? "", bytes: pdf }])}.`);
    } catch (e) {
      setRetificando(null);
      falhou(e, "Não consegui gerar a retificação.");
    } finally {
      // A linha se atualiza pelo registro (horário, quantidade, material ou cancelado).
      await api().then(setDados).catch(() => null);
      setOcupado(null);
    }
  }

  /** Refaz, com o mesmo número, um comunicado que não foi peticionado. O registro anterior fica guardado. */
  async function corrigir(l: LinhaCj, mudou: Correcao) {
    const nova: LinhaCj = { ...l, ...mudou };
    const choque = repetido(nova, linhas);
    if (choque && !window.confirm(`Já há tratamento na ${nova.unidade} em ${nova.data} às ${nova.horario} (${choque.numero || "pendente"}). Corrigir assim mesmo?`)) return;
    setOcupado("Corrigindo…");
    let mexeu = false;
    try {
      // O navegador pede para liberar a pasta de novo a cada visita: é no clique que dá para pedir.
      const liberada = pasta && !pasta.ok ? { p: pasta.p, ok: (await permissao(pasta.p, true)) === "granted" } : pasta;
      setPasta(liberada);
      const [m, atual] = await Promise.all([lerModelo(), lerEmitido(senha, cfg.cnpj, l.numero)]);
      // Só os campos corrigidos mudam; o resto fica como saiu.
      const refeitos = valoresDaLinha(nova, { empresa: l.empresa, nome: "", cnpj: "", endereco: "" }, DURACAO, cfg);
      const valores = { ...atual.valores };
      for (const k of Object.keys(mudou) as (keyof Correcao)[]) {
        const campo = k === "material" ? "produto" : k;
        valores[campo] = refeitos[campo];
      }
      const c: ComunicadoEmitido = { ...atual, valores, emitidoEm: new Date().toISOString() };
      const pdf = await pdfDoComunicado(m.cadastro, m.modelo, m.bytes, c);
      await api({ acao: "corrigir", id: l.id, campos: mudou });
      mexeu = true;
      await registrarEmitidos(senha, cfg.cnpj, [c], true);
      mexeu = false;
      setCorrigindo(null);
      const onde = await entregar([{ nome: cfg.nomePdf(l.numero, l.local), data: nova.data, bytes: pdf }], liberada, true);
      const outroMes = cfg.mann && nova.data.slice(3) !== l.data.slice(3);
      setToast(`Comunicado ${l.numero} corrigido: ${onde}.${/baixado/.test(onde) || outroMes ? " Apague o PDF antigo da pasta." : ""}`);
    } catch (e) {
      falhou(e, "Não consegui corrigir o comunicado.");
      // O registro não mudou: a linha volta a ser como o PDF que está valendo.
      if (mexeu) await api({ acao: "corrigir", id: l.id, campos: Object.fromEntries(Object.keys(mudou).map((k) => [k, l[k as keyof Correcao]])) }).catch(() => null);
    } finally {
      await api().then(setDados).catch(() => null);
      setOcupado(null);
    }
  }

  async function importar(files: File[]) {
    const f = files.find((x) => /\.xlsx$/i.test(x.name));
    if (!f) return setToast(`Solte a “${cfg.planilha.arquivo}”.`);
    setOcupado("Lendo a planilha…");
    try {
      const p = await lerPlanilhaCj(await f.arrayBuffer(), cfg);
      if (!p) return setToast(`Este Excel não é a “${cfg.planilha.arquivo}” (não achei a aba ${cfg.mann ? "BASE" : "CONTROLE"}).`);
      let antigas = p.linhas.filter((l) => anoDaData(l.data) && anoDaData(l.data) < ANO_MODELO_NOVO);
      const resto = p.linhas.length - antigas.length;
      // Mann: são milhares; para sugerir basta o último de cada cliente em cada unidade.
      if (cfg.mann) antigas = [...new Map([...antigas].sort((a, b) => brParaIso(a.data).localeCompare(brParaIso(b.data))).map((l) => [semAcento(`${l.empresa}|${l.unidade}`), l])).values()];
      const mandadas = antigas.map((l) => {
        const texto = [l.ciclo, l.certificado].find((x) => /[a-z]{4}/i.test(x)) ?? "";
        const situacao: SituacaoCj = /cancel/i.test(texto) || /-C$/i.test(l.aviso) ? "cancelado" : texto ? "nao_executado" : "comunicado";
        return { numero: l.aviso, data: l.data, horario: horarioCj(l.horario) ?? l.horario, empresa: l.empresa, local: l.local, material: l.material, quantidade: l.quantidade, operador: l.operador, unidade: l.unidade, ciclo: l.ciclo, certificado: l.certificado, serie: l.serie, nfe: l.nfe, veiculo: l.veiculo, situacao };
      });
      await mandar({ acao: "importar", linhas: mandadas, empresas: p.empresas }, `Trouxe da planilha ${cfg.mann ? "os clientes" : "as empresas"} e as sugestões de preenchimento.${resto ? ` ${resto} linha(s) de 2027 ou sem data não entraram: lance aqui.` : ""}`);
    } catch (e) {
      falhou(e, "Não consegui ler a planilha.");
    } finally {
      setOcupado(null);
    }
  }

  const gravarCampo = (l: LinhaCj, k: CampoCj, v: string) => void mandar({ acao: "editar", id: l.id, campos: { [k]: v } });

  // ——— Lista ———
  const doSite = useMemo(() => linhas.filter((l) => anoDaData(l.data) >= ANO_MODELO_NOVO), [linhas]);
  const meses = useMemo(() => [...new Set(doSite.map((l) => brParaIso(l.data).slice(0, 7)))].filter(Boolean).sort().reverse(), [doSite]);
  const visiveis = useMemo(() => {
    const q = semAcento(filtro.busca);
    return doSite
      .filter((l) => l.situacao !== "pendente")
      .filter((l) => (!filtro.mes || brParaIso(l.data).startsWith(filtro.mes)) && (!filtro.unidade || l.unidade === filtro.unidade) && (!filtro.situacao || situacaoDa(l) === filtro.situacao))
      .filter((l) => !q || semAcento([l.numero, l.data, l.empresa, l.local, l.material, l.operador, l.ciclo, l.certificado, l.nfe].join(" ")).includes(q))
      .sort((a, b) => brParaIso(b.data).localeCompare(brParaIso(a.data)) || b.numero.localeCompare(a.numero, "pt-BR", { numeric: true }));
  }, [doSite, filtro]);
  const mudarFiltro = (m: Partial<typeof filtro>) => {
    setFiltro((f) => ({ ...f, ...m }));
    setVer(PAGINA);
  };

  if (!dados) return <div className="view">{erro ? <div className="alert-box critical" role="alert"><h4>Não foi possível continuar</h4><ul><li>{erro}</li></ul></div> : <p className="hint">Carregando o controle…</p>}</div>;

  // Com muitos clientes, mostra 15 de cada vez; os recém-incluídos aparecem sempre.
  const qe = semAcento(buscaEmpresa);
  const achadas = (empresasEdit ?? empresas).map((e, i) => ({ e, i })).filter(({ i }) => i >= empresas.length || !qe || semAcento(`${empresas[i].empresa} ${empresas[i].nome} ${empresas[i].cnpj} ${empresas[i].endereco}`).includes(qe));
  const empresasVistas = achadas.filter(({ i }, n) => n < 15 || i >= empresas.length);

  const campoForm = (k: "unidade" | "local" | "material" | "quantidade" | "operador" | "veiculo", rotulo: string, lista?: string) => (
    <div className="field">
      <label htmlFor={`cj-${k}`}>{rotulo}</label>
      <input id={`cj-${k}`} type="text" list={lista} value={form[k]} onChange={(e) => (k === "unidade" ? mudarUnidade(e.target.value) : setForm((f) => ({ ...f, [k]: e.target.value })))} />
    </div>
  );
  const listaDe = (id: string, xs: string[]) => (
    <datalist id={id}>
      {xs.map((x) => (
        <option key={x} value={x} />
      ))}
    </datalist>
  );
  const importacao = (
    <SoltarArquivos
      titulo={ocupado ?? `Arraste a “${cfg.planilha.arquivo}” para trazer ${cfg.mann ? "os clientes" : "as empresas"}`}
      dica={<>Só na primeira vez: traz nome, CNPJ e endereço {cfg.mann ? "dos clientes" : "das empresas"}, e o site passa a sugerir unidade, material e operador. Os tratamentos de 2026 não aparecem aqui.</>}
      accept=".xlsx"
      ocupado={!!ocupado}
      onArquivos={(fs) => void importar(fs)}
    />
  );

  return (
    <div className="view">
      {listaDe("cj-l-unidades", opcoes.unidades)}
      {listaDe("cj-l-operadores", opcoes.operadores)}
      {listaDe("cj-l-materiais", opcoes.materiais)}
      {listaDe("cj-l-locais", opcoes.locais)}

      {!empresas.length && importacao}

      <div className="section-title">
        <h2>1. Lançar a programação</h2>
        <p>De {ANO_MODELO_NOVO} em diante. O nº do aviso sai sozinho.</p>
      </div>
      <div className="card" style={{ marginBottom: 14 }}>
        <div className="form-grid tres">
          <div className="field">
            <label htmlFor="cj-data">Data{form.data ? ` (${diaDaSemana(dataBr)})` : ""}</label>
            <input id="cj-data" type="date" min={`${ANO_MODELO_NOVO}-01-01`} value={form.data} onChange={(e) => setForm((f) => ({ ...f, data: e.target.value }))} />
          </div>
          <div className="field">
            <label htmlFor="cj-empresa">{cfg.rotulo}</label>
            <select id="cj-empresa" value={form.empresa} onChange={(e) => escolherEmpresa(e.target.value)}>
              <option value="">— escolha —</option>
              {(cfg.mann ? [...empresas].sort((a, b) => a.empresa.localeCompare(b.empresa, "pt-BR")) : empresas).map((e) => (
                <option key={e.empresa}>{e.empresa}</option>
              ))}
            </select>
          </div>
          {campoForm("unidade", "Unidade", "cj-l-unidades")}
          {campoForm("local", "Local", "cj-l-locais")}
          {campoForm("material", "Material", "cj-l-materiais")}
          {campoForm("quantidade", "Quantidade")}
          {campoForm("operador", "Operador", "cj-l-operadores")}
          {cfg.mann && campoForm("veiculo", "Veículo (placa)")}
          <div className="field" style={cfg.mann ? undefined : { gridColumn: "span 2" }}>
            <label htmlFor="cj-horarios">Horários do dia</label>
            <input id="cj-horarios" type="text" placeholder="8h, 11h, 14h, 20h, 23h30" value={form.horarios} onChange={(e) => setForm((f) => ({ ...f, horarios: e.target.value }))} onKeyDown={(e) => e.key === "Enter" && montar()} />
          </div>
        </div>
        <div className="actions" style={{ marginTop: 12 }}>
          <button type="button" className="btn primary" onClick={montar}>
            Montar as linhas
          </button>
          {ultimoDia && (
            <button type="button" className="btn" onClick={repetirDia}>
              Repetir {ultimoDia.slice(0, 5)} ({diaDaSemana(ultimoDia)}
              {form.unidade ? `, ${form.unidade}` : form.empresa ? `, ${form.empresa}` : ", todas as unidades"})
            </button>
          )}
        </div>
        {rascunho.length > 0 && (
          <>
            <div className="table-wrap" style={{ marginTop: 14 }}>
              <table className="dados compacta">
                <thead>
                  <tr>
                    {["Data", "Horário", cfg.rotulo, "Material", "Quant.", "Operador", "Unidade", ""].map((t) => (
                      <th key={t}>{t}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rascunho.map((l) => (
                    <tr key={l.id}>
                      <td>{l.data}</td>
                      {(
                        [
                          ["horario", 80],
                          ["empresa", 0],
                          ["material", 190],
                          ["quantidade", 80],
                          ["operador", 110],
                          ["unidade", 140],
                        ] as const
                      ).map(([k, w]) => (
                        <td key={k}>
                          {w ? (
                            <input type="text" aria-label={k} value={l[k]} list={k === "material" ? "cj-l-materiais" : k === "operador" ? "cj-l-operadores" : k === "unidade" ? "cj-l-unidades" : undefined} style={{ width: w, minWidth: 0, padding: "4px 6px" }} onChange={(e) => mudarRascunho(l.id, k, e.target.value)} />
                          ) : (
                            `${l.empresa} · ${l.local}`
                          )}
                        </td>
                      ))}
                      <td>
                        <button type="button" className="btn btn-sm danger" onClick={() => setRascunho((r) => r.filter((x) => x.id !== l.id))}>
                          Tirar
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="actions" style={{ marginTop: 12 }}>
              <button type="button" className="btn primary lg" disabled={!!ocupado} onClick={() => void lancar()}>
                Lançar {rascunho.length} tratamento{rascunho.length > 1 ? "s" : ""}
              </button>
              <button type="button" className="btn" onClick={() => setRascunho([])}>
                Limpar
              </button>
            </div>
          </>
        )}
      </div>

      <div className="section-title">
        <h2>2. Gerar os comunicados</h2>
        <p>{pendentes.length ? `${pendentes.length} pendente(s)` : "Nenhum pendente"}</p>
      </div>
      {usados.map(({ numero, variantes, linha }) => (
        <div className="actions" key={numero} style={{ marginBottom: 10 }}>
          <span className="hint" style={{ fontSize: 13, margin: 0 }}>
            Último número usado: <b className="mono">{variantes.length ? variantes.join(", ") : numero}</b>
            {linha ? ` (${linha.empresa}, ${linha.data} ${linha.horario})` : ""}
          </span>
          {!linha?.certificado && (
            <button
              type="button"
              className="btn btn-sm danger"
              disabled={!!ocupado}
              onClick={() =>
                window.confirm(`Descartar o ${variantes.length ? variantes.join(", ") : numero}? O número volta a ficar livre. Só faça isso se NADA dele foi enviado ao SEI.`) &&
                void mandar({ acao: "descartar", numero }, `${numero} descartado: o número está livre. Se o PDF ficou na pasta, apague-o.`)
              }
            >
              Descartar {numero}
            </button>
          )}
        </div>
      ))}
      {pendentes.length > 0 && (
        <div className="card" style={{ marginBottom: 14 }}>
          <div className="table-wrap">
            <table className="dados compacta">
              <thead>
                <tr>
                  {["", "Nº previsto", "Data", "Horário", cfg.rotulo, "Material", "Quant.", "Operador", "Unidade", ""].map((t, i) => (
                    <th key={i}>{t}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pendentes.map((l) => (
                  <tr key={l.id}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Gerar ${l.data} ${l.horario}`}
                        style={{ width: "auto", minWidth: 0 }}
                        checked={!fora.has(l.id)}
                        onChange={() =>
                          setFora((s) => {
                            const n = new Set(s);
                            if (!n.delete(l.id)) n.add(l.id);
                            return n;
                          })
                        }
                      />
                    </td>
                    <td className="mono">{previstos.get(l.id) ?? "—"}</td>
                    <td><Celula valor={l.data} rotulo="Data" largura={100} onGravar={(v) => gravarCampo(l, "data", v)} /></td>
                    <td>
                      <Celula valor={l.horario} rotulo="Horário" largura={76} onGravar={(v) => gravarCampo(l, "horario", v)} />
                      {repetido(l, linhas) && <span className="badge pendente" style={{ marginLeft: 6 }}>horário repetido</span>}
                    </td>
                    <td>{l.empresa} · {l.local}</td>
                    <td><Celula valor={l.material} rotulo="Material" largura={180} lista="cj-l-materiais" onGravar={(v) => gravarCampo(l, "material", v)} /></td>
                    <td><Celula valor={l.quantidade} rotulo="Quantidade" largura={76} onGravar={(v) => gravarCampo(l, "quantidade", v)} /></td>
                    <td><Celula valor={l.operador} rotulo="Operador" largura={100} lista="cj-l-operadores" onGravar={(v) => gravarCampo(l, "operador", v)} /></td>
                    <td><Celula valor={l.unidade} rotulo="Unidade" largura={135} lista="cj-l-unidades" onGravar={(v) => gravarCampo(l, "unidade", v)} /></td>
                    <td>
                      <button type="button" className="btn btn-sm danger" disabled={!!ocupado} onClick={() => window.confirm(`Tirar o tratamento de ${l.data} às ${l.horario} (${l.unidade})?`) && void mandar({ acao: "excluir", ids: [l.id] }, "Tratamento retirado.")}>
                        Excluir
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="actions" style={{ marginTop: 12 }}>
            <button type="button" className="btn primary lg" disabled={!!ocupado || !escolhidos.length} onClick={() => void gerar()}>
              {ocupado ?? `Gerar ${escolhidos.length} comunicado${escolhidos.length === 1 ? "" : "s"} (PDF)`}
            </button>
            {pasta?.ok ? (
              <span className="hint">Os PDFs são salvos na pasta da {cfg.nome}{cfg.mann ? ", no mês do tratamento" : ""}.</span>
            ) : pastaSuportada() ? (
              <button type="button" className="btn" onClick={() => void ligarPasta()}>
                {pasta ? "Liberar a pasta para salvar os PDFs" : "Escolher a pasta “Madeireiras 2”"}
              </button>
            ) : (
              <span className="hint">Os PDFs serão baixados (para salvar na pasta, use o Chrome ou o Edge).</span>
            )}
          </div>
        </div>
      )}

      <div className="section-title">
        <h2>3. Acompanhar</h2>
        <p>Preencha operador, ciclo, certificado e NF-e direto na tabela.</p>
      </div>
      <div className="card" style={{ marginBottom: 14 }}>
        <div className="filtros" style={{ marginBottom: 12 }}>
          <div className="field">
            <label htmlFor="cj-f-mes">Mês</label>
            <select id="cj-f-mes" value={filtro.mes} onChange={(e) => mudarFiltro({ mes: e.target.value })}>
              <option value="">Todos</option>
              {meses.map((m) => (
                <option key={m} value={m}>
                  {m.split("-").reverse().join("/")}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="cj-f-uni">Unidade</label>
            <select id="cj-f-uni" value={filtro.unidade} onChange={(e) => mudarFiltro({ unidade: e.target.value })}>
              <option value="">Todas</option>
              {opcoes.unidades.map((u) => (
                <option key={u}>{u}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="cj-f-sit">Situação</label>
            <select id="cj-f-sit" value={filtro.situacao} onChange={(e) => mudarFiltro({ situacao: e.target.value })}>
              <option value="">Todas</option>
              {SITUACOES.slice(1).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.id === "comunicado" ? "Comunicado, sem certificado" : s.nome}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="cj-f-busca">Buscar</label>
            <input id="cj-f-busca" type="text" placeholder="aviso, certificado, ciclo…" value={filtro.busca} onChange={(e) => mudarFiltro({ busca: e.target.value })} />
          </div>
          <button type="button" className="btn" onClick={() => void (cfg.mann ? excelDaMann : excelDoControle)({ linhas: doSite, empresas }).then((b) => baixar(b, `${cfg.titulo}.xlsx`, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")).catch((e) => falhou(e, "Não consegui gerar o Excel."))}>
            Baixar em Excel
          </button>
        </div>
        <div className="table-wrap">
          <table className="dados compacta">
            <thead>
              <tr>
                {["Aviso", "Situação", "Tratamento", cfg.rotulo, ...(cfg.mann ? ["Material e quantidade", "Total"] : ["Material", "Quant."]), "Unidade", "Operador", "Ciclo", "Cert.", "NF-e", ...(cfg.mann ? ["Saldo"] : []), ""].map((t, i) => (
                  <th key={i}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {!visiveis.length && (
                <tr>
                  <td className="empty-row" colSpan={14}>
                    {doSite.length ? "Nada com esse filtro." : "Nenhum comunicado de 2027 ainda."}
                  </td>
                </tr>
              )}
              {visiveis.slice(0, ver).map((l) => {
                const s = SITUACOES.find((x) => x.id === situacaoDa(l))!;
                return (
                  <tr key={l.id}>
                    <td className="mono">
                      {l.numero}
                      {l.retificacao ? `-${l.retificacao}` : ""}
                    </td>
                    <td>
                      <span className={`badge ${s.classe}`}>{s.nome}</span>
                    </td>
                    <td style={{ whiteSpace: cfg.mann ? "normal" : undefined }}>
                      {l.data} {l.horario}
                    </td>
                    <td style={{ whiteSpace: "normal" }}>{l.empresa} · {l.local}</td>
                    {/* Na Mann a quantidade pode ser uma frase ("150 paletes e 42 kits…"): vai embaixo do material. */}
                    <td style={{ whiteSpace: "normal", minWidth: cfg.mann ? 190 : undefined }}>
                      {l.material}
                      {cfg.mann && <div className="hint" style={{ margin: 0 }}>{l.quantidade}</div>}
                    </td>
                    {!cfg.mann && <td>{l.quantidade}</td>}
                    {cfg.mann && <td><Celula valor={totalDa(l)} rotulo={`total de peças do ${l.numero}`} largura={56} onGravar={(v) => gravarCampo(l, "total", v)} /></td>}
                    <td title={l.veiculo}>{l.unidade}</td>
                    {(
                      [
                        ["operador", 82],
                        ["ciclo", 52],
                        ["certificado", 78],
                        ["nfe", 56],
                        ...(cfg.mann ? ([["declaracao", 56]] as const) : []),
                      ] as const
                    ).map(([k, w]) => (
                      <td key={k} style={{ whiteSpace: "normal" }}><Celula valor={(k === "declaracao" ? l.declaracao || totalDa(l) : l[k]) ?? ""} rotulo={`${k} do ${l.numero}`} largura={w} lista={k === "operador" ? "cj-l-operadores" : undefined} onGravar={(v) => gravarCampo(l, k, v)} /></td>
                    ))}
                    <td>
                      <span style={{ display: "flex", gap: 5, flexDirection: cfg.mann ? "column" : "row", width: cfg.mann ? 82 : undefined }}>
                        <button type="button" className="btn btn-sm" disabled={!!ocupado} onClick={() => void pdfDeNovo(l)}>
                          PDF
                        </button>
                        {l.situacao !== "cancelado" && (
                          <select
                            className="btn btn-sm"
                            aria-label={`Alterar o ${l.numero}`}
                            style={{ width: 82, paddingRight: 4 }}
                            value=""
                            disabled={!!ocupado}
                            onChange={(e) => {
                              const acao = e.target.value;
                              if (acao === "corrigir") setCorrigindo(l);
                              else if (acao === "retificar") void abrirRetificacao(l);
                              else if (acao) void mandar({ acao: "editar", id: l.id, situacao: acao });
                            }}
                          >
                            <option value="" hidden>
                              Alterar
                            </option>
                            {l.situacao === "comunicado" && !l.retificacao && !l.certificado && <option value="corrigir">Corrigir (ainda não peticionado)</option>}
                            {l.situacao === "comunicado" && <option value="retificar">Retificar ou cancelar (já peticionado)</option>}
                            {l.situacao === "nao_executado" ? <option value="comunicado">Voltar para executado</option> : <option value="nao_executado">Marcar como não executado</option>}
                          </select>
                        )}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="actions ver-mais">
          <span className="hint">
            {Math.min(ver, visiveis.length)} de {visiveis.length}. Para corrigir, retificar, cancelar ou marcar como não executado, use Alterar na linha.
          </span>
          {visiveis.length > ver && (
            <button type="button" className="btn btn-sm" onClick={() => setVer((v) => v + PAGINA * 3)}>
              Ver mais
            </button>
          )}
        </div>
      </div>

      <div className="section-title">
        <h2>{cfg.rotuloPlural}</h2>
        <p>Nome, CNPJ e endereço que saem no comunicado.</p>
      </div>
      <div className="card" style={{ marginBottom: 14 }}>
        {empresas.length > 15 && (
          <div className="field" style={{ marginBottom: 12, maxWidth: 360 }}>
            <label htmlFor="cj-e-busca">Buscar {cfg.rotulo.toLowerCase()}</label>
            <input id="cj-e-busca" type="text" placeholder="nome, CNPJ ou cidade" value={buscaEmpresa} onChange={(e) => setBuscaEmpresa(e.target.value)} />
          </div>
        )}
        <div className="table-wrap">
          <table className="dados compacta">
            <thead>
              <tr>
                {["Nome curto", "Razão social", "CNPJ", "Endereço do tratamento", "E-mail", "Telefone"].map((t) => (
                  <th key={t}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {empresasVistas.map(({ e, i }) => (
                <tr key={i}>
                  {(["empresa", "nome", "cnpj", "endereco", "email", "telefone"] as const).map((k) => (
                    <td key={k} style={{ whiteSpace: "normal" }}>
                      {/* O nome curto liga a empresa aos tratamentos: só dá para escrever nas novas. */}
                      {empresasEdit && (k !== "empresa" || i >= empresas.length) ? (
                        <input type="text" aria-label={k} value={e[k] ?? ""} onChange={(ev) => setEmpresasEdit((es) => es!.map((x, n) => (n === i ? { ...x, [k]: ev.target.value } : x)))} />
                      ) : (
                        e[k]
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {empresasVistas.length < (empresasEdit ?? empresas).length && <p className="hint">Mostrando {empresasVistas.length} de {(empresasEdit ?? empresas).length}: use a busca para achar os outros.</p>}
        <div className="actions" style={{ marginTop: 12 }}>
          {empresasEdit ? (
            <>
              <button type="button" className="btn" onClick={() => setEmpresasEdit((es) => [...es!, { empresa: "", nome: "", cnpj: "", endereco: "", email: "", telefone: "" }])}>
                + {cfg.rotulo}
              </button>
              <button type="button" className="btn primary" disabled={!!ocupado} onClick={() => void mandar({ acao: "empresas", empresas: empresasEdit }, `${cfg.rotuloPlural} ${cfg.mann ? "gravados" : "gravadas"}.`).then((r) => r && setEmpresasEdit(null))}>
                Salvar
              </button>
              <button type="button" className="btn" onClick={() => setEmpresasEdit(null)}>
                Cancelar
              </button>
            </>
          ) : (
            <button type="button" className="btn" onClick={() => setEmpresasEdit(empresas.map((e) => ({ ...e })))}>
              Alterar ou incluir
            </button>
          )}
        </div>
      </div>

      {corrigindo && <CorrigirCj key={corrigindo.id} linha={corrigindo} listas={{ unidade: "cj-l-unidades", material: "cj-l-materiais" }} ocupado={!!ocupado} onGerar={(l, mudou) => void corrigir(l, mudou)} onFechar={() => setCorrigindo(null)} />}
      {retificando && <RetificarCj key={retificando.numero} mann={cfg.mann} unidades="cj-l-unidades" atual={retificando} emitidos={dados.emitidos} materiais="cj-l-materiais" ocupado={!!ocupado} onGerar={(c) => void retificar(c)} onFechar={() => setRetificando(null)} />}

      {toast && (
        <div id="toast-host" role="status">
          <div className="toast">{toast}</div>
        </div>
      )}
    </div>
  );
}
