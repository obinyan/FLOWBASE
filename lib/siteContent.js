// Content for the public website (the home page at "/").
// Edit the values here; the page picks them up automatically.
// Any link left as "" shows on the page but goes nowhere yet ("#").

export const SITE_EMAIL = "support@flowbase.io";

// Set a price (e.g. "₦5,000") to show it on the home page.
// Leave it as null and the card shows "Coming soon".
export const PLANS = [
  { id: "personal", badge: "SOLO", name: "Personal workspace", price: "Free", period: "for 1 person", tone: "light" },
  { id: "team", badge: "TEAM", name: "Team workspace", price: "₦15,000", period: "per month · 14-day free trial", tone: "blue" },
  { id: "business", badge: "BUSINESS", name: "Business", price: "₦45,000", period: "per month · 14-day free trial", tone: "navy" },
];
export const COMPARE_PLANS_URL = "";

export const INDUSTRIES = ["Agencies", "Consultants", "Freelancers", "Studios", "Contractors", "Salons"];

// Footer "Company" links.
export const COMPANY_LINKS = [
  { label: "About", url: "" },
  { label: "Contact", url: "mailto:support@flowbase.io" },
  { label: "Privacy policy", url: "/privacy" },
  { label: "Terms", url: "/terms" },
];

// Social profiles: paste the full link for each (e.g. "https://instagram.com/yourname").
export const SOCIAL_LINKS = {
  instagram: "",
  linkedin: "",
  tiktok: "",
  x: "",
  facebook: "",
  pinterest: "",
};

// Newsletter sign-up: paste the form "action" link from your email tool
// (Mailchimp, Brevo, ConvertKit, Formspree…). The email box is sent as "email".
// Until it is set, the form opens an email to SITE_EMAIL asking to be added.
export const NEWSLETTER_FORM_ACTION = "";
