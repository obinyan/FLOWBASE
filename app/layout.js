import "./globals.css";
import "./settings.css";
import "./work.css";
import AppShell from "@/components/AppShell";
import { Analytics } from "@vercel/analytics/next";

export const metadata = {
  title: "Flowbase",
  description: "Leads, pipeline, clients, payments, tasks and your team in one workspace.",
  icons: { icon: [{ url: "/flowbase-icon.svg", type: "image/svg+xml" }, { url: "/flowbase-icon.png", type: "image/png" }], apple: "/flowbase-icon-180.png" },
};

export const viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&family=Orbitron:wght@500;600;700&family=Urbanist:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>
        <AppShell>{children}</AppShell>
        <Analytics />
      </body>
    </html>
  );
}
