import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

const ConnectionBanner = () => {
  const { t } = useTranslation();
  const [isOnline, setIsOnline] = useState(
    typeof navigator === 'undefined' ? true : navigator.onLine
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  if (isOnline) {
    return null;
  }

  return (
    <div className="px-4 pt-4">
      <div className="page-shell">
        <div className="flex items-start gap-3 rounded-[22px] border border-amber-200 bg-[rgba(255,249,235,0.96)] px-4 py-3 text-sm text-amber-900 shadow-[0_18px_32px_-28px_rgba(168,93,58,0.45)]">
          <svg className="mt-0.5 h-5 w-5 flex-shrink-0 text-amber-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M18.364 5.636a9 9 0 010 12.728M15.536 8.464a5 5 0 010 7.072M12 18h.01M8.464 15.536a5 5 0 010-7.072M5.636 18.364a9 9 0 010-12.728" />
          </svg>
          <div>
            <p className="font-semibold">{t('connectionBanner.title', 'You are offline.')}</p>
            <p className="mt-1 text-amber-800">
              {t(
                'connectionBanner.description',
                'Saved textbooks and earlier generated content can still open. Uploads and fresh AI generation will start working again once the connection returns.'
              )}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ConnectionBanner;
