import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Gridline — Sudoku with a little company",
  description: "Choose Sam or Tish, then play Sudoku solo or with a friend.",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
