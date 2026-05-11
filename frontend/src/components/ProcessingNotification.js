import React from 'react';

const variants = {
  info: {
    wrapper: 'border-sky-200 bg-sky-50/90 text-sky-900',
    icon: (
      <svg className="h-5 w-5 text-sky-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 16h-1v-4h-1m1-4h.01M12 21a9 9 0 100-18 9 9 0 000 18z" />
      </svg>
    )
  },
  success: {
    wrapper: 'border-emerald-200 bg-emerald-50/90 text-emerald-900',
    icon: (
      <svg className="h-5 w-5 text-emerald-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
      </svg>
    )
  },
  warning: {
    wrapper: 'border-amber-200 bg-amber-50/90 text-amber-900',
    icon: (
      <svg className="h-5 w-5 text-amber-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m8.66 2H3.34A1.34 1.34 0 012.2 14.97L10.86 3.3a1.34 1.34 0 012.28 0l8.66 11.67A1.34 1.34 0 0120.66 17z" />
      </svg>
    )
  },
  error: {
    wrapper: 'border-rose-200 bg-rose-50/90 text-rose-900',
    icon: (
      <svg className="h-5 w-5 text-rose-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4m0 4h.01M12 3l9 16H3l9-16z" />
      </svg>
    )
  }
};

const ProcessingNotification = ({
  status,
  message,
  details,
  type = 'info'
}) => {
  const variant = variants[type] || variants.info;

  return (
    <div className={`rounded-[20px] border px-4 py-4 shadow-[0_18px_32px_-28px_rgba(58,109,139,0.35)] ${variant.wrapper}`}>
      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-white/70">
          {variant.icon}
        </div>
        <div className="flex-1">
          <h3 className="text-base font-semibold">{status}</h3>
          <p className="mt-1 text-sm leading-6">{message}</p>
          {details && details.length > 0 && (
            <ul className="mt-3 space-y-2 text-sm leading-6">
              {details.map((detail, index) => (
                <li key={`${detail}-${index}`} className="flex items-start gap-2">
                  <span className="mt-2 h-1.5 w-1.5 rounded-full bg-current opacity-60" />
                  <span>{detail}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};

export default ProcessingNotification;
