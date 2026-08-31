import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { ApiError } from '../../../app/api/apiError';
import { cbtApi } from '../api/cbtApi';
import type { AttemptState } from './attemptReducer';
import { attemptReducer, createAttemptState, type AttemptAction } from './attemptReducer';
import { guestSecretStore } from '../session/guestSecretStore';
import { pendingClaimStore } from '../session/pendingClaimStore';

export type AttemptControllerPhase = 'loading' | 'ready' | 'error' | 'expired';

export interface AttemptController {
  phase: AttemptControllerPhase;
  state: AttemptState | null;
  checkingQuestionIds: ReadonlySet<number>;
  checkErrorQuestionIds: ReadonlySet<number>;
  selectChoice(qid: number, choiceId: number): void;
  retrySave(qid: number): void;
  checkQuestion(qid: number): void;
  setActiveQuestion(qid: number): void;
  submitAttempt(): Promise<void>;
  retryLoad(): void;
}

interface SaveLane {
  latestChoiceId: number | null;
  inFlight: Promise<SaveLaneOutcome> | null;
}

type SaveLaneOutcome = 'ready' | 'retry-needed' | 'attempt-terminal' | 'stopped';

function isAttemptExpired(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.status === 410 || error.code === 'CBT_ATTEMPT_EXPIRED')
  );
}

function isAttemptStateInvalid(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'CBT_ATTEMPT_STATE_INVALID';
}

function clearExpiredAttemptMetadata(attemptId: number): void {
  try {
    guestSecretStore.removeAttempt(attemptId);
  } catch {
    // Recovery UI must remain available even when browser storage is unavailable.
  }

  try {
    const pendingClaim = pendingClaimStore.get();
    if (pendingClaim?.attemptId === attemptId) {
      pendingClaimStore.remove();
    }
  } catch {
    // A storage failure is not allowed to expose or replace the expiration state.
  }
}

const safeSubmitError = new ApiError(
  0,
  'CBT_SUBMIT_FAILED',
  '응시 제출을 완료하지 못했습니다.',
);

export function useAttemptController(attemptId: number): AttemptController {
  const navigate = useNavigate();
  const mountedRef = useRef(true);
  const terminalRef = useRef(false);
  const loadStartedRef = useRef(false);
  const loadInFlightRef = useRef<Promise<void> | null>(null);
  const stateRef = useRef<AttemptState | null>(null);
  const lanesRef = useRef(new Map<number, SaveLane>());
  const checkingRef = useRef(new Set<number>());
  const tokenReadRef = useRef(false);
  const tokenRef = useRef<string | undefined>(undefined);
  const submitLatchedRef = useRef(false);
  const submitPromiseRef = useRef<Promise<void> | null>(null);
  const navigationRequestedRef = useRef(false);
  const [phase, setPhase] = useState<AttemptControllerPhase>('loading');
  const [state, setState] = useState<AttemptState | null>(null);
  const [checkingQuestionIds, setCheckingQuestionIds] = useState<ReadonlySet<number>>(
    new Set(),
  );
  const [checkErrorQuestionIds, setCheckErrorQuestionIds] = useState<ReadonlySet<number>>(
    new Set(),
  );

  if (!tokenReadRef.current) {
    tokenReadRef.current = true;
    tokenRef.current = guestSecretStore.getAttempt(attemptId)?.token;
  }

  const applyAction = useCallback((action: AttemptAction): boolean => {
    const current = stateRef.current;
    if (current === null) return false;
    const next = attemptReducer(current, action);
    if (next === current) return false;
    stateRef.current = next;
    if (mountedRef.current) setState(next);
    return true;
  }, []);

  const publishChecking = useCallback(() => {
    if (mountedRef.current) {
      setCheckingQuestionIds(new Set(checkingRef.current));
    }
  }, []);

  const setCheckError = useCallback((qid: number, visible: boolean) => {
    if (!mountedRef.current) return;
    setCheckErrorQuestionIds((current) => {
      const next = new Set(current);
      if (visible) next.add(qid);
      else next.delete(qid);
      return next;
    });
  }, []);

  const markExpired = useCallback(() => {
    if (terminalRef.current) return;
    terminalRef.current = true;
    submitLatchedRef.current = true;
    clearExpiredAttemptMetadata(attemptId);
    if (mountedRef.current) {
      setPhase('expired');
      setCheckingQuestionIds(new Set());
      setCheckErrorQuestionIds(new Set());
    }
  }, [attemptId]);

  const handleExpired = useCallback(
    (error: unknown): boolean => {
      if (!isAttemptExpired(error)) return false;
      markExpired();
      return true;
    },
    [markExpired],
  );

  const laneFor = useCallback((qid: number): SaveLane => {
    const existing = lanesRef.current.get(qid);
    if (existing !== undefined) return existing;
    const created: SaveLane = { latestChoiceId: null, inFlight: null };
    lanesRef.current.set(qid, created);
    return created;
  }, []);

  const startSaveLane = useCallback(
    (qid: number): Promise<SaveLaneOutcome> => {
      const lane = laneFor(qid);
      if (lane.inFlight !== null) return lane.inFlight;

      const task = (async () => {
        while (
          mountedRef.current &&
          !terminalRef.current &&
          lane.latestChoiceId !== null
        ) {
          const choiceId = lane.latestChoiceId;
          lane.latestChoiceId = null;

          try {
            const saved = await cbtApi.saveAnswer(
              attemptId,
              qid,
              choiceId,
              tokenRef.current,
            );

            if (!mountedRef.current || terminalRef.current) return 'stopped';
            if (
              saved.attemptQuestionId !== qid ||
              saved.selectedChoiceId !== choiceId
            ) {
              applyAction({ type: 'SAVE_FAILED', qid });
              lane.latestChoiceId = null;
              return 'retry-needed';
            }

            if (lane.latestChoiceId === choiceId) {
              lane.latestChoiceId = null;
            }
            applyAction({ type: 'SAVE_SUCCEEDED', qid, choiceId });
          } catch (error) {
            if (!mountedRef.current || terminalRef.current) return 'stopped';
            if (handleExpired(error)) return 'stopped';
            lane.latestChoiceId = null;
            applyAction({ type: 'SAVE_FAILED', qid });
            return isAttemptStateInvalid(error) ? 'attempt-terminal' : 'retry-needed';
          }
        }

        return mountedRef.current && !terminalRef.current ? 'ready' : 'stopped';
      })();

      lane.inFlight = task;
      void task.finally(() => {
        if (lane.inFlight === task) lane.inFlight = null;
      });
      return task;
    },
    [applyAction, attemptId, handleExpired, laneFor],
  );

  const flushLane = useCallback(
    async (qid: number): Promise<SaveLaneOutcome> => {
      let retried = false;

      while (mountedRef.current && !terminalRef.current) {
        const question = stateRef.current?.questions[qid];
        if (question === undefined) return 'stopped';
        if (question.saveStatus === 'idle' || question.saveStatus === 'saved') {
          return 'ready';
        }

        const lane = laneFor(qid);
        if (question.saveStatus === 'retry-needed') {
          if (retried || question.draftChoiceId === null) return 'retry-needed';
          retried = true;
          applyAction({ type: 'RETRY_SAVE', qid });
          lane.latestChoiceId = question.draftChoiceId;
        } else if (lane.inFlight === null && lane.latestChoiceId === null) {
          const pendingChoice = question.queuedChoiceId ?? question.draftChoiceId;
          if (pendingChoice === null) return 'ready';
          lane.latestChoiceId = pendingChoice;
        }

        const save = startSaveLane(qid);
        const outcome = await save;
        if (outcome !== 'ready') return outcome;
      }

      return 'stopped';
    },
    [applyAction, laneFor, startSaveLane],
  );

  const selectChoice = useCallback(
    (qid: number, choiceId: number) => {
      if (
        terminalRef.current ||
        submitLatchedRef.current ||
        checkingRef.current.has(qid)
      ) {
        return;
      }

      if (!applyAction({ type: 'SELECT', qid, choiceId })) return;
      const lane = laneFor(qid);
      lane.latestChoiceId = choiceId;
      void startSaveLane(qid);
      setCheckError(qid, false);
    },
    [applyAction, laneFor, setCheckError, startSaveLane],
  );

  const retrySave = useCallback(
    (qid: number) => {
      if (terminalRef.current || submitLatchedRef.current || checkingRef.current.has(qid)) {
        return;
      }
      const choiceId = stateRef.current?.questions[qid]?.draftChoiceId;
      if (choiceId === null || choiceId === undefined) return;
      if (!applyAction({ type: 'RETRY_SAVE', qid })) return;
      const lane = laneFor(qid);
      lane.latestChoiceId = choiceId;
      void startSaveLane(qid);
    },
    [applyAction, laneFor, startSaveLane],
  );

  const checkQuestion = useCallback(
    (qid: number) => {
      const current = stateRef.current;
      const question = current?.questions[qid];
      if (
        current === null ||
        question === undefined ||
        current.attempt.mode !== 'PRACTICE' ||
        current.attempt.status !== 'IN_PROGRESS' ||
        question.view.checked ||
        question.draftChoiceId === null ||
        terminalRef.current ||
        submitLatchedRef.current ||
        checkingRef.current.has(qid)
      ) {
        return;
      }

      checkingRef.current.add(qid);
      publishChecking();
      setCheckError(qid, false);

      void (async () => {
        try {
          if ((await flushLane(qid)) !== 'ready') {
            if (mountedRef.current && !terminalRef.current) setCheckError(qid, true);
            return;
          }

          const choiceId = stateRef.current?.questions[qid]?.draftChoiceId;
          if (choiceId === null || choiceId === undefined) {
            setCheckError(qid, true);
            return;
          }
          const feedback = await cbtApi.checkAnswer(
            attemptId,
            qid,
            choiceId,
            tokenRef.current,
          );

          if (!mountedRef.current || terminalRef.current) return;
          if (feedback.attemptQuestionId !== qid) {
            setCheckError(qid, true);
            return;
          }
          applyAction({ type: 'PRACTICE_CHECK_SUCCEEDED', qid, feedback });
          if (
            feedback.attemptStatus === 'SUBMITTED' &&
            !navigationRequestedRef.current
          ) {
            submitLatchedRef.current = true;
            navigationRequestedRef.current = true;
            await navigate(`/cbt/attempts/${attemptId}/result`);
          }
        } catch (error) {
          if (!mountedRef.current || terminalRef.current) return;
          if (!handleExpired(error)) setCheckError(qid, true);
        } finally {
          checkingRef.current.delete(qid);
          publishChecking();
        }
      })();
    },
    [
      applyAction,
      attemptId,
      flushLane,
      handleExpired,
      navigate,
      publishChecking,
      setCheckError,
    ],
  );

  const setActiveQuestion = useCallback(
    (qid: number) => {
      if (terminalRef.current) return;
      applyAction({ type: 'SET_ACTIVE', qid });
    },
    [applyAction],
  );

  const flushAllLanes = useCallback(async (): Promise<SaveLaneOutcome> => {
    const current = stateRef.current;
    if (current === null) return 'stopped';
    const flushes = Object.keys(current.questions).map((qid) =>
      flushLane(Number(qid)),
    );
    if (flushes.length === 0) return 'ready';

    return new Promise<SaveLaneOutcome>((resolve, reject) => {
      let remaining = flushes.length;
      let allReady = true;
      let completed = false;

      for (const flush of flushes) {
        void flush.then(
          (outcome) => {
            if (completed) return;
            if (outcome === 'attempt-terminal') {
              completed = true;
              resolve('attempt-terminal');
              return;
            }

            if (outcome !== 'ready') allReady = false;
            remaining -= 1;
            if (remaining === 0) {
              completed = true;
              resolve(allReady ? 'ready' : 'retry-needed');
            }
          },
          (error: unknown) => {
            if (completed) return;
            completed = true;
            reject(error);
          },
        );
      }
    });
  }, [flushLane]);

  const submitAttempt = useCallback((): Promise<void> => {
    if (submitPromiseRef.current !== null) return submitPromiseRef.current;
    const current = stateRef.current;
    if (
      current === null ||
      current.attempt.status !== 'IN_PROGRESS' ||
      terminalRef.current ||
      submitLatchedRef.current
    ) {
      return Promise.resolve();
    }

    submitLatchedRef.current = true;
    applyAction({ type: 'SUBMIT_REQUESTED' });

    const task = (async () => {
      try {
        const flushOutcome = await flushAllLanes();
        if (flushOutcome === 'retry-needed' || flushOutcome === 'stopped') {
          throw safeSubmitError;
        }
        if (!mountedRef.current || terminalRef.current) return;

        let result;
        try {
          result = await cbtApi.submitAttempt(attemptId, tokenRef.current);
        } catch (error) {
          if (
            !isAttemptStateInvalid(error) ||
            !mountedRef.current ||
            terminalRef.current
          ) {
            throw error;
          }
          result = await cbtApi.getResult(attemptId, tokenRef.current);
        }
        if (!mountedRef.current || terminalRef.current) return;
        if (result.attemptId !== attemptId) throw safeSubmitError;

        if (!navigationRequestedRef.current) {
          navigationRequestedRef.current = true;
          await navigate(`/cbt/attempts/${attemptId}/result`);
        }
      } catch (error) {
        if (!mountedRef.current || terminalRef.current) return;
        if (handleExpired(error)) return;
        submitPromiseRef.current = null;
        submitLatchedRef.current = false;
        applyAction({ type: 'SUBMIT_FAILED', error: safeSubmitError });
      }
    })();

    submitPromiseRef.current = task;
    void task.finally(() => {
      if (submitPromiseRef.current === task) submitPromiseRef.current = null;
    });
    return task;
  }, [applyAction, attemptId, flushAllLanes, handleExpired, navigate]);

  const loadAttempt = useCallback(() => {
    if (loadInFlightRef.current !== null || terminalRef.current) return;
    if (mountedRef.current) setPhase('loading');

    const task = (async () => {
      try {
        const loaded = await cbtApi.getAttempt(attemptId, tokenRef.current);
        if (!mountedRef.current || terminalRef.current) return;
        if (loaded.id !== attemptId) {
          setPhase('error');
          return;
        }
        const next = createAttemptState(loaded);
        stateRef.current = next;
        setState(next);
        setPhase('ready');
      } catch (error) {
        if (!mountedRef.current || terminalRef.current) return;
        if (!handleExpired(error)) setPhase('error');
      }
    })();

    loadInFlightRef.current = task;
    void task.finally(() => {
      if (loadInFlightRef.current === task) loadInFlightRef.current = null;
    });
  }, [attemptId, handleExpired]);

  const retryLoad = useCallback(() => {
    loadAttempt();
  }, [loadAttempt]);

  useEffect(() => {
    mountedRef.current = true;
    if (!loadStartedRef.current) {
      loadStartedRef.current = true;
      loadAttempt();
    }

    return () => {
      mountedRef.current = false;
    };
  }, [loadAttempt]);

  return {
    phase,
    state,
    checkingQuestionIds,
    checkErrorQuestionIds,
    selectChoice,
    retrySave,
    checkQuestion,
    setActiveQuestion,
    submitAttempt,
    retryLoad,
  };
}
