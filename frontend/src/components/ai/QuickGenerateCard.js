import React from 'react';

const QuickGenerateCard = ({ icon: Icon, title, onClick }) => (
  <button type="button" onClick={onClick} className="quick-generate-card">
    {Icon && <Icon className="h-6 w-6" />}
    <span>{title}</span>
  </button>
);

export default QuickGenerateCard;
