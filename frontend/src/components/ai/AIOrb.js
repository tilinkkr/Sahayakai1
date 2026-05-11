import React from 'react';
import { Sparkles } from 'lucide-react';

const AIOrb = ({ label = 'Helper', onClick }) => (
  <button type="button" onClick={onClick} className="ai-orb" aria-label={label}>
    <Sparkles className="h-6 w-6" />
    <span>{label}</span>
  </button>
);

export default AIOrb;
