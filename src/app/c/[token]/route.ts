import { abrirLink, pdfNoServidor } from "@/lib/comunicadoLink";
import { CONTROLES } from "@/lib/controleCj";

export const runtime = "nodejs";

const aviso = (texto: string, status: number) =>
  new Response(
    `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>Comunicado</title><body style="font:18px/1.5 system-ui;margin:15vh auto;max-width:26em;padding:0 20px;text-align:center">${texto}</body></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } }
  );

/** PDF do comunicado pelo link enviado ao operador. */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    const r = await abrirLink((await params).token);
    if (!r.ok) return r.motivo === "vencido" ? aviso("Este link já venceu. Peça um novo ao escritório.", 410) : aviso("Comunicado não encontrado. Confira o link com o escritório.", 404);
    const pdf = await pdfNoServidor(r.comunicado);
    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${CONTROLES.mann.nomePdf(r.comunicado.numero, "")}"`,
        "Cache-Control": "private, no-store",
        "X-Robots-Tag": "noindex, nofollow",
        "Referrer-Policy": "no-referrer",
      },
    });
  } catch (err) {
    console.error("Falha ao abrir o comunicado pelo link", err);
    return aviso("Não consegui abrir o comunicado agora. Tente de novo em um minuto.", 503);
  }
}
