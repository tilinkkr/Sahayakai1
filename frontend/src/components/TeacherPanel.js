import React from 'react';

const TeacherPanel = ({ children, className = '', as: Component = 'section' }) => (
  <Component className={`teacher-panel ${className}`}>
    {children}
  </Component>
);

export default TeacherPanel;
