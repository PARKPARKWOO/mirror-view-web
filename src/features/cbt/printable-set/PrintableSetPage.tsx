import '@fontsource/noto-sans-kr/400.css';
import '@fontsource/noto-sans-kr/700.css';

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Link, useParams } from 'react-router-dom';

import { ApiError } from '../../../app/api/apiError';
import { useAuthSession } from '../../../app/session/AuthSession';
import { cbtApi } from '../api/cbtApi';
import { CbtRouteIdError, parsePositiveCbtId } from '../api/cbtId';
import { CbtContractError, type PrintablePreview } from '../api/contracts';
import {
  guestSecretStore,
  type StoredGuestSecret,
} from '../session/guestSecretStore';
import { PrintDocument } from './PrintDocument';
import './print.css';

type BlockedReason =
  | 'expired'
  | 'invalid-token'
  | 'content-changed'
  | 'authentication-required'
  | 'forbidden'
  | 'not-found';

type PrintableLoadState =
  | { phase: 'loading'; ownerKey: string }
  | { phase: 'blocked'; ownerKey: string; reason: BlockedReason }
  | { phase: 'error'; ownerKey: string; invalidResponse: boolean }
  | {
      phase: 'ready';
      ownerKey: string;
      generation: number;
      preview: PrintablePreview;
      fontsReady: boolean;
      printing: boolean;
      imageError: boolean;
    };

interface PrintableLoadOperation {
  generation: number;
  printableSetId: number;
  ownerKey: string;
  controller: AbortController;
  secret: StoredGuestSecret | null;
  terminal: boolean;
}

type ParsedPrintableSetId =
  | { printableSetId: number; error: null }
  | { printableSetId: null; error: CbtRouteIdError };

function parsePrintableSetRouteId(rawId: string | undefined): ParsedPrintableSetId {
  try {
    return {
      printableSetId: parsePositiveCbtId(rawId, 'printableSetId'),
      error: null,
    };
  } catch (error) {
    if (error instanceof CbtRouteIdError) {
      return { printableSetId: null, error };
    }
    throw error;
  }
}

function fontReadiness(): Promise<void> {
  const fonts = document.fonts;
  if (fonts === undefined) return Promise.resolve();
  return Promise.resolve(fonts.ready).then(() => undefined);
}

function waitUntilLoaded(
  image: HTMLImageElement,
  signal: AbortSignal,
): Promise<'complete' | 'loaded'> {
  image.loading = 'eager';
  if (image.complete) return Promise.resolve('complete');

  return new Promise<'loaded'>((resolve, reject) => {
    const clean = () => {
      image.removeEventListener('load', onLoad);
      image.removeEventListener('error', onError);
      signal.removeEventListener('abort', onAbort);
    };
    const onLoad = () => {
      clean();
      resolve('loaded');
    };
    const onError = () => {
      clean();
      reject(new Error('PRINT_IMAGE_LOAD_FAILED'));
    };
    const onAbort = () => {
      clean();
      reject(new Error('PRINT_OPERATION_ABORTED'));
    };

    if (signal.aborted) {
      onAbort();
      return;
    }
    image.addEventListener('load', onLoad, { once: true });
    image.addEventListener('error', onError, { once: true });
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new Error('PRINT_OPERATION_ABORTED'));
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

async function waitForPrintImages(
  container: HTMLElement,
  signal: AbortSignal,
): Promise<void> {
  const images = Array.from(container.querySelectorAll('img'));
  await Promise.all(images.map(async (image) => {
    const readiness = await waitUntilLoaded(image, signal);
    if (typeof image.decode === 'function') {
      await abortable(image.decode(), signal);
      return;
    }
    if (readiness === 'loaded' || image.naturalWidth > 0) return;
    throw new Error('PRINT_IMAGE_NOT_DECODED');
  }));
}

function blockedContent(reason: BlockedReason) {
  switch (reason) {
    case 'expired':
      return {
        message: '인쇄 세트가 만료되었습니다.',
        linkLabel: '인쇄 세트 다시 만들기',
      };
    case 'invalid-token':
      return {
        message: '이 인쇄 세트의 접근 정보가 유효하지 않습니다.',
        linkLabel: '인쇄 세트 다시 만들기',
      };
    case 'content-changed':
      return {
        message: '문항 내용이 변경되어 이 세트를 인쇄할 수 없습니다.',
        linkLabel: '변경된 내용으로 다시 만들기',
      };
    case 'authentication-required':
      return {
        message: '이 인쇄 세트를 보려면 로그인이 필요합니다.',
        linkLabel: '인쇄 세트 다시 만들기',
      };
    case 'forbidden':
      return {
        message: '이 인쇄 세트에 접근할 수 없습니다.',
        linkLabel: '인쇄 세트 다시 만들기',
      };
    case 'not-found':
      return {
        message: '인쇄 세트를 찾을 수 없습니다.',
        linkLabel: '인쇄 세트 다시 만들기',
      };
  }
}

function PrintableSetContent({ printableSetId }: { printableSetId: number }) {
  const { status, user } = useAuthSession();
  const ownerKey = status === 'authenticated'
    ? `authenticated:${user?.id ?? 'missing'}`
    : status;
  const ownerKeyRef = useRef(ownerKey);
  const mountedRef = useRef(false);
  const generationRef = useRef(0);
  const operationRef = useRef<PrintableLoadOperation | null>(null);
  const documentRef = useRef<HTMLDivElement | null>(null);
  const [retrySequence, setRetrySequence] = useState(0);
  const [loadState, setLoadState] = useState<PrintableLoadState>({
    phase: 'loading',
    ownerKey,
  });
  ownerKeyRef.current = ownerKey;

  const ownsOperation = (operation: PrintableLoadOperation): boolean => (
    mountedRef.current &&
    operationRef.current === operation &&
    ownerKeyRef.current === operation.ownerKey &&
    !operation.terminal &&
    !operation.controller.signal.aborted
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      operationRef.current?.controller.abort();
      operationRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (status === 'checking') return;

    operationRef.current?.controller.abort();
    const operation: PrintableLoadOperation = {
      generation: generationRef.current + 1,
      printableSetId,
      ownerKey,
      controller: new AbortController(),
      secret: null,
      terminal: false,
    };
    generationRef.current = operation.generation;
    operationRef.current = operation;
    setLoadState({ phase: 'loading', ownerKey });

    const failWithError = (invalidResponse: boolean) => {
      if (!ownsOperation(operation)) return;
      operation.terminal = true;
      operation.controller.abort();
      setLoadState({ phase: 'error', ownerKey, invalidResponse });
    };

    const block = (reason: BlockedReason) => {
      if (!ownsOperation(operation)) return;
      operation.terminal = true;
      operation.controller.abort();
      setLoadState({ phase: 'blocked', ownerKey, reason });
    };

    void Promise.resolve().then(async () => {
      if (!ownsOperation(operation)) return;

      try {
        operation.secret = guestSecretStore.getPrintable(printableSetId);
      } catch {
        failWithError(false);
        return;
      }

      if (!ownsOperation(operation)) return;

      try {
        const value = await cbtApi.getPrintablePreview(
          printableSetId,
          operation.secret?.token,
          operation.controller.signal,
        );
        if (!ownsOperation(operation)) return;
        setLoadState({
          phase: 'ready',
          ownerKey,
          generation: operation.generation,
          preview: value,
          fontsReady: false,
          printing: false,
          imageError: false,
        });
      } catch (error) {
        if (!ownsOperation(operation)) return;

        if (
          error instanceof ApiError &&
          error.status === 410 &&
          error.code === 'CBT_PRINTABLE_SET_EXPIRED'
        ) {
          if (operation.secret !== null) {
            try {
              guestSecretStore.removePrintableIfMatches(printableSetId, operation.secret);
            } catch {
              // The server response remains authoritative even if local cleanup fails.
            }
          }
          block('expired');
          return;
        }

        if (
          error instanceof ApiError &&
          error.status === 403 &&
          error.code === 'CBT_PRINTABLE_TOKEN_INVALID'
        ) {
          if (operation.secret !== null) {
            try {
              guestSecretStore.removePrintableIfMatches(printableSetId, operation.secret);
            } catch {
              // The invalid-token state is still safe when local cleanup is unavailable.
            }
          }
          block('invalid-token');
          return;
        }

        if (
          error instanceof ApiError &&
          error.status === 409 &&
          error.code === 'CBT_PRINTABLE_SET_CONTENT_CHANGED'
        ) {
          block('content-changed');
          return;
        }

        if (error instanceof ApiError && error.status === 401) {
          block('authentication-required');
          return;
        }
        if (error instanceof ApiError && error.status === 403) {
          block('forbidden');
          return;
        }
        if (error instanceof ApiError && error.status === 404) {
          block('not-found');
          return;
        }

        failWithError(error instanceof CbtContractError);
      }
    });

    return () => {
      operation.controller.abort();
      if (operationRef.current === operation) operationRef.current = null;
    };
  }, [ownerKey, printableSetId, retrySequence, status]);

  const visibleLoadState: PrintableLoadState = loadState.ownerKey === ownerKey
    ? loadState
    : { phase: 'loading', ownerKey };

  useLayoutEffect(() => {
    if (visibleLoadState.phase !== 'ready') return;
    documentRef.current?.querySelectorAll('img').forEach((image) => {
      image.loading = 'eager';
    });
  }, [visibleLoadState]);

  useEffect(() => {
    if (
      visibleLoadState.phase !== 'ready' ||
      visibleLoadState.fontsReady
    ) {
      return;
    }
    const committedDocument = documentRef.current?.querySelector('.print-document');
    if (committedDocument === null || committedDocument === undefined) return;
    const operation = operationRef.current;
    if (
      operation === null ||
      operation.generation !== visibleLoadState.generation ||
      !ownsOperation(operation)
    ) {
      return;
    }

    let active = true;
    const failFontReadiness = () => {
      if (!active || !ownsOperation(operation)) return;
      operation.terminal = true;
      operation.controller.abort();
      setLoadState({ phase: 'error', ownerKey, invalidResponse: false });
    };

    let fonts: Promise<void>;
    try {
      fonts = fontReadiness();
    } catch {
      failFontReadiness();
      return;
    }

    void fonts.then(
      () => {
        if (!active || !ownsOperation(operation)) return;
        setLoadState((current) => {
          if (
            !active ||
            !ownsOperation(operation) ||
            current.phase !== 'ready' ||
            current.ownerKey !== ownerKey ||
            current.generation !== operation.generation
          ) {
            return current;
          }
          return { ...current, fontsReady: true };
        });
      },
      failFontReadiness,
    );

    return () => {
      active = false;
    };
  }, [ownerKey, visibleLoadState]);

  async function printDocument(): Promise<void> {
    if (
      visibleLoadState.phase !== 'ready' ||
      !visibleLoadState.fontsReady ||
      visibleLoadState.printing
    ) {
      return;
    }
    const operation = operationRef.current;
    const container = documentRef.current;
    if (operation === null || container === null || !ownsOperation(operation)) return;

    setLoadState({ ...visibleLoadState, printing: true, imageError: false });
    try {
      await waitForPrintImages(container, operation.controller.signal);
      if (!ownsOperation(operation)) return;
      window.print();
      if (ownsOperation(operation)) {
        setLoadState({ ...visibleLoadState, printing: false, imageError: false });
      }
    } catch {
      if (ownsOperation(operation)) {
        setLoadState({ ...visibleLoadState, printing: false, imageError: true });
      }
    }
  }

  if (status === 'checking' || visibleLoadState.phase === 'loading') {
    return (
      <main className="print-status-page">
        <p role="status">인쇄 세트를 불러오는 중입니다.</p>
      </main>
    );
  }

  if (visibleLoadState.phase === 'blocked') {
    const content = blockedContent(visibleLoadState.reason);
    return (
      <main className="print-status-page" aria-labelledby="print-blocked-title">
        <h1 id="print-blocked-title">인쇄 세트를 열 수 없습니다</h1>
        <p role="alert">{content.message}</p>
        <Link to="/cbt/print-builder">{content.linkLabel}</Link>
      </main>
    );
  }

  if (visibleLoadState.phase === 'error') {
    return (
      <main className="print-status-page" aria-labelledby="print-error-title">
        <h1 id="print-error-title">인쇄 세트를 열 수 없습니다</h1>
        <p role="alert">
          {visibleLoadState.invalidResponse
            ? '인쇄 세트 응답을 확인할 수 없습니다. 잠시 후 다시 시도해 주세요.'
            : '인쇄 세트를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.'}
        </p>
        <button type="button" onClick={() => setRetrySequence((value) => value + 1)}>
          다시 불러오기
        </button>
      </main>
    );
  }

  return (
    <main className="print-page">
      <div className="print-actions">
        <button
          type="button"
          disabled={!visibleLoadState.fontsReady || visibleLoadState.printing}
          onClick={() => void printDocument()}
        >
          {visibleLoadState.printing ? '인쇄 준비 중…' : '인쇄 / PDF로 저장'}
        </button>
      </div>
      {visibleLoadState.imageError ? (
        <p role="alert">이미지를 준비하지 못해 인쇄를 시작할 수 없습니다.</p>
      ) : null}
      <div ref={documentRef}>
        <PrintDocument preview={visibleLoadState.preview} />
      </div>
    </main>
  );
}

export function PrintableSetPage() {
  const { printableSetId: rawPrintableSetId } = useParams();
  const parsedId = useMemo(
    () => parsePrintableSetRouteId(rawPrintableSetId),
    [rawPrintableSetId],
  );

  if (parsedId.error !== null) {
    return (
      <main className="print-status-page">
        <p role="alert">잘못된 인쇄 주소입니다.</p>
      </main>
    );
  }

  return (
    <PrintableSetContent
      key={parsedId.printableSetId}
      printableSetId={parsedId.printableSetId}
    />
  );
}

export function PrintableSetRouteError() {
  return (
    <main className="print-status-page" aria-labelledby="print-route-error-title">
      <h1 id="print-route-error-title">인쇄 세트를 열 수 없습니다</h1>
      <p role="alert">인쇄 세트 응답을 안전하게 표시할 수 없습니다.</p>
      <Link to="/cbt/print-builder">인쇄 세트 다시 만들기</Link>
    </main>
  );
}
