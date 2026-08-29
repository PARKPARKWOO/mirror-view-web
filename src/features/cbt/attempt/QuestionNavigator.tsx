import { useRef, type KeyboardEvent } from 'react';

import type { AttemptQuestionState } from './attemptReducer';

interface QuestionNavigatorProps {
  questions: AttemptQuestionState[];
  activeQuestionId: number;
  onSelect(qid: number): void;
}

export function QuestionNavigator({
  questions,
  activeQuestionId,
  onSelect,
}: QuestionNavigatorProps) {
  const buttonRefs = useRef(new Map<number, HTMLButtonElement>());

  const moveFrom = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let targetIndex: number | null = null;

    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      targetIndex = (index + 1) % questions.length;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      targetIndex = (index - 1 + questions.length) % questions.length;
    } else if (event.key === 'Home') {
      targetIndex = 0;
    } else if (event.key === 'End') {
      targetIndex = questions.length - 1;
    }

    if (targetIndex === null) return;
    event.preventDefault();
    const target = questions[targetIndex];
    if (target === undefined) return;
    onSelect(target.view.attemptQuestionId);
    buttonRefs.current.get(target.view.attemptQuestionId)?.focus();
  };

  return (
    <nav aria-label="문항 이동">
      <ol>
        {questions.map((question, index) => {
          const qid = question.view.attemptQuestionId;
          const active = qid === activeQuestionId;

          return (
            <li key={qid}>
              <button
                ref={(element) => {
                  if (element === null) {
                    buttonRefs.current.delete(qid);
                  } else {
                    buttonRefs.current.set(qid, element);
                  }
                }}
                type="button"
                aria-current={active ? 'step' : undefined}
                aria-label={`${question.view.sequence}번 문항으로 이동`}
                onClick={() => onSelect(qid)}
                onKeyDown={(event) => moveFrom(event, index)}
              >
                {question.view.sequence}
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
