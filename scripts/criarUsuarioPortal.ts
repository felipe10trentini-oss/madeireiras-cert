/**
 * Cria (ou troca a senha de) o login de uma empresa no portal de declarações. A senha é digitada no
 * terminal e não aparece na tela; no banco fica só o hash (scrypt).
 *
 *   npx tsx --env-file=.env.local scripts/criarUsuarioPortal.ts <login> "<Nome>" <cnpj>
 *   ex.: npx tsx --env-file=.env.local scripts/criarUsuarioPortal.ts maxi "Maxi Madeiras" 21495060000283
 */
import readline from "node:readline";
import { hashSenha, senhaFraca } from "../src/lib/auth";
import { getSupabaseServerClient } from "../src/lib/supabaseServer";

function perguntarOculto(pergunta: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const saida = rl as unknown as { _writeToOutput: (s: string) => void; output: NodeJS.WriteStream };
    let mostrarPergunta = true;
    saida._writeToOutput = (s: string) => {
      if (mostrarPergunta) saida.output.write(s);
      else if (s.includes("\n")) saida.output.write("\n");
    };
    rl.question(pergunta, (resposta) => {
      rl.close();
      resolve(resposta);
    });
    mostrarPergunta = false;
  });
}

async function main() {
  const [loginArg, nome, cnpjArg] = process.argv.slice(2);
  const login = (loginArg ?? "").trim().toLowerCase();
  const cnpj = (cnpjArg ?? "").replace(/\D/g, "");
  if (!login || !nome || cnpj.length !== 14) {
    console.error('Uso: npx tsx --env-file=.env.local scripts/criarUsuarioPortal.ts <login> "<Nome>" <cnpj>');
    process.exit(1);
  }
  const db = getSupabaseServerClient();
  const { data: emp } = await db.from("empresas").select("apelido, cnpj");
  const empresa = (emp ?? []).find((e) => String(e.cnpj).replace(/\D/g, "") === cnpj);
  if (!empresa) throw new Error(`CNPJ ${cnpj} não está nos cadastros das madeireiras.`);

  const senha = await perguntarOculto(`Senha para ${login} (${empresa.apelido}): `);
  const repetida = await perguntarOculto("Repita a senha: ");
  if (senha !== repetida) throw new Error("As senhas não conferem.");
  const fraca = senhaFraca(senha);
  if (fraca) throw new Error(fraca);

  const { error } = await db
    .from("portal_usuarios")
    .upsert({ login, nome, empresa_cnpj: cnpj, senha_hash: hashSenha(senha), ativo: true }, { onConflict: "login" });
  if (error) throw new Error(error.message);
  console.log(`Login "${login}" do portal pronto para ${empresa.apelido}. Endereço: /portal`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
