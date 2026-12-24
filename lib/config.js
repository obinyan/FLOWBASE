// ─── Things you will replace later ───────────────────────────────
// Logo image: put your file in /public (e.g. /logo.png) and set the path here.
export const LOGO_SRC = ""; // e.g. "/logo.png"

// User avatar (top right). Replace /public/avatar.svg or change this path.
export const AVATAR_SRC = "/avatar.svg";

// "Learn more" link in the Plug AI panel
// Where people manage their PlugNet ID (name, businesses, connected products, security).
// Set NEXT_PUBLIC_ACCOUNTS_URL to the PlugNet ID site's address until its own domain is live.
export const ACCOUNTS_URL = (process.env.NEXT_PUBLIC_ACCOUNTS_URL || "https://accounts.plugnetwebenterprise.com.ng").replace(/\/$/, "");

export const PLUG_AI_URL = "https://plugnetwebenterprise.com.ng/products.html#plug-ai";

// Items shown inside the Quick filters dropdown. Edit freely.
export const QUICK_FILTERS = [
  { label: "Hot leads", href: "/leads?filter=hot" },
  { label: "Due this week", href: "/leads?filter=due-this-week" },
  { label: "Unassigned", href: "/leads?filter=unassigned" },
];
