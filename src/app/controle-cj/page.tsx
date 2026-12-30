"use client";

import { ControleCj } from "@/components/ControleCj";
import { PortaoSenha } from "@/components/PortaoSenha";

export default function Page() {
  return <PortaoSenha titulo="Controle CJ Tedeski">{(senha, sair) => <ControleCj senha={senha} sair={sair} />}</PortaoSenha>;
}
