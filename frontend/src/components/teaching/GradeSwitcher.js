import React from 'react';

const GradeSwitcher = ({ grades = ['Grade 1', 'Grade 2', 'Grade 3', 'Grade 4', 'Grade 5'], activeGrade, onChange }) => {
  const selected = activeGrade || grades[0];

  return (
    <div className="grade-switcher" role="list" aria-label="Grade selector">
      {grades.map((grade) => (
        <button
          key={grade}
          type="button"
          onClick={() => onChange?.(grade)}
          className={`grade-chip ${selected === grade ? 'is-active' : ''}`}
        >
          {grade.replace('Grade ', 'G')}
        </button>
      ))}
    </div>
  );
};

export default GradeSwitcher;
