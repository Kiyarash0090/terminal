export interface UploadFileItem {
  file: File;
  relativePath: string;
}

export type UploadPhase = 'preparing' | 'uploading' | 'finalizing' | 'done' | 'error' | 'cancelled';

export interface UploadProgressState {
  phase: UploadPhase;
  percent: number;
  loadedBytes: number;
  totalBytes: number;
  uploadedFiles: number;
  totalFiles: number;
  currentFileName: string;
  speedBytesPerSec: number;
  etaSeconds: number | null;
  message?: string;
  error?: string;
}

export const CHUNK_SIZE_BYTES = 4 * 1024 * 1024; // 4 MB (safe for Cloud Run 32MB & Nginx/Cloudflare limits)
export const LARGE_FILE_THRESHOLD = 4 * 1024 * 1024; // Files > 4 MB use chunked streaming upload
export const MAX_BATCH_BYTES = 4 * 1024 * 1024; // Max total payload per small-file batch
export const MAX_BATCH_FILES = 25; // Max file count per small-file batch
const MAX_RETRIES = 3;
const SMALL_BATCH_CONCURRENCY = 2;

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exp = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, exp);
  return `${val >= 100 || exp === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[exp]}`;
}

export function formatSpeed(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '';
  return `${formatBytes(bytesPerSec)}/s`;
}

export function formatEta(seconds: number | null, lang: 'fa' | 'en'): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return '';
  const rounded = Math.ceil(seconds);
  if (rounded < 60) {
    return lang === 'fa' ? `${rounded} ثانیه` : `${rounded}s`;
  }
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  if (mins < 60) {
    return lang === 'fa'
      ? (secs > 0 ? `${mins} دقیقه و ${secs} ثانیه` : `${mins} دقیقه`)
      : (secs > 0 ? `${mins}m ${secs}s` : `${mins}m`);
  }
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return lang === 'fa'
    ? (remMins > 0 ? `${hours} ساعت و ${remMins} دقیقه` : `${hours} ساعت`)
    : (remMins > 0 ? `${hours}h ${remMins}m` : `${hours}h`);
}

/**
 * Safely collects files and nested directory entries from a Drag & Drop DataTransfer.
 * Never mutates File.webkitRelativePath (which throws in browsers where it's read-only).
 */
export async function collectFilesFromDataTransfer(dataTransfer: DataTransfer): Promise<UploadFileItem[]> {
  const items = dataTransfer.items;
  if (!items || items.length === 0) {
    if (dataTransfer.files && dataTransfer.files.length > 0) {
      return Array.from(dataTransfer.files).map((file) => ({
        file,
        relativePath: (file as any).webkitRelativePath || file.name
      }));
    }
    return [];
  }

  const collected: UploadFileItem[] = [];

  const traverseEntry = async (entry: any, pathPrefix = ''): Promise<void> => {
    if (entry.isFile) {
      return new Promise<void>((resolve) => {
        entry.file(
          (file: File) => {
            const relPath = pathPrefix ? `${pathPrefix}/${file.name}` : file.name;
            collected.push({ file, relativePath: relPath });
            resolve();
          },
          () => resolve() // Skip unreadable files gracefully instead of hanging
        );
      });
    } else if (entry.isDirectory) {
      const dirReader = entry.createReader();
      const nextPrefix = pathPrefix ? `${pathPrefix}/${entry.name}` : entry.name;
      const readBatch = (): Promise<any[]> =>
        new Promise((resolve) => {
          dirReader.readEntries(
            (entries: any[]) => resolve(entries || []),
            () => resolve([])
          );
        });
      let entries = await readBatch();
      while (entries.length > 0) {
        for (const childEntry of entries) {
          await traverseEntry(childEntry, nextPrefix);
        }
        entries = await readBatch();
      }
    }
  };

  const promises: Promise<void>[] = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const entry = typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null;
    if (entry) {
      promises.push(traverseEntry(entry));
    } else {
      const file = item.getAsFile();
      if (file) {
        collected.push({
          file,
          relativePath: (file as any).webkitRelativePath || file.name
        });
      }
    }
  }

  await Promise.all(promises);

  if (collected.length === 0 && dataTransfer.files && dataTransfer.files.length > 0) {
    return Array.from(dataTransfer.files).map((file) => ({
      file,
      relativePath: (file as any).webkitRelativePath || file.name
    }));
  }

  return collected;
}

class UploadCancelledError extends Error {
  constructor() {
    super('UPLOAD_CANCELLED');
    this.name = 'UploadCancelledError';
  }
}

export function isUploadCancelledError(err: unknown): boolean {
  return err instanceof UploadCancelledError || (err instanceof Error && err.name === 'AbortError');
}

function parseXhrError(xhr: XMLHttpRequest): string {
  try {
    const json = JSON.parse(xhr.responseText);
    if (json && json.error) return String(json.error);
  } catch {
    // ignore non-JSON body
  }
  if (xhr.status === 413) return 'حجم بسته ارسالی بیش از حد مجاز سرور است (413)';
  if (xhr.status === 429) return 'تعداد درخواست‌ها زیاد است، لطفاً لحظه‌ای صبر کنید (429)';
  if (xhr.status === 504 || xhr.status === 502) return `زمان انتظار سرور به پایان رسید (${xhr.status})`;
  if (xhr.status >= 400) return `خطای سرور (${xhr.status})`;
  return 'خطای ارتباط با سرور';
}

function xhrRequest(options: {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body: Document | XMLHttpRequestBodyInit | null;
  signal?: AbortSignal;
  onProgress?: (loaded: number, total: number) => void;
}): Promise<any> {
  return new Promise((resolve, reject) => {
    const { url, method = 'POST', headers = {}, body, signal, onProgress } = options;
    if (signal?.aborted) {
      reject(new UploadCancelledError());
      return;
    }

    const xhr = new XMLHttpRequest();
    xhr.open(method, url, true);
    xhr.timeout = 180_000; // 3 minutes per single 4MB chunk/batch

    for (const [k, v] of Object.entries(headers)) {
      xhr.setRequestHeader(k, v);
    }

    const onAbort = () => {
      xhr.abort();
      reject(new UploadCancelledError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    const cleanup = () => {
      signal?.removeEventListener('abort', onAbort);
    };

    if (onProgress) {
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable) {
          onProgress(ev.loaded, ev.total);
        }
      };
    }

    xhr.onload = () => {
      cleanup();
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(xhr.responseText ? JSON.parse(xhr.responseText) : {});
        } catch {
          resolve({});
        }
      } else {
        const err: any = new Error(parseXhrError(xhr));
        err.status = xhr.status;
        reject(err);
      }
    };

    xhr.onerror = () => {
      cleanup();
      reject(new Error('خطای شبکه در حین آپلود فایل'));
    };

    xhr.ontimeout = () => {
      cleanup();
      reject(new Error('زمان آپلود این بخش به پایان رسید (Timeout)'));
    };

    xhr.onabort = () => {
      cleanup();
      reject(new UploadCancelledError());
    };

    xhr.send(body);
  });
}

async function withRetry<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  let lastError: any;
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    if (signal?.aborted) throw new UploadCancelledError();
    try {
      return await fn();
    } catch (err: any) {
      lastError = err;
      if (isUploadCancelledError(err)) throw err;
      // Don't retry client validation errors (4xx except 408/429)
      if (err?.status >= 400 && err?.status < 500 && err?.status !== 408 && err?.status !== 429) {
        throw err;
      }
      if (attempt < MAX_RETRIES) {
        const delayMs = 700 * Math.pow(2, attempt - 1);
        await new Promise<void>((res, rej) => {
          const timer = setTimeout(() => {
            signal?.removeEventListener('abort', onAbort);
            res();
          }, delayMs);
          const onAbort = () => {
            clearTimeout(timer);
            rej(new UploadCancelledError());
          };
          signal?.addEventListener('abort', onAbort, { once: true });
        });
      }
    }
  }
  throw lastError;
}

export interface UploadFilesOptions {
  files: UploadFileItem[];
  targetDir: string;
  token: string | null;
  signal?: AbortSignal;
  onProgress: (state: UploadProgressState) => void;
}

/**
 * Reliable uploader designed for both huge single files (GBs) and thousands of small files.
 * - Large files (> 4 MB) are streamed in 4 MB binary chunks with retry + exact byte offset.
 * - Small files (<= 4 MB) are grouped into byte-capped batches (<= 4 MB, <= 25 files) with bounded concurrency.
 * - Reports real byte-level progress, speed (B/s), ETA, file count, and active filename.
 */
export async function uploadFilesWithProgress(options: UploadFilesOptions): Promise<{
  uploadedFiles: number;
  totalBytes: number;
}> {
  const { files, targetDir, token, signal, onProgress } = options;
  const totalFiles = files.length;
  const totalBytes = files.reduce((sum, item) => sum + (item.file.size || 0), 0);

  if (totalFiles === 0) {
    return { uploadedFiles: 0, totalBytes: 0 };
  }

  // Partition into small files (batched) and large files (chunked)
  const smallFiles: UploadFileItem[] = [];
  const largeFiles: UploadFileItem[] = [];
  for (const item of files) {
    if (item.file.size > LARGE_FILE_THRESHOLD) {
      largeFiles.push(item);
    } else {
      smallFiles.push(item);
    }
  }

  // Group small files into safe batches capped by BOTH total bytes and file count
  const smallBatches: UploadFileItem[][] = [];
  let currentBatch: UploadFileItem[] = [];
  let currentBatchBytes = 0;
  for (const item of smallFiles) {
    const fSize = item.file.size || 0;
    if (
      currentBatch.length > 0 &&
      (currentBatch.length >= MAX_BATCH_FILES || currentBatchBytes + fSize > MAX_BATCH_BYTES)
    ) {
      smallBatches.push(currentBatch);
      currentBatch = [];
      currentBatchBytes = 0;
    }
    currentBatch.push(item);
    currentBatchBytes += fSize;
  }
  if (currentBatch.length > 0) {
    smallBatches.push(currentBatch);
  }

  // Track exact progress across concurrent tasks
  let completedBytes = 0;
  let uploadedFiles = 0;
  const inFlightBytes = new Map<string, number>();
  let currentFileName = files[0].relativePath;
  const startTime = Date.now();
  let lastEmitTime = 0;

  // Exponential moving average for smooth speed & ETA
  let smoothedSpeed = 0;
  let lastSampleTime = startTime;
  let lastSampleBytes = 0;

  const emitProgress = (force = false, phase: UploadPhase = 'uploading') => {
    const now = Date.now();
    if (!force && now - lastEmitTime < 80) return;
    lastEmitTime = now;

    let activeBytes = 0;
    for (const v of inFlightBytes.values()) activeBytes += v;
    const loadedBytes = Math.min(totalBytes, completedBytes + activeBytes);

    const dt = (now - lastSampleTime) / 1000;
    if (dt >= 0.4) {
      const instantSpeed = Math.max(0, (loadedBytes - lastSampleBytes) / dt);
      smoothedSpeed = smoothedSpeed === 0 ? instantSpeed : smoothedSpeed * 0.65 + instantSpeed * 0.35;
      lastSampleTime = now;
      lastSampleBytes = loadedBytes;
    } else if (smoothedSpeed === 0 && now > startTime) {
      smoothedSpeed = loadedBytes / ((now - startTime) / 1000);
    }

    const remainingBytes = Math.max(0, totalBytes - loadedBytes);
    const etaSeconds = smoothedSpeed > 1024 ? remainingBytes / smoothedSpeed : null;
    const percent =
      totalBytes > 0
        ? Math.min(100, Math.round((loadedBytes / totalBytes) * 100))
        : Math.min(100, Math.round((uploadedFiles / totalFiles) * 100));

    onProgress({
      phase,
      percent,
      loadedBytes,
      totalBytes,
      uploadedFiles,
      totalFiles,
      currentFileName,
      speedBytesPerSec: smoothedSpeed,
      etaSeconds
    });
  };

  const authHeaders: Record<string, string> = {};
  if (token) authHeaders['x-auth-token'] = token;

  emitProgress(true, 'uploading');

  // 1. Upload small file batches with bounded concurrency
  if (smallBatches.length > 0) {
    let nextBatchIdx = 0;

    const worker = async () => {
      while (true) {
        if (signal?.aborted) throw new UploadCancelledError();
        const batchIdx = nextBatchIdx++;
        if (batchIdx >= smallBatches.length) return;

        const batch = smallBatches[batchIdx];
        const batchBytes = batch.reduce((s, f) => s + (f.file.size || 0), 0);
        const flightKey = `batch_${batchIdx}`;
        currentFileName =
          batch.length === 1
            ? batch[0].relativePath
            : `${batch[0].relativePath}`;

        await withRetry(async () => {
          const formData = new FormData();
          const filePaths: string[] = [];
          for (const item of batch) {
            // Send a clean flat filename in multipart header to prevent busboy path/encoding issues,
            // and pass exact UTF-8 relative paths in the filePaths JSON field.
            const safeHeaderName = item.file.name || 'file';
            formData.append('files', item.file, safeHeaderName);
            filePaths.push(item.relativePath);
          }
          formData.append('filePaths', JSON.stringify(filePaths));

          inFlightBytes.set(flightKey, 0);
          await xhrRequest({
            url: `/api/files/upload?targetDir=${encodeURIComponent(targetDir)}`,
            method: 'POST',
            headers: authHeaders,
            body: formData,
            signal,
            onProgress: (loaded, total) => {
              const scaled = total > 0 ? Math.min(batchBytes, (loaded / total) * batchBytes) : batchBytes;
              inFlightBytes.set(flightKey, scaled);
              emitProgress(false, 'uploading');
            }
          });
        }, signal);

        inFlightBytes.delete(flightKey);
        completedBytes += batchBytes;
        uploadedFiles += batch.length;
        emitProgress(true, 'uploading');
      }
    };

    const workers = Array.from(
      { length: Math.min(SMALL_BATCH_CONCURRENCY, smallBatches.length) },
      () => worker()
    );
    await Promise.all(workers);
  }

  // 2. Upload large files sequentially in 4 MB raw binary chunks
  for (const item of largeFiles) {
    if (signal?.aborted) throw new UploadCancelledError();
    currentFileName = item.relativePath;
    const fileSize = item.file.size;
    const totalChunks = Math.max(1, Math.ceil(fileSize / CHUNK_SIZE_BYTES));

    const initRes = await withRetry(
      () =>
        xhrRequest({
          url: '/api/files/upload/init',
          method: 'POST',
          headers: {
            ...authHeaders,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            targetDir,
            relativePath: item.relativePath,
            totalSize: fileSize,
            totalChunks
          }),
          signal
        }),
      signal
    );

    const uploadId: string = initRes.uploadId;
    const flightKey = `chunk_${uploadId}`;

    try {
      for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex++) {
        if (signal?.aborted) throw new UploadCancelledError();

        const start = chunkIndex * CHUNK_SIZE_BYTES;
        const end = Math.min(fileSize, start + CHUNK_SIZE_BYTES);
        const chunkBlob = item.file.slice(start, end);

        await withRetry(async () => {
          inFlightBytes.set(flightKey, 0);
          await xhrRequest({
            url: '/api/files/upload/chunk',
            method: 'POST',
            headers: {
              ...authHeaders,
              'Content-Type': 'application/octet-stream',
              'x-upload-id': uploadId,
              'x-chunk-index': String(chunkIndex),
              'x-chunk-offset': String(start)
            },
            body: chunkBlob,
            signal,
            onProgress: (loaded) => {
              inFlightBytes.set(flightKey, Math.min(chunkBlob.size, loaded));
              emitProgress(false, 'uploading');
            }
          });
        }, signal);

        inFlightBytes.delete(flightKey);
        completedBytes += end - start;
        emitProgress(false, 'uploading');
      }

      await withRetry(
        () =>
          xhrRequest({
            url: '/api/files/upload/complete',
            method: 'POST',
            headers: {
              ...authHeaders,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({ uploadId }),
            signal
          }),
        signal
      );

      uploadedFiles += 1;
      emitProgress(true, 'uploading');
    } catch (err) {
      inFlightBytes.delete(flightKey);
      // Best-effort abort so temp part files don't stay on disk
      fetch('/api/files/upload/abort', {
        method: 'POST',
        headers: {
          ...authHeaders,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ uploadId })
      }).catch(() => {});
      throw err;
    }
  }

  onProgress({
    phase: 'done',
    percent: 100,
    loadedBytes: totalBytes,
    totalBytes,
    uploadedFiles,
    totalFiles,
    currentFileName: '',
    speedBytesPerSec: 0,
    etaSeconds: 0
  });

  return { uploadedFiles, totalBytes };
}
