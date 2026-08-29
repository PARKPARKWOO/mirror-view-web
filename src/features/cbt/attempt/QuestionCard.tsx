import type { AttemptMode } from '../api/contracts';
import { ControlledAssetImage } from '../content/ControlledAssetImage';
import type { AttemptQuestionState } from './attemptReducer';
import { SaveStatus } from './SaveStatus';

interface QuestionCardProps {
  mode: AttemptMode;
  question: AttemptQuestionState;
  disabled: boolean;
  checking: boolean;
  checkError: boolean;
  onSelect(choiceId: number): void;
  onRetrySave(): void;
  onCheck(): void;
}

function outcomeLabel(outcome: NonNullable<AttemptQuestionState['feedback']>['outcome']) {
  if (outcome === 'CORRECT') return '정답입니다.';
  if (outcome === 'INCORRECT') return '오답입니다.';
  return '선택하지 않은 문항입니다.';
}

export function QuestionCard({
  mode,
  question,
  disabled,
  checking,
  checkError,
  onSelect,
  onRetrySave,
  onCheck,
}: QuestionCardProps) {
  const { view } = question;
  const locked = mode === 'PRACTICE' && view.checked;
  const controlsDisabled = disabled || locked || checking;
  const feedback = mode === 'PRACTICE' ? question.feedback : null;
  const correctChoice = feedback === null
    ? null
    : view.choices.find((choice) => choice.id === feedback.correctChoiceId) ?? null;

  return (
    <section aria-labelledby={`attempt-question-${view.attemptQuestionId}`}>
      <h2 id={`attempt-question-${view.attemptQuestionId}`}>
        {view.sequence}번 문항
      </h2>
      <p>{view.subjectName}</p>
      <p>{view.body}</p>

      {view.assets.map((asset) => (
        <ControlledAssetImage key={asset.id} asset={asset} />
      ))}

      <fieldset
        aria-label={`${view.sequence}번 문항`}
        disabled={controlsDisabled}
        aria-busy={checking}
      >
        <legend>답안 선택</legend>
        {view.choices.map((choice) => (
          <label key={choice.id}>
            <input
              type="radio"
              name={`attempt-question-${view.attemptQuestionId}`}
              value={choice.id}
              checked={question.draftChoiceId === choice.id}
              onChange={() => onSelect(choice.id)}
            />
            {choice.choiceNo}. {choice.content}
          </label>
        ))}
      </fieldset>

      <SaveStatus
        questionSequence={view.sequence}
        status={question.saveStatus}
        disabled={disabled || checking}
        onRetry={onRetrySave}
      />

      {mode === 'PRACTICE' && !locked ? (
        <button
          type="button"
          disabled={disabled || checking || question.draftChoiceId === null}
          onClick={onCheck}
          aria-label={`${view.sequence}번 정답 확인`}
        >
          {checking ? '정답 확인 중' : '정답 확인'}
        </button>
      ) : null}

      {checkError ? (
        <p role="alert">정답 확인을 완료하지 못했습니다. 저장 상태를 확인하고 다시 시도해 주세요.</p>
      ) : null}

      {feedback === null ? null : (
        <section aria-labelledby={`practice-feedback-${view.attemptQuestionId}`}>
          <h3 id={`practice-feedback-${view.attemptQuestionId}`}>정답 확인 결과</h3>
          <p>{outcomeLabel(feedback.outcome)}</p>
          {correctChoice === null ? null : (
            <p>
              정답 선택지: {correctChoice.choiceNo}. {correctChoice.content}
            </p>
          )}
          {feedback.explanation === null ? null : <p>{feedback.explanation}</p>}
          <p>{feedback.sourceLabel}</p>
        </section>
      )}
    </section>
  );
}
