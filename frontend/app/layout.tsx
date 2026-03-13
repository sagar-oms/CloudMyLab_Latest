import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import React from "react";
import { Providers } from "@/components/Providers";
import { PWARegister } from "@/components/ui/PWARegister";

const inter = Inter({ subsets: ["latin"] });

export const metadata: Metadata = {
  title: "CloudMyLab Premium Dashboard",
  description: "Next-gen lab virtualization platform",
  manifest: "/manifest.json",
  themeColor: "#040b1f",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "CloudMyLab",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="apple-touch-icon" href="/icons/icon-192x192.png" />
        {/* Apply saved theme before first paint to prevent flash */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){var t=localStorage.getItem('theme');if(t==='light'){document.documentElement.classList.remove('dark')}else{document.documentElement.classList.add('dark')}})()`,
          }}
        />
      </head>
      <body className={inter.className}>
        <PWARegister />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
