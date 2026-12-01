import type { Metadata } from "next";
import { IBM_Plex_Mono, Inter } from "next/font/google";
import { Suspense } from "react";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

const plexMono = IBM_Plex_Mono({
  variable: "--font-plex-mono",
  subsets: ["latin"],
  weight: ["400", "500"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Audit Workbench",
  description: "Examine a client's revenue cycle: rollforwards, cross-checks, a stop rule and the Word statements, in one run.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} ${plexMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col bg-canvas font-sans text-slate-900">
        {/* Every signed-in page is per-user data read at request time. */}
        <Suspense fallback={<p className="p-6 text-sm text-slate-600">Loading…</p>}>{children}</Suspense>
      </body>
    </html>
  );
}
