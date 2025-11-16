import { fileTypeFromBuffer } from 'file-type';
import { logger } from '../config/logger.js';

/**
 * File validation middleware for library document uploads
 * Adapted from site-studio with library-specific file types
 */

// Allowed MIME types for library documents
const ALLOWED_MIME_TYPES = new Set([
  // Images (for book covers, diagrams)
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',

  // Documents
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document', // .docx
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', // .xlsx

  // Text files
  'text/plain',
  'text/csv',
  'text/markdown',
  'application/json',
]);

// Allowed file extensions
const ALLOWED_EXTENSIONS = new Set([
  // Images
  '.jpg', '.jpeg', '.png', '.gif', '.webp',

  // Documents
  '.pdf', '.docx', '.xlsx',

  // Text
  '.txt', '.csv', '.md', '.json',
]);

// Max file size: 32MB (same as site-studio)
export const MAX_FILE_SIZE = 32 * 1024 * 1024;

/**
 * Validate uploaded file
 * @param filename - Original filename
 * @param buffer - File buffer from multer
 * @param declaredMimeType - MIME type from multer
 * @returns Validation result
 */
export async function validateFileUpload(
  filename: string,
  buffer: Buffer,
  declaredMimeType?: string
): Promise<{ valid: boolean; error?: string; detectedType?: string }> {

  // 1. Check file size
  if (buffer.length > MAX_FILE_SIZE) {
    const sizeMB = (buffer.length / 1024 / 1024).toFixed(2);
    return {
      valid: false,
      error: `File too large: ${sizeMB}MB (max 32MB)`,
    };
  }

  // 2. Check extension whitelist
  const ext = filename.substring(filename.lastIndexOf('.')).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return { valid: false, error: `File extension not allowed: ${ext}` };
  }

  // 3. Check declared MIME type
  if (declaredMimeType && !ALLOWED_MIME_TYPES.has(declaredMimeType)) {
    return { valid: false, error: `MIME type not allowed: ${declaredMimeType}` };
  }

  // 4. Validate magic bytes for binary files (skip text files)
  const textExtensions = ['.txt', '.csv', '.md', '.json'];
  if (!textExtensions.includes(ext)) {
    const fileType = await fileTypeFromBuffer(buffer);

    if (!fileType) {
      logger.warn({ filename, ext }, 'Could not detect file type from magic bytes');
      return { valid: true, detectedType: 'unknown' };
    }

    // Check detected type matches allowed types
    if (!ALLOWED_MIME_TYPES.has(fileType.mime)) {
      return {
        valid: false,
        error: `Detected file type not allowed: ${fileType.mime}`,
        detectedType: fileType.mime,
      };
    }

    // Warn on mismatch but allow (some browsers report incorrect MIME types)
    if (declaredMimeType && declaredMimeType !== fileType.mime) {
      logger.warn({
        filename,
        declared: declaredMimeType,
        detected: fileType.mime,
      }, 'MIME type mismatch');
    }

    return { valid: true, detectedType: fileType.mime };
  }

  return { valid: true, detectedType: declaredMimeType };
}

/**
 * Express middleware for file upload validation
 */
export function fileUploadValidator() {
  return async (req: any, res: any, next: any) => {
    if (!req.file) {
      return next();
    }

    try {
      const result = await validateFileUpload(
        req.file.originalname,
        req.file.buffer,
        req.file.mimetype
      );

      if (!result.valid) {
        logger.warn({
          filename: req.file.originalname,
          error: result.error,
        }, 'File validation failed');

        return res.status(400).json({ error: result.error });
      }

      logger.info({
        filename: req.file.originalname,
        size: req.file.size,
        detectedType: result.detectedType,
      }, 'File validation passed');

      next();
    } catch (error) {
      logger.error({ error }, 'File validation error');
      return res.status(500).json({ error: 'File validation failed' });
    }
  };
}
