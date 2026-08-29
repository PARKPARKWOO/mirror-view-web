import type { AnswerOutcome, AttemptResultItem, Choice } from '../api/contracts';
import { ControlledAssetImage } from '../content/ControlledAssetImage';

const outcomeLabels: Record<AnswerOutcome, string> = {
  CORRECT: '정답',
  INCORRECT: '오답',
  OMITTED: '미응답',
};

function choiceLabel(choiceId: number | null, choices: Choice[]): string {
  if (choiceId === null) return '선택하지 않음';
  const choice = choices.find((candidate) => candidate.id === choiceId);
  return choice === undefined
    ? `선택지 ID ${choiceId}`
    : `${choice.choiceNo}번 ${choice.content}`;
}

function ResultQuestion({ item }: { item: AttemptResultItem }) {
  const titleId = `result-question-${item.attemptQuestionId}`;

  return (
    <li>
      <article aria-labelledby={titleId}>
        <h3 id={titleId}>{item.sequence}번 문항</h3>
        <p>{item.body}</p>

        {item.assets.map((asset) => (
          <ControlledAssetImage key={asset.id} asset={asset} />
        ))}

        <p>서버 판정: {outcomeLabels[item.outcome]}</p>
        <p>선택한 답: {choiceLabel(item.selectedChoiceId, item.choices)}</p>
        <p>정답: {choiceLabel(item.correctChoiceId, item.choices)}</p>
        <p>해설: {item.explanation ?? '제공된 해설이 없습니다.'}</p>
        <p>출처: {item.sourceLabel}</p>
        {item.correctedSinceAttempt ? <p>응시 후 정답이 정정된 문항입니다.</p> : null}
      </article>
    </li>
  );
}

export function WrongQuestionList({ items }: { items: AttemptResultItem[] }) {
  return (
    <section aria-labelledby="result-questions-title">
      <h2 id="result-questions-title">문항별 결과</h2>
      <ol>
        {items.map((item) => (
          <ResultQuestion key={item.attemptQuestionId} item={item} />
        ))}
      </ol>
    </section>
  );
}
