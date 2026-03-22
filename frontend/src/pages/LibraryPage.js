import React, { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import ExperienceLoader from '../components/ExperienceLoader';
import { apiUrl, fetchJsonWithCache } from '../utils/api';
import { getLocaleForLanguage } from '../utils/languages';

const UploadModal = ({
  show,
  onClose,
  uploadFile,
  uploadTitle,
  uploadAuthor,
  uploadLoading,
  uploadError,
  uploadSuccess,
  onFileSelect,
  onTitleChange,
  onAuthorChange,
  onSubmit,
  t
}) => {
  if (!show) {
    return null;
  }

  return (
    <div className="teacher-overlay fixed inset-0 z-[70] flex items-center justify-center px-4 py-8">
      <div role="dialog" aria-modal="true" className="teacher-modal-surface teacher-modal-shell max-w-2xl p-6 sm:p-8">
        <div className="mb-6 flex items-start justify-between gap-4">
          <div>
            <p className="teacher-eyebrow mb-2">{t('libraryPage.uploadModal.eyebrow', 'New textbook')}</p>
            <h2 className="text-3xl font-semibold text-slate-700">{t('library.uploadTextbook', 'Upload textbook')}</h2>
            <p className="mt-2 text-base leading-7 text-slate-600">
              {t(
                'libraryPage.uploadModal.description',
                'Add the book once, then use TOC selection and chapter tools inside the book detail workspace.'
              )}
            </p>
          </div>
          <button type="button" onClick={onClose} className="teacher-modal-close shrink-0 p-2">
            <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="teacher-modal-scroll pr-1">
          {uploadSuccess ? (
            <div className="rounded-[22px] border border-emerald-200 bg-emerald-50/95 px-5 py-4 text-emerald-900">
              <p className="text-base font-semibold">{t('library.success', 'Success')}</p>
              <p className="mt-1 text-sm">{t('library.uploadSuccessMessage', 'Textbook uploaded successfully. Opening your refreshed library...')}</p>
            </div>
          ) : (
            <form onSubmit={onSubmit} className="space-y-5">
              {uploadError && (
                <div className="rounded-[20px] border border-rose-200 bg-rose-50/95 px-4 py-3 text-sm text-rose-900">
                  {uploadError}
                </div>
              )}

              <div>
                <label htmlFor="file" className="mb-2 block text-sm font-semibold text-slate-700">
                  {t('libraryPage.uploadModal.pdfFile', 'PDF file')} *
                </label>
                <input
                  type="file"
                  id="file"
                  accept="application/pdf"
                  onChange={onFileSelect}
                  disabled={uploadLoading}
                  className="teacher-input"
                />
                {uploadFile && (
                  <p className="mt-2 text-sm text-slate-500">
                    {uploadFile.name} - {(uploadFile.size / 1024 / 1024).toFixed(2)} MB
                  </p>
                )}
              </div>

              <div className="grid gap-5 sm:grid-cols-2">
                <div>
                  <label htmlFor="title" className="mb-2 block text-sm font-semibold text-slate-700">
                    {t('libraryPage.uploadModal.titleLabel', 'Title')} *
                  </label>
                  <input
                    id="title"
                    type="text"
                    value={uploadTitle}
                    onChange={(event) => onTitleChange(event.target.value)}
                    className="teacher-input"
                    placeholder={t('libraryPage.uploadModal.titlePlaceholder', 'Example: Grade 6 Mathematics')}
                    disabled={uploadLoading}
                  />
                </div>
                <div>
                  <label htmlFor="author" className="mb-2 block text-sm font-semibold text-slate-700">
                    {t('libraryPage.uploadModal.authorLabel', 'Author')} *
                  </label>
                  <input
                    id="author"
                    type="text"
                    value={uploadAuthor}
                    onChange={(event) => onAuthorChange(event.target.value)}
                    className="teacher-input"
                    placeholder={t('libraryPage.uploadModal.authorPlaceholder', 'Book author or publisher')}
                    disabled={uploadLoading}
                  />
                </div>
              </div>

              <div className="teacher-panel-soft p-4 text-sm leading-6 text-slate-600">
                {t(
                  'libraryPage.uploadModal.helper',
                  'After upload, open the book detail page to set the table of contents, detect chapters, and generate chapter tools.'
                )}
              </div>

              <div className="flex flex-col gap-3 sm:flex-row sm:justify-end">
                <button type="button" onClick={onClose} className="teacher-btn-secondary">
                  {t('library.cancel', 'Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={uploadLoading || !uploadFile || !uploadTitle || !uploadAuthor}
                  className="teacher-btn-primary"
                >
                  {uploadLoading ? t('library.uploading', 'Uploading...') : t('library.upload', 'Upload')}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

const LibraryPage = () => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [books, setBooks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterAuthor, setFilterAuthor] = useState('');
  const [filterTOC, setFilterTOC] = useState('');
  const deferredSearchTerm = useDeferredValue(searchTerm);

  const [showUploadModal, setShowUploadModal] = useState(false);
  const [uploadFile, setUploadFile] = useState(null);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadAuthor, setUploadAuthor] = useState('');
  const [uploadLoading, setUploadLoading] = useState(false);
  const [uploadError, setUploadError] = useState(null);
  const [uploadSuccess, setUploadSuccess] = useState(false);

  useEffect(() => {
    fetchBooks();
  }, []);

  const fetchBooks = async () => {
    try {
      setLoading(true);
      setError(null);
      const { data } = await fetchJsonWithCache('/api/v1/textbooks/?skip=0&limit=100', {
        cacheKey: 'textbooks:list'
      });
      setBooks(data);
    } catch (fetchError) {
      setError(fetchError.message);
    } finally {
      setLoading(false);
    }
  };

  const unknownAuthorLabel = t('libraryPage.common.unknownAuthor', 'Unknown');

  const authors = useMemo(
    () => [...new Set(books.map((book) => book.author || unknownAuthorLabel))],
    [books, unknownAuthorLabel]
  );

  const filteredBooks = useMemo(() => {
    const normalizedSearch = deferredSearchTerm.trim().toLowerCase();

    return books.filter((book) => {
      const author = book.author || unknownAuthorLabel;
      const matchesSearch = !normalizedSearch || [book.title, author, book.original_filename]
        .filter(Boolean)
        .some((value) => value.toLowerCase().includes(normalizedSearch));
      const matchesAuthor = !filterAuthor || author === filterAuthor;
      const matchesToc = !filterTOC
        || (filterTOC === 'yes' && book.has_toc_extracted)
        || (filterTOC === 'no' && !book.has_toc_extracted);

      return matchesSearch && matchesAuthor && matchesToc;
    });
  }, [books, deferredSearchTerm, filterAuthor, filterTOC, unknownAuthorLabel]);

  const libraryStats = useMemo(() => {
    const tocReadyCount = books.filter((book) => book.has_toc_extracted).length;
    const chapterCount = books.reduce((total, book) => total + (book.chapter_count || 0), 0);

    return [
      {
        label: t('libraryPage.stats.textbooks.label', 'Textbooks'),
        value: books.length,
        description: t('libraryPage.stats.textbooks.description', 'Uploaded and available in this workspace')
      },
      {
        label: t('libraryPage.stats.tocReady.label', 'TOC ready'),
        value: tocReadyCount,
        description: t('libraryPage.stats.tocReady.description', 'Books ready for automatic chapter work')
      },
      {
        label: t('libraryPage.stats.chapters.label', 'Chapters'),
        value: chapterCount,
        description: t('libraryPage.stats.chapters.description', 'Chapter records already prepared')
      }
    ];
  }, [books, t]);

  const handleFileSelect = (event) => {
    const file = event.target.files?.[0];
    if (file && file.type === 'application/pdf') {
      setUploadFile(file);
      setUploadError(null);
    } else {
      setUploadFile(null);
      setUploadError(t('libraryPage.errors.invalidPdf', 'Please select a valid PDF file.'));
    }
  };

  const handleUploadSubmit = async (event) => {
    event.preventDefault();

    if (!uploadFile || !uploadTitle || !uploadAuthor) {
      setUploadError(t('libraryPage.errors.allFields', 'Please fill in all fields.'));
      return;
    }

    setUploadLoading(true);
    setUploadError(null);

    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        throw new Error(t('libraryPage.errors.connectionRequired', 'Uploading a textbook requires an internet connection.'));
      }

      const formData = new FormData();
      formData.append('file', uploadFile);
      formData.append('title', uploadTitle);
      formData.append('author', uploadAuthor);

      const response = await fetch(apiUrl('/api/v1/textbooks/upload'), {
        method: 'POST',
        body: formData
      });

      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.detail || t('libraryPage.errors.uploadFailed', 'Failed to upload textbook.'));
      }

      setUploadSuccess(true);
      window.setTimeout(() => {
        setShowUploadModal(false);
        setUploadFile(null);
        setUploadTitle('');
        setUploadAuthor('');
        setUploadSuccess(false);
        fetchBooks();
      }, 1000);
    } catch (submitError) {
      setUploadError(submitError.message);
    } finally {
      setUploadLoading(false);
    }
  };

  const closeUploadModal = () => {
    setShowUploadModal(false);
    setUploadFile(null);
    setUploadTitle('');
    setUploadAuthor('');
    setUploadError(null);
    setUploadSuccess(false);
  };

  const formatDate = (dateString) => new Date(dateString).toLocaleDateString(getLocaleForLanguage(i18n.language), {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });

  if (loading) {
    return <ExperienceLoader stage={t('libraryPage.loadingStage', 'Loading textbooks, saved progress, and chapter readiness')} />;
  }

  if (error) {
    return (
      <div className="px-4 py-8">
        <div className="page-shell">
          <div className="teacher-panel p-8 text-center">
            <h1 className="text-3xl font-semibold text-slate-700">{t('libraryPage.errors.title', 'Library unavailable right now')}</h1>
            <p className="mt-3 text-base leading-7 text-slate-600">{error}</p>
            <button type="button" onClick={fetchBooks} className="teacher-btn-primary mt-6">
              {t('libraryPage.errors.retry', 'Try again')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="px-4 py-8">
      <div className="page-shell space-y-8">
        <section className="teacher-panel overflow-hidden px-6 py-8 sm:px-8">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-3xl">
              <p className="teacher-eyebrow">{t('libraryPage.hero.eyebrow', 'Teacher library')}</p>
              <h1 className="teacher-section-title font-semibold">
                {t('libraryPage.hero.title', 'Keep every textbook, chapter, and teaching tool in one steady workspace.')}
              </h1>
              <p className="mt-4 text-lg leading-8 text-slate-600">
                {t(
                  'libraryPage.hero.description',
                  'Use this library to upload textbooks, review TOC readiness, and move into chapter preparation without losing track of what is already prepared.'
                )}
              </p>
            </div>
            <button type="button" onClick={() => setShowUploadModal(true)} className="teacher-btn-primary">
              {t('libraryPage.hero.uploadButton', 'Upload textbook')}
            </button>
          </div>

          <div className="mt-8 grid gap-4 md:grid-cols-3">
            {libraryStats.map((stat) => (
              <div key={stat.label} className="teacher-panel-soft p-5">
                <p className="text-sm font-semibold uppercase tracking-[0.15em] text-amber-700">{stat.label}</p>
                <p className="mt-3 text-4xl font-semibold text-slate-700">{stat.value}</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">{stat.description}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="teacher-panel p-5 sm:p-6">
          <div className="grid gap-4 lg:grid-cols-[1.4fr,0.8fr,0.8fr]">
            <div>
              <label htmlFor="search" className="mb-2 block text-sm font-semibold text-slate-700">
                {t('libraryPage.filters.searchLabel', 'Search textbooks')}
              </label>
              <input
                id="search"
                type="text"
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                className="teacher-input"
                placeholder={t('libraryPage.filters.searchPlaceholder', 'Search by title, author, or file name')}
              />
            </div>
            <div>
              <label htmlFor="author" className="mb-2 block text-sm font-semibold text-slate-700">
                {t('libraryPage.filters.authorLabel', 'All authors')}
              </label>
              <select id="author" value={filterAuthor} onChange={(event) => setFilterAuthor(event.target.value)} className="teacher-select">
                <option value="">{t('libraryPage.filters.allAuthors', 'All authors')}</option>
                {authors.map((author) => (
                  <option key={author} value={author}>{author}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="toc" className="mb-2 block text-sm font-semibold text-slate-700">
                {t('libraryPage.filters.tocLabel', 'TOC status')}
              </label>
              <select id="toc" value={filterTOC} onChange={(event) => setFilterTOC(event.target.value)} className="teacher-select">
                <option value="">{t('libraryPage.filters.tocAll', 'All books')}</option>
                <option value="yes">{t('libraryPage.filters.tocReady', 'TOC ready')}</option>
                <option value="no">{t('libraryPage.filters.tocNeeded', 'Needs TOC setup')}</option>
              </select>
            </div>
          </div>
          <p className="mt-4 text-sm text-slate-500">
            {t('libraryPage.filters.showingCount', 'Showing {{shown}} of {{total}} textbooks.', {
              shown: filteredBooks.length,
              total: books.length
            })}
          </p>
        </section>

        {filteredBooks.length === 0 ? (
          <section className="teacher-panel p-8 text-center">
            <h2 className="text-2xl font-semibold text-slate-700">{t('libraryPage.empty.title', 'No textbooks match this view')}</h2>
            <p className="mt-3 text-base leading-7 text-slate-600">
              {t('libraryPage.empty.description', 'Adjust your search or filters, or upload a new textbook to begin the chapter workflow.')}
            </p>
          </section>
        ) : (
          <section className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {filteredBooks.map((book) => {
              const author = book.author || t('libraryPage.common.unknownAuthorLong', 'Unknown author');

              return (
                <article
                  key={book.id}
                  className="teacher-panel-soft flex h-full flex-col p-5 transition-transform hover:-translate-y-1"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="teacher-chip">{t('libraryPage.card.bookId', { id: book.id, defaultValue: 'Book {{id}}' })}</div>
                      <h2 className="mt-4 text-2xl font-semibold text-slate-700">{book.title}</h2>
                      <p className="mt-2 text-sm text-slate-500">{author}</p>
                    </div>
                    <span className={`rounded-full px-3 py-1 text-xs font-semibold ${
                      book.has_toc_extracted
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-amber-50 text-amber-700'
                    }`}>
                      {book.has_toc_extracted ? t('libraryPage.card.tocReady', 'TOC ready') : t('libraryPage.card.tocNeeded', 'TOC needed')}
                    </span>
                  </div>

                  <div className="mt-5 grid gap-3 sm:grid-cols-2">
                    <div className="rounded-2xl bg-white/90 px-4 py-3 text-sm text-slate-600">
                      <p className="font-semibold text-slate-700">{t('libraryPage.card.pages', 'Pages')}</p>
                      <p className="mt-1">{book.total_pages || 0}</p>
                    </div>
                    <div className="rounded-2xl bg-white/90 px-4 py-3 text-sm text-slate-600">
                      <p className="font-semibold text-slate-700">{t('libraryPage.card.chapters', 'Chapters')}</p>
                      <p className="mt-1">{book.chapter_count || 0}</p>
                    </div>
                  </div>

                  <div className="mt-5 rounded-2xl border border-emerald-100 bg-white/85 px-4 py-3">
                    <p className="text-xs font-semibold uppercase tracking-[0.12em] text-amber-700">{t('libraryPage.card.sourceFile', 'Source file')}</p>
                    <p className="mt-2 break-all text-sm leading-6 text-slate-600">{book.original_filename}</p>
                  </div>

                  <div className="mt-5 flex items-center justify-between text-sm text-slate-500">
                    <span>{t('libraryPage.card.uploaded', { date: formatDate(book.uploaded_at), defaultValue: 'Uploaded {{date}}' })}</span>
                    {book.has_toc_extracted && book.chapter_count > 0 && (
                      <span className="font-semibold text-emerald-700">{t('libraryPage.card.readyForTools', 'Ready for tools')}</span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => navigate(`/book/${book.id}`)}
                    className="teacher-btn-primary mt-6 w-full"
                  >
                    {t('libraryPage.card.openWorkspace', 'Open textbook workspace')}
                  </button>
                </article>
              );
            })}
          </section>
        )}
      </div>

      <UploadModal
        show={showUploadModal}
        onClose={closeUploadModal}
        uploadFile={uploadFile}
        uploadTitle={uploadTitle}
        uploadAuthor={uploadAuthor}
        uploadLoading={uploadLoading}
        uploadError={uploadError}
        uploadSuccess={uploadSuccess}
        onFileSelect={handleFileSelect}
        onTitleChange={setUploadTitle}
        onAuthorChange={setUploadAuthor}
        onSubmit={handleUploadSubmit}
        t={t}
      />
    </div>
  );
};

export default LibraryPage;
