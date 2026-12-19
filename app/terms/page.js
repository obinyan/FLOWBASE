import "../site.css";
import LegalPage, { LEGAL } from "@/components/site/LegalPage";

export const metadata = { title: "Terms of use – Flowbase", description: "The terms for using Flowbase." };

const P = ({ children }) => <p>{children}</p>;

const sections = [
  { id: "agreement", title: "The agreement", body: <>
    <P>These terms are an agreement between you and {LEGAL.company}, Lagos, Nigeria, the maker of Flowbase. By creating an account or using Flowbase you accept them. If you use Flowbase for a business, you confirm you may accept them for that business, and "you" includes the business.</P>
  </> },
  { id: "account", title: "Your account and team", body: <>
    <ul>
      <li>You must be at least 18 and give accurate details.</li>
      <li>Keep your password safe. You are responsible for what happens under your account and for the people you invite to your workspace.</li>
      <li>The workspace owner decides who joins and what each person can do. If someone leaves your business, remove them from the workspace.</li>
    </ul>
  </> },
  { id: "plans", title: "Plans and payment", body: <>
    <ul>
      <li>Flowbase has a free Solo plan and paid plans (Team, Business, Enterprise) with higher limits and more features. Each plan's limits and price are shown on the Billing page before you choose it.</li>
      <li>Online payment is not switched on yet. Until it is, plan changes are arranged with us directly and no automatic charges are made.</li>
      <li>Once online payment is on: paid plans are billed in advance for each period, renew until cancelled, and prices exclude any taxes that apply. We will tell you at least 30 days before a price change affects you.</li>
      <li>If a payment fails or a plan ends, your workspace may move to the free plan's limits. Your data stays and you can still see it and export it.</li>
    </ul>
  </> },
  { id: "your-data", title: "Your data", body: <>
    <P>Everything you put into Flowbase stays yours. You give us permission to store, process and display it only to run Flowbase for you (including sending the messages and reports you ask for). How we handle personal information is explained in the <a href="/privacy">Privacy policy</a>.</P>
    <P>You are responsible for the information you add, including having a lawful reason to hold other people's details and to contact them.</P>
  </> },
  { id: "messages", title: "Campaigns and messages", body: <>
    <ul>
      <li>Only send email, SMS and WhatsApp messages to people who have agreed to hear from you or have a genuine relationship with your business, and give them an easy way to stop.</li>
      <li>Follow the rules of the services that deliver your messages, including WhatsApp's Business and Commerce policies, and any rules on sender names and message content in Nigeria.</li>
      <li>We may pause campaigns that cause complaints, spam reports or a risk to our sending accounts, and we will tell you why.</li>
    </ul>
  </> },
  { id: "acceptable", title: "Acceptable use", body: <>
    <P>Do not use Flowbase to break the law, to send spam or scams, to store information you have no right to hold, to harass anyone, to upload harmful code, to try to get into other people's workspaces or our systems, or to overload Flowbase on purpose. We may suspend accounts that do, and where the law requires, report it.</P>
  </> },
  { id: "service", title: "The service", body: <>
    <ul>
      <li>We work to keep Flowbase available and your data safe, but we cannot promise it will always be uninterrupted or free of faults. We may carry out maintenance, ideally with notice.</li>
      <li>Flowbase keeps improving. We may add, change or remove features; if we remove something important to a paid plan, we will tell you first.</li>
      <li>Connected services (Google, Microsoft, WhatsApp, SMS and email providers, payment providers) are run by others under their own terms; we are not responsible for their availability.</li>
    </ul>
  </> },
  { id: "ip", title: "Our property", body: <>
    <P>Flowbase, its design, name and logo belong to {LEGAL.company}. You may use Flowbase as these terms allow, but not copy, resell or take apart the software. If you send us ideas or feedback, we may use them freely.</P>
  </> },
  { id: "ending", title: "Ending your account", body: <>
    <P>You can stop using Flowbase and ask us to close your account at any time. We may suspend or close an account that seriously or repeatedly breaks these terms, or that is unpaid for a long period, after warning you where we reasonably can. Before closing, you can export your data; after closing it is deleted as described in the Privacy policy.</P>
  </> },
  { id: "liability", title: "Responsibility and limits", body: <>
    <P>Flowbase is provided as it is. As far as the law allows, we are not liable for indirect losses such as lost profits, lost business or lost opportunities, and our total liability for any claim is limited to what you paid us for Flowbase in the 12 months before it (or ₦50,000 if you have not paid anything). Nothing here limits liability that cannot be limited by law.</P>
  </> },
  { id: "law", title: "Law and disputes", body: <>
    <P>These terms are governed by the laws of the Federal Republic of Nigeria. If there is a problem, please contact us first and we will try to resolve it. Disputes that cannot be resolved go to the courts of Lagos State.</P>
  </> },
  { id: "changes", title: "Changes to these terms", body: <>
    <P>We may update these terms as Flowbase changes. We will change the date at the top and, for significant changes, tell account owners at least 14 days before they take effect. Continuing to use Flowbase after that means you accept the new terms.</P>
  </> },
];

export default function Terms() {
  return <LegalPage title="Terms of use" intro="The rules for using Flowbase, in plain language." sections={sections} other={{ href: "/privacy", label: "Privacy policy" }} />;
}
