// Lets people install Flowbase on their phone or computer ("Add to Home Screen" / "Install app").
// It then opens full-screen from its own icon, like an app.
export default function manifest() {
  return {
    name: "Flowbase",
    short_name: "Flowbase",
    description: "Leads, clients, follow-ups and team work in one place.",
    id: "/dashboard",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#07104F",
    theme_color: "#1429AD",
    icons: [
      { src: "/flowbase-icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/flowbase-icon.png", sizes: "512x512", type: "image/png" },
      { src: "/flowbase-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
