import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Gridline — a little focus, a friendly rivalry",
  description:
    "A cheerful Sudoku table for solo practice and friendly two-player games.",
  other: { "codex-preview": "development" },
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
