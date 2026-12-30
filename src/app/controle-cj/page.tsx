"use client";

import { ControleCj } from "@/components/ControleCj";
import { CONTROLES } from "@/lib/controleCj";
import { PortaoSenha } from "@/components/PortaoSenha";

export default function Page() {
  return <PortaoSenha titulo="Controle CJ Tedeski">{(senha, sair) => <ControleCj senha={senha} sair={sair} cfg={CONTROLES.cj} />}</PortaoSenha>;
}
