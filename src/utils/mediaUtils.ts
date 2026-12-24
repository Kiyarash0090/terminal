export const isMediaFile = (filename: string): boolean => {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  const mediaExtensions = [
    // Images
    'jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'ico', 'bmp', 'tiff', 'tif', 'avif',
    // Video
    'mp4', 'webm', 'ogg', 'mkv', 'mov', 'avi', '3gp', 'm4v',
    // Audio
    'mp3', 'wav', 'aac', 'flac', 'm4a', 'opus', 'wma',
    // Documents
    'pdf'
  ];
  return mediaExtensions.includes(ext);
};

export const getMediaType = (filename: string): 'image' | 'video' | 'audio' | 'pdf' | 'unknown' => {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'ico', 'bmp', 'tiff', 'tif', 'avif'].includes(ext)) {
    return 'image';
  }
  if (['mp4', 'webm', 'ogg', 'mkv', 'mov', 'avi', '3gp', 'm4v'].includes(ext)) {
    return 'video';
  }
  if (['mp3', 'wav', 'aac', 'flac', 'm4a', 'opus', 'wma'].includes(ext)) {
    return 'audio';
  }
  if (ext === 'pdf') {
    return 'pdf';
  }
  return 'unknown';
};
