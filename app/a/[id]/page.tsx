import type { Metadata } from "next";
import AnswerPage from "../../../components/AnswerPage";

export const metadata: Metadata = {
  title: "A few quick questions",
  robots: { index: false, follow: false },
};

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AnswerPage id={id} />;
}
