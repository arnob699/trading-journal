import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { cookies } from "next/headers";
import "./globals.css";
import { ThemeProvider } from "@/components/theme-provider";
import type { ThemePreference } from "@/lib/types/database";

const inter = Inter({
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "LEDGER.R — Trading Journal",
  description: "Trader discipline and honest performance analysis",
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const cookieStore = await cookies();
  const rawTheme = cookieStore.get("ledger_theme")?.value;
  const initialTheme: ThemePreference =
    rawTheme === "light" || rawTheme === "dark" || rawTheme === "system"
      ? rawTheme
      : "system";

  return (
    <html
      lang="en"
      className={initialTheme === "dark" ? "dark" : ""}
      suppressHydrationWarning
    >
      <body className={`${inter.className} min-h-screen antialiased`}>
        <ThemeProvider initialPreference={initialTheme}>
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
