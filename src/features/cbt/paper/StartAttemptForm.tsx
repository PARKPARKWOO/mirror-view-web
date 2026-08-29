import { useState, type FormEvent } from 'react';

import type { AttemptMode } from '../api/contracts';

export interface StartAttemptRequest {
  paperId: number;
  mode: AttemptMode;
}

interface StartAttemptFormProps {
  paperId: number;
  practiceAvailable: boolean;
  examAvailable: boolean;
  onStart(request: StartAttemptRequest): void;
}

export function StartAttemptForm({
  paperId,
  practiceAvailable,
  examAvailable,
  onStart,
}: StartAttemptFormProps) {
  const [mode, setMode] = useState<AttemptMode | null>(
    practiceAvailable ? 'PRACTICE' : examAvailable ? 'EXAM' : null,
  );

  if (!practiceAvailable && !examAvailable) {
    return <p role="status">시작 가능한 풀이 모드가 없습니다.</p>;
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (mode !== null) {
      onStart({ paperId, mode });
    }
  };

  return (
    <form aria-label="풀이 모드 선택" onSubmit={handleSubmit}>
      <fieldset>
        <legend>풀이 모드</legend>
        {practiceAvailable ? (
          <label>
            <input
              type="radio"
              name="attempt-mode"
              value="PRACTICE"
              checked={mode === 'PRACTICE'}
              onChange={() => setMode('PRACTICE')}
            />
            연습 모드
          </label>
        ) : null}
        {examAvailable ? (
          <label>
            <input
              type="radio"
              name="attempt-mode"
              value="EXAM"
              checked={mode === 'EXAM'}
              onChange={() => setMode('EXAM')}
            />
            시험 모드
          </label>
        ) : null}
      </fieldset>
      <button type="submit">선택한 모드로 시작</button>
    </form>
  );
}
