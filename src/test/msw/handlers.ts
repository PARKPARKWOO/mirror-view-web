import { HttpResponse, http } from 'msw';

import {
  attemptClaimContract,
  attemptDetailContract,
  attemptHistoryContract,
  attemptResultContract,
  catalogExamDetailContract,
  catalogExamsContract,
  catalogPaperDetailContract,
  catalogPapersContract,
  catalogQuestionPreviewContract,
  guestAttemptCreateContract,
  guestPrintableCreateContract,
  practiceCheckContract,
  printableAnswerKeyContract,
  printableExplanationsContract,
  printableQuestionsOnlyContract,
  savedAnswerContract,
  wrongAnswerContract,
  wrongRetryContract,
} from '../fixtures/cbtFixtures';

const API_BASE_URL = 'http://localhost:10000';

export const cbtHandlers = [
  http.get(`${API_BASE_URL}/api/v1/cbt/exams`, () => HttpResponse.json(catalogExamsContract)),
  http.get(`${API_BASE_URL}/api/v1/cbt/exams/:examSlug`, () =>
    HttpResponse.json(catalogExamDetailContract),
  ),
  http.get(`${API_BASE_URL}/api/v1/cbt/exams/:examSlug/papers`, () =>
    HttpResponse.json(catalogPapersContract),
  ),
  http.get(`${API_BASE_URL}/api/v1/cbt/papers/:paperId`, () =>
    HttpResponse.json(catalogPaperDetailContract),
  ),
  http.get(`${API_BASE_URL}/api/v1/cbt/questions`, () =>
    HttpResponse.json(catalogQuestionPreviewContract),
  ),
  http.post(`${API_BASE_URL}/api/v1/cbt/attempts`, () =>
    HttpResponse.json(guestAttemptCreateContract),
  ),
  http.get(`${API_BASE_URL}/api/v1/cbt/attempts/:attemptId`, () =>
    HttpResponse.json(attemptDetailContract),
  ),
  http.put(`${API_BASE_URL}/api/v1/cbt/attempts/:attemptId/answers/:attemptQuestionId`, () =>
    HttpResponse.json(savedAnswerContract),
  ),
  http.post(
    `${API_BASE_URL}/api/v1/cbt/attempts/:attemptId/answers/:attemptQuestionId/check`,
    () => HttpResponse.json(practiceCheckContract),
  ),
  http.post(`${API_BASE_URL}/api/v1/cbt/attempts/:attemptId/submit`, () =>
    HttpResponse.json(attemptResultContract),
  ),
  http.get(`${API_BASE_URL}/api/v1/cbt/attempts/:attemptId/result`, () =>
    HttpResponse.json(attemptResultContract),
  ),
  http.post(`${API_BASE_URL}/api/v1/cbt/attempts/:attemptId/claim`, () =>
    HttpResponse.json(attemptClaimContract),
  ),
  http.get(`${API_BASE_URL}/api/v1/cbt/me/attempts`, () =>
    HttpResponse.json(attemptHistoryContract),
  ),
  http.get(`${API_BASE_URL}/api/v1/cbt/me/wrong-answers`, () =>
    HttpResponse.json(wrongAnswerContract),
  ),
  http.post(`${API_BASE_URL}/api/v1/cbt/me/wrong-answers/retry-attempt`, () =>
    HttpResponse.json(wrongRetryContract),
  ),
  http.post(`${API_BASE_URL}/api/v1/cbt/printable-sets`, () =>
    HttpResponse.json(guestPrintableCreateContract),
  ),
  http.get(`${API_BASE_URL}/api/v1/cbt/printable-sets/:printableSetId`, () =>
    HttpResponse.json(printableQuestionsOnlyContract),
  ),
  http.get(`${API_BASE_URL}/api/v1/cbt/printable-sets/:printableSetId/preview`, ({ request }) => {
    const answerMode = new URL(request.url).searchParams.get('answerMode');
    if (answerMode === 'SEPARATE_ANSWER_KEY') return HttpResponse.json(printableAnswerKeyContract);
    if (answerMode === 'ANSWER_AND_EXPLANATION') {
      return HttpResponse.json(printableExplanationsContract);
    }
    return HttpResponse.json(printableQuestionsOnlyContract);
  }),
];
