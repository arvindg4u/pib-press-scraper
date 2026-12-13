import type { Metadata, Viewport } from "next";
import "./globals.css";
import { PwaRegister } from "./pwa-register";
export const metadata: Metadata = { title: "PIB Press Room", description: "Browse PIB press releases by region, language and date.", icons: { icon: "/icons/icon-32.png", apple: "/icons/icon-180.png" }, appleWebApp: { capable: true, title: "Scraper Desk", statusBarStyle: "default" } };
export const viewport: Viewport = { colorScheme: "light dark", themeColor: [{ media: "(prefers-color-scheme: light)", color: "#f6f0e4" }, { media: "(prefers-color-scheme: dark)", color: "#16140f" }] };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="en" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: `(function(){try{var t=localStorage.getItem('pib-desk-theme');document.documentElement.dataset.theme=(t==='light'||t==='dark')?t:(window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light')}catch(e){document.documentElement.dataset.theme=window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'}})();` }} /></head><body><PwaRegister />{children}</body></html>; }
