import type { Metadata } from "next";
import Link from "next/link";
import { PRIVACY_CONTACT } from "./contact";

// Privacy policy for GRAHA.
//
// Every statement here was written against the code as of the date below
// (createChart, profiles, graha-ai + feedback routes, rateLimit, analytics,
// PlaceSearch, the kx_owner cookie). If any of those change, update this page too.
//
// LEGAL REVIEW RECOMMENDED: this is a plain-language draft, not legal advice.
// Have a lawyer familiar with India's Digital Personal Data Protection Act
// 2023 (and its Rules) review it before launch.
//
// TODO(launch): replace placeholders in ./contact.ts (operator name, email,
// grievance officer, address).
const LAST_UPDATED = "6 December 2026";

export const metadata: Metadata = {
  title: "Privacy · GRAHA",
  description:
    "What GRAHA collects, why, where it is stored, who processes it, and how to delete it.",
};

// ── Small presentational helpers (server-rendered, no client JS) ────────────

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} style={{ marginTop: 40 }}>
      <h2
        id={`${id}-h`}
        className="font-display"
        style={{
          margin: "0 0 12px",
          fontSize: "1.35rem",
          fontWeight: 500,
          lineHeight: 1.3,
          color: "var(--parchment)",
        }}
      >
        {title}
      </h2>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>{children}</div>
    </section>
  );
}

function P({ children }: { children: React.ReactNode }) {
  return <p style={{ margin: 0 }}>{children}</p>;
}

function List({ children }: { children: React.ReactNode }) {
  return (
    <ul
      style={{
        margin: 0,
        paddingLeft: "1.25rem",
        listStyle: "disc",
        display: "flex",
        flexDirection: "column",
        gap: 8,
      }}
    >
      {children}
    </ul>
  );
}

function B({ children }: { children: React.ReactNode }) {
  return <strong style={{ color: "var(--parchment)", fontWeight: 600 }}>{children}</strong>;
}

const linkStyle: React.CSSProperties = {
  color: "var(--accent-bright)",
  textDecoration: "underline",
  textUnderlineOffset: 3,
};

// ── Page ────────────────────────────────────────────────────────────────────

export default function PrivacyPage() {
  const { operatorName, email, grievanceOfficer, postalAddress } = PRIVACY_CONTACT;
  const mailto = `mailto:${email}`;

  return (
    <main className="min-h-screen screen-x" style={{ background: "var(--bg)" }}>
      <article
        style={{
          maxWidth: 680,
          margin: "0 auto",
          paddingTop: "calc(32px + var(--safe-top))",
          paddingBottom: "calc(64px + var(--safe-bottom))",
          fontFamily: "var(--font-ui)",
          fontSize: "1rem",
          lineHeight: 1.65,
          color: "var(--sand)",
          overflowWrap: "anywhere",
        }}
      >
        <Link
          href="/"
          className="press"
          style={{
            display: "inline-block",
            fontSize: "0.9rem",
            color: "var(--muted)",
            textDecoration: "none",
            padding: "6px 0",
          }}
        >
          ← Back to GRAHA
        </Link>

        <header style={{ marginTop: 24, paddingBottom: 24, borderBottom: "1px solid var(--line-brass)" }}>
          <p
            style={{
              margin: "0 0 8px",
              fontSize: "0.75rem",
              letterSpacing: "0.12em",
              textTransform: "uppercase",
              color: "var(--brass)",
              fontFamily: "var(--font-mono)",
            }}
          >
            Privacy Policy
          </p>
          <h1
            className="font-display"
            style={{
              margin: 0,
              fontSize: "var(--text-xl)",
              fontWeight: 500,
              lineHeight: 1.2,
              color: "var(--parchment)",
            }}
          >
            How GRAHA handles your data
          </h1>
          <p style={{ margin: "12px 0 0", fontSize: "0.9rem", color: "var(--muted)" }}>
            Last updated:{" "}{LAST_UPDATED}
          </p>
        </header>

        <div style={{ marginTop: 24, display: "flex", flexDirection: "column", gap: 12 }}>
          <P>
            GRAHA is an educational Vedic astrology app run by{" "}{operatorName} (&quot;we&quot;, &quot;us&quot;).
            This page explains what we collect, why we collect it, who else handles it, and how you
            can see, change or delete it.
          </P>
          <P>
            You do not need an account to use GRAHA. We do not ask for your email, phone number or
            password, and we do not take payments.
          </P>
        </div>

        <Section id="collect" title="What we collect">
          <List>
            <li>
              <B>Birth details.</B> The name you enter (or a default name if you leave it blank),
              your date of birth, your time of birth (or that it is approximate or unknown), and the
              map coordinates of your birth place. We store the coordinates and the time zone we work
              out from them. We do not store the place name you typed.
            </li>
            <li>
              <B>Your interests.</B> The life areas you pick, how deep you want readings to go, and
              the optional short note about what you are looking for.
            </li>
            <li>
              <B>Profile labels.</B> If you rename a saved chart or add a relation (for example
              &quot;Mother&quot;), we store that too.
            </li>
            <li>
              <B>Graha AI chats.</B> The questions you send to Graha AI and the answers it gives,
              linked to the chart you asked about.
            </li>
            <li>
              <B>Feedback.</B> If you rate a Graha AI answer, we store your rating and the reason you
              chose.
            </li>
            <li>
              <B>A cookie.</B> One cookie with a random ID, so we can tell which saved charts are
              yours. More on this below.
            </li>
            <li>
              <B>IP address.</B> Used to limit how many requests can be made in a short time, to
              stop abuse.
            </li>
            <li>
              <B>Anonymous usage counts.</B> We count four things, with no name, birth details,
              chart contents, IP address or other identifier attached: a chart created, a first
              question asked to Graha AI, how fast the first word of a Graha AI answer arrives, and
              a return visit to a chart first created at least 7 days ago. No analytics provider is
              connected yet, so these counts stay on our own servers and are sent nowhere.
            </li>
          </List>
          <P>
            We do not use advertising trackers. We do not use analytics cookies.
          </P>
          <P>
            If you create a chart for someone else, such as a family member, please make sure they
            are happy for you to share their birth details with us.
          </P>
        </Section>

        <Section id="why" title="Why we use it">
          <List>
            <li>To calculate and show your birth chart.</li>
            <li>To remember your saved charts on this browser, so you can come back to them.</li>
            <li>To suggest questions that match the interests you picked.</li>
            <li>To answer your questions in Graha AI.</li>
            <li>To count, in aggregate, how GRAHA is used, so we know what to improve.</li>
            <li>
              To improve GRAHA. Ratings, and the answers they relate to, help us find weak answers and
              gaps in what Graha AI knows.
            </li>
            <li>To keep the service safe and working, for example by limiting repeated requests.</li>
          </List>
          <P>
            <B>We do not sell your data.</B> We do not use it for advertising. We do not use your chats
            to train AI models today. If we ever want to, we will ask for your consent first.
          </P>
        </Section>

        <Section id="where" title="Where it is stored">
          <P>
            Your charts, chats and feedback are stored in a database run by Supabase, in its Mumbai,
            India region (AWS ap-south-1). Only our servers can read or write this database. Your
            browser never talks to it directly.
          </P>
        </Section>

        <Section id="processors" title="Who else handles it">
          <P>We use a small number of service providers. They handle data only to provide their service to us.</P>
          <List>
            <li>
              <B>Supabase</B> stores the data described above.
            </li>
            <li>
              <B>Google (Gemini API)</B> writes Graha AI&apos;s answers. When you ask a question, we
              send Google your chart details (the name on the chart, date and time of birth, time zone
              and planetary positions), your question, and earlier messages from that chart&apos;s
              chat. We do not send your birth coordinates or your note. Google processes this under
              its API terms.
            </li>
            <li>
              <B>Open-Meteo</B> powers the city search. As you type a city name, your browser sends
              that text straight to Open-Meteo&apos;s geocoding service, so Open-Meteo also sees your
              IP address. It does not receive your name or birth date.
            </li>
            <li>
              <B>Our hosting provider</B> runs the app and handles every request, so it processes your
              IP address and may keep short technical logs for security and operations.
            </li>
          </List>
          <P>
            Some of these providers may process data outside India. We may also share data if the law
            requires it.
          </P>
        </Section>

        <Section id="cookies" title="Cookies">
          <P>
            We set one cookie, called <code style={{ fontFamily: "var(--font-mono)", fontSize: "0.9em" }}>kx_owner</code>.
            It holds a random ID that links this browser to the charts you create. It is not readable
            by scripts on the page and lasts 5 years unless you clear it. We need it for saved charts
            to work. We do not use advertising or analytics cookies.
          </P>
          <P>
            If you clear your cookies or switch browsers, you will no longer see your saved charts.
            They stay stored until you ask us to delete them (see below).
          </P>
        </Section>

        <Section id="retention" title="How long we keep it">
          <List>
            <li>
              <B>Charts, interests, notes and labels:</B> until you delete the chart or ask us to. We
              do not delete them automatically after a set time.
            </li>
            <li>
              <B>Graha AI chats and ratings:</B> kept with the chart they belong to. When you delete
              the chart, its chat and ratings are deleted with it.
            </li>
            <li>
              <B>Rate limit records</B> (your cookie ID or IP address, with a request count): short
              lived. Old records are cleared automatically, usually within about a day.
            </li>
            <li>
              <B>Anonymous usage counts:</B> no analytics provider is connected yet, so these counts
              are not sent anywhere or stored by anyone else.
            </li>
            <li>
              <B>The cookie:</B> 5 years in your browser, unless you clear it sooner.
            </li>
          </List>
          <P>
            After deletion, copies may remain in our database provider&apos;s routine backups for a
            limited time before they are overwritten.
          </P>
        </Section>

        <Section id="delete" title="How to delete your data">
          <P>
            <B>In the app:</B>{" "}open GRAHA in the same browser you used to create the chart. On the
            home page, under My Kundlis, tap the ✕ on the chart&apos;s card, then tap &quot;Yes,
            delete&quot;. This permanently removes the chart and its Graha AI chat from our database.
          </P>
          <P>
            <B>By email:</B> if you cleared your cookies, changed device, or want everything removed,
            write to{" "}
            <a href={mailto} style={linkStyle}>
              {email}
            </a>
            . Tell us the name and date of birth on the chart so we can find it. We may ask a few
            questions to check the data is yours.
          </P>
        </Section>

        <Section id="rights" title="Your rights">
          <P>
            Under India&apos;s Digital Personal Data Protection Act, 2023, you can:
          </P>
          <List>
            <li>
              <B>Access</B> your data: ask for a summary of what we hold about you and who we have
              shared it with.
            </li>
            <li>
              <B>Correct</B> it: you can rename a chart in the app. For birth details, create a new
              chart and delete the old one, or ask us.
            </li>
            <li>
              <B>Erase</B> it: delete it in the app or ask us to.
            </li>
            <li>
              <B>Withdraw consent</B> at any time by deleting your charts or asking us to. This does not
              affect anything we did before you withdrew.
            </li>
            <li>
              <B>Raise a grievance</B> with us (contact details below). We will reply within the time
              the law requires. If you are not satisfied, you can complain to the Data Protection
              Board of India.
            </li>
            <li>
              <B>Nominate</B> someone to use these rights for you if you die or become unable to.
            </li>
          </List>
          <P>
            To use any of these rights, email{" "}
            <a href={mailto} style={linkStyle}>
              {email}
            </a>
            .
          </P>
        </Section>

        <Section id="children" title="Children">
          <P>
            GRAHA is not meant for anyone under 18 unless a parent or guardian agrees and supervises.
            If you think a child has given us their details without that consent, contact us and we
            will delete them.
          </P>
        </Section>

        <Section id="security" title="Security">
          <P>
            Data travels over encrypted connections. Our database can only be reached from our
            servers. A saved chart, and its Graha AI chat, can only be opened from the browser that
            created it. No system is perfectly secure, but we work to protect your data and will act
            quickly if something goes wrong.
          </P>
        </Section>

        <Section id="changes" title="Changes to this policy">
          <P>
            If we change how we handle data, we will update this page and the date at the top. If a
            change is significant, we will tell you in the app before it takes effect.
          </P>
        </Section>

        <Section id="contact" title="Contact">
          <P>
            {operatorName}
            <br />
            Grievance Officer:{" "}{grievanceOfficer}
            <br />
            Email:{" "}
            <a href={mailto} style={linkStyle}>
              {email}
            </a>
            <br />
            Address:{" "}{postalAddress}
          </P>
        </Section>

        <p style={{ marginTop: 48 }}>
          <Link href="/" style={linkStyle}>
            Back to GRAHA
          </Link>
        </p>
      </article>
    </main>
  );
}
