import React, { useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  FileText,
  Filter,
  LibraryBig,
  NotebookTabs,
  PlaySquare,
  Search,
  Trash2,
  UploadCloud,
  UserRound
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import ExperienceLoader from '../components/ExperienceLoader';
import { apiUrl, fetchJsonWithCache, writeCachedJson } from '../utils/api';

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
                  className="teacher-btn-primary inline-flex items-center justify-center gap-2"
                >
                  <UploadCloud className="h-4 w-4" />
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
  const { t } = useTranslation();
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

  const [deletingBookId, setDeletingBookId] = useState(null);
  const [confirmDeleteBook, setConfirmDeleteBook] = useState(null);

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

  const handleDeleteBook = async (book) => {
    setDeletingBookId(book.id);
    try {
      const response = await fetch(apiUrl(`/api/v1/textbooks/${book.id}`), { method: 'DELETE' });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.detail || 'Failed to delete textbook.');
      }
      // Clear the library list cache so next load is fresh
      writeCachedJson('textbooks:list', null);
      setBooks(prev => prev.filter(b => b.id !== book.id));
    } catch (err) {
      alert(`Could not delete "${book.title}": ${err.message}`);
    } finally {
      setDeletingBookId(null);
      setConfirmDeleteBook(null);
    }
  };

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
            <button type="button" onClick={() => setShowUploadModal(true)} className="teacher-btn-primary inline-flex items-center justify-center gap-2">
              <UploadCloud className="h-5 w-5" />
              {t('libraryPage.hero.uploadButton', 'Upload textbook')}
            </button>
          </div>

          <div className="mt-8 grid gap-4 md:grid-cols-3">
            {libraryStats.map((stat, idx) => (
              <div key={stat.label} className="relative overflow-hidden teacher-panel-soft p-5 border border-[#8EBD9D]/30 bg-gradient-to-br from-white to-[#EEE5C2]/35 hover:shadow-md transition-shadow">
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-[#FAD564]/45 text-[#1B475D]">
                  {idx === 0 ? <LibraryBig className="h-5 w-5" /> : idx === 1 ? <Filter className="h-5 w-5" /> : <BookOpen className="h-5 w-5" />}
                </div>
                <p className="text-xs font-bold uppercase tracking-widest text-slate-500">{stat.label}</p>
                <p className="mt-2 text-4xl font-bold text-slate-800">{stat.value}</p>
                <p className="mt-2 text-sm font-medium text-slate-400">{stat.description}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="teacher-panel-soft p-4 sm:p-5">
          <div className="grid gap-4 lg:grid-cols-[1.4fr,0.8fr,0.8fr]">
            <div className="relative">
              <label htmlFor="search" className="sr-only">{t('libraryPage.filters.searchLabel', 'Search textbooks')}</label>
              <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                <Search className="h-5 w-5 text-slate-400" />
              </div>
              <input
                id="search"
                type="text"
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                className="teacher-input pl-11"
                placeholder={t('libraryPage.filters.searchPlaceholder', 'Find book')}
              />
            </div>
            <div>
              <label htmlFor="author" className="sr-only">{t('libraryPage.filters.authorLabel', 'All authors')}</label>
              <select id="author" value={filterAuthor} onChange={(event) => setFilterAuthor(event.target.value)} className="teacher-select appearance-none">
                <option value="">{t('libraryPage.filters.allAuthors', 'All authors')}</option>
                {authors.map((author) => (
                  <option key={author} value={author}>{author}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="toc" className="sr-only">{t('libraryPage.filters.tocLabel', 'TOC status')}</label>
              <select id="toc" value={filterTOC} onChange={(event) => setFilterTOC(event.target.value)} className="teacher-select appearance-none">
                <option value="">{t('libraryPage.filters.tocAll', 'All books')}</option>
                <option value="yes">{t('libraryPage.filters.tocReady', 'TOC ready')}</option>
                <option value="no">{t('libraryPage.filters.tocNeeded', 'Needs TOC setup')}</option>
              </select>
            </div>
          </div>
        </section>

        {filteredBooks.length === 0 ? (
          <section className="teacher-panel p-12 text-center border-dashed border-2 border-slate-200 bg-slate-50">
            <div className="w-16 h-16 bg-white rounded-full flex items-center justify-center mx-auto mb-4 shadow-sm">
              <BookOpen className="h-8 w-8 text-slate-400" />
            </div>
            <h2 className="text-xl font-bold text-slate-700">{t('libraryPage.empty.title', 'No textbooks match this view')}</h2>
            <p className="mt-2 text-sm text-slate-500 max-w-md mx-auto">
              {t('libraryPage.empty.description', 'Adjust your search or filters, or upload a new textbook to begin the chapter workflow.')}
            </p>
          </section>
        ) : (
          <section className="grid gap-5 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {filteredBooks.map((book) => {
              const author = book.author || t('libraryPage.common.unknownAuthorLong', 'Unknown author');
              const gradients = [
                'from-[#1B475D] to-[#8EBD9D]',
                'from-[#8EBD9D] to-[#D3DC7C]',
                'from-[#FAD564] to-[#8EBD9D]',
                'from-[#1B475D] to-[#D3DC7C]',
                'from-[#8EBD9D] to-[#1B475D]',
                'from-[#D3DC7C] to-[#FAD564]'
              ];
              const gradient = gradients[(book.id || 0) % gradients.length];

              return (
                <article key={book.id} className="book-physical-card group flex h-full flex-col transition-all duration-300 hover:-translate-y-1">
                  <div className={`relative flex h-40 flex-col justify-end overflow-hidden bg-gradient-to-br ${gradient} p-5 pl-7`}>
                    <div className="absolute -top-6 -right-6 p-4 opacity-10 transform rotate-12">
                      <FileText className="h-32 w-32 text-white" />
                    </div>
                    <span className={`absolute top-4 right-4 rounded-full px-3 py-1 text-[10px] font-bold shadow-sm uppercase tracking-wider ${
                      book.has_toc_extracted
                        ? 'bg-white/95 text-emerald-700'
                        : 'bg-white/95 text-amber-700'
                    }`}>
                      {book.has_toc_extracted ? t('libraryPage.card.tocReady', 'TOC ready') : t('libraryPage.card.tocNeeded', 'TOC needed')}
                    </span>
                    <h2 className="text-lg font-bold text-white drop-shadow-md line-clamp-2 w-10/12 relative z-10 leading-tight">{book.title}</h2>
                  </div>

                  <div className="flex flex-1 flex-col bg-white/78 p-5 pl-7">
                    <p className="text-sm font-medium text-slate-500 mb-5 flex items-center truncate">
                      <UserRound className="mr-2 h-4 w-4 shrink-0 text-slate-400" />
                      {author}
                    </p>

                    <div className="grid grid-cols-2 gap-3 mb-5">
                      <div className="bg-slate-50 rounded-xl px-3 py-2 border border-slate-100 flex flex-col items-center justify-center text-center">
                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('libraryPage.card.pages', 'Pages')}</p>
                        <p className="mt-0.5 font-bold text-slate-700">{book.total_pages || 0}</p>
                      </div>
                      <div className="bg-slate-50 rounded-xl px-3 py-2 border border-slate-100 flex flex-col items-center justify-center text-center">
                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('libraryPage.card.chapters', 'Chapters')}</p>
                        <p className="mt-0.5 font-bold text-slate-700">{book.chapter_count || 0}</p>
                      </div>
                    </div>

                    <div className="mt-auto flex items-center justify-between border-t border-[#8EBD9D]/24 pt-4">
                      <div className="flex flex-col w-1/2">
                         <span className="text-[10px] uppercase font-bold text-slate-400">Source</span>
                         <span className="text-xs text-slate-500 font-medium truncate" title={book.original_filename}>{book.original_filename}</span>
                      </div>
                      {book.has_toc_extracted && book.chapter_count > 0 && (
                        <span className="text-[10px] font-bold text-emerald-600 bg-emerald-50 px-2.5 py-1 rounded-md uppercase tracking-wide border border-emerald-100">{t('libraryPage.card.readyForTools', 'Ready')}</span>
                      )}
                    </div>

                    <div className="mt-4 grid grid-cols-3 gap-2">
                      {[
                        { label: t('libraryPage.card.read', 'Read'), icon: BookOpen },
                        { label: t('libraryPage.card.teach', 'Teach'), icon: PlaySquare },
                        { label: t('libraryPage.card.quiz', 'Quiz'), icon: NotebookTabs }
                      ].map((action) => {
                        const Icon = action.icon;
                        return (
                          <button
                            key={action.label}
                            type="button"
                            onClick={() => navigate(`/book/${book.id}`)}
                            className="flex min-h-[62px] flex-col items-center justify-center gap-1 rounded-xl border border-[#8EBD9D]/25 bg-[#EEE5C2]/45 text-xs font-black text-[#1B475D] transition hover:bg-[#FAD564]/60"
                          >
                            <Icon className="h-5 w-5" />
                            {action.label}
                          </button>
                        );
                      })}
                    </div>

                    <div className="mt-3 flex gap-2">
                      <button
                        type="button"
                        onClick={() => navigate(`/book/${book.id}`)}
                        className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#1B475D] py-3 text-sm font-black text-white transition-all duration-300 hover:bg-[#234f63]"
                      >
                        {t('libraryPage.card.openWorkspace', 'Open Desk')}
                        <ArrowRight className="h-4 w-4 transform transition-transform group-hover:translate-x-1" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteBook(book)}
                        title="Delete book"
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-500 transition hover:bg-rose-100 hover:text-rose-700"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </section>
        )}
      </div>

      {/* Delete book confirmation modal */}
      {confirmDeleteBook && (
        <div className="teacher-overlay fixed inset-0 z-[80] flex items-center justify-center px-4">
          <div role="dialog" aria-modal="true" className="teacher-modal-surface w-full max-w-md rounded-[28px] p-8 shadow-2xl">
            <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-100">
              <Trash2 className="h-6 w-6 text-rose-600" />
            </div>
            <h2 className="mt-4 text-xl font-bold text-slate-800">Delete textbook?</h2>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              <span className="font-semibold text-slate-700">"{confirmDeleteBook.title}"</span> and all its chapters, lesson plans, and cached data will be permanently removed. This cannot be undone.
            </p>
            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setConfirmDeleteBook(null)}
                disabled={deletingBookId === confirmDeleteBook.id}
                className="teacher-btn-secondary"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleDeleteBook(confirmDeleteBook)}
                disabled={deletingBookId === confirmDeleteBook.id}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-rose-600 px-5 py-2.5 text-sm font-bold text-white transition hover:bg-rose-700 disabled:opacity-50"
              >
                {deletingBookId === confirmDeleteBook.id ? (
                  <><div className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" /> Deleting…</>
                ) : (
                  <><Trash2 className="h-4 w-4" /> Yes, delete it</>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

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
