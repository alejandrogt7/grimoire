import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Grimoire — D&D 5e Ágil en Solitario con IA",
  description:
    "Mesa virtual de rol en solitario con motor de reglas D&D 5e determinista, códice vivo y soporte para modelos locales, Gemini y OpenRouter.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="es" className="dark">
      <body className="antialiased selection:bg-amber-500/30 selection:text-amber-100">
        {children}
      </body>
    </html>
  );
}
