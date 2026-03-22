import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  const bookInfoRef = useRef(null);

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
  const [pdfViewerHeight, setPdfViewerHeight] = useState('680px');

  useEffect(() => {
    const updatePdfHeight = () => {
      if (bookInfoRef.current) {
        const infoHeight = bookInfoRef.current.offsetHeight;
        setPdfViewerHeight(`${Math.max(infoHeight + 72, 680)}px`);
      }
    };

    updatePdfHeight();
    const observer = new ResizeObserver(updatePdfHeight);

    if (bookInfoRef.current) {
      observer.observe(bookInfoRef.current);
    }

    return () => observer.disconnect();
  }, [book, chapterError, processingChapters, showTocMode, tocSaved]);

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
            <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 19l-7-7 7-7" />
            </svg>
            {t('bookDetail.backToLibrary', 'Back to library')}
          </button>

          <div className="grid gap-8 lg:grid-cols-[1.1fr,0.9fr]">
            <div>
              <p className="teacher-eyebrow">{t('bookPage.hero.eyebrow', 'Textbook workspace')}</p>
              <h1 className="teacher-section-title font-semibold">{book.title}</h1>
              <p className="mt-4 text-lg text-slate-600">
                {t('bookPage.hero.byAuthor', 'By {{author}}', {
                  author: book.author || t('bookPage.hero.unknownAuthor', 'Unknown author')
                })}
              </p>
              <p className="mt-4 max-w-3xl text-base leading-7 text-slate-600">
                {t(
                  'bookPage.hero.description',
                  'Use this screen to review the textbook, mark the table of contents, create chapters, and open all chapter-level teaching tools from the same source.'
                )}
              </p>

              <div className="mt-6 flex flex-wrap gap-3">
                <span className="teacher-chip">{book.original_filename}</span>
                <span className="teacher-chip">{t('bookPage.hero.uploaded', { date: formatDate(book.uploaded_at), defaultValue: 'Uploaded {{date}}' })}</span>
                {book.has_toc_extracted && <span className="teacher-chip">{t('bookPage.hero.tocCaptured', 'TOC captured')}</span>}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-1" ref={bookInfoRef}>
              {statusCards.map((card) => (
                <div key={card.label} className="teacher-panel-soft p-5">
                  <p className="text-sm font-semibold uppercase tracking-[0.14em] text-amber-700">{card.label}</p>
                  <p className="mt-3 text-3xl font-semibold text-slate-700">{card.value}</p>
                  <p className="mt-2 text-sm leading-6 text-slate-600">{card.description}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <button type="button" onClick={downloadPDF} className="teacher-btn-primary">
              {t('bookDetail.downloadPdf', 'Download PDF')}
            </button>
            {!book.has_toc_extracted ? (
              <button type="button" onClick={() => setShowTocMode(true)} className="teacher-btn-secondary">
                {t('bookPage.hero.buttons.setToc', 'Set table of contents')}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => book.toc_start_page && setNavigateToPage(book.toc_start_page)}
                className="teacher-btn-secondary"
              >
                {t('bookPage.hero.buttons.viewToc', 'View TOC pages')}
              </button>
            )}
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

        <section className="grid gap-6 xl:grid-cols-[1.4fr,0.6fr]">
          <div className="teacher-panel overflow-hidden">
            <div className="flex items-center justify-between border-b border-emerald-100 px-5 py-4">
              <div>
                <p className="text-sm font-semibold uppercase tracking-[0.14em] text-amber-700">{t('bookPage.preview.title', 'Textbook preview')}</p>
                <p className="mt-1 text-sm text-slate-500">
                  {t('bookPage.preview.description', 'Review the PDF and use TOC selection mode when needed.')}
                </p>
              </div>
              {showTocMode && (
                <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700">
                  {t('bookPage.preview.tocSelectionActive', 'TOC selection active')}
                </span>
              )}
            </div>

            <div className="bg-[linear-gradient(180deg,#f4efe2_0%,#eef5f1_100%)]" style={{ height: pdfViewerHeight, maxHeight: '88vh' }}>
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

          <aside className="space-y-4">
            <div className="teacher-panel-soft p-5">
              <p className="teacher-eyebrow mb-2">{t('bookPage.workflow.eyebrow', 'Teacher workflow')}</p>
              <h2 className="text-2xl font-semibold text-slate-700">{t('bookPage.workflow.title', 'What to do on this screen')}</h2>
              <div className="mt-4 space-y-3 text-sm leading-6 text-slate-600">
                <div className="rounded-2xl bg-white/85 px-4 py-3">{t('bookPage.workflow.steps.0', '1. Confirm the book details and download the source PDF if needed.')}</div>
                <div className="rounded-2xl bg-white/85 px-4 py-3">{t('bookPage.workflow.steps.1', '2. Mark the table of contents pages so chapters can be detected correctly.')}</div>
                <div className="rounded-2xl bg-white/85 px-4 py-3">{t('bookPage.workflow.steps.2', '3. Open a chapter below to generate summary, worksheet, lesson, quiz, translation, chat, and reading tools.')}</div>
              </div>
            </div>

            <div className="teacher-panel-soft p-5">
              <h3 className="text-lg font-semibold text-slate-700">{t('bookPage.preparation.title', 'Preparation status')}</h3>
              <div className="mt-4 space-y-3 text-sm text-slate-600">
                <div className="flex items-center justify-between rounded-2xl bg-white/85 px-4 py-3">
                  <span>{t('bookPage.preparation.textbookUploaded', 'Textbook uploaded')}</span>
                  <span className="font-semibold text-emerald-700">{t('bookPage.common.ready', 'Ready')}</span>
                </div>
                <div className="flex items-center justify-between rounded-2xl bg-white/85 px-4 py-3">
                  <span>{t('bookPage.preparation.tocSelected', 'TOC selected')}</span>
                  <span className={`font-semibold ${book.has_toc_extracted ? 'text-emerald-700' : 'text-amber-700'}`}>
                    {book.has_toc_extracted ? t('bookPage.common.ready', 'Ready') : t('bookPage.common.pending', 'Pending')}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-2xl bg-white/85 px-4 py-3">
                  <span>{t('bookPage.preparation.chapterWorkspace', 'Chapter workspace')}</span>
                  <span className={`font-semibold ${(book.chapter_count || 0) > 0 ? 'text-emerald-700' : 'text-amber-700'}`}>
                    {(book.chapter_count || 0) > 0
                      ? t('bookPage.preparation.chapterReady', {
                        count: book.chapter_count,
                        defaultValue: '{{count}} ready'
                      })
                      : t('bookPage.common.pending', 'Pending')}
                  </span>
                </div>
              </div>
            </div>
          </aside>
        </section>

        <section className="teacher-panel p-5 sm:p-6">
          <div className="mb-5">
            <p className="teacher-eyebrow mb-2">{t('bookPage.chapterSection.eyebrow', 'Chapter workspace')}</p>
            <h2 className="text-2xl font-semibold text-slate-700">{t('bookPage.chapterSection.title', 'Prepare each chapter for teaching')}</h2>
            <p className="mt-2 text-base leading-7 text-slate-600">
              {t(
                'bookPage.chapterSection.description',
                'Expand a chapter to review extracted content and open chapter-level teaching tools aligned with the backend features.'
              )}
            </p>
          </div>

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
        </section>
      </div>
    </div>
  );
};

export default BookDetailPage;
