import type { ReactNode } from "react";
import "./globals.css";

export const metadata = {
  title: "BriefReady: turn a vague client request into a clear brief",
  description: "See what a client confirmed, what is vague and what is missing, then send the right questions.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
