import type { Page, Request, Route } from '@playwright/test';

export type ScenarioMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export type ScenarioBodyExpectation =
  | { kind: 'none' }
  | { kind: 'json'; matches(value: unknown): boolean };

export interface ScenarioHeaderExpectation {
  attemptToken?: string;
  printableToken?: string;
  idempotencyKey?: 'required';
  jsonContent?: boolean;
}

export type ScenarioResponse =
  | { kind: 'json'; body: unknown; status: number }
  | { kind: 'binary'; body: string; contentType: string; status: number };

export interface CbtScenarioRoute {
  id: string;
  method: ScenarioMethod;
  path: string;
  query?: string;
  body?: ScenarioBodyExpectation;
  headers?: ScenarioHeaderExpectation;
  response: ScenarioResponse;
  minCalls?: number;
  maxCalls?: number;
}

export interface SanitizedScenarioEvent {
  routeId: string;
  outcome: 'fulfilled' | 'rejected';
}

export interface CbtScenarioState {
  count(routeId: string): number;
  externalRequestCount(): number;
  rejectedRequestCount(): number;
  browserErrorCount(): number;
  pageErrorCount(): number;
  consoleErrorCount(): number;
  events(): readonly SanitizedScenarioEvent[];
  assertSatisfied(): void;
}

export const noBody: ScenarioBodyExpectation = { kind: 'none' };

const APP_ORIGIN = 'http://127.0.0.1:4173';
const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._:-]{20,128}$/;
const GENERIC_REJECTION = JSON.stringify({
  success: false,
  code: 'E2E_ROUTE_REJECTED',
  message: 'Scenario request rejected.',
});

function diagnosticRouteId(routeId: string): string {
  const sanitized = routeId.replace(/[^A-Za-z0-9._:-]/g, '_').slice(0, 64);
  return sanitized === '' ? 'unknown-route' : sanitized;
}

function sameJson(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    return (
      Array.isArray(left) &&
      Array.isArray(right) &&
      left.length === right.length &&
      left.every((item, index) => sameJson(item, right[index]))
    );
  }
  if (
    left === null ||
    right === null ||
    typeof left !== 'object' ||
    typeof right !== 'object'
  ) {
    return false;
  }
  const leftRecord = left as Record<string, unknown>;
  const rightRecord = right as Record<string, unknown>;
  const leftKeys = Object.keys(leftRecord).sort();
  const rightKeys = Object.keys(rightRecord).sort();
  return (
    leftKeys.length === rightKeys.length &&
    leftKeys.every(
      (key, index) =>
        key === rightKeys[index] && sameJson(leftRecord[key], rightRecord[key]),
    )
  );
}

export function exactJsonBody(expected: unknown): ScenarioBodyExpectation {
  return {
    kind: 'json',
    matches: (value) => sameJson(value, expected),
  };
}

export function canonicalJson(body: unknown, status = 200): ScenarioResponse {
  return { kind: 'json', body, status };
}

export function binaryResponse(
  contentType: string,
  base64: string,
  status = 200,
): ScenarioResponse {
  return { kind: 'binary', body: base64, contentType, status };
}

export function anonymousSessionRoute(): CbtScenarioRoute {
  return {
    id: 'session-anonymous',
    method: 'GET',
    path: '/api/v1/users/me',
    response: canonicalJson(
      { success: false, code: 'UNAUTHORIZED', message: 'Authentication required.' },
      401,
    ),
  };
}

function maxCallsFor(route: CbtScenarioRoute): number {
  return route.maxCalls ?? 1;
}

function minCallsFor(route: CbtScenarioRoute): number {
  return route.minCalls ?? maxCallsFor(route);
}

function parseJsonBody(request: Request): unknown | typeof INVALID_BODY {
  const text = request.postData();
  if (text === null || text === '') return INVALID_BODY;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return INVALID_BODY;
  }
}

const INVALID_BODY = Symbol('INVALID_BODY');

function bodyMatches(request: Request, expectation: ScenarioBodyExpectation): boolean {
  const text = request.postData();
  if (expectation.kind === 'none') return text === null || text === '';
  const body = parseJsonBody(request);
  return body !== INVALID_BODY && expectation.matches(body);
}

function headersMatch(request: Request, expectation: ScenarioHeaderExpectation): boolean {
  const headers = request.headers();
  const attemptToken = headers['x-cbt-attempt-token'];
  const printableToken = headers['x-cbt-printable-token'];
  const idempotencyKey = headers['idempotency-key'];
  const contentType = headers['content-type'];

  if (
    (expectation.attemptToken === undefined
      ? attemptToken !== undefined
      : attemptToken !== expectation.attemptToken) ||
    (expectation.printableToken === undefined
      ? printableToken !== undefined
      : printableToken !== expectation.printableToken) ||
    (expectation.idempotencyKey === undefined
      ? idempotencyKey !== undefined
      : idempotencyKey === undefined || !IDEMPOTENCY_KEY_PATTERN.test(idempotencyKey)) ||
    (expectation.jsonContent === true
      ? contentType === undefined || !/^application\/json(?:;|$)/i.test(contentType)
      : contentType !== undefined)
  ) {
    return false;
  }

  return (
    headers.authorization === undefined &&
    headers['x-cbt-installation-id'] === undefined &&
    headers['x-xsrf-token'] === undefined
  );
}

async function rejectRoute(route: Route): Promise<void> {
  await route.fulfill({
    status: 400,
    contentType: 'application/json',
    body: GENERIC_REJECTION,
  });
}

async function fulfillScenarioRoute(route: Route, response: ScenarioResponse): Promise<void> {
  if (response.kind === 'binary') {
    await route.fulfill({
      status: response.status,
      contentType: response.contentType,
      body: Buffer.from(response.body, 'base64'),
    });
    return;
  }
  await route.fulfill({
    status: response.status,
    contentType: 'application/json',
    body: JSON.stringify(response.body),
  });
}

export async function installCbtScenario(
  page: Page,
  routes: readonly CbtScenarioRoute[],
): Promise<CbtScenarioState> {
  if (
    new Set(routes.map((route) => route.id)).size !== routes.length ||
    routes.some(
      (route) =>
        !route.path.startsWith('/api/v1/') ||
        route.path.includes('?') ||
        minCallsFor(route) < 0 ||
        maxCallsFor(route) < minCallsFor(route),
    )
  ) {
    throw new Error('E2E_SCENARIO_INVALID');
  }

  const counts = new Map(routes.map((route) => [route.id, 0]));
  const sanitizedEvents: SanitizedScenarioEvent[] = [];
  let externalRequests = 0;
  let rejectedRequests = 0;
  let pageErrors = 0;
  let consoleErrors = 0;
  let expectedUnauthorizedDiagnostics = 0;

  page.on('pageerror', () => {
    pageErrors += 1;
  });
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    if (
      expectedUnauthorizedDiagnostics > 0 &&
      /^Failed to load resource: the server responded with a status of 401\b/.test(
        message.text(),
      )
    ) {
      expectedUnauthorizedDiagnostics -= 1;
      return;
    }
    consoleErrors += 1;
  });

  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === APP_ORIGIN || url.protocol === 'data:' || url.protocol === 'blob:') {
      await route.fallback();
      return;
    }
    externalRequests += 1;
    await route.abort('blockedbyclient');
  });

  await page.routeWebSocket(/.*/, async (socket) => {
    const url = new URL(socket.url());
    const queryKeys = [...url.searchParams.keys()];
    const isViteSocket =
      url.protocol === 'ws:' &&
      url.hostname === '127.0.0.1' &&
      url.port === '4173' &&
      url.pathname === '/' &&
      queryKeys.length === 1 &&
      queryKeys[0] === 'token' &&
      (url.searchParams.get('token')?.length ?? 0) > 0 &&
      socket.protocols().length === 1 &&
      socket.protocols()[0] === 'vite-hmr';

    if (isViteSocket) {
      socket.connectToServer();
      return;
    }

    externalRequests += 1;
    await socket.close({ code: 1008, reason: 'E2E_WS_REJECTED' });
  });

  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    try {
      const url = new URL(request.url());
      if (url.origin !== APP_ORIGIN) {
        externalRequests += 1;
        rejectedRequests += 1;
        sanitizedEvents.push({ routeId: 'external-api', outcome: 'rejected' });
        await route.abort('blockedbyclient');
        return;
      }

      const candidates = routes.filter(
        (candidate) =>
          candidate.method === request.method() &&
          candidate.path === url.pathname &&
          (counts.get(candidate.id) ?? 0) < maxCallsFor(candidate),
      );
      const matched = candidates.find(
        (candidate) =>
          url.search === (candidate.query ?? '') &&
          bodyMatches(request, candidate.body ?? noBody) &&
          headersMatch(request, candidate.headers ?? {}),
      );

      if (matched === undefined) {
        rejectedRequests += 1;
        const rejectionId =
          candidates.length === 0
            ? 'unmatched-api-route'
            : candidates.some((candidate) => url.search !== (candidate.query ?? ''))
              ? 'unmatched-api-query'
              : candidates.some(
                    (candidate) =>
                      !bodyMatches(request, candidate.body ?? noBody),
                  )
                ? 'unmatched-api-body'
                : 'unmatched-api-headers';
        sanitizedEvents.push({ routeId: rejectionId, outcome: 'rejected' });
        await rejectRoute(route);
        return;
      }

      counts.set(matched.id, (counts.get(matched.id) ?? 0) + 1);
      sanitizedEvents.push({ routeId: matched.id, outcome: 'fulfilled' });
      if (matched.id === 'session-anonymous' && matched.response.status === 401) {
        expectedUnauthorizedDiagnostics += 1;
      }
      await fulfillScenarioRoute(route, matched.response);
    } catch {
      rejectedRequests += 1;
      sanitizedEvents.push({ routeId: 'router-error', outcome: 'rejected' });
      await rejectRoute(route);
    }
  });

  return {
    count: (routeId) => counts.get(routeId) ?? 0,
    externalRequestCount: () => externalRequests,
    rejectedRequestCount: () => rejectedRequests,
    browserErrorCount: () => pageErrors + consoleErrors,
    pageErrorCount: () => pageErrors,
    consoleErrorCount: () => consoleErrors,
    events: () => [...sanitizedEvents],
    assertSatisfied: () => {
      const incomplete = routes.flatMap((route) => {
        const count = counts.get(route.id) ?? 0;
        const minimum = minCallsFor(route);
        const maximum = maxCallsFor(route);
        return count < minimum || count > maximum
          ? [`${diagnosticRouteId(route.id)}:${count}/${minimum}-${maximum}`]
          : [];
      });
      const rejectedCounts = new Map<string, number>();
      for (const event of sanitizedEvents) {
        if (event.outcome !== 'rejected') continue;
        const routeId = diagnosticRouteId(event.routeId);
        rejectedCounts.set(routeId, (rejectedCounts.get(routeId) ?? 0) + 1);
      }
      const rejected = [...rejectedCounts.entries()]
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([routeId, count]) => `${routeId}:${count}`);
      if (
        incomplete.length !== 0 ||
        rejectedRequests !== 0 ||
        externalRequests !== 0 ||
        pageErrors !== 0 ||
        consoleErrors !== 0
      ) {
        throw new Error(
          [
            'E2E_SCENARIO_UNSATISFIED',
            `incomplete=${incomplete.join(',') || 'none'}`,
            `rejected=${rejected.join(',') || 'none'}`,
            `external=${externalRequests}`,
            `pageErrors=${pageErrors}`,
            `consoleErrors=${consoleErrors}`,
          ].join(' '),
        );
      }
    },
  };
}
