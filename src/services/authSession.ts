// ============================================================================
// Bertuol Flow — In-Memory Session Token Store & Authenticated Fetch Helper
// Security: Session tokens are held strictly in JS memory (never in localStorage
// or sessionStorage). Persistence across page reloads relies on HttpOnly cookies.
// ============================================================================

let staffSessionToken: string | null = null;
let patientSessionToken: string | null = null;
let fetchInterceptorInstalled = false;

export function setStaffSessionToken(token: string | null | undefined): void {
  staffSessionToken = token && typeof token === 'string' ? token : null;
}

export function getStaffSessionToken(): string | null {
  return staffSessionToken;
}

export function clearStaffSessionToken(): void {
  staffSessionToken = null;
}

export function setPatientSessionToken(token: string | null | undefined): void {
  patientSessionToken = token && typeof token === 'string' ? token : null;
}

export function getPatientSessionToken(): string | null {
  return patientSessionToken;
}

export function clearPatientSessionToken(): void {
  patientSessionToken = null;
}

function resolveSameOriginApiPath(input: RequestInfo | URL): string | null {
  try {
    if (typeof input === 'string') {
      if (input.startsWith('/api/')) return input;
      if (typeof window !== 'undefined' && input.startsWith(window.location.origin + '/api/')) {
        return input.slice(window.location.origin.length);
      }
      return null;
    }
    if (input instanceof URL) {
      if (
        typeof window !== 'undefined' &&
        input.origin === window.location.origin &&
        input.pathname.startsWith('/api/')
      ) {
        return input.pathname + input.search;
      }
      return null;
    }
    if (typeof Request !== 'undefined' && input instanceof Request) {
      const parsed = new URL(
        input.url,
        typeof window !== 'undefined' ? window.location.origin : 'http://localhost'
      );
      if (
        typeof window !== 'undefined' &&
        parsed.origin === window.location.origin &&
        parsed.pathname.startsWith('/api/')
      ) {
        return parsed.pathname + parsed.search;
      }
    }
  } catch {
    return null;
  }
  return null;
}

function buildAuthenticatedInit(input: RequestInfo | URL, init?: RequestInit): RequestInit {
  const apiPath = resolveSameOriginApiPath(input);
  if (!apiPath) {
    return init || {};
  }

  const headers = new Headers(
    init?.headers ||
      (typeof Request !== 'undefined' && input instanceof Request ? input.headers : undefined)
  );

  if (!headers.has('X-Requested-With')) {
    headers.set('X-Requested-With', 'BertuolFlow');
  }

  if (!headers.has('Authorization')) {
    const isPatientRoute = apiPath.startsWith('/api/patient/');
    const token = isPatientRoute
      ? patientSessionToken || staffSessionToken
      : staffSessionToken || patientSessionToken;
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  return {
    ...init,
    headers,
    credentials: init?.credentials || 'include',
  };
}

/**
 * Direct authenticated fetch helper for same-origin `/api/*` endpoints.
 * Works reliably even in sandboxed runtimes where `window.fetch` is getter-only.
 */
export function authFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const nativeFetch =
    typeof window !== 'undefined' && typeof window.fetch === 'function'
      ? window.fetch.bind(window)
      : fetch;
  return nativeFetch(input, buildAuthenticatedInit(input, init));
}

/**
 * Best-effort global fetch wrapper for legacy same-origin `/api/*` calls.
 * Never throws in environments where `window.fetch` is non-writable or getter-only.
 */
export function installAuthFetchInterceptor(): void {
  if (typeof window === 'undefined' || fetchInterceptorInstalled) return;
  fetchInterceptorInstalled = true;

  try {
    const originalFetch = window.fetch.bind(window);
    const wrappedFetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const apiPath = resolveSameOriginApiPath(input);
      if (!apiPath) {
        return originalFetch(input, init);
      }
      return originalFetch(input, buildAuthenticatedInit(input, init));
    };

    const descriptor = Object.getOwnPropertyDescriptor(window, 'fetch');
    if (descriptor && descriptor.writable === false && !descriptor.set) {
      if (descriptor.configurable) {
        Object.defineProperty(window, 'fetch', {
          value: wrappedFetch,
          writable: true,
          configurable: true,
          enumerable: descriptor.enumerable ?? true,
        });
      }
      // If non-configurable and getter-only, silently skip monkey-patching; authFetch handles calls directly.
      return;
    }

    if (descriptor && descriptor.get && !descriptor.set) {
      if (descriptor.configurable) {
        Object.defineProperty(window, 'fetch', {
          value: wrappedFetch,
          writable: true,
          configurable: true,
          enumerable: descriptor.enumerable ?? true,
        });
      }
      return;
    }

    window.fetch = wrappedFetch;
  } catch {
    // Safe fallback for frozen/getter-only window.fetch sandboxes
  }
}
