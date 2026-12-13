"use client";
import type { ClientQuestion } from "../stage3/types";
import { decisionLabel, questionGroups, questionsForEmail, questionsForSlack } from "../lib/format";
import { questionKey } from "../lib/session";
import { Button, Icon, Tag, copyText } from "./ui";
import { AnswerLinkPanel, type AnswerLinkUi } from "./AnswerLinkPanel";

const TONE = { blocker: "red", scope: "amber", detail: "slate" } as const;

export function QuestionsView({ questions, excluded, onToggle, onNotify, title, answerLink, onCreateLink }: {
  questions: ClientQuestion[]; excluded: string[]; onToggle: (key: string) => void;
  onNotify: (message: string) => void; title: string;
  answerLink: Omit<AnswerLinkUi, "onCreate">; onCreateLink: (chosen: ClientQuestion[], from: string) => void;
}) {
  if (questions.length === 0) {
    return (
      <div className="space-y-4">
        {answerLink.link && <AnswerLinkPanel ui={{ ...answerLink, onCreate: () => {} }} chosenCount={0} />}
        <div className="rounded-3xl border border-ok-line bg-ok-bg p-8 text-center">
          <Icon name="check" className="mx-auto h-7 w-7 text-ok-fg" />
          <p className="mt-2 text-lg font-semibold text-ok-fg">No open questions</p>
          <p className="text-sm text-ok-fg">Everything important is confirmed.</p>
        </div>
      </div>
    );
  }
  const skip = new Set(excluded);
  const chosen = questions.filter((q) => !skip.has(questionKey(q.text)));
  const email = questionsForEmail(chosen);
  const copy = async (text: string, what: string) => {
    if (chosen.length === 0) { onNotify("Tick at least one question first."); return; }
    onNotify(await copyText(text) ? `${what} copied. Paste it into your email or chat.` : "Couldn't copy. Select the text and copy it yourself.");
  };

  return (
    <div className="space-y-4">
    <AnswerLinkPanel ui={{ ...answerLink, onCreate: (from) => onCreateLink(chosen, from) }} chosenCount={chosen.length} />
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 2xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <section aria-labelledby="pick" className="rounded-3xl border border-line bg-white p-5">
        <h2 id="pick" className="text-lg font-semibold tracking-tight text-ink">Choose the questions</h2>
        <p className="mb-4 text-sm text-soft">Sorted by importance. Untick any you don&apos;t need. {chosen.length} of {questions.length} selected.</p>
        <div className="space-y-5">
          {questionGroups(questions).map((g) => (
            <div key={g.priority}>
              <p className={`mb-2 text-sm ${g.priority === "blocker" ? "font-medium text-must" : "text-faint"}`}>{g.priority === "blocker" ? "Must know before quoting" : g.label}</p>
              <ul className="space-y-2">
                {g.questions.map((q) => {
                  const key = questionKey(q.text);
                  const on = !skip.has(key);
                  return (
                    <li key={q.id}>
                      <label className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-3 transition ${on ? "border-line bg-white" : "border-line bg-paper opacity-60"}`}>
                        <input type="checkbox" checked={on} onChange={() => onToggle(key)} className="mt-0.5 h-4 w-4 accent-accent" />
                        <span className="flex-1">
                          <span className="block text-[15px] text-ink">{q.text}</span>
                          {q.decisionId && q.decisionId !== "other" && <span className="mt-1 inline-block"><Tag tone={TONE[q.priority]}>{decisionLabel(q.decisionId)}</Tag></span>}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="preview" className="self-start rounded-3xl border border-line bg-white p-5 2xl:sticky 2xl:top-14">
        <h2 id="preview" className="text-lg font-semibold tracking-tight text-ink">What the client will receive</h2>
        <p className="mb-3 text-sm text-soft">This updates as you tick and untick questions.</p>
        <div className="overflow-hidden rounded-2xl border border-line">
          <div className="space-y-1 border-b border-line bg-paper px-4 py-2.5 text-xs text-soft">
            <p><span className="inline-block w-14 text-faint">To</span>your client</p>
            <p className="truncate"><span className="inline-block w-14 text-faint">Subject</span>Questions about: {title}</p>
          </div>
          <pre className="max-h-[420px] overflow-auto whitespace-pre-wrap px-4 py-3 font-sans text-[14px] leading-relaxed text-ink">
            {chosen.length ? email : "Tick at least one question to see the message."}
          </pre>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="primary" icon="copy" onClick={() => copy(email, "Email")}>Copy email</Button>
          <Button icon="message" onClick={() => copy(questionsForSlack(chosen), "Short version")}>Copy for Slack or WhatsApp</Button>
        </div>
      </section>
    </div>
    </div>
  );
}
