import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "PIB Press Release Scraper",
  description:
    "Get every PIB (Press Information Bureau) press-release link for a region, language and date.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
