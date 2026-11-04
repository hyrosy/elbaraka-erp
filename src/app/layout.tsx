import type { Metadata, Viewport } from "next";
import { PwaProvider } from "@/components/pwa/PwaProvider";
import { Albert_Sans, Tajawal } from "next/font/google";
import "./globals.css";

const albertSans = Albert_Sans({
  variable: "--font-interface",
  subsets: ["latin", "latin-ext"],
});

// Arabic glyphs fall through to Tajawal: a clean geometric face that keeps the light weight.
const tajawal = Tajawal({
  variable: "--font-arabic",
  weight: ["300", "400", "500", "700"],
  subsets: ["arabic"],
});

export const metadata: Metadata = {
  title: "Elbaraka Epices | Store orders",
  description: "Browse products and place orders with Elbaraka Epices.",
  applicationName: "Elbaraka",
  appleWebApp: { capable: true, title: "Elbaraka", statusBarStyle: "default" },
  icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-touch-icon.png" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0d0e10" },
  ],
};

const themeScript = `try{var t=localStorage.getItem('elbaraka-theme-v1');if(t==='dark'||(!t&&window.matchMedia('(prefers-color-scheme: dark)').matches))document.documentElement.classList.add('dark')}catch(e){}`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className={`${albertSans.variable} ${tajawal.variable}`}>{children}<PwaProvider /></body>
    </html>
  );
}
