import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AccountMenu } from "../../components/AccountMenu";
import { currentUser } from "../../lib/auth";

export const metadata: Metadata = {
  title: "BriefReady in your email and chat",
  description: "Check a client's message and get warned about scope creep without leaving Gmail or WhatsApp Web.",
};

const Step = ({ n, title, children }: { n: number; title: string; children: React.ReactNode }) => (
  <li className="flex gap-3">
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-sm font-semibold text-accent" aria-hidden="true">{n}</span>
    <div><p className="font-medium text-ink">{title}</p><div className="text-sm text-soft">{children}</div></div>
  </li>
);

export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await currentUser();
  if (!user) redirect("/");
  const isDemo = user.kind === "demo";
  return (
    <main className="mx-auto max-w-3xl space-y-6 px-4 py-8">
      <div className="flex items-center justify-between">
        <Link href="/" className="text-sm font-medium text-accent hover:underline">← BriefReady</Link>
        <AccountMenu user={{ kind: user.kind, name: user.name, email: user.email }} />
      </div>
      <header>
        <h1 className="text-3xl font-semibold tracking-tight text-ink">BriefReady in your email and chat</h1>
        <p className="mt-2 text-[15px] text-soft">
          A small panel for Gmail and WhatsApp Web. Check a client&apos;s message for what is clear, vague or missing, lock what you agreed, and get warned when a later
          message adds work, moves the date or changes the budget. Nothing is sent anywhere until you click a button.
        </p>
      </header>

      {isDemo && (
      <section aria-labelledby="try" className="rounded-3xl border border-line bg-white p-6">
        <h2 id="try" className="text-lg font-semibold text-ink">Try it now, nothing to install</h2>
        <p className="mt-1 text-sm text-soft">A practice mailbox and a practice chat hold made-up client conversations. The BriefReady panel on them is the same one the extension adds to Gmail and WhatsApp Web.</p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Link href="/demo/mail" className="inline-flex h-11 items-center rounded-xl bg-accent px-5 text-sm font-medium text-white hover:bg-accent-hover">Open the practice mailbox</Link>
          <Link href="/demo/chat" className="inline-flex h-11 items-center rounded-xl border border-line-strong bg-white px-5 text-sm font-medium text-ink hover:bg-bubble">Open the practice chat</Link>
        </div>
      </section>
      )}

      <section aria-labelledby="install" className="rounded-3xl border border-line bg-white p-6">
        <h2 id="install" className="text-lg font-semibold text-ink">Install the Chrome extension</h2>
        <p className="mt-1 text-sm text-soft">Works in Chrome, Edge, Brave and other Chromium browsers.</p>
        <a href="/briefready-extension.zip" download className="mt-4 inline-flex h-11 items-center rounded-xl bg-ink px-5 text-sm font-medium text-white hover:bg-ink/85">Download the extension (.zip, 15 KB)</a>
        <ol className="mt-5 space-y-4">
          <Step n={1} title="Unzip the file">Right-click the download and choose Extract All (Windows) or double-click it (Mac). Keep the folder somewhere permanent.</Step>
          <Step n={2} title="Open the extensions page">In the address bar type <code className="rounded bg-bubble px-1">chrome://extensions</code> (or <code className="rounded bg-bubble px-1">edge://extensions</code>) and press Enter.</Step>
          <Step n={3} title="Turn on Developer mode">The switch is at the top right of that page.</Step>
          <Step n={4} title="Load the folder">Click <b>Load unpacked</b> and choose the unzipped folder (the one that contains <code className="rounded bg-bubble px-1">manifest.json</code>).</Step>
          <Step n={5} title="Open Gmail or WhatsApp Web">A <b>BriefReady</b> button appears at the bottom right. Copy the client&apos;s message, click the button, paste the message and press <b>Check this message</b>.</Step>
        </ol>
        <p className="mt-4 text-xs text-faint">It is not in the Chrome Web Store yet, which is why it is loaded this way. Right-click its toolbar icon and choose Options to point it at your own BriefReady server.</p>
      </section>

      <section aria-labelledby="privacy" className="rounded-3xl border border-line bg-white p-6">
        <h2 id="privacy" className="text-lg font-semibold text-ink">What it sees, and what leaves your browser</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-soft">
          <li>It <b>does not read</b> your inbox or your chats. You copy the client&apos;s message and paste it into the panel yourself.</li>
          <li>Only what you paste is sent for checking, and only when you press a button.</li>
          <li>Email addresses and phone numbers are hidden from the AI before anything is sent.</li>
          <li>Your locked scope is saved in your own browser. BriefReady&apos;s server keeps no copy of your conversations.</li>
          <li>It asks for permission only for Gmail, WhatsApp Web and the BriefReady server.</li>
        </ul>
      </section>

    </main>
  );
}
