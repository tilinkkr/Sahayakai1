import React from 'react';

const RuralClassroomIllustration = ({ className = '' }) => (
  <svg
    viewBox="0 0 640 520"
    className={className}
    role="img"
    aria-label="Illustration of a rural classroom with a teacher and students"
  >
    <defs>
      <linearGradient id="sky" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stopColor="#f7efe0" />
        <stop offset="100%" stopColor="#d9efe7" />
      </linearGradient>
      <linearGradient id="ground" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stopColor="#9dc6a5" />
        <stop offset="100%" stopColor="#6f9f78" />
      </linearGradient>
      <linearGradient id="wall" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#fffdf8" />
        <stop offset="100%" stopColor="#efe3c5" />
      </linearGradient>
      <linearGradient id="roof" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stopColor="#c97d52" />
        <stop offset="100%" stopColor="#b46840" />
      </linearGradient>
    </defs>

    <rect width="640" height="520" rx="36" fill="url(#sky)" />
    <circle cx="104" cy="92" r="38" fill="#f1c76d" opacity="0.95" />
    <path d="M0 394C90 338 162 330 230 356s120 56 188 38c53-13 113-56 222-34v160H0V394z" fill="url(#ground)" />

    <path d="M98 150h364l46 44H54l44-44z" fill="url(#roof)" />
    <rect x="88" y="186" width="384" height="186" rx="18" fill="url(#wall)" stroke="#d7c49d" strokeWidth="4" />
    <rect x="110" y="210" width="176" height="120" rx="14" fill="#f2f7fb" stroke="#a8c6d6" strokeWidth="4" />
    <path d="M198 210v120" stroke="#a8c6d6" strokeWidth="4" />
    <path d="M110 270h176" stroke="#a8c6d6" strokeWidth="4" />
    <rect x="318" y="214" width="122" height="92" rx="12" fill="#4e8b77" />
    <line x1="338" y1="244" x2="418" y2="244" stroke="#f6f2e7" strokeWidth="5" strokeLinecap="round" />
    <line x1="338" y1="268" x2="398" y2="268" stroke="#f6f2e7" strokeWidth="5" strokeLinecap="round" />
    <circle cx="420" cy="234" r="10" fill="#f1c76d" />

    <rect x="132" y="350" width="300" height="18" rx="9" fill="#a76540" />
    <rect x="146" y="364" width="18" height="58" rx="8" fill="#8d5839" />
    <rect x="398" y="364" width="18" height="58" rx="8" fill="#8d5839" />

    <ellipse cx="325" cy="328" rx="42" ry="18" fill="#dba46d" opacity="0.45" />
    <circle cx="326" cy="264" r="28" fill="#d88962" />
    <rect x="300" y="292" width="52" height="74" rx="22" fill="#2e7a7e" />
    <rect x="288" y="304" width="16" height="54" rx="8" fill="#d88962" />
    <rect x="348" y="304" width="16" height="54" rx="8" fill="#d88962" />
    <rect x="307" y="362" width="16" height="58" rx="8" fill="#7c5a4c" />
    <rect x="331" y="362" width="16" height="58" rx="8" fill="#7c5a4c" />
    <path d="M298 250c8-24 44-33 61-8 5 7 6 15 5 22-10-8-19-12-34-11-13 1-21 4-32 12-3-7-3-10 0-15z" fill="#67473d" />
    <rect x="362" y="286" width="54" height="10" rx="5" transform="rotate(-18 362 286)" fill="#f5c05d" />

    <ellipse cx="228" cy="382" rx="48" ry="18" fill="#ddba8c" opacity="0.6" />
    <circle cx="210" cy="332" r="18" fill="#d88962" />
    <rect x="194" y="350" width="36" height="46" rx="18" fill="#dd8f54" />
    <rect x="198" y="394" width="12" height="38" rx="6" fill="#7b6255" />
    <rect x="216" y="394" width="12" height="38" rx="6" fill="#7b6255" />
    <rect x="228" y="330" width="20" height="12" rx="6" fill="#67473d" />

    <ellipse cx="400" cy="382" rx="48" ry="18" fill="#ddba8c" opacity="0.6" />
    <circle cx="382" cy="332" r="18" fill="#d88962" />
    <rect x="366" y="350" width="36" height="46" rx="18" fill="#72a677" />
    <rect x="370" y="394" width="12" height="38" rx="6" fill="#7b6255" />
    <rect x="388" y="394" width="12" height="38" rx="6" fill="#7b6255" />
    <path d="M364 330c6-18 33-23 42-7 2 4 3 8 3 11-7-5-13-7-23-7-9 0-14 2-22 7-2-2-2-2 0-4z" fill="#67473d" />

    <rect x="466" y="246" width="86" height="126" rx="18" fill="#fffaf0" stroke="#d7c49d" strokeWidth="4" />
    <rect x="484" y="268" width="48" height="10" rx="5" fill="#5c8ea6" />
    <rect x="484" y="292" width="48" height="10" rx="5" fill="#7aaa83" />
    <rect x="484" y="316" width="38" height="10" rx="5" fill="#d0915f" />
    <circle cx="515" cy="234" r="24" fill="#f0d58a" />
    <rect x="509" y="222" width="12" height="44" rx="6" fill="#f8fbfd" />
    <path d="M515 210l12 14h-24l12-14z" fill="#f5fbff" />

    <path d="M62 212c18-26 40-36 58-34-13 10-15 27-14 40-14-5-27-5-44-6z" fill="#86b490" opacity="0.75" />
    <path d="M504 162c20-24 47-30 64-22-17 8-25 22-27 36-11-7-20-11-37-14z" fill="#95be9d" opacity="0.75" />
  </svg>
);

export default RuralClassroomIllustration;
