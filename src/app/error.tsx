"use client";

import { TelaErro } from "@/components/TelaErro";

export default function Erro({ error }: { error: Error & { digest?: string } }) {
  return <TelaErro error={error} />;
}
