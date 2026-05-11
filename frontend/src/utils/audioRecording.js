const PCM_BUFFER_SIZE = 4096;

const getAudioContextConstructor = () => {
  if (typeof window === 'undefined') {
    return null;
  }

  return window.AudioContext || window.webkitAudioContext || null;
};

const createScriptProcessorNode = (audioContext) => {
  if (typeof audioContext.createScriptProcessor === 'function') {
    return audioContext.createScriptProcessor(PCM_BUFFER_SIZE, 1, 1);
  }

  if (typeof audioContext.createJavaScriptNode === 'function') {
    return audioContext.createJavaScriptNode(PCM_BUFFER_SIZE, 1, 1);
  }

  return null;
};

const mergeFloat32Chunks = (chunks, totalLength) => {
  const merged = new Float32Array(totalLength);
  let offset = 0;

  chunks.forEach((chunk) => {
    merged.set(chunk, offset);
    offset += chunk.length;
  });

  return merged;
};

const writeAscii = (view, offset, value) => {
  for (let index = 0; index < value.length; index += 1) {
    view.setUint8(offset + index, value.charCodeAt(index));
  }
};

const clampSample = (sample) => Math.max(-1, Math.min(1, sample));

const encodeWav = (samples, sampleRate) => {
  const bytesPerSample = 2;
  const dataSize = samples.length * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * bytesPerSample, true);
  view.setUint16(32, bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  samples.forEach((sample) => {
    const normalized = clampSample(sample);
    view.setInt16(offset, normalized < 0 ? normalized * 0x8000 : normalized * 0x7fff, true);
    offset += bytesPerSample;
  });

  return buffer;
};

export const isAudioRecordingSupported = () => (
  typeof navigator !== 'undefined' &&
  Boolean(navigator.mediaDevices?.getUserMedia) &&
  Boolean(getAudioContextConstructor())
);

export const startAudioRecording = async () => {
  if (!isAudioRecordingSupported()) {
    throw new Error('Audio recording is not supported in this browser.');
  }

  const AudioContextConstructor = getAudioContextConstructor();
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const audioContext = new AudioContextConstructor();

  if (audioContext.state === 'suspended') {
    await audioContext.resume();
  }

  const processor = createScriptProcessorNode(audioContext);
  if (!processor) {
    stream.getTracks().forEach((track) => track.stop());
    await audioContext.close().catch(() => {});
    throw new Error('Audio recording is not supported in this browser.');
  }

  const source = audioContext.createMediaStreamSource(stream);
  const muteNode = audioContext.createGain();
  muteNode.gain.value = 0;

  const chunks = [];
  let totalFrames = 0;
  let isFinalized = false;
  const sampleRate = audioContext.sampleRate;

  processor.onaudioprocess = (event) => {
    const inputBuffer = event.inputBuffer;
    const mixedChannel = new Float32Array(inputBuffer.length);

    for (let channelIndex = 0; channelIndex < inputBuffer.numberOfChannels; channelIndex += 1) {
      const channelData = inputBuffer.getChannelData(channelIndex);
      for (let sampleIndex = 0; sampleIndex < channelData.length; sampleIndex += 1) {
        mixedChannel[sampleIndex] += channelData[sampleIndex] / inputBuffer.numberOfChannels;
      }
    }

    chunks.push(mixedChannel);
    totalFrames += mixedChannel.length;
  };

  source.connect(processor);
  processor.connect(muteNode);
  muteNode.connect(audioContext.destination);

  const finalize = async (shouldExportAudio, filename = 'recording.wav') => {
    if (isFinalized) {
      return null;
    }

    isFinalized = true;
    processor.onaudioprocess = null;
    processor.disconnect();
    source.disconnect();
    muteNode.disconnect();
    stream.getTracks().forEach((track) => track.stop());
    await audioContext.close().catch(() => {});

    if (!shouldExportAudio) {
      return null;
    }

    if (!totalFrames) {
      throw new Error('No audio was captured. Please record again.');
    }

    const wavSamples = mergeFloat32Chunks(chunks, totalFrames);
    const wavBuffer = encodeWav(wavSamples, sampleRate);
    const blob = new Blob([wavBuffer], { type: 'audio/wav' });

    return {
      blob,
      filename,
      mimeType: 'audio/wav',
      durationSeconds: totalFrames / sampleRate
    };
  };

  return {
    stop: async (filename) => finalize(true, filename),
    cancel: async () => finalize(false)
  };
};
