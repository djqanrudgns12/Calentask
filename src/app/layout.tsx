import type { Metadata, Viewport } from "next";
import "./globals.css";
import { QueryProvider } from "@/providers/QueryProvider";
import { Toaster } from "sonner";
import { GlobalShortcutsProvider } from "@/providers/GlobalShortcutsProvider";
import { ThemeProvider } from "@/providers/ThemeProvider";
import { ServiceWorkerRegistration } from "@/components/pwa/ServiceWorkerRegistration";
import { APP_VERSION } from "@/lib/appVersion";
import { ctFontVariables } from "@/lib/fonts";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#141517" },
  ],
};

export const metadata: Metadata = {
  title: "Calentask",
  description: "올인원 일정 및 지식 워크스페이스",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Calentask",
  },
  other: {
    "app-version": APP_VERSION,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko" className={ctFontVariables} suppressHydrationWarning>
      <body className="antialiased font-sans bg-[var(--ct-bg-canvas)] text-[var(--ct-text-primary)]">
        <script dangerouslySetInnerHTML={{
          __html: `
            window.deferredPWAEvent = null;
            window.__pwaPromptFired = false;
            window.addEventListener('beforeinstallprompt', function(e) {
              e.preventDefault();
              window.deferredPWAEvent = e;
              window.__pwaPromptFired = true;
            });
          `
        }} />
        <ServiceWorkerRegistration />
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          <QueryProvider>
            {children}
          </QueryProvider>
          <GlobalShortcutsProvider />
          <Toaster position="bottom-center" />
        </ThemeProvider>
      </body>
    </html>
  );
}
