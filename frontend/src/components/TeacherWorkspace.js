import React from 'react';

const TeacherWorkspace = ({ children, className = '' }) => (
  <div className={`teacher-workspace ${className}`}>
    {children}
  </div>
);

export default TeacherWorkspace;
