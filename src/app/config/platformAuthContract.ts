type HttpMethod = 'GET' | 'POST' | 'PUT';

type WebOperationHeaders = Readonly<{
  methods: readonly HttpMethod[];
  paths: readonly string[];
  auth?: 'NONE' | 'OPTIONAL' | 'REQUIRED';
  client?: 'WEB_ONLY';
  required: readonly string[];
  optional: readonly string[];
  requiredWhenGuest?: readonly string[];
  webRequired: readonly ['X-XSRF-TOKEN'] | readonly [];
}>;

export const platformAuthContract = {
  csrfCookieName: 'XSRF-TOKEN',
  csrfHeaderName: 'X-XSRF-TOKEN',
  allowedWebOrigins: [
    'https://mirror-view.platformholder.site',
    'http://localhost:5173',
    'http://127.0.0.1:4173',
  ],
  logoutPath: '/api/v1/auth/token/revoke',
  kakaoAuthorizationPath: '/oauth2/authorization/4',
} as const;

export const webOperationHeaders = {
  publicCatalogRead: {
    methods: ['GET'],
    paths: [
      '/api/v1/cbt/exams',
      '/api/v1/cbt/exams/{examSlug}',
      '/api/v1/cbt/exams/{examSlug}/papers',
      '/api/v1/cbt/papers/{paperId}',
    ],
    required: [],
    optional: [],
    webRequired: [],
  },
  publicQuestionPreviewRead: {
    methods: ['GET'],
    paths: ['/api/v1/cbt/questions'],
    auth: 'NONE',
    client: 'WEB_ONLY',
    required: [],
    optional: [],
    webRequired: [],
  },
  publicAssetRead: {
    methods: ['GET'],
    paths: ['/api/v1/cbt/assets/{assetId}'],
    auth: 'NONE',
    required: [],
    optional: [],
    webRequired: [],
  },
  attemptCreate: {
    methods: ['POST'],
    paths: ['/api/v1/cbt/attempts'],
    auth: 'OPTIONAL',
    required: ['Idempotency-Key'],
    optional: [],
    webRequired: ['X-XSRF-TOKEN'],
  },
  guestAttemptRead: {
    methods: ['GET'],
    paths: ['/api/v1/cbt/attempts/{id}', '/api/v1/cbt/attempts/{id}/result'],
    auth: 'OPTIONAL',
    required: [],
    optional: [],
    requiredWhenGuest: ['X-CBT-Attempt-Token'],
    webRequired: [],
  },
  guestAttemptSaveCheckSubmit: {
    methods: ['PUT', 'POST'],
    paths: [
      '/api/v1/cbt/attempts/{id}/answers/{attemptQuestionId}',
      '/api/v1/cbt/attempts/{id}/answers/{attemptQuestionId}/check',
      '/api/v1/cbt/attempts/{id}/submit',
    ],
    auth: 'OPTIONAL',
    required: [],
    optional: [],
    requiredWhenGuest: ['X-CBT-Attempt-Token'],
    webRequired: ['X-XSRF-TOKEN'],
  },
  attemptClaim: {
    methods: ['POST'],
    paths: ['/api/v1/cbt/attempts/{id}/claim'],
    auth: 'REQUIRED',
    required: ['Idempotency-Key'],
    optional: ['X-CBT-Attempt-Token'],
    webRequired: ['X-XSRF-TOKEN'],
  },
  userRead: {
    methods: ['GET'],
    paths: ['/api/v1/cbt/me/attempts', '/api/v1/cbt/me/wrong-answers'],
    auth: 'REQUIRED',
    required: [],
    optional: [],
    webRequired: [],
  },
  wrongAnswerResolve: {
    methods: ['POST'],
    paths: ['/api/v1/cbt/me/wrong-answers/{questionId}/resolve'],
    auth: 'REQUIRED',
    required: [],
    optional: [],
    webRequired: ['X-XSRF-TOKEN'],
  },
  wrongAnswerRetry: {
    methods: ['POST'],
    paths: ['/api/v1/cbt/me/wrong-answers/retry-attempt'],
    auth: 'REQUIRED',
    required: ['Idempotency-Key'],
    optional: [],
    webRequired: ['X-XSRF-TOKEN'],
  },
  publicPrintableCreate: {
    methods: ['POST'],
    paths: ['/api/v1/cbt/printable-sets'],
    auth: 'OPTIONAL',
    client: 'WEB_ONLY',
    required: ['Idempotency-Key'],
    optional: [],
    webRequired: ['X-XSRF-TOKEN'],
  },
  wrongPrintableCreate: {
    methods: ['POST'],
    paths: ['/api/v1/cbt/me/wrong-answers/printable-set'],
    auth: 'REQUIRED',
    client: 'WEB_ONLY',
    required: ['Idempotency-Key'],
    optional: [],
    webRequired: ['X-XSRF-TOKEN'],
  },
  guestPrintableRead: {
    methods: ['GET'],
    paths: ['/api/v1/cbt/printable-sets/{id}', '/api/v1/cbt/printable-sets/{id}/preview'],
    auth: 'OPTIONAL',
    client: 'WEB_ONLY',
    required: [],
    optional: [],
    requiredWhenGuest: ['X-CBT-Printable-Token'],
    webRequired: [],
  },
} as const satisfies Record<string, WebOperationHeaders>;

type WebRequestHeaderName =
  | 'Idempotency-Key'
  | 'X-CBT-Attempt-Token'
  | 'X-CBT-Printable-Token'
  | 'X-XSRF-TOKEN';

const webRequestHeaderNames = new Set<WebRequestHeaderName>([
  'Idempotency-Key',
  'X-CBT-Attempt-Token',
  'X-CBT-Printable-Token',
  'X-XSRF-TOKEN',
]);

export type WebOperationName = keyof typeof webOperationHeaders;

export function projectWebRequestHeaders(
  operationName: WebOperationName,
  values: Readonly<Partial<Record<WebRequestHeaderName, string>>>,
): Readonly<Partial<Record<WebRequestHeaderName, string>>> {
  const operation: WebOperationHeaders = webOperationHeaders[operationName];
  const acceptedNames = [
    ...operation.required,
    ...operation.optional,
    ...(operation.requiredWhenGuest ?? []),
    ...operation.webRequired,
  ].filter((name): name is WebRequestHeaderName => webRequestHeaderNames.has(name as WebRequestHeaderName));

  return Object.fromEntries(
    acceptedNames.flatMap((name) => {
      const value = values[name];
      return value === undefined ? [] : [[name, value]];
    }),
  ) as Partial<Record<WebRequestHeaderName, string>>;
}
