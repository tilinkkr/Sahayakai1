import React, { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookMarked,
  CheckCircle2,
  Download,
  Layers3,
  ListChecks,
  MapPinned,
  NotebookTabs
} from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import ChaptersSection from '../components/ChaptersSection';
import ProcessingNotification from '../components/ProcessingNotification';
import ExperienceLoader from '../components/ExperienceLoader';
import { apiUrl, fetchJsonWithCache } from '../utils/api';
import { getLocaleForLanguage } from '../utils/languages';

const PdfViewer = lazy(() => import('../components/PdfViewer').catch(() => import('../components/SimplePdfViewer')));

const BookDetailPage = () => {
  const { t, i18n } = useTranslation();
  const { id } = useParams();
  const navigate = useNavigate();

  const [book, setBook] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [showTocMode, setShowTocMode] = useState(false);
  const [tocSaved, setTocSaved] = useState(false);
  const [navigateToPage, setNavigateToPage] = useState(null);
  const [processingChapters, setProcessingChapters] = useState(false);
  const [chapterError, setChapterError] = useState(null);
  const [processingStep, setProcessingStep] = useState('');
  const [processingDetails, setProcessingDetails] = useState([]);
  const refreshBook = useCallback(async () => {
    const { data } = await fetchJsonWithCache(`/api/v1/textbooks/${id}`, {
      cacheKey: `textbook:${id}:details`
    });
    setBook(data);
    return data;
  }, [id]);

  const getBookLoadErrorMessage = useCallback((message) => {
    const normalizedMessage = String(message || '');
    if (/textbook not found|request failed with status 404/i.test(normalizedMessage)) {
      return t('bookDetail.notFound', 'Book not found');
    }
    return normalizedMessage;
  }, [t]);

  useEffect(() => {
    const loadBook = async () => {
      try {
        setLoading(true);
        setError(null);
        await refreshBook();
      } catch (loadError) {
        setError(getBookLoadErrorMessage(loadError.message));
      } finally {
        setLoading(false);
      }
    };

    loadBook();
  }, [getBookLoadErrorMessage, refreshBook]);

  const formatDate = (dateString) => new Date(dateString).toLocaleDateString(getLocaleForLanguage(i18n.language), {
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });

  const downloadPDF = async () => {
    const response = await fetch(apiUrl(`/api/v1/textbooks/${id}/pdf`), {
      method: 'GET',
      headers: {
        accept: 'application/pdf'
      }
    });

    if (!response.ok) {
      window.open(apiUrl(`/api/v1/textbooks/${id}/pdf`), '_blank');
      return;
    }

    const blob = await response.blob();
    const objectUrl = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = `${book?.title?.replace(/[^a-zA-Z0-9]/g, '_') || 'textbook'}_${id}.pdf`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.URL.revokeObjectURL(objectUrl);
  };

  const processTocAndCreateChapters = async (textbookId) => {
    try {
      setProcessingDetails([]);

      setProcessingStep(t('bookPage.processing.extractingToc', 'Extracting text from the table of contents'));
      const tocResponse = await fetch(apiUrl(`/api/v1/extract/textbook/${textbookId}/toc`), {
        headers: { accept: 'application/json' }
      });

      if (!tocResponse.ok) {
        throw new Error(t('bookPage.processing.errors.extractToc', 'Failed to extract table of contents text.'));
      }

      const tocData = await tocResponse.json();
      const tocText = tocData.extracted_text;

      if (!tocText) {
        throw new Error(t('bookPage.processing.errors.noTocText', 'No TOC text was extracted from the selected pages.'));
      }

      setProcessingDetails((current) => [
        ...current,
        t('bookPage.processing.details.tocExtracted', {
          count: tocData.page_count,
          defaultValue: 'TOC text extracted from {{count}} page(s)'
        })
      ]);

      setProcessingStep(t('bookPage.processing.detectingChapters', 'Detecting chapters from the table of contents'));
      const detectResponse = await fetch(apiUrl('/api/v1/chapters/detect'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          accept: 'application/json'
        },
        body: JSON.stringify({
          textbook_id: Number(textbookId),
          toc_text: tocText
        })
      });

      if (!detectResponse.ok) {
        throw new Error(t('bookPage.processing.errors.detectChapters', 'Failed to detect chapters from the table of contents.'));
      }

      const detectedData = await detectResponse.json();
      const detectedChapters = detectedData.chapters;

      if (!detectedChapters?.length) {
        throw new Error(t('bookPage.processing.errors.noChapters', 'No chapters were detected from the TOC.'));
      }

      setProcessingDetails((current) => [
        ...current,
        t('bookPage.processing.details.chaptersDetected', {
          count: detectedChapters.length,
          defaultValue: '{{count}} chapter(s) detected'
        })
      ]);

      setProcessingStep(t('bookPage.processing.creatingChapters', 'Creating chapters and preparing chapter records'));
      const createResponse = await fetch(apiUrl('/api/v1/chapters/batch'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          accept: 'application/json'
        },
        body: JSON.stringify({
          textbook_id: Number(textbookId),
          chapters: detectedChapters
        })
      });

      if (!createResponse.ok) {
        throw new Error(t('bookPage.processing.errors.createChapters', 'Failed to create chapters.'));
      }

      const createdData = await createResponse.json();
      setProcessingDetails((current) => [
        ...current,
        t('bookPage.processing.details.chaptersCreated', {
          count: createdData.created_count,
          defaultValue: '{{count}} chapter(s) created successfully'
        })
      ]);
      setProcessingStep(t('bookPage.processing.completed', 'Chapter setup completed'));

      return createdData;
    } catch (processError) {
      setProcessingStep('');
      throw processError;
    }
  };

  const handleTocSaved = async () => {
    setTocSaved(true);
    setShowTocMode(false);
    setProcessingChapters(true);
    setChapterError(null);

    try {
      await processTocAndCreateChapters(id);
      await refreshBook();
    } catch (processError) {
      setChapterError(processError.message);
      await refreshBook().catch(() => null);
    } finally {
      setProcessingChapters(false);
    }
  };

  // "Use Whole Book" — creates a single chapter spanning all pages, no TOC needed
  const handleWholeBookSetup = async () => {
    if (!book?.total_pages) return;
    setProcessingChapters(true);
    setChapterError(null);
    setProcessingDetails([]);
    setProcessingStep(t('bookPage.processing.wholeBook', 'Creating single chapter for the entire book'));
    try {
      const response = await fetch(apiUrl('/api/v1/chapters/batch'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          textbook_id: Number(id),
          chapters: [{
            title: book.title || 'Full Textbook',
            chapter_number: 1,
            start_page: 1,
            end_page: book.total_pages,
          }],
        }),
      });
      if (!response.ok) {
        const err = await response.text();
        throw new Error(err || 'Failed to create whole-book chapter');
      }
      const data = await response.json();
      setProcessingDetails([`Created 1 chapter covering all ${book.total_pages} pages`]);
      setProcessingStep(t('bookPage.processing.completed', 'Chapter setup completed'));
      setTocSaved(true);
      await refreshBook();
    } catch (e) {
      setChapterError(e.message);
      await refreshBook().catch(() => null);
    } finally {
      setProcessingChapters(false);
    }
  };

  const statusCards = useMemo(() => (
    book
      ? [
        {
          label: t('bookPage.status.pages.label', 'Pages'),
          value: book.total_pages || 0,
          description: t('bookPage.status.pages.description', 'Total pages in this textbook')
        },
        {
          label: t('bookPage.status.toc.label', 'TOC'),
          value: book.has_toc_extracted ? t('bookPage.common.ready', 'Ready') : t('bookPage.common.pending', 'Pending'),
          description: book.has_toc_extracted
            ? t('bookPage.status.toc.readyDescription', 'Pages {{start}} to {{end}}', {
              start: book.toc_start_page,
              end: book.toc_end_page
            })
            : t('bookPage.status.toc.pendingDescription', 'Select the TOC pages to continue')
        },
        {
          label: t('bookPage.status.chapters.label', 'Chapters'),
          value: book.chapter_count || 0,
          description: t('bookPage.status.chapters.description', 'Chapter records available for teaching tools')
        }
      ]
      : []
  ), [book, t]);

  if (loading) {
    return <ExperienceLoader stage={t('bookPage.loadingStage', 'Opening textbook details, TOC status, and chapter workspace')} />;
  }

  if (error) {
    return (
      <div className="px-4 py-8">
        <div className="page-shell">
          <div className="teacher-panel p-8 text-center">
            <h1 className="text-3xl font-semibold text-slate-700">{t('bookDetail.error', 'Unable to open textbook')}</h1>
            <p className="mt-3 text-base leading-7 text-slate-600">{error}</p>
            <button type="button" onClick={() => navigate('/library')} className="teacher-btn-primary mt-6">
              {t('bookDetail.backToLibrary', 'Back to library')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!book) {
    return null;
  }

  return (
    <div className="px-4 py-8">
      <div className="page-shell space-y-8">
        <section className="teacher-panel overflow-hidden px-6 py-8 sm:px-8">
          <button
            type="button"
            onClick={() => navigate('/library')}
            className="mb-6 inline-flex items-center gap-2 rounded-full bg-white/85 px-4 py-2 text-sm font-semibold text-slate-600"
          >
            <ArrowLeft className="h-4 w-4" />
            {t('bookDetail.backToLibrary', 'Back to library')}
          </button>

          <div className="grid gap-8 lg:grid-cols-[1.2fr_0.8fr]">
            <div>
              <p className="teacher-eyebrow">{t('bookPage.hero.eyebrow', 'Textbook workspace')}</p>
              <h1 className="teacher-section-title font-semibold mt-2">{book.title}</h1>
              <p className="mt-4 text-lg text-slate-600 font-medium">
                {t('bookPage.hero.byAuthor', 'By {{author}}', {
                  author: book.author || t('bookPage.hero.unknownAuthor', 'Unknown author')
                })}
              </p>
              <p className="mt-4 max-w-2xl text-base leading-7 text-slate-600">
                {t(
                  'bookPage.hero.description',
                  'Use this screen to review the textbook, mark the table of contents, create chapters, and open all chapter-level teaching tools from the same source.'
                )}
              </p>

              <div className="mt-6 flex flex-wrap gap-3">
                <span className="teacher-chip bg-slate-100 text-slate-700 border-slate-200">{book.original_filename}</span>
                <span className="teacher-chip bg-slate-100 text-slate-700 border-slate-200">{t('bookPage.hero.uploaded', { date: formatDate(book.uploaded_at), defaultValue: 'Uploaded {{date}}' })}</span>
                {book.has_toc_extracted && <span className="teacher-chip bg-emerald-50 text-emerald-700 border-emerald-100">{t('bookPage.hero.tocCaptured', 'TOC captured')}</span>}
              </div>
              
              <div className="mt-8 flex flex-col gap-3 sm:flex-row flex-wrap">
                <button type="button" onClick={downloadPDF} className="teacher-btn-primary inline-flex items-center justify-center gap-2">
                  <Download className="h-5 w-5" />
                  {t('bookDetail.downloadPdf', 'Download PDF')}
                </button>
                {!book.has_toc_extracted ? (
                  <button type="button" onClick={() => setShowTocMode(true)} className="teacher-btn-secondary inline-flex items-center justify-center gap-2">
                    <ListChecks className="h-5 w-5" />
                    {t('bookPage.hero.buttons.setToc', 'Set table of contents')}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => book.toc_start_page && setNavigateToPage(book.toc_start_page)}
                    className="teacher-btn-secondary inline-flex items-center justify-center gap-2"
                  >
                    <MapPinned className="h-5 w-5" />
                    {t('bookPage.hero.buttons.viewToc', 'View TOC pages')}
                  </button>
                )}
                {/* Always-visible Whole Book button — skips TOC, creates one chapter for all pages */}
                <button
                  type="button"
                  onClick={handleWholeBookSetup}
                  disabled={processingChapters || !book.total_pages}
                  className="inline-flex items-center justify-center gap-2 rounded-full border-2 border-amber-400 bg-amber-50 px-5 py-3 text-sm font-bold text-amber-900 transition hover:bg-amber-100 disabled:opacity-50"
                >
                  <BookMarked className="h-4 w-4" />
                  Use Whole Book (no TOC)
                </button>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-1">
              {statusCards.map((card) => (
                <div key={card.label} className="teacher-panel-soft p-5 border border-slate-100 bg-white shadow-sm">
                  <p className="text-sm font-bold uppercase tracking-[0.14em] text-amber-700">{card.label}</p>
                  <p className="mt-2 text-3xl font-black text-slate-800">{card.value}</p>
                  <p className="mt-1 text-sm leading-6 text-slate-500">{card.description}</p>
                </div>
              ))}
            </div>
          </div>


        </section>

        {(processingChapters || tocSaved || chapterError) && (
          <section className="space-y-4">
            {processingChapters && (
              <ProcessingNotification
                status={t('bookPage.notifications.processing.status', 'Processing table of contents')}
                message={processingStep || t('bookPage.notifications.processing.message', 'Preparing chapter records from the selected table of contents')}
                details={processingDetails}
                type="info"
              />
            )}
            {tocSaved && !processingChapters && !chapterError && (
              <ProcessingNotification
                status={t('bookPage.notifications.success.status', 'Chapter setup completed')}
                message={t('bookPage.notifications.success.message', 'The table of contents was saved and the chapter workspace has been updated.')}
                details={processingDetails}
                type="success"
              />
            )}
            {chapterError && (
              <ProcessingNotification
                status={t('bookPage.notifications.warning.status', 'TOC saved with follow-up needed')}
                message={chapterError}
                details={[
                  t('bookPage.notifications.warning.details.0', 'The table of contents pages were saved.'),
                  t('bookPage.notifications.warning.details.1', 'You can retry chapter processing from the chapter section below.')
                ]}
                type="warning"
              />
            )}
          </section>
        )}

        <section className="grid lg:grid-cols-[5fr_7fr] xl:grid-cols-[4fr_8fr] 2xl:grid-cols-[5fr_7fr] gap-6 items-start">
          {/* LEFT SIDE: STICKY PDF VIEWER */}
          <div className="teacher-panel overflow-hidden lg:sticky lg:top-6 z-10 border border-emerald-100 shadow-xl shadow-emerald-900/5">
            <div className="flex items-center justify-between border-b border-emerald-100 px-5 py-4 bg-gradient-to-r from-emerald-50 to-teal-50">
              <div>
                <p className="text-sm font-semibold uppercase tracking-[0.14em] text-emerald-800">{t('bookPage.preview.title', 'Textbook preview')}</p>
                <p className="mt-1 text-xs text-slate-600">
                  {t('bookPage.preview.description', 'Review the PDF and use TOC selection mode when needed.')}
                </p>
              </div>
              {showTocMode && (
                <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800 shadow-sm border border-amber-200">
                  {t('bookPage.preview.tocSelectionActive', 'TOC selection active')}
                </span>
              )}
            </div>

            <div className="bg-[linear-gradient(180deg,#f4efe2_0%,#eef5f1_100%)]" style={{ height: 'calc(100vh - 140px)', minHeight: '600px', maxHeight: '1000px' }}>
              <Suspense fallback={<ExperienceLoader stage={t('bookPage.preview.loader', 'Preparing the PDF viewer')} />}>
                <PdfViewer
                  textbookId={id}
                  totalPages={book.total_pages}
                  embedded
                  onClose={() => {}}
                  startInTocMode={showTocMode}
                  navigateToPage={navigateToPage}
                  onPageNavigated={() => setNavigateToPage(null)}
                  onTocSaved={handleTocSaved}
                />
              </Suspense>
            </div>
          </div>

          {/* RIGHT SIDE: SCROLLING WORKSPACE */}
          <div className="flex flex-col gap-6 min-w-0">
            
            {/* Quick Status Bar */}
            <div className="flex flex-col sm:flex-row gap-4">
              <div className="teacher-panel-soft flex-1 p-4 border border-[#8EBD9D]/30 bg-gradient-to-br from-white to-[#EEE5C2]/50 shadow-sm">
                <h3 className="text-sm font-semibold text-slate-700 flex items-center mb-3">
                  <NotebookTabs className="mr-1.5 h-4 w-4 text-[#1B475D]" />
                  {t('bookPage.focusMode.title', 'Teaching Focus')}
                </h3>
                <p className="text-xs leading-5 text-slate-600">
                  {t('bookPage.focusMode.description', 'Use the chapter tools below to prepare summaries, worksheets, quizzes, reading practice, and schedules.')}
                </p>
              </div>

              <div className="teacher-panel-soft flex-1 p-4 border border-blue-100 bg-gradient-to-br from-white to-blue-50/50 shadow-sm">
                <h3 className="text-sm font-semibold text-slate-700 flex items-center mb-3">
                  <CheckCircle2 className="mr-1.5 h-4 w-4 text-[#1B475D]" />
                  {t('bookPage.preparation.title', 'Preparation status')}
                </h3>
                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between bg-white px-3 py-2 rounded-lg border border-slate-100 shadow-sm">
                    <span className="text-slate-600">{t('bookPage.preparation.tocSelected', 'TOC selected')}</span>
                    <span className={`font-semibold ${book.has_toc_extracted ? 'text-emerald-600' : 'text-amber-600'}`}>
                      {book.has_toc_extracted ? t('bookPage.common.ready', 'Ready') : t('bookPage.common.pending', 'Pending')}
                    </span>
                  </div>
                  <div className="flex items-center justify-between bg-white px-3 py-2 rounded-lg border border-slate-100 shadow-sm">
                    <span className="text-slate-600">{t('bookPage.preparation.chapterWorkspace', 'Chapters generated')}</span>
                    <span className={`font-semibold ${(book.chapter_count || 0) > 0 ? 'text-emerald-600' : 'text-amber-600'}`}>
                      {(book.chapter_count || 0) > 0 ? `${book.chapter_count} Ready` : t('bookPage.common.pending', 'Pending')}
                    </span>
                  </div>
                </div>
              </div>

              <div className="teacher-panel-soft flex-1 p-4 border border-indigo-100 bg-gradient-to-br from-white to-indigo-50/50 shadow-sm">
                <h3 className="text-sm font-semibold text-slate-700 flex items-center mb-3">
                  <Layers3 className="mr-1.5 h-4 w-4 text-[#1B475D]" />
                  {t('bookPage.workflow.title', 'Quick Guide')}
                </h3>
                <div className="space-y-2 text-xs text-slate-600">
                  <div className="flex items-start bg-white p-2 rounded-lg shadow-sm border border-slate-100"><span className="font-bold text-indigo-500 mr-1.5">1.</span> Mark TOC pages — or click <strong className="text-amber-700">Use Whole Book</strong> to skip TOC and work on the full book as one chapter.</div>
                  <div className="flex items-start bg-white p-2 rounded-lg shadow-sm border border-slate-100"><span className="font-bold text-indigo-500 mr-1.5">2.</span> {t('bookPage.workflow.steps.2', 'Open a chapter below to generate AI teaching tools.')}</div>
                </div>
              </div>
            </div>

            {/* Main Chapters Section */}
            <section className="teacher-panel shadow-lg shadow-slate-200/50 border border-slate-200/60 p-0 overflow-hidden flex flex-col">
              <div className="p-5 sm:p-6 border-b border-slate-100 bg-white">
                <div className="flex items-center gap-3 mb-2">
                  <div className="p-2 bg-emerald-100 text-emerald-700 rounded-lg">
                    <BookMarked className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="teacher-eyebrow mb-0.5">{t('bookPage.chapterSection.eyebrow', 'Chapter workspace')}</p>
                    <h2 className="text-2xl font-bold text-slate-800">{t('bookPage.chapterSection.title', 'Teaching Tools')}</h2>
                  </div>
                </div>
                <p className="text-sm leading-6 text-slate-500 mt-2">
                  {t('bookPage.chapterSection.description', 'Expand a chapter to review extracted content and open chapter-level teaching tools aligned with the backend features.')}
                </p>
              </div>

              <div className="bg-slate-50 p-3 sm:p-5">
                <ChaptersSection
                  textbookId={id}
                  book={book}
                  onChapterClick={async (chapter) => {
                    if (chapter?.action === 'process_chapters') {
                      try {
                        setProcessingChapters(true);
                        setChapterError(null);
                        await processTocAndCreateChapters(id);
                        await refreshBook();
                      } catch (processError) {
                        setChapterError(t('bookPage.processing.errors.processChapters', {
                          error: processError.message,
                          defaultValue: 'Failed to process chapters: {{error}}'
                        }));
                      } finally {
                        setProcessingChapters(false);
                      }
                      return;
                    }

                    if (chapter?.start_page) {
                      setNavigateToPage(chapter.start_page);
                    }
                  }}
                />
              </div>
            </section>
          </div>
        </section>
      </div>
    </div>
  );
};

export default BookDetailPage;
