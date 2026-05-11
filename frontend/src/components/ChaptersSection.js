import React, { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import SimplePdfViewer from './SimplePdfViewer';
import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';
import { useAuth } from '../contexts/AuthContext';
import {
  apiUrl,
  buildChapterCacheKey,
  fetchJsonWithCache,
  readCachedJson,
  writeCachedJson
} from '../utils/api';
import { isAudioRecordingSupported, startAudioRecording } from '../utils/audioRecording';
import { canUseAiAction, recordAiAction } from '../utils/aiUsageLimit';
import {
  LessonPlanModal,
  QuizModal,
  TranslationModal,
  ReadingEvaluationModal
} from './TeachingToolsModals';

const LANGUAGE_OPTIONS = [
  { value: 'English', label: 'English' },
  { value: 'Hindi', label: 'Hindi' },
  { value: 'Malayalam', label: 'Malayalam' },
  { value: 'Marathi', label: 'Marathi' },
  { value: 'Tamil', label: 'Tamil' },
  { value: 'Telugu', label: 'Telugu' },
  { value: 'Kannada', label: 'Kannada' },
  { value: 'Gujarati', label: 'Gujarati' },
  { value: 'Bengali', label: 'Bengali' }
];

const createToolModalState = () => ({
  show: false,
  chapter: null,
  data: null,
  error: null,
  loading: false,
  fromCache: false
});

const getMicrophoneErrorMessage = (error) => {
  if (!error) {
    return 'Could not access the microphone. Please allow microphone permissions and try again.';
  }

  if (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError') {
    return String(error.message || '').toLowerCase().includes('dismissed')
      ? 'Microphone permission was dismissed. Please allow microphone access in your browser and try again.'
      : 'Microphone access is blocked. Please allow microphone permissions in your browser settings and try again.';
  }

  if (error.name === 'NotFoundError' || error.name === 'DevicesNotFoundError') {
    return 'No microphone was found on this device. Connect a microphone and try again.';
  }

  if (error.name === 'NotReadableError' || error.name === 'TrackStartError') {
    return 'The microphone is already in use by another app. Close the other app and try again.';
  }

  if (error.name === 'NotSupportedError' || typeof MediaRecorder === 'undefined') {
    return 'Audio recording is not supported in this browser.';
  }

  return 'Could not access the microphone. Please allow microphone permissions and try again.';
};

const getApiErrorMessage = (payload, fallbackMessage) => {
  if (!payload) {
    return fallbackMessage;
  }

  if (typeof payload === 'string') {
    return payload;
  }

  if (Array.isArray(payload)) {
    const message = payload
      .map((item) => getApiErrorMessage(item, ''))
      .filter(Boolean)
      .join('; ');

    return message || fallbackMessage;
  }

  if (typeof payload === 'object') {
    const preferred = payload.detail || payload.message || payload.error;
    if (preferred) {
      return getApiErrorMessage(preferred, fallbackMessage);
    }

    const message = Object.entries(payload)
      .map(([key, value]) => {
        const nested = getApiErrorMessage(value, '');
        return nested ? `${key}: ${nested}` : '';
      })
      .filter(Boolean)
      .join('; ');

    return message || fallbackMessage;
  }

  return String(payload);
};

const EXTRACTED_PAGE_MARKER_REGEX = /^\s*---\s*Page\s+\d+(?:\s*\([^)]*\))?\s*---\s*$/gm;

const cleanExtractedText = (text) => String(text || '')
  .replace(EXTRACTED_PAGE_MARKER_REGEX, '')
  .replace(/\n{3,}/g, '\n\n')
  .trim();

const getChapterPageCount = (startPage, endPage) => {
  const normalizedStart = Number(startPage) || 0;
  const normalizedEnd = Number(endPage) || 0;
  if (normalizedStart > 0 && normalizedEnd >= normalizedStart) {
    return normalizedEnd - normalizedStart + 1;
  }
  return 0;
};

const MIN_AUDIO_DURATION_SECONDS = 0.5;
const MIN_AUDIO_FILE_SIZE_BYTES = 4096;
const getTodayDateInputValue = () => new Date().toISOString().split('T')[0];

const estimateChapterStudyHours = (pageCount) => {
  const normalizedPages = Math.max(1, pageCount || 1);
  const planningBuffer = normalizedPages <= 4 ? 0.5 : 1;
  return Math.max(1.5, Math.round(Math.max(1.5, normalizedPages * 0.45 + planningBuffer) * 2) / 2);
};

const validateRecordedAudio = (recording) => {
  if (!recording?.blob) {
    throw new Error('No audio was captured. Please record again.');
  }

  if (recording.durationSeconds < MIN_AUDIO_DURATION_SECONDS || recording.blob.size < MIN_AUDIO_FILE_SIZE_BYTES) {
    throw new Error('Recording was too short to analyse. Please read for at least a second and try again.');
  }

  return recording;
};

const ChaptersSection = ({ textbookId, book, onChapterClick }) => {
  const { t } = useTranslation();
  const { teacherName } = useAuth();
  const [chapters, setChapters] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [expandedChapters, setExpandedChapters] = useState(new Set());
  const [chapterDetails, setChapterDetails] = useState({});
  const [loadingDetails, setLoadingDetails] = useState({});
  const [editingChapter, setEditingChapter] = useState(null);
  const [showEditModal, setShowEditModal] = useState(false);
  const [editFormData, setEditFormData] = useState({
    title: '',
    start_page: 1,
    end_page: 1
  });
  const [showPdfViewer, setShowPdfViewer] = useState(false);
  const [isSelectingPages, setIsSelectingPages] = useState(false);
  const [updateLoading, setUpdateLoading] = useState(false);
  const [deletingChapter, setDeletingChapter] = useState(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [generatingSummary, setGeneratingSummary] = useState({});
  const [summaryModal, setSummaryModal] = useState({ show: false, data: null });
  const [summaryLanguage, setSummaryLanguage] = useState({});
  const [summaryModalTranslating, setSummaryModalTranslating] = useState(false);
  const [summaryModalLang, setSummaryModalLang] = useState('');
  const [generatingWorksheet, setGeneratingWorksheet] = useState({});
  const [worksheetModal, setWorksheetModal] = useState({ show: false, data: null });
  const [worksheetSettings, setWorksheetSettings] = useState({ numQuestions: 10 });
  const [showWorksheetSettings, setShowWorksheetSettings] = useState(false);
  const [selectedChapterForWorksheet, setSelectedChapterForWorksheet] = useState(null);
  const [generatedWorksheets, setGeneratedWorksheets] = useState({}); // Track which chapters have generated worksheets
  
  // Chat state management
  const [showChatModal, setShowChatModal] = useState(false);
  const [selectedChapterForChat, setSelectedChapterForChat] = useState(null);
  const [chatMessages, setChatMessages] = useState([]);
  const [currentMessage, setCurrentMessage] = useState('');
  const [isSendingMessage, setIsSendingMessage] = useState(false);
  const [chatError, setChatError] = useState(null);
  const [includeContext, setIncludeContext] = useState(true);

  // Audio recording state
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const mediaRecorderRef = useRef(null);

  // Study Schedule state management
  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [scheduleChapters, setScheduleChapters] = useState([]);
  const [scheduleSettings, setScheduleSettings] = useState({
    study_hours_per_day: 2.0,
    include_weekends: true,
    break_days: [],
    start_date: getTodayDateInputValue(),
    exam_date: '', // Optional exam date
    auto_schedule: true
  });
  const [generatingSchedule, setGeneratingSchedule] = useState(false);
  const [scheduleResult, setScheduleResult] = useState(null);
  const [showScheduleResult, setShowScheduleResult] = useState(false);
  const [scheduleError, setScheduleError] = useState(null);
  const [scheduleTeachingPhase, setScheduleTeachingPhase] = useState('');
  const [aiFillingSchedule, setAiFillingSchedule] = useState(false);
  const [aiPhaseAdvice, setAiPhaseAdvice] = useState('');
  const [lessonPlanModal, setLessonPlanModal] = useState(createToolModalState());
  const [lessonPlanSettings, setLessonPlanSettings] = useState({
    duration_minutes: 45,
    grade_level: '',
    target_language: ''
  });
  const [quizModal, setQuizModal] = useState(createToolModalState());
  const [quizSettings, setQuizSettings] = useState({
    num_questions: 5,
    target_language: ''
  });
  const [translationModal, setTranslationModal] = useState(createToolModalState());
  const [translationSettings, setTranslationSettings] = useState({
    source_type: 'summary',
    target_language: 'Malayalam'
  });
  const [readingEvaluationModal, setReadingEvaluationModal] = useState(createToolModalState());
  const [readingReferenceText, setReadingReferenceText] = useState('');
  const [readingLanguage, setReadingLanguage] = useState('');
  const [isReadingRecording, setIsReadingRecording] = useState(false);
  const readingMediaRecorderRef = useRef(null);

  const normalizeChapters = (data) => {
    if (!Array.isArray(data)) {
      return [];
    }

    return data.map((chapter, index) => ({
      ...chapter,
      chapter_number: chapter.chapter_number || chapter.number || (index + 1),
      start_page: chapter.start_page || 1,
      end_page: chapter.end_page || 1,
      title: chapter.title || `Chapter ${chapter.chapter_number || chapter.number || (index + 1)}`
    }));
  };

  const getAiQuotaMessage = (limit, featureName = 'AI tools') => (
    t('chapters.aiUsageLimitReached', {
      teacherName: teacherName || 'teacher',
      limit,
      defaultValue: `Today's AI limit (${limit}) has been reached for ${teacherName || 'teacher'} while using ${featureName}.`
    })
  );

  const ensureAiQuota = (featureName, cost = 1) => {
    const usageCheck = canUseAiAction(teacherName, cost);
    if (usageCheck.allowed) {
      return true;
    }

    alert(getAiQuotaMessage(usageCheck.snapshot.limit, featureName));
    return false;
  };

  const recordSuccessfulAiUsage = (featureName, fromCache = false, cost = 1) => {
    if (fromCache) {
      return;
    }
    recordAiAction(teacherName, featureName, cost);
  };

  const fetchChapters = async () => {
    if (!textbookId) {
      console.log('No textbookId provided, skipping fetch');
      return;
    }
    
      try {
        setLoading(true);
        setError(null);

      const { data } = await fetchJsonWithCache(`/api/v1/chapters/textbook/${textbookId}`, {
        cacheKey: `textbook:${textbookId}:chapters`
      });

      const processedChapters = normalizeChapters(data);
      setChapters(processedChapters);
    } catch (err) {
      console.error('Error fetching chapters:', err);
      if (err.message.includes('404')) {
        setChapters([]);
        setError(null);
        return;
      }
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  /* eslint-disable react-hooks/exhaustive-deps */
  useEffect(() => {
    fetchChapters();
  }, [textbookId, book?.chapter_count]);
  /* eslint-enable react-hooks/exhaustive-deps */

  useEffect(() => () => {
    const stopRecorders = async () => {
      const activeRecorders = [mediaRecorderRef.current, readingMediaRecorderRef.current];
      mediaRecorderRef.current = null;
      readingMediaRecorderRef.current = null;

      await Promise.all(
        activeRecorders
          .filter((recorder) => recorder?.cancel)
          .map((recorder) => recorder.cancel().catch(() => {}))
      );
    };

    stopRecorders().catch(() => {});
  }, []);

  const fetchChapterDetails = async (chapterId) => {
    // Don't fetch if already have details
    if (chapterDetails[chapterId]) {
      return chapterDetails[chapterId];
    }
    
    try {
      setLoadingDetails(prev => ({ ...prev, [chapterId]: true }));

      const { data } = await fetchJsonWithCache(`/api/v1/chapters/${chapterId}`, {
        cacheKey: buildChapterCacheKey(chapterId, 'details')
      });

      const cleanedExtractedText = cleanExtractedText(data.extracted_text);
      
      // Process the data to exclude or truncate the extracted_text
      const processedData = {
        ...data,
        // Create a summary of extracted_text instead of showing the full text
        textPreview: cleanedExtractedText ?
          (cleanedExtractedText.length > 200 ?
            cleanedExtractedText.substring(0, 200) + '...' :
            cleanedExtractedText) :
          null,
        // Count text statistics
        textStats: cleanedExtractedText ? {
          totalLength: cleanedExtractedText.length,
          wordCount: cleanedExtractedText.split(/\s+/).filter(Boolean).length,
          pageCount: getChapterPageCount(data.start_page, data.end_page)
        } : null
      };
      
      // Don't store the full extracted_text in state
      delete processedData.extracted_text;

      setChapterDetails(prev => ({ ...prev, [chapterId]: processedData }));
      writeCachedJson(buildChapterCacheKey(chapterId, 'details'), processedData);
      return processedData;
    } catch (err) {
      console.error(`Error fetching chapter ${chapterId} details:`, err);
      setChapterDetails(prev => ({ 
        ...prev, 
        [chapterId]: { error: err.message } 
      }));
      return null;
    } finally {
      setLoadingDetails(prev => ({ ...prev, [chapterId]: false }));
    }
  };

  const toggleChapter = async (chapterId) => {
    setExpandedChapters(prev => {
      const newSet = new Set(prev);
      if (newSet.has(chapterId)) {
        newSet.delete(chapterId);
      } else {
        newSet.add(chapterId);
        // Fetch chapter details when expanding
        fetchChapterDetails(chapterId);
      }
      return newSet;
    });
  };

  const handleChapterClick = (chapter) => {
    if (onChapterClick) {
      onChapterClick(chapter);
    }
  };

  // Handle edit chapter click
  const handleEditChapter = (chapter) => {
    setEditingChapter(chapter);
    setEditFormData({
      title: chapter.title,
      start_page: chapter.start_page,
      end_page: chapter.end_page
    });
    setShowEditModal(true);
  };

  // Handle delete chapter
  const handleDeleteChapter = async (chapter) => {
    try {
      setDeletingChapter(chapter.id);
      
      const response = await fetch(apiUrl(`/api/v1/chapters/${chapter.id}`), {
        method: 'DELETE',
        headers: {
          'accept': 'application/json'
        }
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(getApiErrorMessage(errorData, `Failed to delete chapter: ${response.status} ${response.statusText}`));
      }

      const result = await response.json();
      console.log('Chapter deleted successfully:', result);

      // Remove the deleted chapter from the list
      setChapters(prevChapters => prevChapters.filter(ch => ch.id !== chapter.id));
      
      // Clean up expanded state and details
      setExpandedChapters(prev => {
        const newSet = new Set(prev);
        newSet.delete(chapter.id);
        return newSet;
      });
      
      setChapterDetails(prev => {
        const newDetails = { ...prev };
        delete newDetails[chapter.id];
        return newDetails;
      });

      // Show success message (you can add a toast notification here)
      alert(t('chapters.deleteSuccess', { title: chapter.title }));
      
    } catch (err) {
      console.error('Error deleting chapter:', err);
      alert(t('chapters.deleteFailed', { error: err.message }));
    } finally {
      setDeletingChapter(null);
      setShowDeleteConfirm(false);
    }
  };

  const confirmDeleteChapter = (chapter) => {
    setDeletingChapter(chapter);
    setShowDeleteConfirm(true);
  };

  // Handle generate summary
  const handleGenerateSummary = async (chapter, targetLanguage) => {
    if (!ensureAiQuota('chapter-summary')) {
      return;
    }

    const langToUse = targetLanguage || summaryLanguage[chapter.id] || '';

    try {
      setGeneratingSummary(prev => ({ ...prev, [chapter.id]: true }));

      const { data: result, fromCache } = await fetchJsonWithCache(
        `/api/v1/chapters/${chapter.id}/generate-summary`,
        {
          method: 'POST',
          headers: {
            'accept': 'application/json'
          },
          cacheKey: buildChapterCacheKey(chapter.id, 'summary')
        }
      );
      console.log('Summary generated successfully:', result);
      recordSuccessfulAiUsage('chapter-summary', fromCache);

      let finalSummary = result.summary;
      let finalKeyConcepts = result.key_concepts || [];

      // If a non-English language is selected, translate the summary
      if (langToUse && langToUse !== 'English') {
        try {
          const translateRes = await fetch(apiUrl(`/api/v1/chapters/${chapter.id}/translate`), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({
              source_type: 'summary',
              target_language: langToUse,
              source_text: result.summary
            })
          });
          if (translateRes.ok) {
            const translateData = await translateRes.json();
            finalSummary = translateData.translated_text || finalSummary;
          }
        } catch (translateErr) {
          console.warn('Summary translation failed, using English summary:', translateErr);
        }
      }

      // Update the chapter details with the new summary
      setChapterDetails(prev => ({
        ...prev,
        [chapter.id]: {
          ...prev[chapter.id],
          summary: result.summary,
          key_concepts: result.key_concepts,
          has_summary: true
        }
      }));

      // Update the chapter in the chapters list
      setChapters(prevChapters =>
        prevChapters.map(ch =>
          ch.id === chapter.id
            ? { ...ch, summary: result.summary, has_summary: true }
            : ch
        )
      );

      // Show the summary in a modal
      setSummaryModal({
        show: true,
        data: {
          chapterId: chapter.id,
          chapterTitle: result.chapter_title || chapter.title,
          chapterNumber: chapter.chapter_number || chapter.number,
          summary: finalSummary,
          keyConcepts: finalKeyConcepts,
          language: langToUse || 'English'
        }
      });

    } catch (err) {
      console.error('Error generating summary:', err);
      alert(t('chapters.summaryFailed', { error: err.message }));
    } finally {
      setGeneratingSummary(prev => ({ ...prev, [chapter.id]: false }));
    }
  };

  const getSuggestedReadingPassage = (chapter, detailsOverride = null) => {
    const details = detailsOverride || chapterDetails[chapter.id] || {};
    if (details.textPreview) {
      return cleanExtractedText(details.textPreview).replace(/\.\.\.$/, '');
    }
    if (details.summary) {
      return details.summary.slice(0, 300);
    }
    if (chapter.summary) {
      return chapter.summary.slice(0, 300);
    }
    return '';
  };

  const getLessonPlanCacheKey = (chapterId) => buildChapterCacheKey(
    chapterId,
    'lesson-plan',
    `${lessonPlanSettings.duration_minutes}:${lessonPlanSettings.grade_level || 'default'}:${lessonPlanSettings.target_language || 'chapter'}`
  );

  const getQuizCacheKey = (chapterId) => buildChapterCacheKey(
    chapterId,
    'quiz',
    `${quizSettings.num_questions}:${quizSettings.target_language || 'chapter'}`
  );

  const getTranslationCacheKey = (chapterId) => buildChapterCacheKey(
    chapterId,
    'translation',
    `${translationSettings.source_type}:${translationSettings.target_language || 'target'}`
  );

  const openLessonPlanner = (chapter) => {
    const cached = readCachedJson(getLessonPlanCacheKey(chapter.id));
    setLessonPlanModal({
      show: true,
      chapter,
      data: cached,
      error: null,
      loading: false,
      fromCache: Boolean(cached)
    });
  };

  const handleGenerateLessonPlan = async () => {
    const chapter = lessonPlanModal.chapter;
    if (!chapter) {
      return;
    }
    if (!ensureAiQuota('lesson-plan')) {
      return;
    }

    try {
      setLessonPlanModal((prev) => ({ ...prev, loading: true, error: null }));

      const requestBody = {
        ...lessonPlanSettings,
        regenerate: Boolean(lessonPlanModal.data && !lessonPlanModal.fromCache)
      };

      const { data, fromCache } = await fetchJsonWithCache(
        `/api/v1/chapters/${chapter.id}/generate-lesson-plan`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'accept': 'application/json'
          },
          body: JSON.stringify(requestBody),
          cacheKey: getLessonPlanCacheKey(chapter.id)
        }
      );

      setLessonPlanModal((prev) => ({
        ...prev,
        data,
        fromCache,
        loading: false
      }));
      recordSuccessfulAiUsage('lesson-plan', fromCache);
    } catch (err) {
      console.error('Error generating lesson plan:', err);
      setLessonPlanModal((prev) => ({ ...prev, error: err.message, loading: false }));
    }
  };

  const openQuizBuilder = (chapter) => {
    const cached = readCachedJson(getQuizCacheKey(chapter.id));
    setQuizModal({
      show: true,
      chapter,
      data: cached,
      error: null,
      loading: false,
      fromCache: Boolean(cached)
    });
  };

  const handleGenerateQuiz = async () => {
    const chapter = quizModal.chapter;
    if (!chapter) {
      return;
    }
    if (!ensureAiQuota('chapter-quiz')) {
      return;
    }

    try {
      setQuizModal((prev) => ({ ...prev, loading: true, error: null }));

      const targetLanguage = quizSettings.target_language
        ? `&target_language=${encodeURIComponent(quizSettings.target_language)}`
        : '';
      const { data, fromCache } = await fetchJsonWithCache(
        `/api/v1/chapters/${chapter.id}/generate-quiz?num_questions=${quizSettings.num_questions}${targetLanguage}`,
        {
          method: 'POST',
          headers: {
            'accept': 'application/json'
          },
          cacheKey: getQuizCacheKey(chapter.id),
          preferCache: false
        }
      );

      setQuizModal((prev) => ({
        ...prev,
        data,
        fromCache,
        loading: false
      }));
      recordSuccessfulAiUsage('chapter-quiz', fromCache);
    } catch (err) {
      console.error('Error generating quiz:', err);
      setQuizModal((prev) => ({ ...prev, error: err.message, loading: false }));
    }
  };

  const openTranslationStudio = (chapter) => {
    const cached = readCachedJson(getTranslationCacheKey(chapter.id));
    setTranslationModal({
      show: true,
      chapter,
      data: cached,
      error: null,
      loading: false,
      fromCache: Boolean(cached)
    });
  };

  const handleGenerateTranslation = async () => {
    const chapter = translationModal.chapter;
    if (!chapter) {
      return;
    }
    if (!ensureAiQuota('chapter-translation')) {
      return;
    }

    try {
      setTranslationModal((prev) => ({ ...prev, loading: true, error: null }));

      const { data, fromCache } = await fetchJsonWithCache(
        `/api/v1/chapters/${chapter.id}/translate`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'accept': 'application/json'
          },
          body: JSON.stringify(translationSettings),
          cacheKey: getTranslationCacheKey(chapter.id)
        }
      );

      setTranslationModal((prev) => ({
        ...prev,
        data,
        fromCache,
        loading: false
      }));
      recordSuccessfulAiUsage('chapter-translation', fromCache);
    } catch (err) {
      console.error('Error translating content:', err);
      setTranslationModal((prev) => ({ ...prev, error: err.message, loading: false }));
    }
  };

  const openReadingEvaluation = async (chapter) => {
    const cached = readCachedJson(buildChapterCacheKey(chapter.id, 'reading-evaluation'));
    let details = chapterDetails[chapter.id] || readCachedJson(buildChapterCacheKey(chapter.id, 'details'));
    if (!details) {
      details = await fetchChapterDetails(chapter.id);
    }
    setReadingReferenceText(getSuggestedReadingPassage(chapter, details));
    setReadingLanguage('');
    setReadingEvaluationModal({
      show: true,
      chapter,
      data: cached,
      error: null,
      loading: false,
      fromCache: Boolean(cached)
    });
  };

  const submitReadingEvaluation = async (audioRecording) => {
    const chapter = readingEvaluationModal.chapter;
    if (!chapter) {
      return;
    }
    if (!ensureAiQuota('reading-evaluation')) {
      setReadingEvaluationModal((prev) => ({
        ...prev,
        error: getAiQuotaMessage(canUseAiAction(teacherName).snapshot.limit)
      }));
      return;
    }

    try {
      setReadingEvaluationModal((prev) => ({ ...prev, loading: true, error: null, fromCache: false }));

      const formData = new FormData();
      formData.append('file', audioRecording.blob, audioRecording.filename || 'reading.wav');
      formData.append('reference_text', readingReferenceText);
      if (readingLanguage) {
        formData.append('language', readingLanguage);
      }

      const response = await fetch(apiUrl(`/api/v1/chapters/${chapter.id}/reading-evaluation`), {
        method: 'POST',
        body: formData
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(getApiErrorMessage(errorData, `Reading evaluation failed: ${response.status}`));
      }

      const data = await response.json();
      writeCachedJson(buildChapterCacheKey(chapter.id, 'reading-evaluation'), data);
      setReadingEvaluationModal((prev) => ({
        ...prev,
        data,
        loading: false,
        fromCache: false
      }));
      recordSuccessfulAiUsage('reading-evaluation');
    } catch (err) {
      console.error('Error evaluating reading:', err);
      setReadingEvaluationModal((prev) => ({ ...prev, error: err.message, loading: false }));
    }
  };

  const handleStartReadingRecording = async () => {
    if (!readingReferenceText.trim()) {
      setReadingEvaluationModal((prev) => ({
        ...prev,
        error: 'Please add a reference passage before recording.'
      }));
      return;
    }
    if (!ensureAiQuota('reading-evaluation')) {
      setReadingEvaluationModal((prev) => ({
        ...prev,
        error: getAiQuotaMessage(canUseAiAction(teacherName).snapshot.limit)
      }));
      return;
    }
    if (!isAudioRecordingSupported()) {
      setReadingEvaluationModal((prev) => ({
        ...prev,
        error: 'Audio recording is not supported in this browser.'
      }));
      return;
    }

    try {
      readingMediaRecorderRef.current = await startAudioRecording();
      setIsReadingRecording(true);
      setReadingEvaluationModal((prev) => ({ ...prev, error: null }));
    } catch (err) {
      console.error('Error accessing microphone for reading evaluation:', err);
      setReadingEvaluationModal((prev) => ({
        ...prev,
        error: getMicrophoneErrorMessage(err)
      }));
    }
  };

  const handleStopReadingRecording = async () => {
    const recorder = readingMediaRecorderRef.current;
    readingMediaRecorderRef.current = null;
    setIsReadingRecording(false);

    if (!recorder) {
      return;
    }

    try {
      const audioRecording = validateRecordedAudio(await recorder.stop('reading.wav'));
      await submitReadingEvaluation(audioRecording);
    } catch (err) {
      console.error('Error finalizing reading evaluation recording:', err);
      setReadingEvaluationModal((prev) => ({
        ...prev,
        loading: false,
        error: err.message || 'Could not prepare the recording. Please try again.'
      }));
    }
  };

  // Download worksheet as PDF using html2canvas for multi-language support
  const downloadWorksheetAsPDF = async (worksheetData) => {
    if (!worksheetData) return;

    try {
      // Create a temporary container for the worksheet content
      const container = document.createElement('div');
      container.style.position = 'absolute';
      container.style.left = '-9999px';
      container.style.width = '794px'; // A4 width in pixels at 96 DPI
      container.style.padding = '40px';
      container.style.backgroundColor = 'white';
      container.style.fontFamily = 'system-ui, -apple-system, sans-serif';
      
      // Build the HTML content with proper styling
      container.innerHTML = `
        <div style="font-family: inherit;">
          <!-- Header -->
          <div style="text-align: center; margin-bottom: 30px; padding: 30px; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); border-radius: 10px; color: white;">
            <h1 style="font-size: 28px; margin: 0; font-weight: bold;">${t('Worksheet') || 'Worksheet'}</h1>
            <div style="margin-top: 10px; font-size: 16px; opacity: 0.95;">
              ${t('Chapter')} ${worksheetData.chapterNumber}: ${worksheetData.chapterTitle}
            </div>
          </div>

          <!-- Questions Section -->
          <div style="margin-bottom: 30px;">
            <h3 style="font-size: 20px; font-weight: 600; color: #1f2937; margin-bottom: 20px;">
              ${t('Questions') || 'Questions'} (${worksheetData.totalQuestions})
            </h3>
            
            ${worksheetData.questions?.map((q, index) => `
              <div style="margin-bottom: 25px; padding: 20px; background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px;">
                <!-- Question Header -->
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
                  <h4 style="font-size: 16px; font-weight: 600; color: #1f2937; margin: 0;">
                    ${t('Question')} ${index + 1}
                  </h4>
                  <div style="display: flex; gap: 8px;">
                    <span style="padding: 4px 10px; background: ${
                      q.difficulty === 'hard' ? '#fee2e2' : 
                      q.difficulty === 'medium' ? '#fef3c7' : 
                      '#dcfce7'
                    }; color: ${
                      q.difficulty === 'hard' ? '#991b1b' : 
                      q.difficulty === 'medium' ? '#92400e' : 
                      '#166534'
                    }; border-radius: 4px; font-size: 12px; font-weight: 600;">
                      ${(q.difficulty || 'medium').toUpperCase()}
                    </span>
                    <span style="padding: 4px 10px; background: #dbeafe; color: #1e40af; border-radius: 4px; font-size: 12px; font-weight: 600;">
                      ${(q.question_type || q.type || 'multiple_choice').split('_').map(word => 
                        word.charAt(0).toUpperCase() + word.slice(1)
                      ).join(' ')}
                    </span>
                  </div>
                </div>
                
                <!-- Question Text -->
                <div style="margin-bottom: 15px; font-size: 15px; line-height: 1.6; color: #374151;">
                  ${q.question}
                </div>
                
                <!-- Options for MCQ -->
                ${(q.question_type === 'multiple_choice' || q.type === 'mcq') && q.options ? `
                  <div style="margin-bottom: 15px;">
                    ${q.options.map((option, optIndex) => `
                      <div style="margin: 8px 0; padding: 12px; background: white; border: 1px solid #d1d5db; border-radius: 6px; display: flex; align-items: center;">
                        <span style="width: 24px; height: 24px; border: 2px solid #6b7280; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; margin-right: 12px; font-weight: 600; color: #6b7280; font-size: 12px;">
                          ${String.fromCharCode(65 + optIndex)}
                        </span>
                        <span style="color: #374151; font-size: 14px;">${option}</span>
                      </div>
                    `).join('')}
                  </div>
                ` : ''}
                
                <!-- Answer Space for other types -->
                ${(q.question_type !== 'multiple_choice' && q.type !== 'mcq') ? `
                  <div style="margin-top: 15px; padding: 15px; background: white; border: 1px dashed #9ca3af; border-radius: 6px; min-height: ${(q.question_type === 'short_answer' || q.type === 'short') ? '60px' : '120px'};">
                    <div style="color: #9ca3af; font-size: 12px; font-style: italic;">
                      ${t('Write your answer here') || 'Write your answer here...'}
                    </div>
                  </div>
                ` : ''}
                
                <!-- Answer Key -->
                <div style="margin-top: 15px; padding: 12px; background: linear-gradient(135deg, #f0fdf4, #dcfce7); border: 1px solid #86efac; border-radius: 6px;">
                  <div style="font-size: 12px; font-weight: 600; color: #166534; margin-bottom: 6px;">
                    ${t('Answer') || 'Answer'}:
                  </div>
                  <div style="font-size: 14px; color: #15803d; line-height: 1.5;">
                    ${q.correct_answer || q.answer || 'Not provided'}
                  </div>
                </div>
                
                <!-- Explanation if available -->
                ${q.explanation ? `
                  <div style="margin-top: 12px; padding: 12px; background: linear-gradient(135deg, #eff6ff, #dbeafe); border: 1px solid #93c5fd; border-radius: 6px;">
                    <div style="font-size: 12px; font-weight: 600; color: #1e40af; margin-bottom: 6px;">
                      ${t('Explanation') || 'Explanation'}:
                    </div>
                    <div style="font-size: 13px; color: #1e3a8a; line-height: 1.5;">
                      ${q.explanation}
                    </div>
                  </div>
                ` : ''}
              </div>
            `).join('') || ''}
          </div>

          <!-- Footer -->
          <div style="margin-top: 40px; padding-top: 20px; border-top: 2px solid #e5e7eb; text-align: center; color: #6b7280; font-size: 12px;">
            <p>${t('Generated By') || 'Generated by'} Sahayak AI - ${new Date(worksheetData.generatedAt || new Date()).toLocaleDateString()}</p>
          </div>
        </div>
      `;

      // Add container to body
      document.body.appendChild(container);

      // Wait for fonts to load
      if (document.fonts?.ready) {
        await document.fonts.ready;
      }

      // Generate canvas from HTML
      const canvas = await html2canvas(container, {
        scale: 2, // Higher quality
        logging: false,
        useCORS: true,
        allowTaint: true,
        backgroundColor: '#ffffff'
      });

      // Remove temporary container
      document.body.removeChild(container);

      // Convert canvas to PDF
      const imgData = canvas.toDataURL('image/png');
      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4'
      });

      const imgWidth = 210; // A4 width in mm
      const pageHeight = 297; // A4 height in mm
      const imgHeight = (canvas.height * imgWidth) / canvas.width;
      let heightLeft = imgHeight;
      let position = 0;

      // Add first page
      pdf.addImage(imgData, 'PNG', 0, position, imgWidth, imgHeight);
      heightLeft -= pageHeight;

      // Add additional pages if needed
      while (heightLeft > 0) {
        position = heightLeft - imgHeight;
        pdf.addPage();
        pdf.addImage(imgData, 'PNG', 0, position, imgWidth, imgHeight);
        heightLeft -= pageHeight;
      }

      // Save PDF
      const fileName = `worksheet_chapter_${worksheetData.chapterNumber}_${new Date().toISOString().split('T')[0]}.pdf`;
      pdf.save(fileName);

    } catch (error) {
      console.error('Error generating worksheet PDF:', error);
      alert(t('chapters.pdfGenerationError') || 'Error generating PDF. Please try again.');
    }
  };

  // Handle generate worksheet
  // Handle opening chat for a chapter
  const handleOpenChat = (chapter) => {
    setSelectedChapterForChat(chapter);
    setShowChatModal(true);
    setChatMessages([]);
    setCurrentMessage('');
    setChatError(null);
  };

  const closeChatModal = async () => {
    const recorder = mediaRecorderRef.current;
    mediaRecorderRef.current = null;

    if (recorder?.cancel) {
      await recorder.cancel().catch(() => {});
    }

    setShowChatModal(false);
    setSelectedChapterForChat(null);
    setChatMessages([]);
    setCurrentMessage('');
    setChatError(null);
    setIsRecording(false);
    setIsTranscribing(false);
  };

  useEffect(() => {
    if (!showChatModal) {
      return undefined;
    }

    const handleEscapeKey = (event) => {
      if (event.key !== 'Escape') {
        return;
      }

      event.preventDefault();
      const recorder = mediaRecorderRef.current;
      mediaRecorderRef.current = null;
      if (recorder?.cancel) {
        recorder.cancel().catch(() => {});
      }
      setShowChatModal(false);
      setSelectedChapterForChat(null);
      setChatMessages([]);
      setCurrentMessage('');
      setChatError(null);
      setIsRecording(false);
      setIsTranscribing(false);
    };

    document.addEventListener('keydown', handleEscapeKey);
    return () => document.removeEventListener('keydown', handleEscapeKey);
  }, [showChatModal]);

  // Handle sending chat message
  const handleSendMessage = async () => {
    if (!currentMessage.trim() || isSendingMessage || !selectedChapterForChat) return;
    if (!ensureAiQuota('chapter-chat')) {
      setChatError(getAiQuotaMessage(canUseAiAction(teacherName).snapshot.limit));
      return;
    }

    const userMessage = currentMessage.trim();
    setCurrentMessage('');
    setIsSendingMessage(true);
    setChatError(null);

    // Add user message to chat
    const newUserMessage = {
      type: 'user',
      content: userMessage,
      timestamp: new Date().toISOString()
    };
    setChatMessages(prev => [...prev, newUserMessage]);

    try {
      // Prepare conversation history for API
      const conversationHistory = chatMessages.map(msg => ({
        role: msg.type === 'user' ? 'user' : 'assistant',
        content: msg.content
      }));

      // Use the chat endpoint
      const response = await fetch(
        apiUrl(`/api/v1/chapters/${selectedChapterForChat.id}/chat`),
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'accept': 'application/json'
          },
          body: JSON.stringify({
            question: userMessage,
            include_context: includeContext,
            conversation_history: conversationHistory
          })
        }
      );

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(getApiErrorMessage(errorData, `Failed to get response: ${response.status}`));
      }

      const data = await response.json();
      recordSuccessfulAiUsage('chapter-chat');
      
      // Add AI response to chat
      const aiMessage = {
        type: 'assistant',
        content: data.answer,
        timestamp: data.timestamp || new Date().toISOString(),
        relatedConcepts: data.related_concepts,
        confidenceScore: data.confidence_score
      };
      setChatMessages(prev => [...prev, aiMessage]);

    } catch (err) {
      console.error('Error sending message:', err);
      setChatError(err.message);
      
      // Add error message to chat
      const errorMessage = {
        type: 'error',
        content: `Failed to get response: ${err.message}`,
        timestamp: new Date().toISOString()
      };
      setChatMessages(prev => [...prev, errorMessage]);
    } finally {
      setIsSendingMessage(false);
    }
  };

  // Handle starting audio recording
  const handleStartRecording = async () => {
    if (!ensureAiQuota('voice-transcription')) {
      setChatError(getAiQuotaMessage(canUseAiAction(teacherName).snapshot.limit));
      return;
    }
    if (!isAudioRecordingSupported()) {
      setChatError('Audio recording is not supported in this browser.');
      return;
    }

    try {
      setChatError(null);
      mediaRecorderRef.current = await startAudioRecording();
      setIsRecording(true);
    } catch (err) {
      console.error('Error accessing microphone:', err);
      setChatError(getMicrophoneErrorMessage(err));
    }
  };

  // Handle stopping audio recording
  const handleStopRecording = async () => {
    const recorder = mediaRecorderRef.current;
    mediaRecorderRef.current = null;
    setIsRecording(false);

    if (!recorder) {
      return;
    }

    try {
      const audioRecording = validateRecordedAudio(await recorder.stop('audio.wav'));
      await transcribeAudio(audioRecording);
    } catch (err) {
      console.error('Error finalizing audio recording:', err);
      setChatError(err.message || 'Could not prepare the recording. Please try again.');
    }
  };

  // Transcribe audio using OpenAI Whisper API
  const transcribeAudio = async (audioRecording) => {
    if (!ensureAiQuota('voice-transcription')) {
      setChatError(getAiQuotaMessage(canUseAiAction(teacherName).snapshot.limit));
      return;
    }

    setIsTranscribing(true);
    setChatError(null);

    try {
      const formData = new FormData();
      formData.append('file', audioRecording.blob, audioRecording.filename || 'audio.wav');
      const response = await fetch(apiUrl('/api/v1/audio/transcribe'), {
        method: 'POST',
        body: formData,
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(getApiErrorMessage(errorData, `Transcription failed: ${response.status}`));
      }

      const data = await response.json();
      if (data.transcript) {
        recordSuccessfulAiUsage('voice-transcription');
        setCurrentMessage(prev => prev ? `${prev} ${data.transcript}` : data.transcript);
      } else {
        setChatError('No transcription text returned. Please try again.');
      }
    } catch (err) {
      console.error('Error transcribing audio:', err);
      setChatError(`Transcription error: ${err.message}`);
    } finally {
      setIsTranscribing(false);
    }
  };

  // Handle Ask a Question (single question mode)
  // eslint-disable-next-line no-unused-vars
  const handleAskQuestion = async (chapter, question) => {
    if (!ensureAiQuota('chapter-question')) {
      throw new Error(getAiQuotaMessage(canUseAiAction(teacherName).snapshot.limit));
    }

    try {
      const response = await fetch(
        apiUrl(`/api/v1/chapters/${chapter.id}/ask-question`),
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'accept': 'application/json'
          },
          body: JSON.stringify({
            question: question,
            include_context: true,
            conversation_history: []
          })
        }
      );

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(getApiErrorMessage(errorData, `Failed to get answer: ${response.status}`));
      }

      const data = await response.json();
      recordSuccessfulAiUsage('chapter-question');
      return data;
    } catch (err) {
      console.error('Error asking question:', err);
      throw err;
    }
  };

  const handleGenerateWorksheet = async (chapter, numQuestions = 10, forceRegenerate = false) => {
    if (!ensureAiQuota('chapter-worksheet')) {
      return;
    }

    try {
      setGeneratingWorksheet(prev => ({ ...prev, [chapter.id]: true }));
      
      // Build URL with regenerate parameter if needed
      let url = `/api/v1/chapters/${chapter.id}/generate-worksheet?num_questions=${numQuestions}`;
      if (forceRegenerate) {
        url += '&regenerate=true';
      }

      const { data: result, fromCache } = await fetchJsonWithCache(
        url,
        {
          method: 'POST',
          headers: {
            'accept': 'application/json'
          },
          cacheKey: buildChapterCacheKey(chapter.id, 'worksheet', `${numQuestions}:${forceRegenerate ? 'fresh' : 'cached'}`)
        }
      );
      console.log('Worksheet generated successfully:', result);
      recordSuccessfulAiUsage('chapter-worksheet', fromCache);
      writeCachedJson(buildChapterCacheKey(chapter.id, 'worksheet', `${numQuestions}:cached`), result);
      
      // Track that this chapter has a generated worksheet
      setGeneratedWorksheets(prev => ({ ...prev, [chapter.id]: true }));

      // Show the worksheet in a modal
      setWorksheetModal({
        show: true,
        data: {
          chapterTitle: result.chapter_title || chapter.title,
          chapterNumber: chapter.chapter_number || chapter.number,
          chapterId: result.chapter_id,
          totalQuestions: result.total_questions,
          questions: result.questions || [],
          generatedAt: result.generated_at
        }
      });
      
    } catch (err) {
      console.error('Error generating worksheet:', err);
      alert(t('chapters.worksheetFailed', { error: err.message }));
    } finally {
      setGeneratingWorksheet(prev => ({ ...prev, [chapter.id]: false }));
    }
  };

  // Handle page selection from PDF viewer
  const handlePageSelection = (startPage, endPage) => {
    setEditFormData(prev => ({
      ...prev,
      start_page: startPage,
      end_page: endPage
    }));
    setShowPdfViewer(false);
    setIsSelectingPages(false);
  };

  // Submit chapter update
  const handleUpdateChapter = async () => {
    if (!editingChapter) return;

    // TC15: validate page range before sending to backend
    const sp = Number(editFormData.start_page);
    const ep = Number(editFormData.end_page);
    if (!sp || sp < 1) {
      alert('Start page must be at least 1.');
      return;
    }
    if (!ep || ep < sp) {
      alert(`End page (${ep}) cannot be less than start page (${sp}). Please fix the page range.`);
      return;
    }
    if (book?.total_pages && ep > book.total_pages) {
      alert(`End page (${ep}) exceeds total pages in this book (${book.total_pages}).`);
      return;
    }

    try {
      setUpdateLoading(true);
      
      const response = await fetch(
        apiUrl(`/api/v1/chapters/${editingChapter.id}`),
        {
          method: 'PATCH',
          headers: {
            'accept': 'application/json',
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            title: editFormData.title,
            start_page: editFormData.start_page,
            end_page: editFormData.end_page
          })
        }
      );

      if (!response.ok) {
        throw new Error(`Failed to update chapter: ${response.status} ${response.statusText}`);
      }

      const updatedChapter = await response.json();
      
      // Update the chapter in the local state
      setChapters(prevChapters => 
        prevChapters.map(ch => 
          ch.id === editingChapter.id ? { ...ch, ...updatedChapter } : ch
        )
      );

      // Update chapter details if it was already loaded
      if (chapterDetails[editingChapter.id]) {
        setChapterDetails(prev => ({
          ...prev,
          [editingChapter.id]: { ...prev[editingChapter.id], ...updatedChapter }
        }));
      }

      // Close modal
      setShowEditModal(false);
      setEditingChapter(null);
      
      // Show success message (optional)
      console.log('Chapter updated successfully');
    } catch (err) {
      console.error('Error updating chapter:', err);
      alert(t('chapters.updateFailed', { error: err.message }));
    } finally {
      setUpdateLoading(false);
    }
  };

  const getSafeScheduleFileName = () => {
    const safeTitle = String(book?.title || 'textbook')
      .replace(/[^a-z0-9_-]+/gi, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 60) || 'textbook';
    return `study_schedule_${safeTitle}_${new Date().toISOString().split('T')[0]}`;
  };

  // New function to generate PDF using html2canvas for proper multi-language support
  const downloadScheduleAsPDF = async () => {
    if (!scheduleResult) return;
    let container = null;

    try {
      // Create a temporary container for the schedule content
      container = document.createElement('div');
      container.style.position = 'absolute';
      container.style.left = '-9999px';
      container.style.width = '794px'; // A4 width in pixels at 96 DPI
      container.style.padding = '40px';
      container.style.backgroundColor = 'white';
      container.style.fontFamily = 'system-ui, -apple-system, sans-serif';
      
      // Build the HTML content with proper styling
      container.innerHTML = `
        <div style="font-family: inherit;">
          <!-- Header -->
          <div style="text-align: center; margin-bottom: 30px; padding: 30px; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); border-radius: 10px; color: white;">
            <h1 style="font-size: 28px; margin: 0; font-weight: bold;">${t('StudySchedule') || 'Your Study Schedule'}</h1>
            
          </div>

          <!-- Book Title -->
          <div style="margin-bottom: 20px;">
            <h2 style="font-size: 18px; font-weight: 600; color: #1f2937;">
              ${t('chapters in') || 'Book'} --- ${book?.title || 'Textbook'}
            </h2>
          </div>

          <!-- Conflicts Section -->
          ${scheduleResult.conflicts && scheduleResult.conflicts.length > 0 ? `
            <div style="margin-bottom: 20px; padding: 15px; background: #fef2f2; border: 1px solid #fecaca; border-radius: 8px;">
              <h3 style="color: #dc2626; font-size: 16px; margin: 0 0 10px 0; font-weight: 600;">
                ⚠️ ${t('Scheduling Conflicts') || 'Scheduling Conflicts'}
              </h3>
              <ul style="margin: 0; padding-left: 20px; color: #991b1b;">
                ${scheduleResult.conflicts.map(conflict => `
                  <li style="margin: 5px 0;">${conflict}</li>
                `).join('')}
              </ul>
            </div>
          ` : ''}

         

          <!-- Schedule Overview -->
          <div style="margin-bottom: 30px;">
            <h3 style="font-size: 20px; font-weight: 600; color: #1f2937; margin-bottom: 15px;">
              ${t('chapters schedule Overview') || 'Schedule Overview'}
            </h3>
            <div style="display: flex; gap: 15px; justify-content: space-between;">
              <div style="flex: 1; padding: 20px; background: linear-gradient(135deg, #f3e8ff, #e9d5ff); border-radius: 8px; text-align: center;">
                <div style="font-size: 28px; font-weight: bold; color: #7c3aed;">${scheduleResult.total_chapters}</div>
                <div style="font-size: 12px; color: #6b7280; margin-top: 5px;">${t('chapters.totalChapters') || 'Total Chapters'}</div>
              </div>
              <div style="flex: 1; padding: 20px; background: linear-gradient(135deg, #dcfce7, #bbf7d0); border-radius: 8px; text-align: center;">
                <div style="font-size: 28px; font-weight: bold; color: #16a34a;">
                  ${scheduleResult.total_study_days || 0}
                </div>
                <div style="font-size: 12px; color: #6b7280; margin-top: 5px;">${t('totalStudyDays') || 'Total Study Days'}</div>
              </div>
              <div style="flex: 1; padding: 20px; background: linear-gradient(135deg, #dbeafe, #bfdbfe); border-radius: 8px; text-align: center;">
                <div style="font-size: 28px; font-weight: bold; color: #2563eb;">
                  ${scheduleDailyHours}
                </div>
                <div style="font-size: 12px; color: #6b7280; margin-top: 5px;">${t('hoursPerDay') || 'Hours/Day'}</div>
              </div>
            </div>
          </div>

          <!-- Chapter Schedule -->
          <div style="margin-bottom: 30px;">
            <h3 style="font-size: 20px; font-weight: 600; color: #1f2937; margin-bottom: 15px;">
              ${t('chapter Schedule') || 'Chapter Schedule'}
            </h3>
            ${scheduleResult.schedule?.map((chapter, index) => `
              <div style="margin-bottom: 15px; padding: 20px; background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px;">
                <div style="display: flex; justify-content: space-between; align-items: start; margin-bottom: 15px;">
                  <h4 style="font-size: 16px; font-weight: 600; color: #1f2937; margin: 0;">
                    ${index + 1}. ${chapter.chapter_name}
                  </h4>
                  <span style="padding: 4px 12px; background: ${
                    chapter.priority === 'high' ? '#fee2e2' : 
                    chapter.priority === 'medium' ? '#fef3c7' : 
                    '#dcfce7'
                  }; color: ${
                    chapter.priority === 'high' ? '#991b1b' : 
                    chapter.priority === 'medium' ? '#92400e' : 
                    '#166534'
                  }; border-radius: 4px; font-size: 12px; font-weight: 600;">
                    ${(chapter.priority || 'medium').toUpperCase()}
                  </span>
                </div>
                
                <div style="margin-bottom: 10px; font-size: 14px; color: #6b7280;">
                  📅 ${t('Start day') || 'Start'}: ${new Date(chapter.suggested_start_date).toLocaleDateString()} 
                  &nbsp;&nbsp;|&nbsp;&nbsp;
                  🎯 ${t('target day') || 'Target'}: ${new Date(chapter.target_completion_date).toLocaleDateString()}
                </div>
                
                <div style="display: flex; gap: 10px;">
                  <div style="flex: 1; padding: 10px; background: white; border-radius: 6px; text-align: center;">
                    <div style="font-size: 12px; color: #6b7280;">${t('StudyDays') || 'Study Days'}</div>
                    <div style="font-size: 16px; font-weight: 600; color: #1f2937; margin-top: 2px;">${chapter.estimated_study_days}</div>
                  </div>
                  <div style="flex: 1; padding: 10px; background: white; border-radius: 6px; text-align: center;">
                    <div style="font-size: 12px; color: #6b7280;">${t('Daily Hours') || 'Daily Hours'}</div>
                    <div style="font-size: 16px; font-weight: 600; color: #1f2937; margin-top: 2px;">${chapter.daily_hours}</div>
                  </div>
                  <div style="flex: 1; padding: 10px; background: white; border-radius: 6px; text-align: center;">
                    <div style="font-size: 12px; color: #6b7280;">${t('Total Hours') || 'Total Hours'}</div>
                    <div style="font-size: 16px; font-weight: 600; color: #1f2937; margin-top: 2px;">
                      ${(chapter.estimated_study_days * chapter.daily_hours).toFixed(1)}
                    </div>
                  </div>
                </div>
                
                ${chapter.study_tips && chapter.study_tips.length > 0 ? `
                  <div style="margin-top: 15px; padding-top: 15px; border-top: 1px solid #e5e7eb;">
                    <div style="font-size: 12px; font-weight: 600; color: #6b7280; margin-bottom: 8px;">
                      ${t('study Tips') || 'Study Tips'}:
                    </div>
                    <div style="display: flex; flex-wrap: wrap; gap: 6px;">
                      ${chapter.study_tips.map(tip => `
                        <span style="padding: 4px 8px; background: #eff6ff; color: #2563eb; border-radius: 4px; font-size: 11px;">
                          ${tip}
                        </span>
                      `).join('')}
                    </div>
                  </div>
                ` : ''}
              </div>
            `).join('') || ''}
          </div>

          <!-- Weekly Breakdown -->
          ${scheduleResult.weekly_breakdown && Object.keys(scheduleResult.weekly_breakdown).length > 0 ? `
            <div style="margin-bottom: 30px;">
              <h3 style="font-size: 20px; font-weight: 600; color: #1f2937; margin-bottom: 15px;">
                ${t('weekly Breakdown') || 'Weekly Breakdown'}
              </h3>
              <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 15px;">
                ${Object.entries(scheduleResult.weekly_breakdown).map(([week, chapters]) => `
                  <div style="padding: 15px; background: linear-gradient(135deg, #faf5ff, #f3e8ff); border: 1px solid #e9d5ff; border-radius: 8px;">
                    <h4 style="font-size: 14px; font-weight: 600; color: #7c3aed; margin: 0 0 10px 0;">
                      ${week}
                    </h4>
                    <ul style="margin: 0; padding-left: 20px; color: #4b5563; font-size: 13px;">
                      ${chapters.map(ch => `
                        <li style="margin: 4px 0;">${ch}</li>
                      `).join('')}
                    </ul>
                  </div>
                `).join('')}
              </div>
            </div>
          ` : ''}

          <!-- Footer -->
          <div style="margin-top: 40px; padding-top: 20px; border-top: 2px solid #e5e7eb; text-align: center; color: #6b7280; font-size: 12px;">
            <p>${t('Generated By') || 'Generated by'} Sahayak AI - ${new Date().toLocaleDateString()}</p>
          </div>
        </div>
      `;

      // Add container to body
      document.body.appendChild(container);

      // Wait for fonts to load
      await document.fonts.ready;

      // Generate canvas from HTML
      const canvas = await html2canvas(container, {
        scale: 2, // Higher quality
        logging: false,
        useCORS: true,
        allowTaint: true,
        backgroundColor: '#ffffff'
      });

      // Remove temporary container
      document.body.removeChild(container);

      // Convert canvas to PDF
      const imgData = canvas.toDataURL('image/png');
      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4'
      });

      const imgWidth = 210; // A4 width in mm
      const pageHeight = 297; // A4 height in mm
      const imgHeight = (canvas.height * imgWidth) / canvas.width;
      let heightLeft = imgHeight;
      let position = 0;

      // Add first page
      pdf.addImage(imgData, 'PNG', 0, position, imgWidth, imgHeight);
      heightLeft -= pageHeight;

      // Add additional pages if needed
      while (heightLeft > 0) {
        position = heightLeft - imgHeight;
        pdf.addPage();
        pdf.addImage(imgData, 'PNG', 0, position, imgWidth, imgHeight);
        heightLeft -= pageHeight;
      }

      // Save PDF
      pdf.save(`${getSafeScheduleFileName()}.pdf`);

    } catch (error) {
      console.error('Error generating PDF:', error);
      alert(t('chapters.pdfGenerationError') || 'Error generating PDF. Please try again.');
    } finally {
      if (container?.parentNode) {
        container.parentNode.removeChild(container);
      }
    }
  };

  // Download schedule function - Enhanced PDF generation with website-matching styles
  const downloadSchedule = (format = 'json') => {
    if (!scheduleResult) return;

    const fileName = getSafeScheduleFileName();
    
    if (format === 'json') {
      // Download as JSON
      const dataStr = JSON.stringify(scheduleResult, null, 2);
      const dataUri = 'data:application/json;charset=utf-8,'+ encodeURIComponent(dataStr);
      
      const exportFileDefaultName = `${fileName}.json`;
      
      const linkElement = document.createElement('a');
      linkElement.setAttribute('href', dataUri);
      linkElement.setAttribute('download', exportFileDefaultName);
      linkElement.click();
    } else if (format === 'pdf') {
      // Enhanced PDF generation using html2canvas for proper multi-language support
      downloadScheduleAsPDF();

    } else if (format === 'text') {
      // Download as formatted text
      let textContent = `STUDY SCHEDULE\n`;
      textContent += `Book: ${book?.title || 'Textbook'}\n`;
      textContent += `Generated: ${new Date().toLocaleDateString()}\n`;
      textContent += `=====================================\n\n`;
      
      // Overview
      textContent += `OVERVIEW\n`;
      textContent += `---------\n`;
      textContent += `Total Chapters: ${scheduleResult.total_chapters}\n`;
      textContent += `Total Study Days: ${scheduleResult.total_study_days || 0}\n`;
      textContent += `Daily Study Hours: ${scheduleDailyHours}\n`;
      textContent += `Planned Hours: ${scheduleTotalHours.toFixed(1)}\n`;
      textContent += `Schedule Window: ${scheduleResult.start_date ? new Date(scheduleResult.start_date).toLocaleDateString() : 'N/A'} to ${scheduleResult.end_date ? new Date(scheduleResult.end_date).toLocaleDateString() : 'N/A'}\n\n`;
      
      // Recommendations
      if (scheduleResult.recommendations?.length > 0) {
        textContent += `RECOMMENDATIONS\n`;
        textContent += `---------------\n`;
        scheduleResult.recommendations.forEach(rec => {
          textContent += `• ${rec}\n`;
        });
        textContent += `\n`;
      }
      
      // Conflicts
      if (scheduleResult.conflicts?.length > 0) {
        textContent += `CONFLICTS/WARNINGS\n`;
        textContent += `------------------\n`;
        scheduleResult.conflicts.forEach(conflict => {
          textContent += `• ${conflict}\n`;
        });
        textContent += `\n`;
      }
      
      // Chapter Schedule
      textContent += `CHAPTER SCHEDULE\n`;
      textContent += `----------------\n\n`;
      
      scheduleResult.schedule?.forEach((chapter, index) => {
        textContent += `${index + 1}. ${chapter.chapter_name}\n`;
        textContent += `   Priority: ${chapter.priority?.toUpperCase()}\n`;
        textContent += `   Difficulty: ${(chapter.difficulty || 'medium').toUpperCase()}\n`;
        textContent += `   Start Date: ${new Date(chapter.suggested_start_date).toLocaleDateString()}\n`;
        textContent += `   Target Completion: ${new Date(chapter.target_completion_date).toLocaleDateString()}\n`;
        textContent += `   Study Days: ${chapter.estimated_study_days}\n`;
        textContent += `   Daily Hours: ${chapter.daily_hours}\n`;
        if (chapter.study_tips?.length > 0) {
          textContent += `   Study Tips:\n`;
          chapter.study_tips.forEach(tip => {
            textContent += `     - ${tip}\n`;
          });
        }
        textContent += `\n`;
      });
      
      // Create and download text file
      const blob = new Blob([textContent], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const linkElement = document.createElement('a');
      linkElement.setAttribute('href', url);
      linkElement.setAttribute('download', `${fileName}.txt`);
      linkElement.click();
      URL.revokeObjectURL(url);
    }
  };

  // Download chapter summary as PDF - creates clean document
  const downloadChapterSummary = async (summaryData) => {
    if (!summaryData) return;

    try {
      // Show loading indication
      const originalButtonText = document.querySelector('.download-pdf-btn')?.textContent;
      const downloadButton = document.querySelector('.download-pdf-btn');
      if (downloadButton) {
        downloadButton.textContent = 'Generating PDF...';
        downloadButton.disabled = true;
      }

      // Create a temporary container with just the content
      const tempContainer = document.createElement('div');
      tempContainer.style.position = 'absolute';
      tempContainer.style.left = '-9999px';
      tempContainer.style.width = '794px'; // A4 width at 96 DPI
      tempContainer.style.padding = '40px';
      tempContainer.style.backgroundColor = 'white';
      tempContainer.style.fontFamily = 'Arial, sans-serif';
      
      // Build clean content HTML
      tempContainer.innerHTML = `
        <div style="color: #1a1a1a;">
          <h1 style="font-size: 28px; font-weight: bold; margin-bottom: 8px; color: #1f2937;">
            Chapter ${summaryData.chapterNumber} Summary
          </h1>
          <h2 style="font-size: 18px; color: #6b7280; margin-bottom: 24px; padding-bottom: 16px; border-bottom: 2px solid #e5e7eb;">
            ${summaryData.chapterTitle}
          </h2>
          
          <div style="margin-top: 24px;">
            <h3 style="font-size: 20px; font-weight: 600; margin-bottom: 12px; color: #1f2937;">
              Summary
            </h3>
            <div style="font-size: 14px; line-height: 1.8; color: #374151; text-align: justify; background-color: #f9fafb; padding: 16px; border-radius: 8px; border: 1px solid #e5e7eb;">
              ${(summaryData.summary || 'No summary available').replace(/\n/g, '<br>')}
            </div>
          </div>
          
          ${summaryData.keyConcepts && summaryData.keyConcepts.length > 0 ? `
            <div style="margin-top: 32px;">
              <h3 style="font-size: 20px; font-weight: 600; margin-bottom: 12px; color: #1f2937;">
                Key Concepts
              </h3>
              <div style="background-color: #f3f4f6; padding: 16px; border-radius: 8px; border: 1px solid #e5e7eb;">
                <ul style="font-size: 14px; line-height: 1.8; color: #374151; list-style: none; padding: 0; margin: 0;">
                  ${summaryData.keyConcepts.map(concept => 
                    `<li style="margin-bottom: 8px; padding-left: 20px; position: relative;">
                      <span style="position: absolute; left: 0; color: #7c3aed;">•</span>
                      ${concept}
                    </li>`
                  ).join('')}
                </ul>
              </div>
            </div>
          ` : ''}
          
          <div style="margin-top: 40px; padding-top: 20px; border-top: 1px solid #e5e7eb; font-size: 11px; color: #9ca3af; text-align: center;">
            Generated on ${new Date().toLocaleDateString('en-US', { 
              year: 'numeric', 
              month: 'long', 
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit'
            })}
          </div>
        </div>
      `;
      
      // Append to body temporarily
      document.body.appendChild(tempContainer);
      
      // Wait for rendering
      await new Promise(resolve => setTimeout(resolve, 100));

      // Capture the clean content
      const canvas = await html2canvas(tempContainer, {
        scale: 2, // Higher quality
        useCORS: true,
        logging: false,
        backgroundColor: '#ffffff',
        windowWidth: 794,
        windowHeight: tempContainer.scrollHeight
      });

      // Remove temporary container
      document.body.removeChild(tempContainer);

      // Convert canvas to image
      const imgData = canvas.toDataURL('image/png');
      
      // Create PDF with proper dimensions
      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4'
      });
      
      const imgWidth = 190; // A4 width minus margins (210 - 20)
      const imgHeight = (canvas.height * imgWidth) / canvas.width;
      
      let heightLeft = imgHeight;
      let position = 10; // Top margin
      const pageHeight = 277; // A4 height minus margins (297 - 20)
      
      // Add the image to PDF, handling multiple pages if needed
      while (heightLeft > 0) {
        pdf.addImage(imgData, 'PNG', 10, position, imgWidth, imgHeight);
        heightLeft -= pageHeight;
        
        if (heightLeft > 0) {
          position = 10 - (imgHeight - heightLeft); // Continue from where we left off
          pdf.addPage();
        }
      }
      
      // Generate filename
      const safeTitle = summaryData.chapterTitle
        .replace(/[^a-z0-9\s]/gi, '')
        .replace(/\s+/g, '_')
        .substring(0, 50);
      
      const fileName = `Chapter_${summaryData.chapterNumber}_Summary_${safeTitle}.pdf`;
      
      // Save the PDF
      pdf.save(fileName);
      
      // Restore button text
      if (downloadButton) {
        downloadButton.textContent = originalButtonText || 'Download PDF';
        downloadButton.disabled = false;
      }
      
    } catch (error) {
      console.error('Error generating PDF:', error);
      alert('Failed to generate PDF. Please try again.\n\nError: ' + error.message);
      
      // Restore button if error occurs
      const downloadButton = document.querySelector('.download-pdf-btn');
      if (downloadButton) {
        downloadButton.textContent = 'Download PDF';
        downloadButton.disabled = false;
      }
    }
  };

  // Handle generate study schedule
  const handleGenerateSchedule = async () => {
    try {
      setGeneratingSchedule(true);
      setScheduleError(null);

      // Filter selected chapters only
      const selectedChapters = scheduleChapters.filter(ch => ch.isSelected);
      
      if (selectedChapters.length === 0) {
        setScheduleError('Please select at least one chapter to include in the schedule');
        setGeneratingSchedule(false);
        return;
      }

      if (!scheduleSettings.auto_schedule) {
        const chaptersMissingDates = selectedChapters.filter(ch => !ch.target_completion_date);
        if (chaptersMissingDates.length > 0) {
          setScheduleError(`Please add target dates for all selected chapters, or switch back to Quick plan mode.`);
          setGeneratingSchedule(false);
          return;
        }
      }

      if (scheduleSettings.exam_date && scheduleSettings.exam_date < scheduleSettings.start_date) {
        setScheduleError('The overall target date must be on or after the start date.');
        setGeneratingSchedule(false);
        return;
      }

      // Validate study hours
      if (scheduleSettings.study_hours_per_day < 0.5 || scheduleSettings.study_hours_per_day > 12) {
        setScheduleError('Study hours per day must be between 0.5 and 12 hours');
        setGeneratingSchedule(false);
        return;
      }

      // Validate start date
      if (!scheduleSettings.start_date) {
        setScheduleError('Please select a start date for your schedule');
        setGeneratingSchedule(false);
        return;
      }
      
      // Validate estimated hours for selected chapters
      const chaptersWithoutHours = selectedChapters.filter(ch => !ch.estimated_hours || ch.estimated_hours <= 0);
      if (chaptersWithoutHours.length > 0) {
        setScheduleError(`Please set estimated hours for all selected chapters`);
        setGeneratingSchedule(false);
        return;
      }

      // Prepare the request body
      const requestBody = {
        textbook_id: textbookId || null,
        chapters: selectedChapters.map(ch => ({
          chapter_id: ch.chapter_id || null,
          chapter_name: ch.chapter_name,
          target_completion_date: ch.target_completion_date ?
            new Date(ch.target_completion_date).toISOString().slice(0, -1) : null,
          estimated_hours: parseFloat(ch.estimated_hours) || 2.0,
          priority: ch.priority || 'medium',
          difficulty: ch.difficulty || 'medium'
        })),
        study_hours_per_day: parseFloat(scheduleSettings.study_hours_per_day),
        include_weekends: scheduleSettings.include_weekends,
        break_days: scheduleSettings.break_days.map(date => new Date(date).toISOString().slice(0, -1)),
        start_date: scheduleSettings.start_date ? new Date(scheduleSettings.start_date).toISOString().slice(0, -1) : null,
        exam_date: scheduleSettings.exam_date ? new Date(scheduleSettings.exam_date).toISOString().slice(0, -1) : null,
        auto_schedule: scheduleSettings.auto_schedule
      };

      console.log('Generating study schedule:', requestBody);

      const response = await fetch(apiUrl('/api/v1/schedule/create'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'accept': 'application/json'
        },
        body: JSON.stringify(requestBody)
      });

      if (!response.ok) {
        let errorData;
        try {
          errorData = await response.json();
          console.error('API Error Response:', errorData);
        } catch (e) {
          console.error('Failed to parse error response:', e);
          errorData = {};
        }

        throw new Error(getApiErrorMessage(errorData, `Failed to generate schedule: ${response.status} ${response.statusText}`));
      }

      const scheduleData = await response.json();
      console.log('Schedule generated successfully:', scheduleData);

      setScheduleResult(scheduleData);
      setShowScheduleModal(false);
      setShowScheduleResult(true);
    } catch (err) {
      console.error('Error generating schedule:', err);
      // Ensure we always set a string error message
      const errorMessage = typeof err === 'string' ? err : 
                          (err.message || err.toString() || 'An unexpected error occurred');
      setScheduleError(errorMessage);
    } finally {
      setGeneratingSchedule(false);
    }
  };

  const handleAiAutoFill = async () => {
    if (!scheduleTeachingPhase) {
      setScheduleError('Please select a teaching phase before using AI auto-fill.');
      return;
    }
    const selectedChapters = scheduleChapters.filter(ch => ch.isSelected);
    if (selectedChapters.length === 0) {
      setScheduleError('Please select at least one chapter for AI to fill.');
      return;
    }
    try {
      setAiFillingSchedule(true);
      setScheduleError(null);
      setAiPhaseAdvice('');

      const response = await fetch(apiUrl('/api/v1/schedule/ai-suggest'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          chapters: selectedChapters.map(ch => ({
            chapter_id: ch.chapter_id || null,
            chapter_name: ch.chapter_name,
            page_count: ch.page_count || 0,
          })),
          teaching_phase: scheduleTeachingPhase,
          textbook_id: textbookId || null,
        }),
      });

      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.detail || 'AI auto-fill failed.');
      }

      const data = await response.json();

      // Apply AI suggestions to scheduleChapters
      setScheduleChapters(prev => {
        const updated = [...prev];
        const suggestionByName = {};
        (data.chapters || []).forEach(s => { suggestionByName[s.chapter_name] = s; });
        return updated.map(ch => {
          if (!ch.isSelected) return ch;
          const suggestion = suggestionByName[ch.chapter_name];
          if (!suggestion) return ch;
          return {
            ...ch,
            priority: suggestion.priority || ch.priority,
            difficulty: suggestion.difficulty || ch.difficulty,
            estimated_hours: suggestion.estimated_hours || ch.estimated_hours,
          };
        });
      });

      // Apply global settings from AI
      setScheduleSettings(prev => ({
        ...prev,
        study_hours_per_day: data.suggested_study_hours_per_day || prev.study_hours_per_day,
        include_weekends: data.include_weekends !== undefined ? data.include_weekends : prev.include_weekends,
      }));

      if (data.phase_advice) setAiPhaseAdvice(data.phase_advice);
    } catch (err) {
      setScheduleError(err.message || 'AI auto-fill failed. Please try again.');
    } finally {
      setAiFillingSchedule(false);
    }
  };

  // Handle updating schedule chapter data
  const handleScheduleChapterUpdate = (index, field, value) => {
    setScheduleChapters(prev => {
      const updated = [...prev];
      
      // Handle numeric fields with validation
      if (field === 'estimated_hours') {
        const numValue = parseFloat(value);
        if (!isNaN(numValue) && numValue >= 0.5 && numValue <= 100) {
          updated[index] = { ...updated[index], [field]: numValue };
        } else if (value === '') {
          updated[index] = { ...updated[index], [field]: '' };
        }
      } else {
        updated[index] = { ...updated[index], [field]: value };
      }
      
      return updated;
    });
  };
  
  // Handle selecting/deselecting chapters for schedule
  const handleToggleChapterSelection = (index) => {
    setScheduleChapters(prev => {
      const updated = [...prev];
      updated[index] = { ...updated[index], isSelected: !updated[index].isSelected };
      return updated;
    });
  };
  
  // Handle select/deselect all chapters
  const handleSelectAllChapters = (selectAll) => {
    setScheduleChapters(prev => 
      prev.map(ch => ({ ...ch, isSelected: selectAll }))
    );
  };

  const handleApplyToSelectedScheduleChapters = (field, value) => {
    setScheduleChapters(prev =>
      prev.map(chapter =>
        chapter.isSelected ? { ...chapter, [field]: value } : chapter
      )
    );
  };

  const handleResetSelectedScheduleHours = () => {
    setScheduleChapters(prev =>
      prev.map(chapter =>
        chapter.isSelected
          ? {
              ...chapter,
              estimated_hours: estimateChapterStudyHours(chapter.page_count)
            }
          : chapter
      )
    );
  };

  // Handle adding a break day
  const handleAddBreakDay = (date) => {
    // Check if date already exists
    if (scheduleSettings.break_days.includes(date)) {
      setScheduleError('This date is already added as a break day');
      setTimeout(() => setScheduleError(null), 3000);
      return;
    }
    
    // Check if date is in the past
    if (new Date(date) < new Date(new Date().setHours(0,0,0,0))) {
      setScheduleError('Cannot add past dates as break days');
      setTimeout(() => setScheduleError(null), 3000);
      return;
    }
    
    setScheduleSettings(prev => ({
      ...prev,
      break_days: [...prev.break_days, date].sort()
    }));
  };

  // Handle removing a break day
  const handleRemoveBreakDay = (index) => {
    setScheduleSettings(prev => ({
      ...prev,
      break_days: prev.break_days.filter((_, i) => i !== index)
    }));
  };

  const selectedScheduleChapters = scheduleChapters.filter((chapter) => chapter.isSelected);
  const selectedScheduleChapterCount = selectedScheduleChapters.length;
  const selectedScheduleHours = selectedScheduleChapters.reduce(
    (sum, chapter) => sum + (parseFloat(chapter.estimated_hours) || 0),
    0
  );
  const scheduleDailyHours = scheduleResult?.schedule?.[0]?.daily_hours || 0;
  const scheduleTotalHours = scheduleResult?.schedule?.reduce(
    (sum, chapter) => sum + ((chapter.estimated_study_days || 0) * (chapter.daily_hours || 0)),
    0
  ) || 0;

  // Placeholder UI - will be populated when chapters data is available
  return (
    <div className="chapters-section teacher-panel-soft p-6">
      {/* Edit Chapter Modal */}
      {showEditModal && editingChapter && (
        <div className="teacher-overlay fixed inset-0 z-[70] flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" className="teacher-modal-surface max-w-lg p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-xl font-semibold text-gray-800">
                {t('chapters.editChapter', { number: editingChapter.chapter_number || editingChapter.number })}
              </h3>
              <button
                onClick={() => {
                  setShowEditModal(false);
                  setEditingChapter(null);
                }}
                className="teacher-modal-close p-2"
              >
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <div className="space-y-4">
              {/* Title Input */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  {t('chapters.chapterTitle')}
                </label>
                <input
                  type="text"
                  value={editFormData.title}
                  onChange={(e) => setEditFormData(prev => ({ ...prev, title: e.target.value }))}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                  placeholder={t('chapters.enterChapterTitle')}
                />
              </div>

              {/* Page Range */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  {t('chapters.pageRange')}
                </label>
                <div className="flex items-center space-x-2">
                  <div className="flex-1">
                    <input
                      type="number"
                      value={editFormData.start_page}
                      onChange={(e) => setEditFormData(prev => ({ 
                        ...prev, 
                        start_page: parseInt(e.target.value) || 1 
                      }))}
                      min="1"
                      max={book?.total_pages || 1000}
                      className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                      placeholder={t('chapters.startPage')}
                    />
                  </div>
                  <span className="text-gray-500">to</span>
                  <div className="flex-1">
                    <input
                      type="number"
                      value={editFormData.end_page}
                      onChange={(e) => setEditFormData(prev => ({ 
                        ...prev, 
                        end_page: parseInt(e.target.value) || 1 
                      }))}
                      min={editFormData.start_page}
                      max={book?.total_pages || 1000}
                      className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                      placeholder={t('chapters.endPage')}
                    />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEditFormData(prev => ({
                      ...prev,
                      start_page: 1,
                      end_page: book?.total_pages || 1000
                    }));
                  }}
                  className="w-full mt-2 px-4 py-2 bg-indigo-50 border border-indigo-200 text-indigo-700 rounded-md hover:bg-indigo-100 transition-colors"
                >
                  {t('chapters.selectAllPages', 'Select All Pages')}
                </button>
                <button
                  onClick={() => {
                    setShowPdfViewer(true);
                    setIsSelectingPages(true);
                    setShowEditModal(false);
                  }}
                  className="mt-2 w-full px-4 py-2 bg-gray-600 text-white rounded-md hover:bg-gray-700 transition-colors flex items-center justify-center"
                >
                  <svg className="w-5 h-5 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z"></path>
                  </svg>
                  {t('chapters.selectPagesFromPDF')}
                </button>
              </div>

              {/* Current Selection Info */}
              <div className="bg-blue-50 border border-blue-200 rounded-md p-3">
                <p className="text-sm text-blue-800">
                  <span className="font-semibold">{t('chapters.currentSelection')}:</span> {t('chapters.pagesRange', { 
                    start: editFormData.start_page, 
                    end: editFormData.end_page, 
                    total: editFormData.end_page - editFormData.start_page + 1 
                  })}
                </p>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-col gap-3 pt-4 sm:flex-row sm:justify-end">
                <button
                  onClick={() => {
                    setShowEditModal(false);
                    setEditingChapter(null);
                  }}
                  className="px-4 py-2 border border-gray-300 text-gray-700 rounded-md hover:bg-gray-50 transition-colors"
                  disabled={updateLoading}
                >
                  Cancel
                </button>
                <button
                  onClick={handleUpdateChapter}
                  disabled={updateLoading || !editFormData.title.trim()}
                  className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center"
                >
                  {updateLoading ? (
                    <>
                      <svg className="animate-spin h-4 w-4 mr-2" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                      </svg>
                      {t('chapters.updating')}
                    </>
                  ) : (
                    t('chapters.updateChapter')
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PDF Viewer for Page Selection */}
      {showPdfViewer && isSelectingPages && (
        <div className="teacher-overlay fixed inset-0 z-[70]">
          <SimplePdfViewer 
            textbookId={textbookId}
            totalPages={book?.total_pages || 100}
            onClose={() => {
              setShowPdfViewer(false);
              setIsSelectingPages(false);
              setShowEditModal(true);
            }}
            selectionMode={true}
            initialStartPage={editFormData.start_page}
            initialEndPage={editFormData.end_page}
            onPageRangeSelect={(startPage, endPage) => {
              handlePageSelection(startPage, endPage);
              setShowEditModal(true);
            }}
          />
        </div>
      )}

      {/* Worksheet Settings Modal */}
      {showWorksheetSettings && selectedChapterForWorksheet && (
        <div className="teacher-overlay fixed inset-0 z-[70] flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" className="teacher-modal-surface teacher-modal-shell max-w-md p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-xl font-semibold text-gray-800">
                {t('chapters.worksheetSettings')}
              </h3>
              <button
                onClick={() => {
                  setShowWorksheetSettings(false);
                  setSelectedChapterForWorksheet(null);
                }}
                className="teacher-modal-close p-2"
              >
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <div className="teacher-modal-scroll mb-6 pr-1">
              <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 mb-4">
                <p className="text-sm font-semibold text-gray-800">
                  {t('chapters.chapter')} {selectedChapterForWorksheet.chapter_number || selectedChapterForWorksheet.number}: {selectedChapterForWorksheet.title}
                </p>
                <p className="text-xs text-gray-600 mt-1">
                  {t('chapters.pages')}: {selectedChapterForWorksheet.start_page} - {selectedChapterForWorksheet.end_page}
                </p>
              </div>

              <div className="space-y-4">
                <div>
                  <label htmlFor="numQuestions" className="block text-sm font-medium text-gray-700 mb-2">
                    {t('chapters.numberOfQuestions')}
                  </label>
                  <div className="flex items-center space-x-3">
                    <input
                      type="range"
                      id="numQuestions"
                      min="1"
                      max="20"
                      value={worksheetSettings.numQuestions}
                      onChange={(e) => setWorksheetSettings({ ...worksheetSettings, numQuestions: parseInt(e.target.value) })}
                      className="flex-1"
                    />
                    <input
                      type="number"
                      min="1"
                      max="20"
                      value={worksheetSettings.numQuestions}
                      onChange={(e) => {
                        const val = parseInt(e.target.value);
                        if (!isNaN(val) && val >= 1 && val <= 20) {
                          setWorksheetSettings({ ...worksheetSettings, numQuestions: val });
                        }
                      }}
                      className="w-16 px-2 py-1 border border-gray-300 rounded-md text-center focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <p className="text-xs text-gray-500 mt-1">Choose between 1 and 20 questions</p>
                </div>

                <div>
                  <p className="text-sm font-medium text-gray-700 mb-2">Question Types</p>
                  <div className="bg-gray-50 rounded-lg p-3 text-xs text-gray-600 space-y-1">
                    <p>- Multiple Choice Questions</p>
                    <p>- True/False Questions</p>
                    <p>- Short Answer Questions</p>
                    <p>- Essay Questions</p>
                  </div>
                </div>

                <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-3">
                  <p className="text-xs text-yellow-800">
                    <strong>Note:</strong> The worksheet will be generated based on the chapter content. Questions will vary in difficulty (Easy, Medium, Hard) and type.
                  </p>
                </div>

                {generatedWorksheets[selectedChapterForWorksheet.id] && (
                  <div className="bg-blue-50 border border-blue-200 rounded-lg p-3">
                    <p className="text-xs text-blue-800">
                      <strong>Cached worksheet available:</strong> A worksheet has already been generated for this chapter. You can view the cached version instantly or generate a new one with different questions.
                    </p>
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:justify-end">
              <button
                onClick={() => {
                  setShowWorksheetSettings(false);
                  setSelectedChapterForWorksheet(null);
                }}
                className="px-4 py-2 border border-gray-300 text-gray-700 rounded-md hover:bg-gray-50 transition-colors"
              >
                Cancel
              </button>
              {generatedWorksheets[selectedChapterForWorksheet.id] && (
                <button
                  onClick={() => {
                    handleGenerateWorksheet(selectedChapterForWorksheet, worksheetSettings.numQuestions, false);
                    setShowWorksheetSettings(false);
                    setSelectedChapterForWorksheet(null);
                  }}
                  className="px-4 py-2 bg-gray-600 text-white rounded-md hover:bg-gray-700 transition-colors flex items-center"
                >
                  <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"></path>
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"></path>
                  </svg>
                  View Cached
                </button>
              )}
              <button
                onClick={() => {
                  handleGenerateWorksheet(selectedChapterForWorksheet, worksheetSettings.numQuestions, generatedWorksheets[selectedChapterForWorksheet.id] ? true : false);
                  setShowWorksheetSettings(false);
                  setSelectedChapterForWorksheet(null);
                }}
                className="px-4 py-2 bg-indigo-600 text-white rounded-md hover:bg-indigo-700 transition-colors flex items-center"
              >
                <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01"></path>
                </svg>
                {generatedWorksheets[selectedChapterForWorksheet.id] ? 'Generate New' : 'Generate Worksheet'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {showDeleteConfirm && deletingChapter && (
        <div className="teacher-overlay fixed inset-0 z-[70] flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" className="teacher-modal-surface max-w-md p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-xl font-semibold text-gray-800">
                Confirm Delete
              </h3>
              <button
                onClick={() => {
                  setShowDeleteConfirm(false);
                  setDeletingChapter(null);
                }}
                className="teacher-modal-close p-2"
              >
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <div className="mb-6">
              <p className="text-gray-700 mb-2">
                Are you sure you want to delete the following chapter?
              </p>
              <div className="bg-red-50 border border-red-200 rounded-lg p-3 mt-3">
                <p className="font-semibold text-gray-800">
                  Chapter {deletingChapter.chapter_number || deletingChapter.number}: {deletingChapter.title}
                </p>
                <p className="text-sm text-gray-600 mt-1">
                  Pages: {deletingChapter.start_page} - {deletingChapter.end_page}
                </p>
              </div>
              <p className="text-sm text-red-600 mt-3">
                <strong>{t('chapters.warning')}:</strong> {t('chapters.deleteWarningMessage')}
              </p>
            </div>

            <div className="flex justify-end space-x-3">
              <button
                onClick={() => {
                  setShowDeleteConfirm(false);
                  setDeletingChapter(null);
                }}
                className="px-4 py-2 border border-gray-300 text-gray-700 rounded-md hover:bg-gray-50 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={() => handleDeleteChapter(deletingChapter)}
                className="px-4 py-2 bg-red-600 text-white rounded-md hover:bg-red-700 transition-colors flex items-center"
              >
                <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path>
                </svg>
                {t('chapters.deleteChapter')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Summary Modal */}
      {summaryModal.show && summaryModal.data && (
        <div className="teacher-overlay fixed inset-0 z-[70] flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" className="teacher-modal-surface teacher-modal-shell max-w-3xl">
            {/* Modal Header */}
            <div className="flex items-center justify-between p-6 border-b border-gray-200">
              <div>
                <h3 className="text-xl font-semibold text-gray-800 flex items-center gap-2">
                  {t('chapters.chapterSummary', { number: summaryModal.data.chapterNumber })}
                  {summaryModal.data.language && summaryModal.data.language !== 'English' && (
                    <span className="text-xs font-semibold bg-sky-100 text-sky-700 px-2 py-0.5 rounded-full">
                      {summaryModal.data.language}
                    </span>
                  )}
                </h3>
                <p className="text-sm text-gray-600 mt-1">{summaryModal.data.chapterTitle}</p>
              </div>
              <button
                onClick={() => setSummaryModal({ show: false, data: null })}
                className="teacher-modal-close p-2"
              >
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            {/* Modal Body - Scrollable */}
            <div className="teacher-modal-scroll p-6">
              {/* Summary Section */}
              <div className="mb-6">
                <h4 className="text-lg font-semibold text-gray-800 mb-3 flex items-center">
                  <svg className="w-5 h-5 mr-2 text-blue-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"></path>
                  </svg>
                  {t('chapters.summary')}
                </h4>
                <div className="bg-gray-50 rounded-lg p-4 border border-gray-200">
                  <p className="text-gray-700 leading-relaxed whitespace-pre-wrap">
                    {summaryModal.data.summary}
                  </p>
                </div>
              </div>

              {/* Key Concepts Section */}
              {summaryModal.data.keyConcepts && summaryModal.data.keyConcepts.length > 0 && (
                <div>
                  <h4 className="text-lg font-semibold text-gray-800 mb-3 flex items-center">
                    <svg className="w-5 h-5 mr-2 text-sky-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z"></path>
                    </svg>
                    {t('chapters.keyConcepts')}
                  </h4>
                  <div className="bg-sky-50 rounded-lg p-4 border border-sky-200">
                    <ul className="space-y-2">
                      {summaryModal.data.keyConcepts.map((concept, index) => (
                        <li key={index} className="flex items-start">
                          <span className="text-sky-600 mr-2 mt-0.5">&#8226;</span>
                          <span className="text-gray-700">{concept}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="border-t border-gray-200 bg-gray-50 p-5">
              {/* Language pill row inside modal */}
              <div style={{
                display:'flex',flexWrap:'wrap',gap:5,marginBottom:12,
                background:'linear-gradient(135deg,rgba(14,165,233,0.06),rgba(99,102,241,0.06))',
                borderRadius:12,padding:'8px 10px',border:'1px solid rgba(14,165,233,0.15)'
              }}>
                {LANGUAGE_OPTIONS.map(l => {
                  const isActive = (summaryModalLang || 'English') === l.value;
                  const LANG_COLORS = {
                    English:  '#0ea5e9', Hindi: '#f97316', Malayalam:'#8b5cf6',
                    Marathi:  '#10b981', Tamil: '#ec4899', Telugu:   '#f59e0b',
                    Kannada:  '#ef4444', Gujarati:'#06b6d4',Bengali:  '#6366f1',
                  };
                  const bg = LANG_COLORS[l.value] || '#64748b';
                  return (
                    <button key={l.value} type="button"
                      onClick={() => setSummaryModalLang(l.value === 'English' ? '' : l.value)}
                      style={{
                        padding:'3px 10px',borderRadius:999,fontSize:11,fontWeight:700,
                        border:'none',cursor:'pointer',transition:'all 130ms ease',
                        background: isActive ? bg : 'rgba(255,255,255,0.9)',
                        color: isActive ? '#fff' : '#64748b',
                        boxShadow: isActive ? `0 2px 8px ${bg}55` : 'none',
                        transform: isActive ? 'scale(1.06)' : 'scale(1)',
                      }}
                    >{l.label}</button>
                  );
                })}
              </div>
              <div className="flex flex-wrap gap-2 items-center justify-between">
                <div className="flex gap-2">
                  <button
                    onClick={async () => {
                      const lang = summaryModalLang;
                      if (!lang || lang === 'English') return;
                      const chapterId = summaryModal.data?.chapterId;
                      if (!chapterId) return;
                      setSummaryModalTranslating(true);
                      try {
                        const res = await fetch(apiUrl(`/api/v1/chapters/${chapterId}/translate`), {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json', accept: 'application/json' },
                          body: JSON.stringify({ source_type: 'summary', target_language: lang })
                        });
                        if (res.ok) {
                          const data = await res.json();
                          setSummaryModal(prev => ({
                            ...prev,
                            data: { ...prev.data, summary: data.translated_text, language: lang }
                          }));
                        }
                      } catch (e) {
                        console.error('Modal translate error:', e);
                      } finally {
                        setSummaryModalTranslating(false);
                      }
                    }}
                    disabled={!summaryModalLang || summaryModalTranslating}
                    style={{
                      display:'flex',alignItems:'center',gap:5,padding:'7px 14px',
                      borderRadius:10,border:'none',cursor: summaryModalLang ? 'pointer' : 'not-allowed',
                      fontSize:12,fontWeight:700,transition:'all 150ms ease',
                      background: summaryModalLang ? 'linear-gradient(135deg,#0ea5e9,#6366f1)' : 'rgba(203,213,225,0.6)',
                      color: summaryModalLang ? '#fff' : '#94a3b8',
                      boxShadow: summaryModalLang ? '0 3px 10px rgba(14,165,233,0.3)' : 'none',
                      opacity: summaryModalTranslating ? 0.7 : 1,
                    }}
                  >
                    {summaryModalTranslating ? (
                      <><div className="animate-spin rounded-full h-3 w-3 border-2 border-white border-t-transparent" />Translating…</>
                    ) : (
                      <>
                        <svg style={{width:13,height:13}} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M3 5h12M9 3v2m1.048 9.5A18.022 18.022 0 016.412 9m6.088 9h7M11 21l5-10 5 10M12.751 5C11.783 10.77 8.07 15.61 3 18.129" />
                        </svg>
                        {summaryModalLang ? `Translate to ${summaryModalLang}` : 'Pick a language above'}
                      </>
                    )}
                  </button>
                  <button
                    onClick={() => downloadChapterSummary(summaryModal.data)}
                    className="download-pdf-btn px-4 py-2 bg-green-600 text-white rounded-md hover:bg-green-700 transition-colors flex items-center justify-center text-sm"
                  >
                    <svg className="w-4 h-4 mr-1.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                    </svg>
                    {t('chapters.downloadPdf')}
                  </button>
                </div>
              <button
                onClick={() => { setSummaryModal({ show: false, data: null }); setSummaryModalLang(''); }}
                className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors text-sm font-semibold"
              >
                Close
              </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Worksheet Modal */}
      {worksheetModal.show && worksheetModal.data && (
        <div className="teacher-overlay fixed inset-0 z-[70] flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" className="teacher-modal-surface teacher-modal-shell max-w-4xl">
            {/* Modal Header */}
            <div className="flex items-center justify-between p-6 border-b border-gray-200">
              <div>
                <h3 className="text-xl font-semibold text-gray-800">
                  Chapter {worksheetModal.data.chapterNumber} Worksheet
                </h3>
                <p className="text-sm text-gray-600 mt-1">{worksheetModal.data.chapterTitle}</p>
                <p className="text-xs text-gray-500 mt-1">
                  Generated on {new Date(worksheetModal.data.generatedAt).toLocaleString()}
                </p>
              </div>
              <button
                onClick={() => setWorksheetModal({ show: false, data: null })}
                className="teacher-modal-close p-2"
              >
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            {/* Modal Body - Scrollable */}
            <div className="teacher-modal-scroll p-6">
              <div className="mb-4">
                <span className="bg-indigo-100 text-indigo-800 text-sm font-medium px-3 py-1 rounded-full">
                  {worksheetModal.data.totalQuestions} Questions
                </span>
              </div>

              {/* Questions List */}
              <div className="space-y-6">
                {worksheetModal.data.questions.map((question, index) => (
                  <div key={index} className="bg-gray-50 rounded-lg p-4 border border-gray-200">
                    <div className="flex items-start justify-between mb-3">
                      <span className="bg-blue-600 text-white text-sm font-bold px-2 py-1 rounded">
                        Q{index + 1}
                      </span>
                      <div className="flex space-x-2">
                        <span className={`text-xs font-medium px-2 py-1 rounded ${
                          question.difficulty === 'easy' ? 'bg-green-100 text-green-800' :
                          question.difficulty === 'medium' ? 'bg-yellow-100 text-yellow-800' :
                          'bg-red-100 text-red-800'
                        }`}>
                          {question.difficulty.charAt(0).toUpperCase() + question.difficulty.slice(1)}
                        </span>
                        <span className="bg-sky-100 text-sky-800 text-xs font-medium px-2 py-1 rounded">
                          {question.question_type.split('_').map(word => 
                            word.charAt(0).toUpperCase() + word.slice(1)
                          ).join(' ')}
                        </span>
                      </div>
                    </div>

                    <p className="text-gray-800 font-medium mb-3">{question.question}</p>

                    {/* Options for multiple choice and true/false */}
                    {question.options && question.options.length > 0 && (
                      <div className="ml-4 mb-3">
                        {question.question_type === 'true_false' ? (
                          <div className="space-y-2">
                            {question.options.map((option, optIndex) => (
                              <label key={optIndex} className="flex items-center space-x-2">
                                <input type="radio" name={`question-${index}`} className="text-blue-600" />
                                <span className="text-gray-700">{option}</span>
                              </label>
                            ))}
                          </div>
                        ) : (
                          <ol className="list-decimal list-inside space-y-2">
                            {question.options.map((option, optIndex) => (
                              <li key={optIndex} className="text-gray-700">{option}</li>
                            ))}
                          </ol>
                        )}
                      </div>
                    )}

                    {/* Answer area for short answer and essay */}
                    {(question.question_type === 'short_answer' || question.question_type === 'essay') && (
                      <div className="ml-4">
                        {question.question_type === 'short_answer' ? (
                          <input 
                            type="text" 
                            placeholder="Enter your answer here..."
                            className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                        ) : (
                          <textarea
                            rows="4"
                            placeholder="Write your answer here..."
                            className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                        )}
                      </div>
                    )}

                    {/* Show Answer Button */}
                    <details className="mt-4">
                      <summary className="cursor-pointer text-sm text-blue-600 hover:text-blue-700 font-medium">
                        Show Answer
                      </summary>
                      <div className="mt-2 p-3 bg-green-50 border border-green-200 rounded">
                        <p className="text-sm text-green-800">
                          <strong>Correct Answer:</strong> {question.correct_answer}
                        </p>
                      </div>
                    </details>
                  </div>
                ))}
              </div>
            </div>

            {/* Modal Footer */}
            <div className="flex flex-col gap-3 border-t border-gray-200 bg-gray-50 p-6 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-col gap-3 sm:flex-row">
                <button
                  onClick={() => downloadWorksheetAsPDF(worksheetModal.data)}
                  className="px-4 py-2 bg-gradient-to-r from-emerald-600 to-sky-600 text-white rounded-md hover:from-emerald-700 hover:to-sky-700 transition-all transform hover:scale-105 shadow-lg flex items-center justify-center"
                >
                  <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414A1 1 0 0120 8.414V19a2 2 0 01-2 2z" />
                  </svg>
                  {t('chapters.downloadPdf', 'Download PDF')}
                </button>
              </div>
              <button
                onClick={() => setWorksheetModal({ show: false, data: null })}
                className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between mb-6">
        <h2 className="text-2xl font-bold text-gray-800">
          {t('chapters.title', 'Chapters')}
        </h2>
        <div className="flex items-center space-x-2">
          {book?.has_toc_extracted && (
            <span className="bg-green-100 text-green-800 text-xs font-medium px-2.5 py-0.5 rounded-full">
              {t('chapters.tocExtracted', 'TOC Extracted')}
            </span>
          )}
          <button
            onClick={fetchChapters}
            className="p-2 text-gray-600 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
            title="Refresh chapters"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"></path>
            </svg>
          </button>
        </div>
      </div>

      {/* Loading State */}
      {loading && (
        <div className="flex items-center justify-center py-8">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
          <span className="ml-3 text-gray-600">{t('chapters.loading', 'Loading chapters...')}</span>
        </div>
      )}

      {/* Error State */}
      {error && (
        <div className="bg-red-50 border border-red-300 rounded-lg p-4 text-red-700">
          <p className="font-semibold">{t('chapters.error', 'Error loading chapters')}</p>
          <p className="text-sm mt-1">{error}</p>
        </div>
      )}

      {/* No Chapters State */}
      {!loading && !error && chapters.length === 0 && (
        <div className="text-center py-12">
          <svg className="mx-auto h-12 w-12 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" 
              d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z">
            </path>
          </svg>
          <p className="mt-3 text-gray-600">
            {book?.has_toc_extracted 
              ? t('chapters.noChapters', 'No chapters found in this textbook')
              : t('chapters.tocNotExtracted', 'Table of Contents needs to be extracted first')}
          </p>
          {!book?.has_toc_extracted && (
            <p className="mt-2 text-sm text-gray-500">
              {t('chapters.extractTocHint', 'Use the "Set Table of Contents" button to extract chapters')}
            </p>
          )}
          {book?.has_toc_extracted && (
            <div className="mt-4">
              <p className="text-sm text-gray-500 mb-2">
                TOC has been extracted but chapters are not created yet.
              </p>
              <button
                onClick={async () => {
                  if (onChapterClick) {
                    // Trigger chapter processing through parent component
                    onChapterClick({ action: 'process_chapters' });
                  }
                }}
                className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
              >
                Process Chapters from TOC
              </button>
            </div>
          )}
        </div>
      )}

      {/* Action Buttons for All Chapters */}
      {!loading && !error && chapters.length > 0 && (
        <div className="mb-4 flex flex-col gap-3 rounded-xl border border-[#8EBD9D]/25 bg-[#EEE5C2]/35 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-bold text-[#1B475D]">Plan the whole book</p>
            <p className="text-xs text-slate-600">Assign chapters with dates, hours, difficulty, and priority.</p>
          </div>
          <button
            onClick={() => {
              // Initialize schedule chapters with all chapters
              const initialChapters = chapters.map((ch, index) => ({
                chapter_id: ch.id,
                chapter_name: ch.title,
                chapter_number: ch.chapter_number || ch.number || index + 1,
                target_completion_date: '',
                estimated_hours: estimateChapterStudyHours(ch.end_page - ch.start_page + 1),
                priority: 'medium',
                difficulty: 'medium',
                isSelected: true,
                page_count: ch.end_page - ch.start_page + 1
              }));
              setScheduleChapters(initialChapters);
              setScheduleSettings(prev => ({
                ...prev,
                start_date: getTodayDateInputValue(),
                exam_date: '',
                auto_schedule: true,
                break_days: []
              }));
              setScheduleError(null);
              setShowScheduleModal(true);
            }}
            className="inline-flex items-center justify-center rounded-xl bg-[#1B475D] px-4 py-2 text-sm font-bold text-white shadow-md transition-all hover:bg-[#2A6075]"
          >
            <svg className="w-5 h-5 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"></path>
            </svg>
            Create Study Schedule
          </button>
        </div>
      )}

      {/* Chapters List - To be populated when data is available */}
      {!loading && !error && chapters.length > 0 && (
        <div className="space-y-3">
          {/* Chapter items will be mapped here */}
          {chapters.map((chapter) => (
            <div 
              key={chapter.id}
              className="overflow-hidden rounded-xl border border-[#8EBD9D]/30 bg-white shadow-sm transition-shadow hover:shadow-md"
            >
              <div
                role="button"
                tabIndex={0}
                onClick={() => handleChapterClick(chapter)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    handleChapterClick(chapter);
                  }
                }}
                className="w-full px-4 py-3 flex flex-col gap-3 hover:bg-[#EEE5C2]/25 transition-colors sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-center flex-1 text-left">
                  <span className="mr-3 flex h-10 w-10 items-center justify-center rounded-xl bg-[#FAD564] text-sm font-black text-[#1B475D]">
                    {chapter.chapter_number || chapter.number}
                  </span>
                  <div>
                    <h3 className="font-bold text-[#1B475D]">{chapter.title}</h3>
                    <p className="text-sm text-gray-500 mt-1">
                      {t('chapters.pages', 'Pages')}: {chapter.start_page} - {chapter.end_page}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {chapter.has_pdf && (
                    <span className="chapter-status-pill text-emerald-700" title="PDF Available">
                      <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                        <path fillRule="evenodd" d="M4 4a2 2 0 012-2h4.586A2 2 0 0112 2.586L15.414 6A2 2 0 0116 7.414V16a2 2 0 01-2 2H6a2 2 0 01-2-2V4z" clipRule="evenodd" />
                      </svg>
                    </span>
                  )}
                  {chapter.has_text && (
                    <span className="chapter-status-pill text-[#1B475D]" title="Text Extracted">
                      <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                        <path fillRule="evenodd" d="M4 4a2 2 0 012-2h4.586A2 2 0 0112 2.586L15.414 6A2 2 0 0116 7.414V16a2 2 0 01-2 2H6a2 2 0 01-2-2V4z" clipRule="evenodd" />
                      </svg>
                    </span>
                  )}
                  <span className="chapter-status-pill">
                    {chapter.end_page - chapter.start_page + 1} {t('chapters.pagesCount', 'pages')}
                  </span>
                  {/* Quick Ask AI Button */}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleOpenChat(chapter);
                    }}
                    type="button"
                    className="inline-flex items-center rounded-full bg-[#1B475D] px-3 py-1.5 text-xs font-bold text-white transition-colors hover:bg-[#2A6075]"
                    title="Ask questions about this chapter"
                  >
                    <svg className="w-3 h-3 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z"></path>
                    </svg>
                    Ask AI
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleChapter(chapter.id);
                    }}
                    type="button"
                    className="rounded-lg p-2 hover:bg-[#EEE5C2]"
                  >
                    <svg 
                      className={`w-5 h-5 text-gray-600 transform transition-transform ${
                        expandedChapters.has(chapter.id) ? 'rotate-180' : ''
                      }`} 
                      fill="none" 
                      stroke="currentColor" 
                      viewBox="0 0 24 24"
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7"></path>
                    </svg>
                  </button>
                </div>
              </div>
              
              {/* Expanded chapter details */}
              {expandedChapters.has(chapter.id) && (
                <div className="border-t border-[#8EBD9D]/20 bg-[#F7F4E7]/60 px-4 py-4">
                  {loadingDetails[chapter.id] ? (
                    <div className="flex items-center justify-center py-4">
                      <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-blue-600"></div>
                      <span className="ml-2 text-sm text-gray-600">Loading chapter details...</span>
                    </div>
                  ) : chapterDetails[chapter.id]?.error ? (
                    <div className="text-red-600 text-sm">
                      Error loading details: {chapterDetails[chapter.id].error}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {/* Chapter Status - Use details from API if available, fallback to basic chapter info */}
                      <div className="flex items-center space-x-4 text-sm">
                        <div className="flex items-center">
                          <span className="font-medium text-gray-700 mr-2">PDF:</span>
                          {(chapterDetails[chapter.id]?.has_pdf ?? chapter.has_pdf) ? (
                            <span className="text-green-600 flex items-center">
                              <svg className="w-4 h-4 mr-1" fill="currentColor" viewBox="0 0 20 20">
                                <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                              </svg>
                              Available
                            </span>
                          ) : (
                            <span className="text-gray-500">Not extracted</span>
                          )}
                        </div>
                        <div className="flex items-center">
                          <span className="font-medium text-gray-700 mr-2">Text:</span>
                          {(chapterDetails[chapter.id]?.has_text ?? chapter.has_text) ? (
                            <span className="text-green-600 flex items-center">
                              <svg className="w-4 h-4 mr-1" fill="currentColor" viewBox="0 0 20 20">
                                <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                              </svg>
                              Extracted
                            </span>
                          ) : (
                            <span className="text-gray-500">Not extracted</span>
                          )}
                        </div>
                        <div className="flex items-center">
                          <span className="font-medium text-gray-700 mr-2">Summary:</span>
                          {(chapterDetails[chapter.id]?.has_summary ?? chapter.has_summary) ? (
                            <span className="text-green-600 flex items-center">
                              <svg className="w-4 h-4 mr-1" fill="currentColor" viewBox="0 0 20 20">
                                <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                              </svg>
                              Generated
                            </span>
                          ) : (
                            <span className="text-gray-500">Not generated</span>
                          )}
                        </div>
                      </div>
                      
                      {/* Text Statistics if available */}
                      {chapterDetails[chapter.id]?.textStats && (
                        <div className="bg-white rounded-lg p-3 border border-gray-200">
                          <h4 className="font-medium text-gray-700 mb-2">Text Statistics:</h4>
                          <div className="grid grid-cols-3 gap-4 text-sm">
                            <div>
                              <span className="text-gray-500">Words:</span>
                              <span className="ml-2 font-semibold">{chapterDetails[chapter.id].textStats.wordCount.toLocaleString()}</span>
                            </div>
                            <div>
                              <span className="text-gray-500">Characters:</span>
                              <span className="ml-2 font-semibold">{chapterDetails[chapter.id].textStats.totalLength.toLocaleString()}</span>
                            </div>
                            <div>
                              <span className="text-gray-500">Extracted Pages:</span>
                              <span className="ml-2 font-semibold">{chapterDetails[chapter.id].textStats.pageCount}</span>
                            </div>
                          </div>
                        </div>
                      )}
                      
                      {/* Text Preview if available */}
                      {chapterDetails[chapter.id]?.textPreview && (
                        <div className="bg-white rounded-lg p-3 border border-gray-200">
                          <h4 className="font-medium text-gray-700 mb-2">Text Preview:</h4>
                          <p className="text-sm text-gray-600 leading-relaxed font-mono whitespace-pre-wrap">
                            {chapterDetails[chapter.id].textPreview}
                          </p>
                        </div>
                      )}
                      
                      {/* Summary if available */}
                      {(chapterDetails[chapter.id]?.summary || chapter.summary) && (
                        <div className="mt-3 bg-blue-50 rounded-lg p-3 border border-blue-200">
                          <div className="flex items-center justify-between mb-2">
                            <h4 className="font-medium text-gray-700">Summary:</h4>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setSummaryModal({
                                  show: true,
                                  data: {
                                    chapterId: chapter.id,
                                    chapterTitle: chapter.title,
                                    chapterNumber: chapter.chapter_number || chapter.number,
                                    summary: chapterDetails[chapter.id]?.summary || chapter.summary,
                                    keyConcepts: chapterDetails[chapter.id]?.key_concepts || [],
                                    language: 'English'
                                  }
                                });
                              }}
                              className="text-blue-600 hover:text-blue-700 text-sm"
                            >
                              View Full Summary
                            </button>
                          </div>
                          <p className="text-sm text-gray-600 leading-relaxed line-clamp-3">
                            {chapterDetails[chapter.id]?.summary || chapter.summary}
                          </p>
                          {chapterDetails[chapter.id]?.key_concepts && chapterDetails[chapter.id].key_concepts.length > 0 && (
                            <div className="mt-2">
                              <span className="text-xs font-semibold text-gray-700">Key Concepts: </span>
                              <span className="text-xs text-gray-600">
                                {chapterDetails[chapter.id].key_concepts.slice(0, 3).join(', ')}
                                {chapterDetails[chapter.id].key_concepts.length > 3 && '...'}
                              </span>
                            </div>
                          )}
                        </div>
                      )}
                      
                      {/* Additional metadata from API */}
                      {chapterDetails[chapter.id]?.created_at && (
                        <div className="text-xs text-gray-500 space-y-1">
                          <div>Created: {new Date(chapterDetails[chapter.id].created_at).toLocaleString()}</div>
                          {chapterDetails[chapter.id]?.updated_at && (
                            <div>Updated: {new Date(chapterDetails[chapter.id].updated_at).toLocaleString()}</div>
                          )}
                        </div>
                      )}
                      
                      {/* Actions */}
                      <div className="chapter-tool-grid mt-3">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleEditChapter(chapter);
                          }}
                          className="px-3 py-1 bg-yellow-600 text-white text-sm rounded hover:bg-yellow-700 transition-colors flex items-center"
                        >
                          <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"></path>
                          </svg>
                          Edit
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            confirmDeleteChapter(chapter);
                          }}
                          disabled={deletingChapter === chapter.id}
                          className="px-3 py-1 bg-red-600 text-white text-sm rounded hover:bg-red-700 transition-colors flex items-center disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          {deletingChapter === chapter.id ? (
                            <>
                              <div className="animate-spin rounded-full h-3 w-3 border-b-2 border-white mr-1"></div>
                              Deleting...
                            </>
                          ) : (
                            <>
                              <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path>
                              </svg>
                              Delete
                            </>
                          )}
                        </button>
                        {(chapterDetails[chapter.id]?.has_text ?? chapter.has_text) && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              // You can implement full text view in a modal here
                              console.log('View full chapter text:', chapter.id);
                            }}
                            className="px-3 py-1 bg-gray-600 text-white text-sm rounded hover:bg-gray-700 transition-colors"
                          >
                            View Full Text
                          </button>
                        )}
                        {/* Summary: language pill selector + action button */}
                        <div className="flex flex-col gap-1.5 w-full" onClick={e => e.stopPropagation()}>
                          {/* Language pill strip */}
                          <div style={{
                            display:'flex',flexWrap:'wrap',gap:'4px',
                            background:'linear-gradient(135deg,rgba(14,165,233,0.06),rgba(99,102,241,0.06))',
                            borderRadius:12,padding:'6px 8px',
                            border:'1px solid rgba(14,165,233,0.15)'
                          }}>
                            {LANGUAGE_OPTIONS.map(l => {
                              const isActive = (summaryLanguage[chapter.id] || 'English') === l.value;
                              const LANG_COLORS = {
                                English:  {bg:'#0ea5e9',text:'#fff'},
                                Hindi:    {bg:'#f97316',text:'#fff'},
                                Malayalam:{bg:'#8b5cf6',text:'#fff'},
                                Marathi:  {bg:'#10b981',text:'#fff'},
                                Tamil:    {bg:'#ec4899',text:'#fff'},
                                Telugu:   {bg:'#f59e0b',text:'#fff'},
                                Kannada:  {bg:'#ef4444',text:'#fff'},
                                Gujarati: {bg:'#06b6d4',text:'#fff'},
                                Bengali:  {bg:'#6366f1',text:'#fff'},
                              };
                              const color = LANG_COLORS[l.value] || {bg:'#64748b',text:'#fff'};
                              return (
                                <button key={l.value} type="button"
                                  onClick={() => setSummaryLanguage(prev => ({...prev,[chapter.id]:l.value==='English'?'':l.value}))}
                                  style={{
                                    padding:'3px 9px',borderRadius:999,fontSize:11,fontWeight:700,
                                    border:'none',cursor:'pointer',transition:'all 130ms ease',letterSpacing:'0.02em',
                                    background: isActive ? color.bg : 'rgba(255,255,255,0.85)',
                                    color: isActive ? color.text : '#64748b',
                                    boxShadow: isActive ? `0 2px 8px ${color.bg}55` : 'none',
                                    transform: isActive ? 'scale(1.05)' : 'scale(1)',
                                  }}
                                >{l.label}</button>
                              );
                            })}
                          </div>
                          {/* Generate / Regenerate button */}
                          <button
                            onClick={(e) => { e.stopPropagation(); handleGenerateSummary(chapter); }}
                            disabled={generatingSummary[chapter.id]}
                            style={{
                              display:'flex',alignItems:'center',justifyContent:'center',gap:6,
                              padding:'7px 14px',borderRadius:10,border:'none',cursor:'pointer',
                              fontSize:12,fontWeight:700,transition:'all 150ms ease',
                              background: generatingSummary[chapter.id]
                                ? 'rgba(14,165,233,0.4)'
                                : 'linear-gradient(135deg,#0ea5e9,#6366f1)',
                              color:'#fff',
                              boxShadow: generatingSummary[chapter.id] ? 'none' : '0 3px 10px rgba(14,165,233,0.35)',
                              opacity: generatingSummary[chapter.id] ? 0.7 : 1,
                            }}
                          >
                            {generatingSummary[chapter.id] ? (
                              <>
                                <div className="animate-spin rounded-full h-3 w-3 border-2 border-white border-t-transparent" />
                                {(chapterDetails[chapter.id]?.has_summary || chapter.has_summary) ? 'Regenerating…' : 'Generating…'}
                              </>
                            ) : (
                              <>
                                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5"
                                    d={summaryLanguage[chapter.id]
                                      ? "M3 5h12M9 3v2m1.048 9.5A18.022 18.022 0 016.412 9m6.088 9h7M11 21l5-10 5 10M12.751 5C11.783 10.77 8.07 15.61 3 18.129"
                                      : "M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z"
                                    }
                                  />
                                </svg>
                                {(chapterDetails[chapter.id]?.has_summary || chapter.has_summary)
                                  ? `Regenerate${summaryLanguage[chapter.id] ? ` in ${summaryLanguage[chapter.id]}` : ''}`
                                  : `Summarise${summaryLanguage[chapter.id] ? ` in ${summaryLanguage[chapter.id]}` : ''}`
                                }
                              </>
                            )}
                          </button>
                        </div>
                        {/* Worksheet Buttons */}
                        {!generatedWorksheets[chapter.id] ? (
                          // Show single generate button if worksheet not yet generated
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedChapterForWorksheet(chapter);
                              setShowWorksheetSettings(true);
                            }}
                            disabled={generatingWorksheet[chapter.id]}
                            className="px-3 py-1 bg-indigo-600 text-white text-sm rounded hover:bg-indigo-700 transition-colors flex items-center disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            {generatingWorksheet[chapter.id] ? (
                              <>
                                <div className="animate-spin rounded-full h-3 w-3 border-b-2 border-white mr-1"></div>
                                Generating...
                              </>
                            ) : (
                              <>
                                <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01"></path>
                                </svg>
                                Generate Worksheet
                              </>
                            )}
                          </button>
                        ) : (
                          // Show view and regenerate buttons if worksheet exists
                          <>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                // Get cached worksheet (without regenerate flag)
                                handleGenerateWorksheet(chapter, 10, false);
                              }}
                              disabled={generatingWorksheet[chapter.id]}
                              className="px-3 py-1 bg-indigo-600 text-white text-sm rounded hover:bg-indigo-700 transition-colors flex items-center disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                              {generatingWorksheet[chapter.id] ? (
                                <>
                                  <div className="animate-spin rounded-full h-3 w-3 border-b-2 border-white mr-1"></div>
                                  Loading...
                                </>
                              ) : (
                                <>
                                  <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01"></path>
                                  </svg>
                                  View Worksheet
                                </>
                              )}
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                // Force regenerate with new questions
                                handleGenerateWorksheet(chapter, 10, true);
                              }}
                              disabled={generatingWorksheet[chapter.id]}
                              className="px-3 py-1 bg-orange-600 text-white text-sm rounded hover:bg-orange-700 transition-colors flex items-center disabled:opacity-50 disabled:cursor-not-allowed"
                              title="Generate a new worksheet with different questions"
                            >
                              {generatingWorksheet[chapter.id] ? (
                                <>
                                  <div className="animate-spin rounded-full h-3 w-3 border-b-2 border-white mr-1"></div>
                                  Regenerating...
                                </>
                              ) : (
                                <>
                                  <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"></path>
                                  </svg>
                                  New Worksheet
                                </>
                              )}
                            </button>
                          </>
                        )}
                        {(chapterDetails[chapter.id]?.has_text ?? chapter.has_text) && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              openLessonPlanner(chapter);
                            }}
                            className="px-3 py-1 bg-sky-600 text-white text-sm rounded hover:bg-sky-700 transition-colors flex items-center"
                          >
                            <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 6.253v11.494m-9-5.747h18"></path>
                            </svg>
                            Lesson Plan
                          </button>
                        )}
                        {(chapterDetails[chapter.id]?.has_text ?? chapter.has_text) && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              openQuizBuilder(chapter);
                            }}
                            className="px-3 py-1 bg-sky-600 text-white text-sm rounded hover:bg-sky-700 transition-colors flex items-center"
                          >
                            <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 10h.01M12 10h.01M16 10h.01M9 16h6"></path>
                            </svg>
                            Quiz
                          </button>
                        )}
                        {(chapterDetails[chapter.id]?.has_text ?? chapter.has_text) && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              openTranslationStudio(chapter);
                            }}
                            className="px-3 py-1 bg-emerald-600 text-white text-sm rounded hover:bg-emerald-700 transition-colors flex items-center"
                          >
                            <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 5h12M9 3v2m4 13l4-9 4 9m-.9-2h-6.2"></path>
                            </svg>
                            Translate
                          </button>
                        )}
                        {(chapterDetails[chapter.id]?.has_text ?? chapter.has_text) && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              openReadingEvaluation(chapter);
                            }}
                            className="px-3 py-1 bg-rose-600 text-white text-sm rounded hover:bg-rose-700 transition-colors flex items-center"
                          >
                            <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3zm0 18v4m-4 0h8"></path>
                            </svg>
                            Reading Eval
                          </button>
                        )}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenChat(chapter);
                          }}
                          className="px-3 py-1 bg-teal-600 text-white text-sm rounded hover:bg-teal-700 transition-colors flex items-center"
                        >
                          <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"></path>
                          </svg>
                          Ask Questions
                        </button>
                        {generatingSummary[chapter.id] && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              // You can implement summary generation here
                              console.log('Generate summary for chapter:', chapter.id);
                            }}
                            className="px-3 py-1 bg-orange-600 text-white text-sm rounded hover:bg-orange-700 transition-colors"
                          >
                            Generate Summary
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <LessonPlanModal
        state={lessonPlanModal}
        settings={lessonPlanSettings}
        languageOptions={LANGUAGE_OPTIONS}
        onSettingsChange={(field, value) => setLessonPlanSettings((prev) => ({ ...prev, [field]: value }))}
        onGenerate={handleGenerateLessonPlan}
        onClose={() => setLessonPlanModal(createToolModalState())}
      />

      <QuizModal
        state={quizModal}
        settings={quizSettings}
        languageOptions={LANGUAGE_OPTIONS}
        onSettingsChange={(field, value) => setQuizSettings((prev) => ({ ...prev, [field]: value }))}
        onGenerate={handleGenerateQuiz}
        onClose={() => setQuizModal(createToolModalState())}
      />

      <TranslationModal
        state={translationModal}
        settings={translationSettings}
        languageOptions={LANGUAGE_OPTIONS}
        onSettingsChange={(field, value) => setTranslationSettings((prev) => ({ ...prev, [field]: value }))}
        onGenerate={handleGenerateTranslation}
        onClose={() => setTranslationModal(createToolModalState())}
      />

      <ReadingEvaluationModal
        state={readingEvaluationModal}
        referenceText={readingReferenceText}
        language={readingLanguage}
        languageOptions={LANGUAGE_OPTIONS}
        isRecording={isReadingRecording}
        onReferenceChange={setReadingReferenceText}
        onLanguageChange={setReadingLanguage}
        onStartRecording={handleStartReadingRecording}
        onStopRecording={handleStopReadingRecording}
        onClose={async () => {
          const recorder = readingMediaRecorderRef.current;
          readingMediaRecorderRef.current = null;
          if (recorder?.cancel) {
            await recorder.cancel();
          }
          setIsReadingRecording(false);
          setReadingEvaluationModal(createToolModalState());
        }}
      />

      {/* Chat Modal */}
      {showChatModal && selectedChapterForChat && (
        <div
          className="teacher-overlay fixed inset-0 z-[70] flex items-center justify-center p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              void closeChatModal();
            }
          }}
        >
          <div role="dialog" aria-modal="true" className="teacher-modal-surface teacher-modal-shell max-w-4xl w-full max-h-[90vh] flex flex-col">
            {/* Chat Header */}
            <div className="flex flex-col gap-4 border-b border-gray-200 p-6 sm:flex-row sm:items-start sm:justify-between flex-shrink-0">
              <div>
                <h3 className="text-xl font-semibold text-gray-800">
                  Chat about Chapter {selectedChapterForChat.chapter_number || selectedChapterForChat.number}
                </h3>
                <p className="text-sm text-gray-600 mt-1">{selectedChapterForChat.title}</p>
              </div>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={includeContext}
                    onChange={(e) => setIncludeContext(e.target.checked)}
                    className="rounded text-blue-600"
                  />
                  <span className="text-gray-700">Use chapter context</span>
                </label>
                <button
                  onClick={() => {
                    void closeChatModal();
                  }}
                  className="teacher-modal-close p-2"
                >
                  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            </div>

            {/* Chat Messages Area */}
            <div className="p-6 space-y-4 flex-1 overflow-y-auto">
              {chatMessages.length === 0 && (
                <div className="text-center py-8">
                  <svg className="w-16 h-16 text-gray-400 mx-auto mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z"></path>
                  </svg>
                  <p className="text-gray-500">Start a conversation by asking a question about this chapter</p>
                  <div className="mt-4 space-y-2">
                    <p className="text-sm text-gray-600">Example questions:</p>
                    <div className="flex flex-wrap justify-center gap-2">
                      {[
                        "What are the key concepts in this chapter?",
                        "Can you summarize the main points?",
                        "Explain the most important formula",
                        "What should I focus on for exams?"
                      ].map((example, idx) => (
                        <button
                          key={idx}
                          onClick={() => setCurrentMessage(example)}
                          className="px-3 py-1 bg-gray-100 text-gray-700 rounded-full text-sm hover:bg-gray-200 transition-colors"
                        >
                          {example}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
              
              {chatMessages.map((message, index) => (
                <div
                  key={index}
                  className={`flex ${
                    message.type === 'user' ? 'justify-end' : 'justify-start'
                  }`}
                >
                  <div
                    className={`max-w-3xl rounded-lg px-4 py-3 ${
                      message.type === 'user'
                        ? 'bg-blue-600 text-white'
                        : message.type === 'error'
                        ? 'bg-red-100 text-red-800'
                        : 'bg-gray-100 text-gray-800'
                    }`}
                  >
                    {message.type === 'assistant' && (
                      <div className="flex items-start space-x-2 mb-2">
                        <svg className="w-5 h-5 text-blue-600 flex-shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z"></path>
                        </svg>
                        <span className="font-semibold text-gray-700">AI Assistant</span>
                        {message.confidenceScore && (
                          <span className="text-xs bg-green-100 text-green-800 px-2 py-1 rounded-full">
                            {Math.round(message.confidenceScore * 100)}% confident
                          </span>
                        )}
                      </div>
                    )}
                    {message.type === 'user' && (
                      <div className="flex items-center space-x-2 mb-2">
                        <svg className="w-5 h-5 text-white/80" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"></path>
                        </svg>
                        <span className="font-semibold text-white/90">You</span>
                      </div>
                    )}
                    <p className="whitespace-pre-wrap">{message.content}</p>
                    {message.relatedConcepts && message.relatedConcepts.length > 0 && (
                      <div className="mt-3 pt-3 border-t border-gray-300">
                        <p className="text-sm font-semibold mb-1">Related Concepts:</p>
                        <div className="flex flex-wrap gap-1">
                          {message.relatedConcepts.map((concept, idx) => (
                            <span
                              key={idx}
                              className="text-xs bg-blue-100 text-blue-800 px-2 py-1 rounded"
                            >
                              {concept}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                    <div className="text-xs text-gray-500 mt-2">
                      {new Date(message.timestamp).toLocaleTimeString()}
                    </div>
                  </div>
                </div>
              ))}
              
              {isSendingMessage && (
                <div className="flex justify-start">
                  <div className="bg-gray-100 rounded-lg px-4 py-3">
                    <div className="flex space-x-2">
                      <div className="animate-bounce w-2 h-2 bg-gray-600 rounded-full"></div>
                      <div className="animate-bounce w-2 h-2 bg-gray-600 rounded-full" style={{ animationDelay: '0.1s' }}></div>
                      <div className="animate-bounce w-2 h-2 bg-gray-600 rounded-full" style={{ animationDelay: '0.2s' }}></div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Chat Input Area */}
            <div className="border-t border-gray-200 p-4 sm:p-5 flex-shrink-0">
              {chatError && (
                <div className="mb-3 p-3 bg-red-100 border border-red-300 rounded-md text-sm text-red-700">
                  {chatError}
                </div>
              )}
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  value={currentMessage}
                  onChange={(e) => setCurrentMessage(e.target.value)}
                  onKeyPress={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSendMessage();
                    }
                  }}
                  placeholder={isRecording ? 'Recording... click stop to finish' : isTranscribing ? 'Transcribing audio...' : 'Type your question or use the mic...'}
                  className="flex-1 px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  disabled={isSendingMessage || isRecording || isTranscribing}
                />
                {/* Microphone / Stop Recording Button */}
                {isTranscribing ? (
                  <button
                    disabled
                    className="px-3 py-2 bg-gray-200 text-gray-500 rounded-lg flex items-center cursor-not-allowed"
                    title="Transcribing audio..."
                  >
                    <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-blue-600"></div>
                  </button>
                ) : isRecording ? (
                  <button
                    onClick={handleStopRecording}
                    className="px-3 py-2 bg-red-100 text-red-600 rounded-lg hover:bg-red-200 transition-colors flex items-center border border-red-300"
                    title="Stop recording"
                  >
                    <span className="relative flex h-5 w-5 items-center justify-center">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
                      <svg className="relative w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                        <rect x="6" y="6" width="12" height="12" rx="2" />
                      </svg>
                    </span>
                  </button>
                ) : (
                  <button
                    onClick={handleStartRecording}
                    disabled={isSendingMessage}
                    className="px-3 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-blue-100 hover:text-blue-600 transition-colors flex items-center disabled:opacity-50 disabled:cursor-not-allowed border border-gray-300"
                    title="Record audio message"
                  >
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3z" />
                    </svg>
                  </button>
                )}
                <button
                  onClick={handleSendMessage}
                  disabled={!currentMessage.trim() || isSendingMessage || isRecording || isTranscribing}
                  className="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center"
                >
                  {isSendingMessage ? (
                    <>
                      <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                      Sending...
                    </>
                  ) : (
                    <>
                      <svg className="w-5 h-5 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8"></path>
                      </svg>
                      Send
                    </>
                  )}
                </button>
              </div>
              <div className="mt-2 text-xs text-gray-500">
                {isRecording ? (
                  <span className="text-red-500 font-medium">● Recording in progress — click the stop button when done</span>
                ) : isTranscribing ? (
                  <span className="text-blue-500 font-medium">Transcribing your audio...</span>
                ) : (
                  'Press Enter to send • Click the mic to use voice input • The AI will use chapter content to provide accurate answers'
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Study Schedule Creation Modal */}
      {showScheduleModal && (
        <div className="teacher-overlay fixed inset-0 z-[70] flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" className="teacher-modal-surface teacher-modal-shell max-w-4xl w-full max-h-[90vh] flex flex-col">
            {/* Modal Header */}
            <div className="flex flex-col gap-4 border-b border-gray-200 bg-gradient-to-r from-sky-50 to-emerald-50 p-6 sm:flex-row sm:items-start sm:justify-between flex-shrink-0">
              <div>
                <h3 className="text-2xl font-bold text-gray-800">
                  Create Study Schedule
                </h3>
                <p className="text-sm text-gray-600 mt-1">Pick the chapters, set daily study time, and let Sahayak assign a teacher-ready plan.</p>
              </div>
              <button
                onClick={() => {
                  setShowScheduleModal(false);
                  setScheduleError(null);
                  setAiPhaseAdvice('');
                }}
                className="teacher-modal-close p-2"
              >
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            {/* Modal Body - Scrollable */}
            <div className="teacher-modal-scroll p-6 flex-1 overflow-y-auto">
              {scheduleError && (
                <div className="mb-4 p-3 bg-red-100 border border-red-300 rounded-md text-sm text-red-700">
                  <div className="flex items-start">
                    <svg className="w-5 h-5 mr-2 mt-0.5 flex-shrink-0" fill="currentColor" viewBox="0 0 20 20">
                      <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z" clipRule="evenodd" />
                    </svg>
                    <div>
                      <strong className="font-semibold">Error:</strong> {typeof scheduleError === 'string' ? scheduleError : 'An error occurred while generating the schedule. Please check your inputs and try again.'}
                    </div>
                  </div>
                </div>
              )}

              {/* Teaching Phase + AI Auto-fill */}
              <div className="mb-6 rounded-xl border border-[rgba(142,189,157,0.5)] bg-gradient-to-br from-[#f5f9f7] to-[#fffdf8] p-4">
                <div className="mb-3 flex items-center gap-2">
                  <svg className="h-4 w-4 text-[#4f8264]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 10V3L4 14h7v7l9-11h-7z" />
                  </svg>
                  <span className="text-sm font-bold tracking-wide text-[#1b475d] uppercase">AI Auto-fill</span>
                  <span className="ml-1 text-xs text-[#657b81]">— Pick a phase, AI fills priority, difficulty &amp; hours for selected chapters</span>
                </div>

                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  {/* Phase pills */}
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {[
                      { value: 'introduction', label: 'Introduction', sub: 'Early term' },
                      { value: 'midterm', label: 'Mid-Term', sub: 'Core focus' },
                      { value: 'preexam', label: 'Pre-Exam', sub: 'High intensity' },
                      { value: 'enrichment', label: 'Enrichment', sub: 'Relaxed pace' },
                    ].map(phase => (
                      <button
                        key={phase.value}
                        type="button"
                        onClick={() => setScheduleTeachingPhase(phase.value)}
                        className={`rounded-lg border px-3 py-2.5 text-left transition-all ${
                          scheduleTeachingPhase === phase.value
                            ? 'border-[#1b475d] bg-[#1b475d] text-white shadow-md'
                            : 'border-[rgba(142,189,157,0.6)] bg-white text-[#38505a] hover:border-[#4f8264] hover:bg-[#f1f7f5]'
                        }`}
                      >
                        <span className="block text-sm font-semibold leading-tight">{phase.label}</span>
                        <span className={`block text-xs mt-0.5 ${scheduleTeachingPhase === phase.value ? 'text-[#fad564]' : 'text-[#657b81]'}`}>{phase.sub}</span>
                      </button>
                    ))}
                  </div>

                  {/* Auto-fill button */}
                  <button
                    type="button"
                    onClick={handleAiAutoFill}
                    disabled={aiFillingSchedule || !scheduleTeachingPhase}
                    className="flex shrink-0 items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-[#4f8264] to-[#1b6178] px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-all hover:from-[#315942] hover:to-[#1b475d] hover:-translate-y-px disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {aiFillingSchedule ? (
                      <>
                        <div className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                        Filling...
                      </>
                    ) : (
                      <>
                        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 10V3L4 14h7v7l9-11h-7z" />
                        </svg>
                        Auto-fill with AI
                      </>
                    )}
                  </button>
                </div>

                {!scheduleTeachingPhase && (
                  <p className="mt-2 text-xs text-[#657b81]">Select a phase above to enable AI auto-fill.</p>
                )}

                {aiPhaseAdvice && (
                  <div className="mt-3 flex items-start gap-2 rounded-lg border border-[rgba(250,213,100,0.5)] bg-[#fff9eb] px-4 py-2.5 text-sm text-[#8a6924]">
                    <svg className="mt-0.5 h-4 w-4 shrink-0" fill="currentColor" viewBox="0 0 20 20">
                      <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clipRule="evenodd" />
                    </svg>
                    <span><span className="font-semibold">AI advice:</span> {aiPhaseAdvice}</span>
                  </div>
                )}
              </div>

              {/* Study Settings */}
              <div className="mb-6 bg-gray-50 rounded-lg p-4">
                <h4 className="text-lg font-semibold text-gray-800 mb-4">Study Settings</h4>

                <div className="mb-4 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-800">
                  <strong className="font-semibold">Quick plan mode:</strong> leave auto-plan on, choose a start date, and optionally add an exam date. The app will assign chapter dates automatically.
                </div>

                {/* Date Settings Row */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Start Date <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="date"
                      min={new Date().toISOString().split('T')[0]}
                      value={scheduleSettings.start_date}
                      onChange={(e) => setScheduleSettings(prev => ({
                        ...prev,
                        start_date: e.target.value
                      }))}
                      className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-sky-500"
                      required
                    />
                  </div>
                  
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Target/Exam Date (Optional)
                    </label>
                    <input
                      type="date"
                      min={scheduleSettings.start_date || new Date().toISOString().split('T')[0]}
                      value={scheduleSettings.exam_date}
                      onChange={(e) => setScheduleSettings(prev => ({
                        ...prev,
                        exam_date: e.target.value
                      }))}
                      className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                  
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Planning Mode
                    </label>
                    <button
                      onClick={() => setScheduleSettings(prev => ({
                        ...prev,
                        auto_schedule: !prev.auto_schedule
                      }))}
                      className={`w-full px-4 py-2 rounded-md transition-colors flex items-center justify-center ${
                        scheduleSettings.auto_schedule
                          ? 'bg-blue-500 text-white'
                          : 'bg-gray-200 text-gray-700'
                      }`}
                      title="Automatically assign chapter dates or enter them manually"
                    >
                      <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" 
                          d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                      </svg>
                      {scheduleSettings.auto_schedule ? 'Quick plan' : 'Manual dates'}
                    </button>
                  </div>
                </div>
                
                {/* Study Hours and Weekends Row */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Study Hours Per Day <span className="text-red-500">*</span>
                    </label>
                    <div className="flex items-center space-x-3">
                      <input
                        type="range"
                        min="0.5"
                        max="12"
                        step="0.5"
                        value={scheduleSettings.study_hours_per_day}
                        onChange={(e) => setScheduleSettings(prev => ({
                          ...prev,
                          study_hours_per_day: parseFloat(e.target.value)
                        }))}
                        className="flex-1"
                      />
                      <input
                        type="number"
                        min="0.5"
                        max="12"
                        step="0.5"
                        value={scheduleSettings.study_hours_per_day}
                        onChange={(e) => {
                          const val = parseFloat(e.target.value);
                          if (!isNaN(val) && val >= 0.5 && val <= 12) {
                            setScheduleSettings(prev => ({
                              ...prev,
                              study_hours_per_day: val
                            }));
                          }
                        }}
                        className="w-20 px-2 py-1 border border-gray-300 rounded-md text-center font-semibold text-sky-600"
                      />
                      <span className="text-sm text-gray-500">hours</span>
                    </div>
                  </div>
                  
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Include Weekends
                    </label>
                    <div className="flex space-x-2">
                      <button
                        onClick={() => setScheduleSettings(prev => ({
                          ...prev,
                          include_weekends: true
                        }))}
                        className={`flex-1 px-4 py-2 rounded-md transition-colors ${
                          scheduleSettings.include_weekends
                            ? 'bg-green-500 text-white'
                            : 'bg-gray-200 text-gray-600'
                        }`}
                      >
                        Yes
                      </button>
                      <button
                        onClick={() => setScheduleSettings(prev => ({
                          ...prev,
                          include_weekends: false
                        }))}
                        className={`flex-1 px-4 py-2 rounded-md transition-colors ${
                          !scheduleSettings.include_weekends
                            ? 'bg-red-500 text-white'
                            : 'bg-gray-200 text-gray-600'
                        }`}
                      >
                        No
                      </button>
                    </div>
                  </div>
                </div>

                {/* Break Days */}
                <div className="mt-4">
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Holidays / Break Days
                  </label>
                  <div className="flex items-center space-x-2">
                    <input
                      type="date"
                      id="break-day-input"
                      min={scheduleSettings.start_date || new Date().toISOString().split('T')[0]}
                      max={scheduleSettings.exam_date || ''}
                      onChange={(e) => {
                        if (e.target.value) {
                          handleAddBreakDay(e.target.value);
                          document.getElementById('break-day-input').value = '';
                        }
                      }}
                    className="px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-sky-500"
                    />
                    <span className="text-sm text-gray-500">Add dates when you won't study</span>
                  </div>
                  {scheduleSettings.break_days && scheduleSettings.break_days.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {scheduleSettings.break_days.map((date, index) => (
                        <span
                          key={index}
                          className="inline-flex items-center px-3 py-1 bg-red-100 text-red-700 rounded-full text-sm"
                        >
                          <svg className="w-3 h-3 mr-1" fill="currentColor" viewBox="0 0 20 20">
                            <path fillRule="evenodd" d="M6.267 3.455a3.066 3.066 0 001.745-.723 3.066 3.066 0 013.976 0 3.066 3.066 0 001.745.723 3.066 3.066 0 012.812 2.812c.051.643.304 1.254.723 1.745a3.066 3.066 0 010 3.976 3.066 3.066 0 00-.723 1.745 3.066 3.066 0 01-2.812 2.812 3.066 3.066 0 00-1.745.723 3.066 3.066 0 01-3.976 0 3.066 3.066 0 00-1.745-.723 3.066 3.066 0 01-2.812-2.812 3.066 3.066 0 00-.723-1.745 3.066 3.066 0 010-3.976 3.066 3.066 0 00.723-1.745 3.066 3.066 0 012.812-2.812zm7.44 5.252a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                          </svg>
                          {new Date(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                          <button
                            onClick={() => handleRemoveBreakDay(index)}
                            className="ml-2 text-red-500 hover:text-red-700 font-bold"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                
                {/* Study Tips */}
                <div className="mt-4 p-3 bg-blue-50 border border-blue-200 rounded-lg">
                  <p className="text-xs text-blue-700">
                    <strong>Tips:</strong>
                    {scheduleSettings.auto_schedule ? 
                      " Quick plan works best for teachers who want a ready-made sequence. Add an exam date only if you want the plan checked against a final deadline." :
                      " Manual dates are useful when the teacher already knows exactly when each chapter should be completed."
                    }
                  </p>
                </div>
              </div>

              {/* Chapters List */}
              <div>
                <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <h4 className="text-lg font-semibold text-gray-800">Select Chapters to Include</h4>
                  <div className="flex items-center space-x-2">
                    <button
                      onClick={() => handleSelectAllChapters(true)}
                      className="px-3 py-1 text-sm bg-blue-100 text-blue-700 rounded-md hover:bg-blue-200 transition-colors"
                    >
                      Select All
                    </button>
                    <button
                      onClick={() => handleSelectAllChapters(false)}
                      className="px-3 py-1 text-sm bg-gray-100 text-gray-700 rounded-md hover:bg-gray-200 transition-colors"
                    >
                      Clear All
                    </button>
                    <span className="text-sm text-gray-500">
                      {selectedScheduleChapterCount} of {scheduleChapters.length} selected
                    </span>
                  </div>
                </div>

                {selectedScheduleChapterCount > 0 && (
                  <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3">
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                      <div>
                        <p className="text-sm font-semibold text-emerald-900">Teacher shortcuts</p>
                        <p className="text-xs text-emerald-800">
                          Apply the same priority or difficulty to all selected chapters, or reset their hour estimates from page count.
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          onClick={() => handleApplyToSelectedScheduleChapters('priority', 'high')}
                          className="rounded-md bg-red-100 px-3 py-1 text-sm font-medium text-red-700 hover:bg-red-200 transition-colors"
                        >
                          Mark High Priority
                        </button>
                        <button
                          onClick={() => handleApplyToSelectedScheduleChapters('difficulty', 'easy')}
                          className="rounded-md bg-green-100 px-3 py-1 text-sm font-medium text-green-700 hover:bg-green-200 transition-colors"
                        >
                          Set Easy
                        </button>
                        <button
                          onClick={() => handleApplyToSelectedScheduleChapters('difficulty', 'hard')}
                          className="rounded-md bg-amber-100 px-3 py-1 text-sm font-medium text-amber-700 hover:bg-amber-200 transition-colors"
                        >
                          Set Hard
                        </button>
                        <button
                          onClick={handleResetSelectedScheduleHours}
                          className="rounded-md bg-white px-3 py-1 text-sm font-medium text-sky-700 border border-sky-200 hover:bg-sky-50 transition-colors"
                        >
                          Reset Hours
                        </button>
                      </div>
                    </div>
                  </div>
                )}
                
                <div className="space-y-3">
                  {scheduleChapters.map((chapter, index) => (
                    <div 
                      key={index} 
                      className={`bg-white border rounded-lg p-4 transition-all ${
                        chapter.isSelected 
                          ? 'border-sky-400 bg-sky-50'
                          : 'border-gray-200 opacity-60'
                      }`}
                    >
                      <div className="flex items-start space-x-3">
                        <input
                          type="checkbox"
                          checked={chapter.isSelected}
                          onChange={() => handleToggleChapterSelection(index)}
                          className="mt-1 h-5 w-5 text-sky-600 rounded border-gray-300 focus:ring-sky-500"
                        />
                        
                        <div className="flex-1">
                          <div className="flex items-center justify-between mb-2">
                            <div>
                              <span className="font-semibold text-gray-800">
                                Chapter {chapter.chapter_number}: {chapter.chapter_name}
                              </span>
                              <span className="ml-2 text-xs text-gray-500">
                                ({chapter.page_count} pages)
                              </span>
                            </div>
                          </div>
                          
                          {chapter.isSelected && (
                            <div className={`grid grid-cols-1 gap-3 mt-3 ${scheduleSettings.auto_schedule ? 'md:grid-cols-3' : 'md:grid-cols-4'}`}>
                              {!scheduleSettings.auto_schedule && (
                                <div>
                                  <label className="block text-xs font-medium text-gray-600 mb-1">
                                    Target Date <span className="text-red-500">*</span>
                                  </label>
                                  <input
                                    type="date"
                                    min={scheduleSettings.start_date || getTodayDateInputValue()}
                                    max={scheduleSettings.exam_date || ''}
                                    value={chapter.target_completion_date}
                                    onChange={(e) => handleScheduleChapterUpdate(index, 'target_completion_date', e.target.value)}
                                    className="w-full px-2 py-1 border border-gray-300 rounded-md text-sm focus:ring-2 focus:ring-sky-500"
                                  />
                                </div>
                              )}
                              
                              <div>
                                <label className="block text-xs font-medium text-gray-600 mb-1">
                                  Est. Hours <span className="text-red-500">*</span>
                                </label>
                                <input
                                  type="number"
                                  min="0.5"
                                  max="100"
                                  step="0.5"
                                  value={chapter.estimated_hours}
                                  onChange={(e) => handleScheduleChapterUpdate(index, 'estimated_hours', e.target.value)}
                              className="w-full px-2 py-1 border border-gray-300 rounded-md text-sm focus:ring-2 focus:ring-sky-500"
                                  placeholder="Hours"
                                />
                              </div>
                              
                              <div>
                                <label className="block text-xs font-medium text-gray-600 mb-1">Priority</label>
                                <select
                                  value={chapter.priority}
                                  onChange={(e) => handleScheduleChapterUpdate(index, 'priority', e.target.value)}
                              className="w-full px-2 py-1 border border-gray-300 rounded-md text-sm focus:ring-2 focus:ring-sky-500"
                                >
                                  <option value="low">Low</option>
                                  <option value="medium">Medium</option>
                                  <option value="high">High</option>
                                </select>
                              </div>
                              
                              <div>
                                <label className="block text-xs font-medium text-gray-600 mb-1">Difficulty</label>
                                <select
                                  value={chapter.difficulty || 'medium'}
                                  onChange={(e) => handleScheduleChapterUpdate(index, 'difficulty', e.target.value)}
                              className="w-full px-2 py-1 border border-gray-300 rounded-md text-sm focus:ring-2 focus:ring-sky-500"
                                >
                                  <option value="easy">Easy</option>
                                  <option value="medium">Medium</option>
                                  <option value="hard">Hard</option>
                                </select>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-6 border-t border-gray-200 bg-gray-50 flex-shrink-0">
              <div className="flex flex-col space-y-3">
                {/* Helper Text */}
                <div className="text-sm text-gray-600">
                  {scheduleSettings.auto_schedule ? (
                    <p className="flex items-center">
                      <svg className="w-4 h-4 mr-1 text-blue-500" fill="currentColor" viewBox="0 0 20 20">
                        <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clipRule="evenodd" />
                      </svg>
                      Quick plan is on: chapter dates will be assigned automatically from the start date.
                    </p>
                  ) : (
                    <p>Manual dates are on: set a completion date for every selected chapter.</p>
                  )}
                  {selectedScheduleChapterCount > 0 && (
                    <p className="mt-1 font-medium text-sky-600">
                      Total study time: {selectedScheduleHours.toFixed(1)} hours across {selectedScheduleChapterCount} chapters
                    </p>
                  )}
                </div>
                
                {/* Action Buttons */}
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center space-x-2">
                    {scheduleSettings.exam_date && (
                      <span className="text-sm text-gray-500">
                        <svg className="w-4 h-4 inline mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                        </svg>
                        Exam: {new Date(scheduleSettings.exam_date).toLocaleDateString()}
                      </span>
                    )}
                  </div>
                  
                  <div className="flex flex-col gap-3 sm:flex-row">
                    <button
                      onClick={() => {
                        setShowScheduleModal(false);
                        setScheduleError(null);
                        setAiPhaseAdvice('');
                      }}
                      className="px-4 py-2 border border-gray-300 text-gray-700 rounded-md hover:bg-gray-50 transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={handleGenerateSchedule}
                      disabled={generatingSchedule || selectedScheduleChapterCount === 0}
                      className="px-6 py-2 bg-gradient-to-r from-emerald-600 to-sky-600 text-white rounded-md hover:from-emerald-700 hover:to-sky-700 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center"
                      title={selectedScheduleChapterCount === 0 ? 'Please select at least one chapter' : ''}
                    >
                      {generatingSchedule ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                          Generating...
                        </>
                      ) : (
                        <>
                          <svg className="w-5 h-5 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"></path>
                          </svg>
                          Generate Schedule
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Study Schedule Result Modal */}
      {showScheduleResult && scheduleResult && (
        <div className="teacher-overlay fixed inset-0 z-[70] flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" className="teacher-modal-surface teacher-modal-shell max-w-5xl">
            {/* Modal Header */}
            <div className="flex flex-col gap-4 border-b border-gray-200 bg-gradient-to-r from-green-50 to-blue-50 p-6 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h3 className="text-2xl font-bold text-gray-800">
                  Teacher Study Schedule
                </h3>
                <p className="text-sm text-gray-600 mt-1">
                  {scheduleResult.start_date && scheduleResult.end_date && (
                    <>From {new Date(scheduleResult.start_date).toLocaleDateString()} to {new Date(scheduleResult.end_date).toLocaleDateString()}</>
                  )}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => downloadSchedule('pdf')}
                  className="inline-flex min-h-[44px] items-center rounded-xl bg-[#1B475D] px-4 py-2 text-sm font-bold text-white shadow-sm transition-colors hover:bg-[#2A6075]"
                  title="Download schedule as PDF"
                >
                  <svg className="mr-2 h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
                  </svg>
                  PDF
                </button>
                <button
                  type="button"
                  onClick={() => downloadSchedule('text')}
                  className="inline-flex min-h-[44px] items-center rounded-xl border border-[#8EBD9D]/60 bg-white px-4 py-2 text-sm font-bold text-[#1B475D] transition-colors hover:bg-[#EEE5C2]/50"
                  title="Download schedule as text"
                >
                  <svg className="mr-2 h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1M8 12l4 4m0 0l4-4m-4 4V4" />
                  </svg>
                  Text
                </button>
                <button
                  onClick={() => {
                    setShowScheduleResult(false);
                    setScheduleResult(null);
                  }}
                  className="teacher-modal-close p-2"
                >
                  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            </div>

            {/* Modal Body - Scrollable */}
            <div className="teacher-modal-scroll p-6">
              {/* Conflicts Warning */}
              {scheduleResult.conflicts && scheduleResult.conflicts.length > 0 && (
                <div className="mb-4 p-4 bg-red-50 border border-red-200 rounded-lg">
                  <h4 className="font-semibold text-red-800 mb-2 flex items-center">
                    <svg className="w-5 h-5 mr-2" fill="currentColor" viewBox="0 0 20 20">
                      <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                    </svg>
                    Scheduling Conflicts
                  </h4>
                  <ul className="space-y-1">
                    {scheduleResult.conflicts.map((conflict, index) => (
                      <li key={index} className="text-red-700 text-sm">• {conflict}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Recommendations */}
              {scheduleResult.recommendations && scheduleResult.recommendations.length > 0 && (
                <div className="mb-4 p-4 bg-blue-50 border border-blue-200 rounded-lg">
                  <h4 className="font-semibold text-blue-800 mb-2 flex items-center">
                    <svg className="w-5 h-5 mr-2" fill="currentColor" viewBox="0 0 20 20">
                      <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clipRule="evenodd" />
                    </svg>
                    Recommendations
                  </h4>
                  <ul className="space-y-1">
                    {scheduleResult.recommendations.map((rec, index) => (
                      <li key={index} className="text-blue-700 text-sm">&bull; {rec}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Schedule Overview */}
              <div className="mb-6">
                <h4 className="text-lg font-semibold text-gray-800 mb-4">Schedule Overview</h4>
                <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-4">
                    <div className="bg-sky-50 rounded-lg p-3 text-center">
                      <p className="text-2xl font-bold text-sky-600">{scheduleResult.total_chapters}</p>
                    <p className="text-sm text-gray-600">Total Chapters</p>
                  </div>
                  <div className="bg-green-50 rounded-lg p-3 text-center">
                    <p className="text-2xl font-bold text-green-600">
                      {scheduleResult.total_study_days || 0}
                    </p>
                    <p className="text-sm text-gray-600">Total Study Days</p>
                  </div>
                  <div className="bg-blue-50 rounded-lg p-3 text-center">
                    <p className="text-2xl font-bold text-blue-600">
                      {scheduleDailyHours}
                    </p>
                    <p className="text-sm text-gray-600">Hours/Day</p>
                  </div>
                  <div className="bg-amber-50 rounded-lg p-3 text-center">
                    <p className="text-2xl font-bold text-amber-600">
                      {scheduleTotalHours.toFixed(1)}
                    </p>
                    <p className="text-sm text-gray-600">Planned Hours</p>
                  </div>
                </div>

                {/* Chapter Schedule Cards */}
                <div className="space-y-3">
                  {scheduleResult.schedule && scheduleResult.schedule.map((chapter, index) => (
                    <div key={index} className="bg-white border border-gray-200 rounded-lg p-4 hover:shadow-md transition-shadow">
                      <div className="flex items-start justify-between mb-3">
                        <div className="flex-1">
                          <h5 className="font-semibold text-gray-800">{chapter.chapter_name}</h5>
                          <div className="flex items-center space-x-4 mt-2 text-sm text-gray-600">
                            <span className="flex items-center">
                              <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"></path>
                              </svg>
                              Start: {new Date(chapter.suggested_start_date).toLocaleDateString()}
                            </span>
                            <span className="flex items-center">
                              <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"></path>
                              </svg>
                              Target: {new Date(chapter.target_completion_date).toLocaleDateString()}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className={`px-3 py-1 rounded-full text-xs font-medium ${
                            chapter.priority === 'high' ? 'bg-red-100 text-red-700' :
                            chapter.priority === 'medium' ? 'bg-yellow-100 text-yellow-700' :
                            'bg-green-100 text-green-700'
                          }`}>
                            {chapter.priority?.toUpperCase()}
                          </span>
                          <span className={`px-3 py-1 rounded-full text-xs font-medium ${
                            chapter.difficulty === 'hard' ? 'bg-amber-100 text-amber-700' :
                            chapter.difficulty === 'easy' ? 'bg-emerald-100 text-emerald-700' :
                            'bg-sky-100 text-sky-700'
                          }`}>
                            {(chapter.difficulty || 'medium').toUpperCase()}
                          </span>
                        </div>
                      </div>
                      
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
                        <div className="bg-gray-50 rounded p-2">
                          <p className="text-gray-500">Study Days</p>
                          <p className="font-semibold">{chapter.estimated_study_days}</p>
                        </div>
                        <div className="bg-gray-50 rounded p-2">
                          <p className="text-gray-500">Daily Hours</p>
                          <p className="font-semibold">{chapter.daily_hours}</p>
                        </div>
                        <div className="bg-gray-50 rounded p-2">
                          <p className="text-gray-500">Total Hours</p>
                          <p className="font-semibold">{(chapter.estimated_study_days * chapter.daily_hours).toFixed(1)}</p>
                        </div>
                        <div className="bg-gray-50 rounded p-2">
                          <p className="text-gray-500">Difficulty</p>
                          <p className="font-semibold capitalize">{chapter.difficulty || 'medium'}</p>
                        </div>
                      </div>

                      {/* Study Tips */}
                      {chapter.study_tips && chapter.study_tips.length > 0 && (
                        <div className="mt-3 pt-3 border-t border-gray-200">
                          <p className="text-xs font-medium text-gray-500 mb-2">Study Tips:</p>
                          <div className="flex flex-wrap gap-2">
                            {chapter.study_tips.map((tip, tipIndex) => (
                              <span key={tipIndex} className="text-xs bg-blue-50 text-blue-700 px-2 py-1 rounded">
                                {tip}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Weekly Breakdown */}
              {scheduleResult.weekly_breakdown && Object.keys(scheduleResult.weekly_breakdown).length > 0 && (
                <div>
                  <h4 className="text-lg font-semibold text-gray-800 mb-4">Weekly Breakdown</h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {Object.entries(scheduleResult.weekly_breakdown).map(([week, chapters]) => (
                    <div key={week} className="bg-gradient-to-r from-sky-50 to-emerald-50 rounded-lg p-3 border border-sky-200">
                      <h5 className="font-semibold text-sky-800 mb-2">{week}</h5>
                        <div className="space-y-1">
                          {chapters.map((ch, idx) => (
                            <p key={idx} className="text-sm text-gray-700">&bull; {ch}</p>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="flex flex-col gap-3 border-t border-gray-200 bg-gray-50 p-6 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => downloadSchedule('pdf')}
                className="min-h-[44px] rounded-xl bg-[#1B475D] px-6 py-2 font-bold text-white transition-colors hover:bg-[#2A6075]"
              >
                Download PDF
              </button>
              <button
                type="button"
                onClick={() => downloadSchedule('text')}
                className="min-h-[44px] rounded-xl border border-[#8EBD9D]/60 bg-white px-6 py-2 font-bold text-[#1B475D] transition-colors hover:bg-[#EEE5C2]/50"
              >
                Download Text
              </button>
              <button
                onClick={() => {
                  setShowScheduleResult(false);
                  setScheduleResult(null);
                }}
                className="min-h-[44px] rounded-xl bg-blue-600 px-6 py-2 font-bold text-white transition-colors hover:bg-blue-700"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Chapter Statistics - Optional */}
      {book && book.has_toc_extracted && book.chapter_count > 0 && (
        <div className="mt-6 pt-6 border-t border-gray-200">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="text-center">
              <p className="text-2xl font-bold text-blue-600">{book.chapter_count}</p>
              <p className="text-sm text-gray-600">{t('chapters.totalChapters', 'Total Chapters')}</p>
            </div>
            <div className="text-center">
              <p className="text-2xl font-bold text-green-600">
                {book.toc_end_page - book.toc_start_page + 1}
              </p>
              <p className="text-sm text-gray-600">{t('chapters.tocPages', 'TOC Pages')}</p>
            </div>
            <div className="text-center">
                    <p className="text-2xl font-bold text-sky-600">{book.total_pages}</p>
              <p className="text-sm text-gray-600">{t('chapters.totalPages', 'Total Pages')}</p>
            </div>
            <div className="text-center">
              <p className="text-2xl font-bold text-orange-600">
                {Math.round((book.total_pages / book.chapter_count))}
              </p>
              <p className="text-sm text-gray-600">{t('chapters.avgPagesPerChapter', 'Avg Pages/Chapter')}</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ChaptersSection;
