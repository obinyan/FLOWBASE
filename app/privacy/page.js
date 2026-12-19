import "../site.css";
import LegalPage, { LEGAL } from "@/components/site/LegalPage";

export const metadata = { title: "Privacy policy – Flowbase", description: "How Flowbase collects, uses and protects personal information." };

const P = ({ children }) => <p>{children}</p>;

const sections = [
  { id: "who", title: "Who we are", body: <>
    <P>Flowbase is a customer relationship tool for small businesses, made and run by {LEGAL.company}, Lagos, Nigeria ("we", "us"). This policy explains what personal information Flowbase handles, why, and the choices you have. We follow the Nigeria Data Protection Act 2023 (NDPA).</P>
    <P>Contact for anything about your information: <a href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a>.</P>
  </> },
  { id: "two-roles", title: "Your data and your customers' data", body: <>
    <P>Flowbase holds two kinds of information, and our role is different for each:</P>
    <ul>
      <li><b>Your account</b> (you and your team members): we decide how it is used, so we are its <b>data controller</b>.</li>
      <li><b>What you put into your workspace</b> (your leads, clients, businesses, notes, payments, tasks, messages and campaigns): your business decides what goes in and why, so your business is the <b>controller</b> and we are your <b>processor</b>. We only use it to run Flowbase for you, as described here and in the <a href="/terms">Terms of use</a>.</li>
    </ul>
    <P>If you add other people's details to Flowbase, you are responsible for having a lawful reason to do so and for telling them, for example in your own privacy notice. Someone who wants their details changed or removed from your workspace should ask your business first; we will help you do it.</P>
  </> },
  { id: "collect", title: "What we collect", body: <>
    <ul>
      <li><b>Account details:</b> name, email address, password (stored only in scrambled form by our sign-in provider), workspace name, your role, and photo if you add one. If you sign in with Google, we receive your name, email and profile picture from Google.</li>
      <li><b>Workspace content:</b> anything you or your team enter, import or receive in Flowbase.</li>
      <li><b>Connected calendars:</b> if you connect Google Calendar or Outlook, we read and create calendar events for your tasks and meetings. You can disconnect at any time in Settings.</li>
      <li><b>Messages you send through Flowbase:</b> email, SMS and WhatsApp campaigns and messages, with their delivery status.</li>
      <li><b>Plan and billing details:</b> your plan, requests to change it, and (once online payment is switched on) payment records. Card details are handled by the payment provider, never stored by Flowbase.</li>
      <li><b>Activity and technical data:</b> an activity history inside each workspace (who changed what, and when), and basic technical logs kept by our hosting providers (such as your internet address and browser type) for security and fixing faults.</li>
    </ul>
  </> },
  { id: "use", title: "How we use it", body: <>
    <ul>
      <li>To provide Flowbase: sign you in, store and show your workspace, send the messages and reports you ask for, sync your calendar, and keep your team's access to what their role allows.</li>
      <li>To keep Flowbase secure and working: prevent misuse, investigate problems, and keep records of important changes.</li>
      <li>To contact you about your account, plan, security and important changes to Flowbase.</li>
      <li>To improve Flowbase, using general patterns of use rather than the content of your workspace.</li>
    </ul>
    <P>Our lawful bases under the NDPA are: providing the service you signed up for (contract), our legitimate interest in running a secure and reliable service, your consent where we ask for it (for example connecting a calendar), and legal obligations. We do not sell personal information, and we do not use your workspace content for advertising.</P>
  </> },
  { id: "share", title: "Who we share it with", body: <>
    <P>We use these service providers to run Flowbase. Each only receives what it needs to do its job:</P>
    <ul>
      <li><b>Supabase:</b> database, file storage and sign-in.</li>
      <li><b>Vercel:</b> hosting of the Flowbase website and app.</li>
      <li><b>Google</b> (Google sign-in and Google Calendar) and <b>Microsoft</b> (Outlook calendar), only if you use them.</li>
      <li><b>Resend</b> (email), <b>Termii</b> (SMS) and <b>Meta's WhatsApp Business Platform</b> (WhatsApp): to deliver the emails, SMS and WhatsApp messages you send.</li>
      <li><b>GitHub:</b> runs the timer that sends scheduled campaigns and reports (it does not receive your workspace content).</li>
      <li><b>A payment provider</b> such as Paystack or Flutterwave, once online payment is switched on.</li>
    </ul>
    <P>We may also share information if the law requires it, to protect people's safety, or as part of a sale or merger of our business (in which case this policy continues to apply).</P>
  </> },
  { id: "transfers", title: "Where it is stored", body: <>
    <P>Some of our providers store or process information outside Nigeria (for example in Europe or the United States). When that happens we rely on the safeguards the NDPA allows, such as the provider's data protection terms, and we choose providers with strong security.</P>
  </> },
  { id: "keep", title: "How long we keep it", body: <>
    <ul>
      <li>Your account and workspace: for as long as your account is open.</li>
      <li>After you close your account or delete a workspace: removed within 90 days, except backups, which roll off within a further 30 days, and anything we must keep by law (for example billing records).</li>
      <li>Records you delete inside Flowbase are removed from the workspace straight away; activity history keeps a short note that something was deleted.</li>
    </ul>
  </> },
  { id: "security", title: "How we protect it", body: <>
    <P>Information is encrypted in transit, access to each workspace is limited to its members, and each team member only sees and changes what their role allows. Secret keys stay on our servers. No system is perfectly secure: if a breach affects your information, we will tell you and, where required, the Nigeria Data Protection Commission, without undue delay.</P>
  </> },
  { id: "rights", title: "Your rights", body: <>
    <P>Under the NDPA you can ask to see the personal information we hold about you, correct it, delete it, receive a copy in a common format, object to or limit how we use it, and withdraw consent you have given. Email <a href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a> and we will reply within 30 days. You can also complain to the Nigeria Data Protection Commission (<a href="https://ndpc.gov.ng" target="_blank" rel="noopener noreferrer">ndpc.gov.ng</a>).</P>
  </> },
  { id: "cookies", title: "Cookies and local storage", body: <>
    <P>Flowbase uses only what it needs to work: cookies that keep you signed in, and storage in your browser for your settings and the live demo. We do not use advertising or tracking cookies.</P>
  </> },
  { id: "children", title: "Children", body: <>
    <P>Flowbase is for businesses and is not meant for anyone under 18. We do not knowingly collect children's information for our own purposes.</P>
  </> },
  { id: "changes", title: "Changes to this policy", body: <>
    <P>We will update this page when Flowbase changes, and change the date at the top. If a change is significant, we will tell account owners by email or in Flowbase before it takes effect.</P>
  </> },
];

export default function Privacy() {
  return <LegalPage title="Privacy policy" intro="What Flowbase collects, why, who helps us run it, and the choices you have." sections={sections} other={{ href: "/terms", label: "Terms of use" }} />;
}
