import { createHmac, timingSafeEqual } from "node:crypto";
import { conferirSenha } from "./auth";
import { getSupabaseServerClient } from "./supabaseServer";

// Login das empresas clientes no portal de declarações. Token assinado como o dos operadores, mas
// com outra chave derivada ("…/portal"): um token do portal nunca abre as rotas da equipe e vice-versa.

export interface SessaoPortal {
  id: number;
  login: string;
  nome: string;
  cnpj: string; // só dígitos: tudo o que a empresa vê é filtrado por ele
  exp: number;
}

const VALIDADE_MS = 14 * 60 * 60 * 1000; // vale a noite toda

function chave(): Buffer {
  const base = process.env.SESSION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base) throw new Error("Sem segredo para assinar a sessão (SUPABASE_SERVICE_ROLE_KEY).");
  return createHmac("sha256", base).update("madeireiras-cert/portal").digest();
}

const b64 = (b: Buffer | string) => Buffer.from(b).toString("base64url");

export function assinarSessaoPortal(s: Omit<SessaoPortal, "exp">): { token: string; sessao: SessaoPortal } {
  const sessao: SessaoPortal = { ...s, exp: Date.now() + VALIDADE_MS };
  const corpo = b64(JSON.stringify(sessao));
  return { token: `${corpo}.${b64(createHmac("sha256", chave()).update(corpo).digest())}`, sessao };
}

export function lerSessaoPortal(req: Request): SessaoPortal | null {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const [corpo, assinatura] = token.split(".");
  if (!corpo || !assinatura) return null;
  try {
    const esperada = createHmac("sha256", chave()).update(corpo).digest();
    const recebida = Buffer.from(assinatura, "base64url");
    if (recebida.length !== esperada.length || !timingSafeEqual(recebida, esperada)) return null;
    const s = JSON.parse(Buffer.from(corpo, "base64url").toString("utf8")) as SessaoPortal;
    return s.exp > Date.now() && /^\d{14}$/.test(s.cnpj) ? s : null;
  } catch {
    return null;
  }
}

export async function autenticarPortal(login: string, senha: string): Promise<Omit<SessaoPortal, "exp"> | null> {
  const { data, error } = await getSupabaseServerClient()
    .from("portal_usuarios")
    .select("id, login, nome, empresa_cnpj, senha_hash, ativo")
    .eq("login", login.trim().toLowerCase())
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data || !data.ativo || !conferirSenha(senha, data.senha_hash)) return null;
  void getSupabaseServerClient().from("portal_usuarios").update({ visto_em: new Date().toISOString() }).eq("id", data.id).then(() => undefined);
  return { id: data.id, login: data.login, nome: data.nome, cnpj: data.empresa_cnpj };
}
