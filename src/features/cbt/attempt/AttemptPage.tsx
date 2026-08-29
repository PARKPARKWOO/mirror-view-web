import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';

import { CbtRouteIdError, parsePositiveCbtId } from '../api/cbtId';
import { AttemptTimer } from './AttemptTimer';
import { QuestionCard } from './QuestionCard';
import { QuestionNavigator } from './QuestionNavigator';
import { SubmitDialog } from './SubmitDialog';
import { useAttemptController } from './useAttemptController';

type ParsedAttemptId =
  | { attemptId: number; error: null }
  | { attemptId: null; error: CbtRouteIdError };

function parseAttemptRouteId(rawAttemptId: string | undefined): ParsedAttemptId {
  try {
    return {
      attemptId: parsePositiveCbtId(rawAttemptId, 'attemptId'),
      error: null,
    };
  } catch (error) {
    if (error instanceof CbtRouteIdError) {
      return { attemptId: null, error };
    }
    throw error;
  }
}

function AttemptPlayer({ attemptId }: { attemptId: number }) {
  const controller = useAttemptController(attemptId);
  const [submitDialogOpen, setSubmitDialogOpen] = useState(false);
  const submitError = controller.state?.fatalError?.code === 'CBT_SUBMIT_FAILED';

  useEffect(() => {
    if (submitError) setSubmitDialogOpen(false);
  }, [submitError]);

  if (controller.phase === 'loading') {
    return (
      <main className="cbt-page">
        <p role="status">응시 정보를 불러오는 중입니다.</p>
      </main>
    );
  }

  if (controller.phase === 'expired') {
    return (
      <main className="cbt-page" aria-labelledby="attempt-expired-title">
        <h1 id="attempt-expired-title">응시를 계속할 수 없습니다</h1>
        <p>보관 기간이 지난 응시입니다. 시험 목록에서 새 응시를 시작해 주세요.</p>
        <Link to="/cbt">시험 목록으로 이동</Link>
      </main>
    );
  }

  if (controller.phase === 'error' || controller.state === null) {
    return (
      <main className="cbt-page" aria-labelledby="attempt-load-error-title">
        <h1 id="attempt-load-error-title">응시를 불러오지 못했습니다</h1>
        <p role="alert">응시 정보를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</p>
        <button type="button" onClick={controller.retryLoad}>
          응시 다시 불러오기
        </button>
      </main>
    );
  }

  const { state } = controller;

  if (state.attempt.status === 'ABANDONED') {
    return (
      <main className="cbt-page" aria-labelledby="attempt-abandoned-title">
        <h1 id="attempt-abandoned-title">중단된 응시입니다</h1>
        <p>중단된 응시는 채점하지 않으므로 결과가 생성되지 않습니다.</p>
        <Link to="/cbt">시험 목록으로 이동</Link>
      </main>
    );
  }

  const hasVisiblePracticeFeedback =
    state.attempt.mode === 'PRACTICE' &&
    Object.values(state.questions).some((question) => question.feedback !== null);

  if (state.attempt.status === 'SUBMITTED' && !hasVisiblePracticeFeedback) {
    return (
      <main className="cbt-page" aria-labelledby="attempt-submitted-title">
        <h1 id="attempt-submitted-title">이미 제출된 응시입니다</h1>
        <Link to={`/cbt/attempts/${attemptId}/result`}>응시 결과로 이동</Link>
      </main>
    );
  }

  const orderedQuestions = Object.values(state.questions).sort(
    (left, right) => left.view.sequence - right.view.sequence,
  );
  const activeQuestion = state.questions[state.activeQuestionId];

  if (activeQuestion === undefined || orderedQuestions.length === 0) {
    return (
      <main className="cbt-page" aria-labelledby="attempt-empty-title">
        <h1 id="attempt-empty-title">풀이할 문항이 없습니다</h1>
        <p role="alert">응시 문항을 불러오지 못했습니다.</p>
      </main>
    );
  }

  const checking = controller.checkingQuestionIds.has(state.activeQuestionId);
  const submittedWithFeedback = state.attempt.status === 'SUBMITTED';

  return (
    <main className="cbt-page" aria-labelledby="attempt-player-title">
      <header>
        <h1 id="attempt-player-title">
          {state.attempt.mode === 'PRACTICE' ? '연습 모드 풀이' : '시험 모드 풀이'}
        </h1>
        {state.attempt.deadlineAt === null || submittedWithFeedback ? null : (
          <AttemptTimer
            deadlineAt={state.attempt.deadlineAt}
            onExpire={() => {
              void controller.submitAttempt();
            }}
          />
        )}
      </header>

      <QuestionNavigator
        questions={orderedQuestions}
        activeQuestionId={state.activeQuestionId}
        onSelect={controller.setActiveQuestion}
      />

      <QuestionCard
        mode={state.attempt.mode}
        question={activeQuestion}
        disabled={state.submitting || submittedWithFeedback}
        checking={checking}
        checkError={controller.checkErrorQuestionIds.has(state.activeQuestionId)}
        onSelect={(choiceId) => controller.selectChoice(state.activeQuestionId, choiceId)}
        onRetrySave={() => controller.retrySave(state.activeQuestionId)}
        onCheck={() => controller.checkQuestion(state.activeQuestionId)}
      />

      {submitError ? (
        <section aria-labelledby="attempt-submit-error-title">
          <h2 id="attempt-submit-error-title">제출 재시도 필요</h2>
          <p role="alert">응시 제출을 완료하지 못했습니다. 최신 답안을 유지하고 있습니다.</p>
          <button type="button" onClick={() => void controller.submitAttempt()}>
            제출 다시 시도
          </button>
        </section>
      ) : null}

      {submittedWithFeedback ? (
        <Link to={`/cbt/attempts/${attemptId}/result`}>응시 결과로 이동</Link>
      ) : (
        <>
          <button
            type="button"
            disabled={state.submitting}
            onClick={() => setSubmitDialogOpen(true)}
          >
            {state.submitting ? '응시 제출 중' : '응시 제출'}
          </button>

          <SubmitDialog
            open={submitDialogOpen && !submitError}
            pending={state.submitting}
            onCancel={() => setSubmitDialogOpen(false)}
            onConfirm={() => void controller.submitAttempt()}
          />
        </>
      )}
    </main>
  );
}

export function AttemptPage() {
  const { attemptId: rawAttemptId } = useParams();
  const parsedAttemptId = useMemo(
    () => parseAttemptRouteId(rawAttemptId),
    [rawAttemptId],
  );

  if (parsedAttemptId.error !== null) {
    return (
      <main className="cbt-page">
        <p role="alert">잘못된 응시 주소입니다.</p>
      </main>
    );
  }

  return <AttemptPlayer key={parsedAttemptId.attemptId} attemptId={parsedAttemptId.attemptId} />;
}
