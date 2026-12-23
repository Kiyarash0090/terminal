import React, { useState, useRef, useEffect, useMemo } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { UploadCloud, File, Folder, FolderOpen, X, Github, Shield, RotateCcw, RefreshCw } from 'lucide-react';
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

interface GithubUploadDeployModalProps {
  token: string | null;
  lang: Language;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  defaultPath?: string;
  isDeployMode?: boolean;
  initialTaskName?: string;
  initialCommand?: string;
}

const MAX_PREVIEW_ITEMS = 100;

export const GithubUploadDeployModal: React.FC<GithubUploadDeployModalProps> = ({
  token,
  lang,
  isOpen,
  onClose,
  onSuccess,
  defaultPath = '',
  isDeployMode = false,
  initialTaskName = '',
  initialCommand = ''
}) => {
  const [sourceType, setSourceType] = useState<'github' | 'files'>('github');
  const [githubUrl, setGithubUrl] = useState('');
  const [stagedFiles, setStagedFiles] = useState<UploadFileItem[]>([]);
  const [targetPath, setTargetPath] = useState(defaultPath);
  const [commitMessage, setCommitMessage] = useState('Update files and deploy to server');
  const [command, setCommand] = useState(initialCommand || 'python3 main.py');
  const [taskName, setTaskName] = useState(initialTaskName || 'MyServerApp');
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

  // Automatically update the Target Server Path to include the folder named after the App Name (نام برنامه)
  const handleTaskNameChange = (name: string) => {
    setTaskName(name);
    const folderName = name.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
    if (folderName) {
      setTargetPath(defaultPath && defaultPath !== '/var/www' ? `${defaultPath}/${folderName}` : folderName);
    } else {
      setTargetPath(defaultPath || '');
    }
  };

  const handleGithubUrlChange = (url: string) => {
    setGithubUrl(url);
    const trimmed = url.trim();
    if (trimmed) {
      const match = trimmed.match(/(?:github\.com|raw\.githubusercontent\.com)\/([^\/]+)\/([^\/]+)/);
      if (match) {
        let repoName = match[2].replace(/\.git$/, '');
        if (repoName.includes('/')) repoName = repoName.split('/')[0];
        if (repoName && (taskName === 'MyServerApp' || !taskName)) {
          setTaskName(repoName);
          const folderName = repoName.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
          const basePath = defaultPath && defaultPath !== '/var/www' ? defaultPath : '';
          setTargetPath(basePath ? `${basePath}/${folderName}` : folderName);
        }
      }
    }
  };

  useEffect(() => {
    if (isOpen) {
      const initialName = initialTaskName || 'MyServerApp';
      setTaskName(initialName);
      const folderName = initialName.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
      const basePath = defaultPath && defaultPath !== '/var/www' ? defaultPath : '';
      setTargetPath(basePath ? `${basePath}/${folderName}` : folderName);
      if (initialCommand) setCommand(initialCommand);
      setGithubUrl('');
      setStagedFiles([]);
      setUploadProgress(null);
      setIsUploading(false);
    } else {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    }
  }, [isOpen, defaultPath, initialTaskName, initialCommand]);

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

  const handleCommitAndUpload = async () => {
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
      let resolvedTargetDir = targetPath;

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

        // 1. Resolve and create target directory on server
        const prepRes = await fetch('/api/processes/prepare-upload', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-auth-token': token || ''
          },
          body: JSON.stringify({ targetDir: targetPath }),
          signal: controller.signal
        });
        if (!prepRes.ok) {
          const err = await prepRes.json().catch(() => ({}));
          throw new Error(err.error || (lang === 'fa' ? 'خطا در آماده‌سازی مسیر مقصد' : 'Failed to prepare upload directory'));
        }
        const prepData = await prepRes.json();
        resolvedTargetDir = prepData.resolvedDir || targetPath;

        // 2. Upload all files safely in 4MB chunks / byte-capped batches with live progress
        await uploadFilesWithProgress({
          files: stagedFiles,
          targetDir: resolvedTargetDir,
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
            ? 'فایل‌ها آپلود شدند. در حال نصب پیش‌نیازها و راه‌اندازی برنامه...'
            : 'Files uploaded. Installing dependencies and launching app...'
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
            ? 'در حال دریافت و کلون کامل مخزن گیت‌هاب...'
            : 'Cloning GitHub repository...'
        });
      }

      // 3. Send tiny deploy trigger request
      const formData = new FormData();
      formData.append('name', taskName);
      formData.append('command', command);
      formData.append('sourceType', sourceType);
      formData.append('targetDir', resolvedTargetDir);
      formData.append('installRequirements', installReqs.toString());
      formData.append('useVpn', useVpn.toString());
      formData.append('autoRestartOnCrash', autoRestartOnCrash.toString());

      if (sourceType === 'files') {
        formData.append('alreadyUploaded', 'true');
        formData.append('uploadedFileCount', String(stagedFiles.length));
        formData.append('commitMessage', commitMessage);
      } else {
        formData.append('githubUrl', githubUrl.trim());
      }

      const res = await fetch('/api/processes/run-background', {
        method: 'POST',
        headers: { 'x-auth-token': token || '' },
        body: formData,
        signal: controller.signal
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || (lang === 'fa' ? 'دپلوی پروژه متوقف شد یا ناموفق بود' : 'Deploy failed'));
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
          ? 'پروژه با موفقیت دپلوی و به عنوان پردازش پس‌زمینه اجرا شد!'
          : 'Project successfully deployed and launched as a background process!'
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
          error: err?.message || (lang === 'fa' ? 'خطا در بارگذاری و دپلوی پروژه' : 'Error deploying project on server')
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
          key="github-deploy-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={handleSafeClose}
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <motion.div
            key="github-deploy-dialog"
            initial={{ opacity: 0, scale: 0.94, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ type: 'spring', stiffness: 400, damping: 30 }}
            onClick={(e) => e.stopPropagation()}
            className="ios-glass-dark-sheet ios-specular rounded-[26px] w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden text-neutral-200"
            dir={lang === 'fa' ? 'rtl' : 'ltr'}
          >
            {/* Header */}
            <div className="px-6 py-4 bg-[#161b22] border-b border-neutral-800 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-neutral-800 rounded-lg text-emerald-400">
                  <UploadCloud className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-white flex items-center gap-2">
                    <span>
                      {lang === 'fa'
                        ? (isDeployMode ? 'استقرار و دپلوی هوشمند پروژه' : 'آپلود مستقیم فایل‌ها و اعمال تغییرات')
                        : (isDeployMode ? 'Smart Project Deployment' : 'Direct File Upload & Commit')}
                    </span>
                    <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">v2.1 Active</span>
                  </h2>
                  <p className="text-xs text-neutral-400">
                    {lang === 'fa'
                      ? 'یک مخزن گیت‌هاب متصل کنید یا فایل‌ها/پوشه‌های حجیم خود را با آپلود تکه‌تکه بارگذاری نمایید.'
                      : 'Connect a GitHub repository or upload large files/folders via chunked upload.'}
                  </p>
                </div>
              </div>
              <button
                onClick={handleSafeClose}
                disabled={isUploading}
                className="p-2 rounded-lg hover:bg-neutral-800 text-neutral-400 hover:text-white transition cursor-pointer disabled:opacity-40"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 p-6 overflow-y-auto space-y-5">
              {/* Main App Config & Target Folder */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-[#161b22] p-4 rounded-xl border border-neutral-800">
                <div>
                  <label className="block text-xs font-semibold text-neutral-300 mb-1.5">
                    {lang === 'fa' ? 'نام برنامه / سرویس (App Name):' : 'App / Service Name:'}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={taskName}
                    onChange={(e) => handleTaskNameChange(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-[#0d1117] border border-neutral-700 text-neutral-200 text-xs focus:border-emerald-500 outline-none"
                    placeholder="e.g. MyTelegramBot"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-neutral-300 mb-1.5">
                    {lang === 'fa' ? 'مسیر ذخیره‌سازی فایل‌ها در سرور:' : 'Server Save Destination Path:'}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={targetPath}
                    onChange={(e) => setTargetPath(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-[#0d1117] border border-neutral-700 text-emerald-400 font-mono text-xs focus:border-emerald-500 outline-none"
                  />
                </div>
                {isDeployMode && (
                  <div className="md:col-span-2">
                    <label className="block text-xs font-semibold text-neutral-300 mb-1.5">
                      {lang === 'fa' ? 'دستور راه‌اندازی و اجرا:' : 'Launch Run Command:'}
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      value={command}
                      onChange={(e) => setCommand(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-lg bg-[#0d1117] border border-neutral-700 text-emerald-400 font-mono text-xs focus:border-emerald-500 outline-none"
                      placeholder="python3 telegram_bot.py or npm start"
                    />
                  </div>
                )}
              </div>

              {/* Deployment Method Tab Selectors */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-neutral-300">
                  {lang === 'fa' ? 'روش دریافت و منبع پروژه:' : 'Project Source & Transfer Method:'}
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    disabled={isUploading}
                    onClick={() => setSourceType('github')}
                    className={`py-3 px-4 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 border cursor-pointer disabled:opacity-60 ${
                      sourceType === 'github'
                        ? 'bg-emerald-500/10 border-emerald-500 text-emerald-400 shadow-md shadow-emerald-500/10'
                        : 'bg-[#161b22]/50 border-neutral-800 text-neutral-400 hover:text-white hover:border-neutral-700'
                    }`}
                  >
                    <Github className="h-4 w-4" />
                    <span>{lang === 'fa' ? 'لینک مخزن گیت‌هاب (GitHub)' : 'GitHub Repository URL'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={isUploading}
                    onClick={() => setSourceType('files')}
                    className={`py-3 px-4 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 border cursor-pointer disabled:opacity-60 ${
                      sourceType === 'files'
                        ? 'bg-emerald-500/10 border-emerald-500 text-emerald-400 shadow-md shadow-emerald-500/10'
                        : 'bg-[#161b22]/50 border-neutral-800 text-neutral-400 hover:text-white hover:border-neutral-700'
                    }`}
                  >
                    <UploadCloud className="h-4 w-4" />
                    <span>{lang === 'fa' ? 'آپلود دستی فایل‌ها / پوشه' : 'Direct File / Folder Upload'}</span>
                  </button>
                </div>
              </div>

              {/* GitHub Source Inputs */}
              {sourceType === 'github' && (
                <div className="space-y-3 bg-[#161b22] p-5 rounded-xl border border-neutral-800">
                  <div>
                    <label className="block text-xs font-semibold text-neutral-300 mb-1.5">
                      {lang === 'fa' ? 'لینک مستقیم مخزن گیت‌هاب:' : 'GitHub Repository URL:'}
                    </label>
                    <div className="relative">
                      <Github className="absolute left-3 top-2.5 h-4 w-4 text-neutral-500" />
                      <input
                        type="text"
                        dir="ltr"
                        value={githubUrl}
                        onChange={(e) => handleGithubUrlChange(e.target.value)}
                        placeholder="https://github.com/username/repository"
                        className="w-full pl-9 pr-3 py-2.5 rounded-lg bg-[#0d1117] border border-neutral-700 text-neutral-200 font-mono text-xs focus:border-emerald-500 outline-none"
                      />
                    </div>
                  </div>
                  <p className="text-[11px] text-neutral-400 leading-relaxed">
                    {lang === 'fa'
                      ? '💡 سیستم به صورت خودکار مخزن عمومی را در مسیر مشخص شده کلون کرده و اسکریپت را شروع می‌کند.'
                      : '💡 The system will clone the repository directly into the target server path and launch it.'}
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
                          : 'Or select individual files or an entire folder below'}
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
                      <div className="px-4 py-3 bg-neutral-900/80 border-b border-neutral-800 flex items-center justify-between text-xs font-semibold text-neutral-300">
                        <span>
                          {lang === 'fa'
                            ? `فایل‌های انتخاب شده برای دپلوی (${stagedFiles.length} فایل • ${formatBytes(totalSize)})`
                            : `Staged files for deployment (${stagedFiles.length} files • ${formatBytes(totalSize)})`}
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
                              ? `و ${remainingCount} فایل دیگر آماده دپلوی است...`
                              : `...and ${remainingCount} more files queued`}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Commit Message Box */}
                  <div className="space-y-2">
                    <label className="block text-xs font-semibold text-neutral-300">
                      {lang === 'fa' ? 'توضیحات و پیام تایید آپلود:' : 'Commit summary & deployment notes:'}
                    </label>
                    <input
                      type="text"
                      value={commitMessage}
                      onChange={(e) => setCommitMessage(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-lg bg-[#161b22] border border-neutral-700 text-neutral-200 text-xs focus:border-emerald-500 outline-none font-medium"
                      placeholder={lang === 'fa' ? 'مثال: بارگذاری فایل‌های جدید سرور' : 'Add server updates / commit changes'}
                    />
                  </div>
                </div>
              )}

              {isDeployMode && (
                <div className="space-y-2.5 pt-1">
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      id="installReqs"
                      checked={installReqs}
                      onChange={(e) => setInstallReqs(e.target.checked)}
                      className="rounded border-neutral-700 bg-neutral-800 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                    />
                    <label htmlFor="installReqs" className="text-xs text-neutral-300 cursor-pointer font-medium">
                      {lang === 'fa'
                        ? 'نصب خودکار پیش‌نیازها از requirements.txt یا package.json'
                        : 'Auto-install requirements from requirements.txt or package.json (pip install / npm install)'}
                    </label>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      id="useVpn"
                      checked={useVpn}
                      onChange={(e) => setUseVpn(e.target.checked)}
                      className="rounded border-neutral-700 bg-neutral-800 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                    />
                    <label htmlFor="useVpn" className="text-xs text-neutral-300 cursor-pointer font-medium flex items-center gap-1.5">
                      <Shield className="h-3.5 w-3.5 text-blue-400" />
                      <span>
                        {lang === 'fa'
                          ? 'استفاده از پروکسی VPN (127.0.0.1:10808) در صورت روشن بودن VPN'
                          : 'Use VPN proxy (127.0.0.1:10808) when VPN is enabled'}
                      </span>
                    </label>
                  </div>

                  <div className="flex items-start gap-2 pt-0.5">
                    <input
                      type="checkbox"
                      id="autoRestartOnCrash"
                      checked={autoRestartOnCrash}
                      onChange={(e) => setAutoRestartOnCrash(e.target.checked)}
                      className="rounded border-neutral-700 bg-neutral-800 text-emerald-600 focus:ring-emerald-500 cursor-pointer mt-0.5"
                    />
                    <label htmlFor="autoRestartOnCrash" className="text-xs text-neutral-300 cursor-pointer font-medium flex flex-col">
                      <span className="flex items-center gap-1.5 text-emerald-400 font-semibold">
                        <RotateCcw className="h-3.5 w-3.5 text-emerald-400" />
                        <span>
                          {lang === 'fa'
                            ? 'راه‌اندازی مجدد خودکار در صورت کرش برنامه (Auto-Restart on Crash)'
                            : 'Auto-restart application on crash'}
                        </span>
                      </span>
                      <span className="text-[11px] text-neutral-400 mt-0.5">
                        {lang === 'fa'
                          ? 'در صورت توقف دستی توسط شما، برنامه دوباره راه اندازی نخواهد شد.'
                          : 'If manually stopped by you, the app will not auto-restart.'}
                      </span>
                    </label>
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
                  onCancel={isUploading && uploadProgress.phase === 'uploading' ? handleCancelUpload : undefined}
                  onDismiss={!isUploading ? () => setUploadProgress(null) : undefined}
                />
              )}
            </div>

            {/* Footer Actions */}
            <div className="px-6 py-4 bg-[#161b22] border-t border-neutral-800 flex items-center justify-between">
              <button
                onClick={handleSafeClose}
                disabled={isUploading}
                className="px-4 py-2 rounded-lg border border-neutral-700 text-xs font-medium text-neutral-300 hover:bg-neutral-800 transition cursor-pointer disabled:opacity-50"
              >
                {lang === 'fa' ? 'انصراف' : 'Cancel'}
              </button>
              <button
                onClick={handleCommitAndUpload}
                disabled={isUploading || (sourceType === 'files' && stagedFiles.length === 0) || (sourceType === 'github' && !githubUrl.trim())}
                className="px-5 py-2.5 rounded-lg bg-[#238636] hover:bg-[#2ea043] disabled:opacity-50 text-white text-xs font-semibold shadow-md transition flex items-center gap-2 cursor-pointer"
              >
                {isUploading ? (
                  <>
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    <span>{lang === 'fa' ? 'در حال ارسال...' : 'Processing...'}</span>
                  </>
                ) : (
                  <>
                    <UploadCloud className="h-4 w-4" />
                    <span>
                      {lang === 'fa'
                        ? (isDeployMode ? 'تایید و دپلوی روی سرور' : 'شروع آپلود فایل‌ها')
                        : (isDeployMode ? 'Commit changes & Deploy' : 'Commit changes & Upload')}
                    </span>
                  </>
                )}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
