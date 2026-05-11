import React from 'react';

const LessonCard = ({ icon: Icon, title, detail, tone = 'paper', onClick }) => (
  <button type="button" onClick={onClick} className={`lesson-card tone-${tone}`}>
    {Icon && (
      <span className="lesson-card-icon">
        <Icon className="h-6 w-6" />
      </span>
    )}
    <span className="lesson-card-copy">
      <span className="lesson-card-title">{title}</span>
      {detail && <span className="lesson-card-detail">{detail}</span>}
    </span>
  </button>
);

export default LessonCard;
