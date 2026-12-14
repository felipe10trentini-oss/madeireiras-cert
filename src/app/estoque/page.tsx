"use client";

import { Estoque } from "@/components/Estoque";
import { PortaoSenha } from "@/components/PortaoSenha";

export default function Page() {
  return <PortaoSenha titulo="Estoque das declarações">{(senha, sair) => <Estoque senha={senha} sair={sair} />}</PortaoSenha>;
}
