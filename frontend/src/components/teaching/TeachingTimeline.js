import React from 'react';

const TeachingTimeline = ({ steps = [] }) => (
  <div className="teaching-timeline">
    {steps.map((step, index) => (
      <div key={`${step}-${index}`} className="teaching-timeline-step">
        <span>{index + 1}</span>
        <p>{step}</p>
      </div>
    ))}
  </div>
);

export default TeachingTimeline;
