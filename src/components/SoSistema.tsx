"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/** Cabeçalho e rodapé do sistema da equipe: some no portal dos clientes, que tem o visual da empresa. */
export function SoSistema({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return pathname?.startsWith("/portal") ? null : <>{children}</>;
}
