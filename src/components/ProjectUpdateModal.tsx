import React, { useState, useRef, useEffect, useMemo } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { UploadCloud, File, Folder, FolderOpen, X, Github, RefreshCw, Shield, RotateCcw } from 'lucide-react';
import { Language, BackgroundTask } from '../types';
import { UploadProgressBar } from './UploadProgressBar';
import {
  collectFilesFromDataTransfer,
  formatBytes,
  isUploadCancelledError,
  uploadFilesWithProgress,
  UploadFileItem,
  UploadProgressState
} from '../utils/chunkedUploader';

interface ProjectUpdateModalProps {
  token: string | null;
  lang: Language;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  task: BackgroundTask | null;
}

const MAX_PREVIEW_ITEMS = 100;

export const ProjectUpdateModal: React.FC<ProjectUpdateModalProps> = ({
  token,
  lang,
  isOpen,
  onClose,
  onSuccess,
  task
}) => {
  const [sourceType, setSourceType] = useState<'github' | 'files'>('files');
  const [githubUrl, setGithubUrl] = useState('');
  const [stagedFiles, setStagedFiles] = useState<UploadFileItem[]>([]);
  const [installReqs, setInstallReqs] = useState(true);
  const [useVpn, setUseVpn] = useState(true);
  const [autoRestartOnCrash, setAutoRestartOnCrash] = useState(true);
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
      setGithubUrl('');
      setStagedFiles([]);
      setUploadProgress(null);
      setIsUploading(false);
      setInstallReqs(true);
      setUseVpn(task?.useVpn !== false);
      setAutoRestartOnCrash(task?.autoRestartOnCrash !== false);
    } else {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    }
  }, [isOpen, task]);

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

  const handleUpdate = async () => {
    if (!task) return;
    if (sourceType === 'files' && stagedFiles.length === 0) {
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
    if (sourceType === 'github' && !githubUrl.trim()) {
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
        error: lang === 'fa' ? 'لطفاً لینک مخزن گیت‌هاب را وارد کنید.' : 'Please enter the GitHub repository link.'
      });
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsUploading(true);

    try {
      if (sourceType === 'files') {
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

        // 1. Stream all files safely via chunked/batched uploader into the project's cwd
        //    (existing process stays alive until all files finish uploading!)
        await uploadFilesWithProgress({
          files: stagedFiles,
          targetDir: task.cwd,
          token,
          signal: controller.signal,
          onProgress: (state) => setUploadProgress(state)
        });

        setUploadProgress({
          phase: 'finalizing',
          percent: 100,
          loadedBytes: totalSize,
          totalBytes: totalSize,
          uploadedFiles: stagedFiles.length,
          totalFiles: stagedFiles.length,
          currentFileName: '',
          speedBytesPerSec: 0,
          etaSeconds: null,
          message: lang === 'fa'
            ? 'فایل‌ها آپلود شدند. در حال نصب پیش‌نیازها و راه‌اندازی مجدد...'
            : 'Files uploaded. Installing dependencies and restarting...'
        });
      } else {
        setUploadProgress({
          phase: 'finalizing',
          percent: 50,
          loadedBytes: 0,
          totalBytes: 0,
          uploadedFiles: 0,
          totalFiles: 0,
          currentFileName: '',
          speedBytesPerSec: 0,
          etaSeconds: null,
          message: lang === 'fa'
            ? 'در حال دریافت آخرین تغییرات از گیت‌هاب و راه‌اندازی مجدد...'
            : 'Fetching updates from GitHub and restarting...'
        });
      }

      // 2. Send tiny trigger request to restart/update the project
      const formData = new FormData();
      formData.append('id', task.id);
      formData.append('sourceType', sourceType);
      formData.append('installRequirements', installReqs.toString());
      formData.append('useVpn', useVpn.toString());
      formData.append('autoRestartOnCrash', autoRestartOnCrash.toString());

      if (sourceType === 'files') {
        formData.append('alreadyUploaded', 'true');
        formData.append('uploadedFileCount', String(stagedFiles.length));
      } else {
        formData.append('githubUrl', githubUrl.trim());
      }

      const res = await fetch('/api/processes/update', {
        method: 'POST',
        headers: { 'x-auth-token': token || '' },
        body: formData,
        signal: controller.signal
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || (lang === 'fa' ? 'بروزرسانی پروژه متوقف شد یا ناموفق بود' : 'Update failed'));
      }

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
        message: lang === 'fa'
          ? 'پروژه با موفقیت به‌روزرسانی و مجدداً راه‌اندازی شد!'
          : 'Project successfully updated and restarted!'
      });
      setTimeout(() => {
        setIsUploading(false);
        setStagedFiles([]);
        setGithubUrl('');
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
          error: err?.message || (lang === 'fa' ? 'خطا در بروزرسانی پروژه' : 'Error updating project on server')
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
      {isOpen && task && (
        <motion.div
          key="project-update-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={handleSafeClose}
          className="fixed inset-0 z-50 bg-[#090d16]/80 backdrop-blur-md flex items-center justify-center p-4"
        >
          <motion.div
            key="project-update-dialog"
            id="project-updater-modal"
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
                <div className="p-2 rounded-lg bg-indigo-500/10 text-indigo-400">
                  <RefreshCw className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-white flex items-center gap-2">
                    <span>
                      {lang === 'fa' ? 'به‌روزرسانی کد و فایل‌های پروژه' : 'Update Project Code & Files'}
                    </span>
                    <span className="text-xs px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-400 border border-indigo-500/30">v2.1 Active</span>
                  </h2>
                  <p className="text-xs text-neutral-400">
                    {lang === 'fa'
                      ? 'پشتیبانی از آپلود تکه‌تکه فایل‌های حجیم و تعداد بالای فایل و پوشه'
                      : 'Supports chunked upload for large files and high file/folder counts.'}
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
              {/* Informational Project Header */}
              <div className="bg-[#161b22] p-4 rounded-xl border border-neutral-800 flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-neutral-400">
                    {lang === 'fa' ? 'پروژه هدف:' : 'Target Project:'}
                  </span>
                  <span className="text-xs font-bold text-indigo-400 px-2 py-0.5 rounded bg-indigo-500/10 border border-indigo-500/20">
                    {task.name}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs text-neutral-400 shrink-0">
                    {lang === 'fa' ? 'مسیر پروژه در سرور:' : 'Project Working Directory:'}
                  </span>
                  <span className="text-[11px] font-mono text-neutral-300 truncate" dir="ltr">
                    {task.cwd}
                  </span>
                </div>
              </div>

              {/* Deployment Method Tab Selectors */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-neutral-300">
                  {lang === 'fa' ? 'روش به‌روزرسانی:' : 'Update Source Method:'}
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    disabled={isUploading}
                    onClick={() => setSourceType('files')}
                    className={`py-3 px-4 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 border cursor-pointer disabled:opacity-60 ${
                      sourceType === 'files'
                        ? 'bg-indigo-500/10 border-indigo-500 text-indigo-400 shadow-md shadow-indigo-500/10'
                        : 'bg-[#161b22]/50 border-neutral-800 text-neutral-400 hover:text-white hover:border-neutral-700'
                    }`}
                  >
                    <UploadCloud className="h-4 w-4" />
                    <span>{lang === 'fa' ? 'آپلود دستی فایل‌ها / پوشه' : 'Direct File / Folder Upload'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={isUploading}
                    onClick={() => setSourceType('github')}
                    className={`py-3 px-4 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 border cursor-pointer disabled:opacity-60 ${
                      sourceType === 'github'
                        ? 'bg-indigo-500/10 border-indigo-500 text-indigo-400 shadow-md shadow-indigo-500/10'
                        : 'bg-[#161b22]/50 border-neutral-800 text-neutral-400 hover:text-white hover:border-neutral-700'
                    }`}
                  >
                    <Github className="h-4 w-4" />
                    <span>{lang === 'fa' ? 'مخزن گیت‌هاب (GitHub)' : 'GitHub Repository URL'}</span>
                  </button>
                </div>
              </div>

              {/* GitHub Source Inputs */}
              {sourceType === 'github' && (
                <div className="space-y-3 bg-[#161b22] p-5 rounded-xl border border-neutral-800">
                  <div>
                    <label className="block text-xs font-semibold text-neutral-300 mb-1.5">
                      {lang === 'fa' ? 'لینک مستقیم مخزن گیت‌هاب جهت اعمال تغییرات:' : 'GitHub Repository URL:'}
                    </label>
                    <div className="relative">
                      <Github className="absolute left-3 top-2.5 h-4 w-4 text-neutral-500" />
                      <input
                        type="text"
                        dir="ltr"
                        value={githubUrl}
                        onChange={(e) => setGithubUrl(e.target.value)}
                        placeholder="https://github.com/username/repository"
                        className="w-full pl-9 pr-3 py-2.5 rounded-lg bg-[#0d1117] border border-neutral-700 text-neutral-200 font-mono text-xs focus:border-indigo-500 outline-none"
                      />
                    </div>
                  </div>
                  <p className="text-[11px] text-neutral-400 leading-relaxed">
                    {lang === 'fa'
                      ? '💡 سیستم به صورت خودکار دستور git pull را بر روی مسیر پروژه اعمال کرده و پردازش را ری‌استارت خواهد کرد.'
                      : '💡 The system will perform git pull directly inside the project directory and reload the active process.'}
                  </p>
                </div>
              )}

              {/* Direct File/Folder Upload Inputs */}
              {sourceType === 'files' && (
                <div className="space-y-4">
                  {/* Drag and Drop Box */}
                  <div
                    onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
                    onDragLeave={(e) => { e.preventDefault(); setIsDragging(false); }}
                    onDrop={handleDrop}
                    className={`border-2 border-dashed rounded-xl p-6 text-center transition flex flex-col items-center justify-center gap-3 ${
                      isDragging
                        ? 'border-indigo-500 bg-indigo-500/10'
                        : 'border-neutral-700 bg-[#161b22]/60 hover:bg-[#161b22]'
                    } ${isUploading ? 'opacity-60 pointer-events-none' : ''}`}
                  >
                    <div className="p-3.5 rounded-full bg-neutral-800 text-indigo-400 shadow-inner">
                      <UploadCloud className="h-7 w-7" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-white">
                        {lang === 'fa' ? 'فایل‌ها یا پوشه‌های جدید پروژه را به اینجا بکشید و رها کنید' : 'Drag updated files/folders here'}
                      </p>
                      <p className="text-xs text-neutral-400 mt-1">
                        {lang === 'fa'
                          ? 'یا با دکمه‌های زیر فایل یا یک پوشه کامل انتخاب کنید'
                          : 'Or select individual files or a folder below'}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="px-3.5 py-2 rounded-lg bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-xs font-semibold text-white flex items-center gap-1.5 transition cursor-pointer"
                      >
                        <File className="h-3.5 w-3.5 text-indigo-400" />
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
                            ? `فایل‌های آماده بارگذاری (${stagedFiles.length} فایل • ${formatBytes(totalSize)})`
                            : `Updated staged files (${stagedFiles.length} files • ${formatBytes(totalSize)})`}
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
                                <File className="h-4 w-4 text-indigo-400 shrink-0" />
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
                              ? `و ${remainingCount} فایل دیگر آماده بارگذاری است...`
                              : `...and ${remainingCount} more files queued`}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Install requirements checkbox */}
              <div className="space-y-2 bg-[#161b22]/40 p-3 rounded-xl border border-neutral-800/60">
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="update-install-requirements"
                    checked={installReqs}
                    onChange={(e) => setInstallReqs(e.target.checked)}
                    className="w-4 h-4 rounded text-indigo-600 border-neutral-700 bg-neutral-900 focus:ring-indigo-500 cursor-pointer"
                  />
                  <label htmlFor="update-install-requirements" className="text-xs font-semibold text-neutral-300 cursor-pointer select-none">
                    {lang === 'fa' ? 'نصب خودکار کتابخانه‌ها و وابستگی‌ها (pip install -r requirements.txt)' : 'Automatically install/update requirements.txt libraries'}
                  </label>
                </div>

                <div className="flex items-center gap-2 pt-1 border-t border-neutral-800/50">
                  <input
                    type="checkbox"
                    id="update-use-vpn"
                    checked={useVpn}
                    onChange={(e) => setUseVpn(e.target.checked)}
                    className="w-4 h-4 rounded text-indigo-600 border-neutral-700 bg-neutral-900 focus:ring-indigo-500 cursor-pointer"
                  />
                  <label htmlFor="update-use-vpn" className="text-xs font-semibold text-neutral-300 cursor-pointer select-none flex items-center gap-1.5">
                    <Shield className="h-3.5 w-3.5 text-blue-400" />
                    <span>
                      {lang === 'fa'
                        ? 'استفاده از پروکسی VPN (127.0.0.1:10808) در صورت روشن بودن VPN'
                        : 'Route traffic via VPN proxy (127.0.0.1:10808) when active'}
                    </span>
                  </label>
                </div>

                <div className="flex items-start gap-2 pt-1.5 border-t border-neutral-800/50">
                  <input
                    type="checkbox"
                    id="update-auto-restart"
                    checked={autoRestartOnCrash}
                    onChange={(e) => setAutoRestartOnCrash(e.target.checked)}
                    className="w-4 h-4 rounded text-indigo-600 border-neutral-700 bg-neutral-900 focus:ring-indigo-500 cursor-pointer mt-0.5"
                  />
                  <label htmlFor="update-auto-restart" className="text-xs font-semibold text-neutral-300 cursor-pointer select-none flex flex-col">
                    <span className="flex items-center gap-1.5 text-emerald-400">
                      <RotateCcw className="h-3.5 w-3.5 text-emerald-400" />
                      <span>
                        {lang === 'fa'
                          ? 'راه‌اندازی مجدد خودکار در صورت کرش برنامه (Auto-Restart on Crash)'
                          : 'Auto-restart application on crash'}
                      </span>
                    </span>
                    <span className="text-[11px] text-neutral-400 font-normal mt-0.5">
                      {lang === 'fa'
                        ? 'در صورت توقف دستی توسط شما، برنامه دوباره راه اندازی نخواهد شد.'
                        : 'If manually stopped by you, the app will not auto-restart.'}
                    </span>
                  </label>
                </div>
              </div>

              {/* Live Upload Progress Bar */}
              {uploadProgress && (
                <UploadProgressBar
                  progress={uploadProgress}
                  lang={lang}
                  accent="indigo"
                  variant="dark"
                  onCancel={isUploading && uploadProgress.phase === 'uploading' ? handleCancelUpload : undefined}
                  onDismiss={!isUploading ? () => setUploadProgress(null) : undefined}
                />
              )}
            </div>

            {/* Modal Footer */}
            <div className="p-4 border-t border-neutral-800 bg-[#161b22] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="text-xs text-neutral-400">
                <span>
                  {sourceType === 'files'
                    ? (lang === 'fa'
                      ? `${stagedFiles.length} فایل (${formatBytes(totalSize)}) آماده بروزرسانی است.`
                      : `${stagedFiles.length} files (${formatBytes(totalSize)}) queued.`)
                    : (lang === 'fa' ? 'به‌روزرسانی از طریق مخزن گیت‌هاب' : 'Update from GitHub repository')}
                </span>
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
                  onClick={handleUpdate}
                  disabled={isUploading || (sourceType === 'files' && stagedFiles.length === 0) || (sourceType === 'github' && !githubUrl.trim())}
                  className="px-5 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold shadow-md transition flex items-center gap-2 cursor-pointer"
                >
                  {isUploading ? (
                    <>
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                      <span>{lang === 'fa' ? 'در حال اعمال به‌روزرسانی...' : 'Updating...'}</span>
                    </>
                  ) : (
                    <>
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>{lang === 'fa' ? 'تایید و به‌روزرسانی نهایی' : 'Confirm & Update'}</span>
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
