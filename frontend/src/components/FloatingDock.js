import React from 'react';

const FloatingDock = ({ children, className = '' }) => (
  <div className={`floating-dock ${className}`}>
    {children}
  </div>
);

export default FloatingDock;
