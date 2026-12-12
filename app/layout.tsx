import type { Metadata, Viewport } from "next";
import "./globals.css";
import RegisterSW from "@/components/RegisterSW";

export const metadata: Metadata = {
  title: "全台活動行程規劃",
  description: "查看全台各縣市當下的活動與景點，編排並自動優化行程。",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "行程規劃", statusBarStyle: "default" },
  icons: { icon: "/icon.svg", apple: "/apple-touch-icon.png" },
};

export const viewport: Viewport = { themeColor: "#7048e8", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-Hant-TW">
      <body>
        {children}
        <RegisterSW />
      </body>
    </html>
  );
}
