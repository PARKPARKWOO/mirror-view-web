import { HttpResponse, http } from 'msw';
import { describe, expect, it } from 'vitest';

import {
  printableAnswerKeyContract,
  printableQuestionsOnlyContract,
} from '../fixtures/cbtFixtures';
import { server } from './server';

const API_BASE_URL = 'http://localhost:10000';
const PRINTABLE_SET_URL = `${API_BASE_URL}/api/v1/cbt/printable-sets/71`;
const PRINTABLE_PREVIEW_URL = `${PRINTABLE_SET_URL}/preview`;

describe('CBT printable set handlers', () => {
  it('returns only the set metadata from the printable metadata endpoint', async () => {
    const response = await fetch(PRINTABLE_SET_URL);

    const expectedMetadataEnvelope = {
      data: printableQuestionsOnlyContract.data.set,
      success: printableQuestionsOnlyContract.success,
    };

    expect(response.status).toBe(200);
    await expect(response.text()).resolves.toBe(JSON.stringify(expectedMetadataEnvelope));
  });

  it('uses the questions-only fixture as the canonical preview response', async () => {
    const response = await fetch(PRINTABLE_PREVIEW_URL);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(printableQuestionsOnlyContract);
  });

  it.each([
    `${PRINTABLE_SET_URL}?answerMode=SEPARATE_ANSWER_KEY`,
    `${PRINTABLE_PREVIEW_URL}?answerMode=ANSWER_AND_EXPLANATION`,
    `${PRINTABLE_SET_URL}?token=guest-token`,
    `${PRINTABLE_PREVIEW_URL}?x=1`,
  ])('rejects query parameters on printable GET requests: %s', async (url) => {
    const response = await fetch(url);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      success: false,
      code: 'CBT_VALIDATION_SCHEMA_INVALID',
    });
  });

  it('allows alternate preview modes only through a per-test handler override', async () => {
    server.use(
      http.get(PRINTABLE_PREVIEW_URL, () => HttpResponse.json(printableAnswerKeyContract)),
    );

    const response = await fetch(PRINTABLE_PREVIEW_URL);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(printableAnswerKeyContract);
  });
});
