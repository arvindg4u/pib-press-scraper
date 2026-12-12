import type { Metadata, Viewport } from "next";
import "./globals.css";
export const metadata: Metadata = { title: "PIB Press Room", description: "Browse PIB press releases by region, language and date." };
export const viewport: Viewport = { colorScheme: "light", themeColor: "#f6f0e4" };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="en"><body>{children}</body></html>; }
