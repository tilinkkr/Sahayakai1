import React from 'react';
import { Mic } from 'lucide-react';

const VoiceActionButton = ({ label = 'Voice', onClick }) => (
  <button type="button" onClick={onClick} className="voice-action-button">
    <Mic className="h-5 w-5" />
    <span>{label}</span>
  </button>
);

export default VoiceActionButton;
