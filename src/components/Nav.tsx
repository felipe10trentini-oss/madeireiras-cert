"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const ABAS = [
  { href: "/", nome: "Mestres" },
  { href: "/documentos", nome: "Desdobrado / Consolidado" },
  { href: "/declaracoes", nome: "Declarações" },
  { href: "/comunicados", nome: "Comunicados" },
  { href: "/controle-cj", nome: "Controle CJ" },
  { href: "/controle-mann", nome: "Controle Mann" },
  { href: "/programacoes", nome: "Programações" },
  { href: "/madeireiras", nome: "Cadastros" },
  { href: "/controladoria", nome: "Controladoria" },
];

export function Nav() {
  const pathname = usePathname();
  return (
    <div className="nav-wrap">
      <nav className="tabs" aria-label="Seções">
        {ABAS.map((aba) => (
          <Link key={aba.href} href={aba.href} className={pathname === aba.href ? "active" : ""}>
            {aba.nome}
          </Link>
        ))}
      </nav>
    </div>
  );
}
