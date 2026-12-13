// Turn a client's answer-link answers into text for the conversation. Each line is
// "Label: answer". The label comes from us; everything after the colon is the client's.
export interface AnswerLine { label: string; display: string }

export function replyFromAnswers(answers: readonly AnswerLine[]): string {
  return answers.map((a) => `${a.label}: ${a.display}`).join("\n");
}
