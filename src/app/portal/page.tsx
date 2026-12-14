import type { Metadata } from "next";
import { Portal } from "@/components/Portal";

export const metadata: Metadata = {
  title: "Portal de declarações",
  description: "Emissão de declarações de tratamento fitossanitário pelos clientes.",
  robots: { index: false, follow: false },
};

export default function Page() {
  return <Portal />;
}
