"use client";

// Erro fora das páginas (topo do site): substitui o layout inteiro.
import { TelaErro } from "@/components/TelaErro";
import "./globals.css";

export default function ErroGeral({ error }: { error: Error & { digest?: string } }) {
  return (
    <html lang="pt-BR">
      <body>
        <TelaErro error={error} />
      </body>
    </html>
  );
}
