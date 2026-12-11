"use client";

import { PortaoSenha } from "@/components/PortaoSenha";
import { Programacoes } from "@/components/Programacoes";

export default function Page() {
  return (
    <PortaoSenha titulo="Programações de tratamento">
      {(senha, sair, sessao) => <Programacoes senha={senha} sair={sair} sessao={sessao} />}
    </PortaoSenha>
  );
}
