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
    <html lang="en" className="dark">
      <head>
        <link rel="apple-touch-icon" href="/icons/icon-192x192.png" />
      </head>
      <body className={inter.className}>
        <PWARegister />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
