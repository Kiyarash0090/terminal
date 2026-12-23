import React, { useState, useRef, useEffect, useMemo } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { UploadCloud, File, Folder, X, RefreshCw, FolderOpen } from 'lucide-react';
import { Language } from '../types';
import { UploadProgressBar } from './UploadProgressBar';
import {
  collectFilesFromDataTransfer,
  formatBytes,
  isUploadCancelledError,
  uploadFilesWithProgress,
  UploadFileItem,
  UploadProgressState
} from '../utils/chunkedUploader';

interface DirectFileUploadModalProps {
  token: string | null;
  lang: Language;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  currentPath: string;
}

const MAX_PREVIEW_ITEMS = 100;

export const DirectFileUploadModal: React.FC<DirectFileUploadModalProps> = ({
  token,
  lang,
  isOpen,
  onClose,
  onSuccess,
  currentPath
}) => {
  const [stagedFiles, setStagedFiles] = useState<UploadFileItem[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<UploadProgressState | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const totalSize = useMemo(
    () => stagedFiles.reduce((sum, sf) => sum + (sf.file.size || 0), 0),
    [stagedFiles]
  );

  useEffect(() => {
    if (isOpen) {
      setStagedFiles([]);
      setUploadProgress(null);
      setIsUploading(false);
    } else {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    }
  }, [isOpen]);

  const handleFilesAdded = (incomingFiles: FileList | File[]) => {
    const newFiles: UploadFileItem[] = Array.from(incomingFiles).map((file) => ({
      file,
      relativePath: (file as any).webkitRelativePath || file.name
    }));
    setStagedFiles((prev) => [...prev, ...newFiles]);
    setUploadProgress(null);
  };

  const handleRemoveFile = (index: number) => {
    setStagedFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);

    const collected = await collectFilesFromDataTransfer(e.dataTransfer);
    if (collected.length > 0) {
      setStagedFiles((prev) => [...prev, ...collected]);
      setUploadProgress(null);
    }
  };

  const handleCancelUpload = () => {
    abortControllerRef.current?.abort();
  };

  const handleSafeClose = () => {
    if (isUploading) return;
    onClose();
  };

  const handleUpload = async () => {
    if (stagedFiles.length === 0) {
      setUploadProgress({
        phase: 'error',
        percent: 0,
        loadedBytes: 0,
        totalBytes: 0,
        uploadedFiles: 0,
        totalFiles: 0,
        currentFileName: '',
        speedBytesPerSec: 0,
        etaSeconds: null,
        error: lang === 'fa' ? 'لطفاً حداقل یک فایل یا پوشه انتخاب کنید.' : 'Please select at least one file or folder.'
      });
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsUploading(true);
    setUploadProgress({
      phase: 'preparing',
      percent: 0,
      loadedBytes: 0,
      totalBytes: totalSize,
      uploadedFiles: 0,
      totalFiles: stagedFiles.length,
      currentFileName: stagedFiles[0].relativePath,
      speedBytesPerSec: 0,
      etaSeconds: null
    });

    try {
      await uploadFilesWithProgress({
        files: stagedFiles,
        targetDir: currentPath,
        token,
        signal: controller.signal,
        onProgress: (state) => setUploadProgress(state)
      });

      setUploadProgress({
        phase: 'done',
        percent: 100,
        loadedBytes: totalSize,
        totalBytes: totalSize,
        uploadedFiles: stagedFiles.length,
        totalFiles: stagedFiles.length,
        currentFileName: '',
        speedBytesPerSec: 0,
        etaSeconds: 0,
        message: lang === 'fa' ? 'تمامی فایل‌ها با موفقیت آپلود شدند!' : 'All files successfully uploaded!'
      });

      setTimeout(() => {
        setIsUploading(false);
        setStagedFiles([]);
        onSuccess();
        onClose();
      }, 1200);
    } catch (err: any) {
      if (isUploadCancelledError(err)) {
        setUploadProgress((prev) => ({
          phase: 'cancelled',
          percent: prev?.percent ?? 0,
          loadedBytes: prev?.loadedBytes ?? 0,
          totalBytes: totalSize,
          uploadedFiles: prev?.uploadedFiles ?? 0,
          totalFiles: stagedFiles.length,
          currentFileName: '',
          speedBytesPerSec: 0,
          etaSeconds: null
        }));
      } else {
        setUploadProgress((prev) => ({
          phase: 'error',
          percent: prev?.percent ?? 0,
          loadedBytes: prev?.loadedBytes ?? 0,
          totalBytes: totalSize,
          uploadedFiles: prev?.uploadedFiles ?? 0,
          totalFiles: stagedFiles.length,
          currentFileName: '',
          speedBytesPerSec: 0,
          etaSeconds: null,
          error: err?.message || (lang === 'fa' ? 'خطا در بارگذاری فایل‌ها' : 'Error uploading files')
        }));
      }
      setIsUploading(false);
    } finally {
      abortControllerRef.current = null;
    }
  };

  const previewFiles = stagedFiles.slice(0, MAX_PREVIEW_ITEMS);
  const remainingCount = stagedFiles.length - previewFiles.length;

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="direct-upload-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={handleSafeClose}
          className="fixed inset-0 z-50 bg-[#090d16]/80 backdrop-blur-md flex items-center justify-center p-4"
        >
          <motion.div
            key="direct-upload-dialog"
            id="direct-file-uploader-modal"
            initial={{ opacity: 0, scale: 0.94, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ type: 'spring', stiffness: 400, damping: 30 }}
            onClick={(e) => e.stopPropagation()}
            className="ios-glass-dark-sheet ios-specular rounded-[26px] w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden text-neutral-200"
            dir={lang === 'fa' ? 'rtl' : 'ltr'}
          >
            {/* Modal Header */}
            <div className="p-5 border-b border-neutral-800 flex items-center justify-between bg-[#161b22]">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400">
                  <UploadCloud className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-white">
                    {lang === 'fa' ? 'آپلود مستقیم فایل به سرور' : 'Direct Server File Upload'}
                  </h2>
                  <p className="text-xs text-neutral-400">
                    {lang === 'fa'
                      ? 'پشتیبانی از فایل‌های حجیم (آپلود تکه‌تکه) و تعداد بالای فایل و پوشه'
                      : 'Supports large files (chunked upload) and high file/folder counts.'}
                  </p>
                </div>
              </div>
              <button
                onClick={handleSafeClose}
                disabled={isUploading}
                className="p-1.5 rounded-lg hover:bg-neutral-800 text-neutral-400 hover:text-white transition cursor-pointer disabled:opacity-40"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 p-6 overflow-y-auto space-y-5">
              {/* Target Folder Path Display */}
              <div className="bg-[#161b22] p-4 rounded-xl border border-neutral-800">
                <label className="block text-xs font-semibold text-neutral-300 mb-1.5">
                  {lang === 'fa' ? 'مسیر مقصد در سرور:' : 'Target Server Path:'}
                </label>
                <input
                  type="text"
                  readOnly
                  dir="ltr"
                  value={currentPath}
                  className="w-full px-3 py-2 rounded-lg bg-[#0d1117] border border-neutral-700 text-emerald-400 font-mono text-xs outline-none cursor-not-allowed select-all"
                />
              </div>

              {/* Drag and Drop Zone */}
              <div
                onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
                onDragLeave={(e) => { e.preventDefault(); setIsDragging(false); }}
                onDrop={handleDrop}
                className={`border-2 border-dashed rounded-xl p-6 text-center transition flex flex-col items-center justify-center gap-3 ${
                  isDragging
                    ? 'border-emerald-500 bg-emerald-500/10'
                    : 'border-neutral-700 bg-[#161b22]/60 hover:bg-[#161b22]'
                } ${isUploading ? 'opacity-60 pointer-events-none' : ''}`}
              >
                <div className="p-3.5 rounded-full bg-neutral-800 text-emerald-400 shadow-inner">
                  <UploadCloud className="h-7 w-7" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-white">
                    {lang === 'fa' ? 'فایل‌ها یا پوشه‌های خود را به اینجا بکشید و رها کنید' : 'Drag files or folders here'}
                  </p>
                  <p className="text-xs text-neutral-400 mt-1">
                    {lang === 'fa'
                      ? 'یا با دکمه‌های زیر فایل یا یک پوشه کامل انتخاب کنید'
                      : 'Or choose individual files or an entire folder below'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3.5 py-2 rounded-lg bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-xs font-semibold text-white flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <File className="h-3.5 w-3.5 text-emerald-400" />
                    <span>{lang === 'fa' ? 'انتخاب فایل‌ها' : 'Select Files'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => folderInputRef.current?.click()}
                    className="px-3.5 py-2 rounded-lg bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-xs font-semibold text-white flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <FolderOpen className="h-3.5 w-3.5 text-amber-400" />
                    <span>{lang === 'fa' ? 'انتخاب پوشه' : 'Select Folder'}</span>
                  </button>
                </div>
                <input
                  type="file"
                  ref={fileInputRef}
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) handleFilesAdded(e.target.files);
                    e.target.value = '';
                  }}
                />
                <input
                  type="file"
                  ref={folderInputRef}
                  multiple
                  {...({ webkitdirectory: "", directory: "" } as any)}
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) handleFilesAdded(e.target.files);
                    e.target.value = '';
                  }}
                />
              </div>

              {/* Staged Files List */}
              {stagedFiles.length > 0 && (
                <div className="bg-[#161b22] border border-neutral-800 rounded-xl overflow-hidden">
                  <div className="px-4 py-3 bg-[#0d1117] border-b border-neutral-800 flex items-center justify-between text-xs font-semibold text-neutral-300">
                    <span>
                      {lang === 'fa'
                        ? `فایل‌های آماده آپلود (${stagedFiles.length} فایل • ${formatBytes(totalSize)})`
                        : `Staged files (${stagedFiles.length} files • ${formatBytes(totalSize)})`}
                    </span>
                    <button
                      onClick={() => setStagedFiles([])}
                      disabled={isUploading}
                      className="text-rose-400 hover:text-rose-300 transition cursor-pointer text-xs disabled:opacity-40"
                    >
                      {lang === 'fa' ? 'پاک کردن همه' : 'Clear all'}
                    </button>
                  </div>
                  <div className="max-h-52 overflow-y-auto divide-y divide-neutral-800/60 font-mono text-xs">
                    {previewFiles.map((sf, index) => (
                      <div key={`${sf.relativePath}-${index}`} className="px-4 py-2 flex items-center justify-between hover:bg-neutral-800/40 transition">
                        <div className="flex items-center gap-2.5 truncate">
                          {sf.relativePath.includes('/') ? (
                            <Folder className="h-4 w-4 text-amber-400 shrink-0" />
                          ) : (
                            <File className="h-4 w-4 text-emerald-400 shrink-0" />
                          )}
                          <span className="text-neutral-300 truncate" dir="ltr">{sf.relativePath}</span>
                          <span className="text-[10px] text-neutral-500 shrink-0" dir="ltr">({formatBytes(sf.file.size)})</span>
                        </div>
                        <button
                          onClick={() => handleRemoveFile(index)}
                          disabled={isUploading}
                          className="p-1 rounded hover:bg-neutral-700 text-neutral-400 hover:text-rose-400 transition cursor-pointer disabled:opacity-40"
                          title="Remove file"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                    {remainingCount > 0 && (
                      <div className="px-4 py-2.5 text-center text-[11px] text-neutral-400 bg-[#0d1117]/60">
                        {lang === 'fa'
                          ? `و ${remainingCount} فایل دیگر آماده ارسال است...`
                          : `...and ${remainingCount} more files queued for upload`}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Live Upload Progress Bar */}
              {uploadProgress && (
                <UploadProgressBar
                  progress={uploadProgress}
                  lang={lang}
                  accent="emerald"
                  variant="dark"
                  onCancel={isUploading ? handleCancelUpload : undefined}
                  onDismiss={!isUploading ? () => setUploadProgress(null) : undefined}
                />
              )}
            </div>

            {/* Modal Footer */}
            <div className="p-4 border-t border-neutral-800 bg-[#161b22] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="text-xs text-neutral-400">
                {stagedFiles.length > 0 ? (
                  <span>
                    {lang === 'fa'
                      ? `${stagedFiles.length} فایل (${formatBytes(totalSize)}) آماده ارسال است.`
                      : `${stagedFiles.length} files (${formatBytes(totalSize)}) queued.`}
                  </span>
                ) : (
                  <span>
                    {lang === 'fa' ? 'فایلی انتخاب نشده است.' : 'No files selected.'}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 justify-end">
                <button
                  onClick={handleSafeClose}
                  disabled={isUploading}
                  className="px-4 py-2 rounded-lg border border-neutral-700 text-neutral-300 hover:bg-neutral-800 transition text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {lang === 'fa' ? 'انصراف' : 'Cancel'}
                </button>
                <button
                  onClick={handleUpload}
                  disabled={isUploading || stagedFiles.length === 0}
                  className="px-5 py-2 rounded-lg bg-[#238636] hover:bg-[#2ea043] disabled:opacity-50 text-white text-xs font-semibold shadow-md transition flex items-center gap-2 cursor-pointer"
                >
                  {isUploading ? (
                    <>
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                      <span>{lang === 'fa' ? 'در حال آپلود...' : 'Uploading...'}</span>
                    </>
                  ) : (
                    <>
                      <UploadCloud className="h-3.5 w-3.5" />
                      <span>{lang === 'fa' ? 'شروع آپلود فایل‌ها' : 'Start Uploading'}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
