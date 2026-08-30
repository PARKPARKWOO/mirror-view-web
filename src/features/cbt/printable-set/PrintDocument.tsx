import type {
  PrintAnswer,
  PrintExplanation,
  PrintablePreview,
} from '../api/contracts';
import { CbtContractError } from '../api/contracts';
import { ControlledAssetImage } from '../content/ControlledAssetImage';

function SeparateAnswerKey({
  answers,
}: {
  answers: PrintAnswer[];
}) {
  return (
    <section className="answer-section" aria-labelledby="print-answer-key-title">
      <h2 id="print-answer-key-title">정답표</h2>
      <div className="answer-list" role="list">
        {answers.map((answer) => (
          <p key={answer.sequence} role="listitem">
            {`${answer.sequence}번 문제 정답: ${answer.correctChoiceNo}번`}
          </p>
        ))}
      </div>
    </section>
  );
}

function ExplanationAnswerKey({
  answers,
  showUserAnswer,
}: {
  answers: PrintExplanation[];
  showUserAnswer: boolean;
}) {
  return (
    <section className="answer-section" aria-labelledby="print-explanations-title">
      <h2 id="print-explanations-title">정답 및 해설</h2>
      <div className="explanation-list" role="list">
        {answers.map((answer) => (
          <article key={answer.sequence} className="print-explanation" role="listitem">
            <p>{`${answer.sequence}번 문제 정답: ${answer.correctChoiceNo}번`}</p>
            {answer.explanation === null ? null : (
              <p>{`해설: ${answer.explanation}`}</p>
            )}
            {showUserAnswer && answer.userChoiceNo !== null ? (
              <p>{`내가 선택한 답: ${answer.userChoiceNo}번`}</p>
            ) : null}
          </article>
        ))}
      </div>
    </section>
  );
}

function AnswerSection({ preview }: { preview: PrintablePreview }) {
  switch (preview.set.answerMode) {
    case 'QUESTIONS_ONLY':
      return null;
    case 'SEPARATE_ANSWER_KEY': {
      if (preview.answerKey === undefined) throw new CbtContractError();
      return <SeparateAnswerKey answers={preview.answerKey} />;
    }
    case 'ANSWER_AND_EXPLANATION': {
      if (preview.answers === undefined) throw new CbtContractError();
      return (
        <ExplanationAnswerKey
          answers={preview.answers}
          showUserAnswer={preview.set.options.showUserAnswer}
        />
      );
    }
  }
}

export function PrintDocument({ preview }: { preview: PrintablePreview }) {
  const documentClassName = preview.set.options.showPageNumber
    ? 'print-document print-document--numbered'
    : 'print-document';

  return (
    <article className={documentClassName} aria-labelledby="print-document-title">
      <header className="print-document-header">
        <h1 id="print-document-title">{preview.set.title}</h1>
        <p>{`${preview.set.questionCount}문항`}</p>
      </header>

      <section className="print-question-list" aria-label="문제지">
        {preview.questions.map((question) => (
          <article className="print-question" key={question.sequence}>
            <header className="print-question-header">
              <h2>{`${question.sequence}번`}</h2>
              <p>{question.subjectName}</p>
            </header>
            <p className="print-question-body">{question.body}</p>
            {question.assets.length === 0 ? null : (
              <div className="print-assets">
                {question.assets.map((asset) => (
                  <ControlledAssetImage key={asset.id} asset={asset} />
                ))}
              </div>
            )}
            <ol className="print-choices">
              {question.choices.map((choice) => (
                <li key={choice.id}>{`${choice.choiceNo}번 ${choice.content}`}</li>
              ))}
            </ol>
            {preview.set.options.showSource && question.sourceDisplay !== null ? (
              <p className="print-source">{`출처: ${question.sourceDisplay}`}</p>
            ) : null}
            {preview.set.options.showWorkingSpace ? (
              <div
                className="working-space"
                aria-label={`${question.sequence}번 문제 풀이 여백`}
              />
            ) : null}
          </article>
        ))}
      </section>

      <AnswerSection preview={preview} />
      {preview.set.options.showPageNumber ? (
        <footer className="print-page-number" aria-label="페이지 번호">
          페이지
        </footer>
      ) : null}
    </article>
  );
}
