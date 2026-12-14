import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUser } from "../../../lib/auth";
import PracticePage, { type PracticeSpec } from "../../../components/PracticePage";

export const metadata: Metadata = { title: "Practice mailbox", robots: { index: false, follow: false } };

const SPEC: PracticeSpec = {
  kind: "mail", mainId: "clinic",
  threads: [
    {
      id: "clinic", title: "Booking portal for our clinic", contact: "Asha Rao", email: "asha@clinic.example", time: "09:12", unread: 1,
      messages: [
        { id: "m1", from: "client", name: "Asha Rao", time: "09:12", text: "Hi,\n\nWe need a simple, modern booking portal for our clinic. Patients should be able to book online.\n\nOur budget is ₹50,000 and we want it live by 15 March 2027." },
        { id: "m2", from: "me", name: "You", time: "09:40", text: "Thanks Asha, that is clear. I'll send a quote today." },
      ],
      later: [
        { id: "m3", from: "client", name: "Asha Rao", time: "11:05", text: "Thanks for the quote, it looks good!\n\nCan you also add a live chat feature for patients? And we now need it live by 1 March 2027." },
        { id: "m4", from: "client", name: "Asha Rao", time: "11:32", text: "Quick update: we can only pay ₹40,000 in total." },
      ],
    },
    { id: "invoice", title: "Invoice #204 has been paid", contact: "Northwind Accounts", email: "accounts@northwind.example", time: "Yesterday", messages: [
      { id: "i1", from: "client", name: "Northwind Accounts", time: "Yesterday", text: "Hello,\n\nInvoice #204 has been paid. The receipt is attached to this email.\n\nRegards,\nNorthwind Accounts" } ] },
    { id: "lunch", title: "Lunch on Friday?", contact: "Ravi Kumar", email: "ravi@example.org", time: "Yesterday", unread: 1, messages: [
      { id: "l1", from: "client", name: "Ravi Kumar", time: "Yesterday", text: "Are you free for lunch on Friday? The new place near the station is supposed to be good." } ] },
    { id: "news", title: "This week in design", contact: "Design Weekly", email: "hello@designweekly.example", time: "Mon", messages: [
      { id: "n1", from: "client", name: "Design Weekly", time: "Mon", text: "Five new typefaces worth trying, and how one studio rebuilt its portfolio in a weekend." } ] },
    { id: "spam1", folder: "spam", title: "You have won a free holiday!!!", contact: "Prize Desk", email: "claim@prize-desk.example", time: "Sun", messages: [
      { id: "s1", from: "client", name: "Prize Desk", time: "Sun", text: "Congratulations! You have been selected for a free holiday. Click the link and send us your card details to claim it today." } ] },
    { id: "spam2", folder: "spam", title: "Cheap watches, 90% off", contact: "Deals4U", email: "offers@deals4u.example", time: "Sat", messages: [
      { id: "s2", from: "client", name: "Deals4U", time: "Sat", text: "Luxury watches at unbeatable prices. Limited stock. Order now before they are gone." } ] },
  ],
};

export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await currentUser();
  if (user?.kind !== "demo") redirect("/");
  return <PracticePage spec={SPEC} user={{ kind: user.kind, name: user.name }} />;
}
