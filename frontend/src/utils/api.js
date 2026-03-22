const CACHE_PREFIX = 'sahayak-ai-cache-v1';
const ACTIVE_API_BASE_STORAGE_KEY = 'sahayak-ai-active-api-base';

const defaultApiBaseUrl = (() => {
  if (process.env.REACT_APP_API_BASE_URL) {
    return process.env.REACT_APP_API_BASE_URL;
  }

  if (typeof window !== 'undefined') {
    return `${window.location.protocol}//${window.location.hostname}:8000`;
  }

  return 'http://127.0.0.1:8000';
})();

export const API_BASE_URL = defaultApiBaseUrl;

let activeApiBaseUrl = (() => {
  if (typeof window === 'undefined' || !window.localStorage) {
    return defaultApiBaseUrl;
  }

  return window.localStorage.getItem(ACTIVE_API_BASE_STORAGE_KEY) || defaultApiBaseUrl;
})();

const getCacheStorageKey = (cacheKey) => `${CACHE_PREFIX}:${cacheKey}`;

const persistActiveApiBaseUrl = (nextBaseUrl) => {
  activeApiBaseUrl = nextBaseUrl;

  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }

  try {
    window.localStorage.setItem(ACTIVE_API_BASE_STORAGE_KEY, nextBaseUrl);
  } catch (error) {
    console.warn('Unable to persist API base URL:', error);
  }
};

const buildApiBaseCandidates = () => {
  const candidates = [];
  const addCandidate = (value) => {
    if (value && !candidates.includes(value)) {
      candidates.push(value);
    }
  };

  addCandidate(activeApiBaseUrl);
  addCandidate(defaultApiBaseUrl);

  if (typeof window !== 'undefined') {
    addCandidate(`${window.location.protocol}//${window.location.hostname}:8000`);
    addCandidate(`${window.location.protocol}//127.0.0.1:8000`);
    addCandidate(`${window.location.protocol}//localhost:8000`);
  } else {
    addCandidate('http://127.0.0.1:8000');
    addCandidate('http://localhost:8000');
  }

  return candidates;
};

const safeParse = (value) => {
  try {
    return JSON.parse(value);
  } catch (error) {
    return null;
  }
};

const flattenErrorMessage = (value) => {
  if (value == null) {
    return '';
  }

  if (typeof value === 'string') {
    return value.trim();
  }

  if (Array.isArray(value)) {
    return value.map(flattenErrorMessage).filter(Boolean).join('; ');
  }

  if (typeof value === 'object') {
    const preferredMessage = flattenErrorMessage(value.detail || value.message || value.error);
    if (preferredMessage) {
      return preferredMessage;
    }

    return Object.entries(value)
      .map(([key, nestedValue]) => {
        const nestedMessage = flattenErrorMessage(nestedValue);
        return nestedMessage ? `${key}: ${nestedMessage}` : '';
      })
      .filter(Boolean)
      .join('; ');
  }

  return String(value);
};

const getErrorMessage = (response, payload) => {
  const message = flattenErrorMessage(payload);
  if (message) {
    return message;
  }
  return `Request failed with status ${response.status}`;
};

export const apiUrl = (path, baseUrl = activeApiBaseUrl || defaultApiBaseUrl) => (
  path.startsWith('http://') || path.startsWith('https://')
    ? path
    : `${baseUrl}${path}`
);

const isNetworkFetchError = (error) => (
  error instanceof TypeError ||
  /failed to fetch|networkerror|load failed|network request failed/i.test(String(error))
);

export const apiFetch = async (path, options = {}) => {
  if (path.startsWith('http://') || path.startsWith('https://')) {
    return fetch(path, options);
  }

  const candidates = buildApiBaseCandidates();
  let lastError = null;

  for (const baseUrl of candidates) {
    try {
      const response = await fetch(apiUrl(path, baseUrl), options);
      persistActiveApiBaseUrl(baseUrl);
      return response;
    } catch (error) {
      lastError = error;
      if (!isNetworkFetchError(error)) {
        throw error;
      }
    }
  }

  throw lastError || new TypeError('Failed to reach the backend API.');
};

export const ensureApiBaseUrl = async () => {
  const response = await apiFetch('/health', {
    headers: {
      accept: 'application/json'
    }
  });

  if (!response.ok) {
    throw new Error(`Backend health check failed with status ${response.status}`);
  }

  return activeApiBaseUrl;
};

export const readCachedJson = (cacheKey) => {
  if (typeof window === 'undefined' || !window.localStorage || !cacheKey) {
    return null;
  }

  const cachedValue = window.localStorage.getItem(getCacheStorageKey(cacheKey));
  if (!cachedValue) {
    return null;
  }

  const parsed = safeParse(cachedValue);
  return parsed?.data ?? null;
};

export const writeCachedJson = (cacheKey, data) => {
  if (typeof window === 'undefined' || !window.localStorage || !cacheKey) {
    return;
  }

  try {
    window.localStorage.setItem(
      getCacheStorageKey(cacheKey),
      JSON.stringify({
        savedAt: new Date().toISOString(),
        data
      })
    );
  } catch (error) {
    console.warn('Unable to cache API response locally:', error);
  }
};

export const fetchJsonWithCache = async (path, options = {}) => {
  const {
    cacheKey,
    preferCache = true,
    ...fetchOptions
  } = options;

  if (preferCache && typeof navigator !== 'undefined' && !navigator.onLine && cacheKey) {
    const cached = readCachedJson(cacheKey);
    if (cached !== null) {
      return { data: cached, fromCache: true };
    }
  }

  try {
    const response = await apiFetch(path, fetchOptions);
    const contentType = response.headers.get('content-type') || '';
    const payload = contentType.includes('application/json')
      ? await response.json()
      : await response.text();

    if (!response.ok) {
      throw new Error(getErrorMessage(response, payload));
    }

    if (cacheKey) {
      writeCachedJson(cacheKey, payload);
    }

    return { data: payload, fromCache: false };
  } catch (error) {
    if (cacheKey) {
      const cached = readCachedJson(cacheKey);
      if (cached !== null) {
        return { data: cached, fromCache: true };
      }
    }
    throw error;
  }
};

export const buildChapterCacheKey = (chapterId, featureName, variant = 'default') =>
  `chapter:${chapterId}:${featureName}:${variant}`;
