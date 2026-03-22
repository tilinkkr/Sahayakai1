const AI_USAGE_STORAGE_PREFIX = 'sahayak-ai-usage-v1';
export const AI_USAGE_UPDATED_EVENT = 'sahayak-ai-usage-updated';

const resolveDailyLimit = () => {
  const configuredLimit = Number(process.env.REACT_APP_DAILY_AI_ACTION_LIMIT || '24');
  if (Number.isFinite(configuredLimit) && configuredLimit > 0) {
    return Math.floor(configuredLimit);
  }
  return 24;
};

const getLocalDateKey = () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = `${now.getMonth() + 1}`.padStart(2, '0');
  const day = `${now.getDate()}`.padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const normalizeTeacherName = (teacherName) => (
  teacherName?.trim().toLowerCase() || 'teacher'
);

const getStorageKey = (teacherName) => (
  `${AI_USAGE_STORAGE_PREFIX}:${normalizeTeacherName(teacherName)}`
);

const buildSnapshot = (teacherName, overrides = {}) => {
  const limit = resolveDailyLimit();
  const used = Math.max(0, Number(overrides.used) || 0);

  return {
    teacherName: teacherName?.trim() || 'teacher',
    date: overrides.date || getLocalDateKey(),
    used,
    limit,
    remaining: Math.max(limit - used, 0),
    entries: Array.isArray(overrides.entries) ? overrides.entries.slice(-40) : []
  };
};

const readStoredUsage = (teacherName) => {
  if (typeof window === 'undefined' || !window.localStorage) {
    return buildSnapshot(teacherName);
  }

  const storedValue = window.localStorage.getItem(getStorageKey(teacherName));
  if (!storedValue) {
    return buildSnapshot(teacherName);
  }

  try {
    const parsed = JSON.parse(storedValue);
    if (parsed?.date !== getLocalDateKey()) {
      return buildSnapshot(teacherName);
    }
    return buildSnapshot(teacherName, parsed);
  } catch (error) {
    return buildSnapshot(teacherName);
  }
};

const persistUsage = (teacherName, snapshot) => {
  if (typeof window === 'undefined' || !window.localStorage) {
    return snapshot;
  }

  const nextSnapshot = buildSnapshot(teacherName, snapshot);
  window.localStorage.setItem(getStorageKey(teacherName), JSON.stringify(nextSnapshot));
  window.dispatchEvent(new CustomEvent(AI_USAGE_UPDATED_EVENT, {
    detail: {
      teacherName: teacherName?.trim() || 'teacher',
      snapshot: nextSnapshot
    }
  }));
  return nextSnapshot;
};

export const getAiUsageSnapshot = (teacherName) => readStoredUsage(teacherName);

export const canUseAiAction = (teacherName, cost = 1) => {
  const normalizedCost = Math.max(1, Number(cost) || 1);
  const snapshot = getAiUsageSnapshot(teacherName);

  return {
    allowed: snapshot.used + normalizedCost <= snapshot.limit,
    snapshot,
    cost: normalizedCost
  };
};

export const recordAiAction = (teacherName, featureName, cost = 1) => {
  const normalizedCost = Math.max(1, Number(cost) || 1);
  const snapshot = getAiUsageSnapshot(teacherName);
  const nextUsed = Math.min(snapshot.limit, snapshot.used + normalizedCost);

  return persistUsage(teacherName, {
    ...snapshot,
    used: nextUsed,
    entries: [
      ...snapshot.entries,
      {
        featureName,
        cost: normalizedCost,
        timestamp: new Date().toISOString()
      }
    ]
  });
};
