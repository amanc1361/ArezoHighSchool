import "./flow.css";
export function ExamSteps({ steps, current }: { steps: string[]; current: number }) {
  return <ol className="exam-flow-steps" aria-label="مراحل کار">
    {steps.map((title, index) => <li key={title} aria-current={index === current ? "step" : undefined} data-done={index < current || undefined}>
      <span aria-hidden="true">{(index + 1).toLocaleString("fa")}</span>{title}
    </li>)}
  </ol>;
}
