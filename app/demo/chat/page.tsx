import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUser } from "../../../lib/auth";
import PracticePage, { type PracticeSpec } from "../../../components/PracticePage";

export const metadata: Metadata = { title: "Practice chat", robots: { index: false, follow: false } };

const SPEC: PracticeSpec = {
  kind: "chat", mainId: "clinic",
  threads: [
    {
      id: "clinic", title: "Asha (Clinic)", contact: "Asha (Clinic)", time: "09:12", unread: 1,
      messages: [
        { id: "c1", from: "client", name: "Asha", time: "09:12", text: "Hi! We need a booking portal for the clinic." },
        { id: "c2", from: "me", name: "You", time: "09:14", text: "Sure! What is your budget and deadline?" },
        { id: "c3", from: "client", name: "Asha", time: "09:20", text: "Budget is ₹50,000. We need it live by 15 March 2027." },
      ],
      later: [
        { id: "c4", from: "client", name: "Asha", time: "11:05", text: "Looks good! Can you also add a live chat feature for patients? And we now need it live by 1 March 2027." },
        { id: "c5", from: "client", name: "Asha", time: "11:30", text: "Sorry, one more thing: we can only pay ₹40,000 in total." },
      ],
    },
    { id: "ravi", title: "Ravi (Freelancer)", contact: "Ravi (Freelancer)", time: "Yesterday", messages: [
      { id: "r1", from: "client", name: "Ravi", time: "Yesterday", text: "Did you send the invoice to the clinic yet?" },
      { id: "r2", from: "me", name: "You", time: "Yesterday", text: "Sending it tomorrow morning." } ] },
    { id: "design", title: "Design team", contact: "Design team", time: "Yesterday", messages: [
      { id: "d1", from: "client", name: "Meera", time: "Yesterday", text: "Mockups are uploaded to the shared folder." } ] },
    { id: "mom", title: "Mom", contact: "Mom", time: "Mon", messages: [
      { id: "o1", from: "client", name: "Mom", time: "Mon", text: "Call me when you are free. Nothing urgent." } ] },
  ],
};

export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await currentUser();
  if (user?.kind !== "demo") redirect("/");
  return <PracticePage spec={SPEC} user={{ kind: user.kind, name: user.name }} />;
}
