import fs from "fs-extra";
import path from "path";
import { createWriteStream } from "fs";
import { fileURLToPath } from "url";
import {
  listFilesInFolder,
  downloadFile,
  getFileMetadata,
  withRetry,
} from "./drive-client.js";
import { getFileByDriveId, saveFile, updateFileStatus } from "./database.js";

// Get current directory for ES modules
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Download configuration
let downloadConfig = {
  downloadDir: "./downloads",
  maxConcurrent: 5,
};

/**
 * Initialize downloader configuration
 * @param {Object} config - Configuration object
 */
export function initDownloader(config) {
  downloadConfig = { ...downloadConfig, ...config };
}

/**
 * Create local directory structure
 * @param {string} dirPath - Directory path to create
 */
async function createLocalStructure(dirPath) {
  try {
    await fs.ensureDir(dirPath);
  } catch (error) {
    console.error(`Error creating directory ${dirPath}:`, error.message);
    throw error;
  }
}

/**
 * Get local file path from Google Drive path
 * @param {string} drivePath - Google Drive path
 * @returns {string} Local file path
 */
function getLocalPath(drivePath) {
  // Sanitize path to avoid issues with invalid characters
  const sanitizedPath = drivePath.replace(/[<>:"|?*]/g, "_");
  return path.join(downloadConfig.downloadDir, sanitizedPath);
}

/**
 * Download a single file from Google Drive
 * @param {Object} fileData - File metadata object
 * @returns {Promise<void>}
 */
async function downloadSingleFile(fileData) {
  const {
    id: driveFileId,
    name,
    mimeType,
    path: drivePath,
    size,
    md5Checksum,
    parents,
  } = fileData;

  try {
    // Check if file already exists in database and is completed
    const existingFile = await getFileByDriveId(driveFileId);

    if (existingFile && existingFile.status === "completed") {
      console.log(`✓ Skipping already downloaded file: ${drivePath}`);
      return;
    }

    // Skip Google Workspace files that can't be downloaded directly
    if (mimeType && mimeType.startsWith("application/vnd.google-apps.")) {
      console.log(
        `⚠ Skipping Google Workspace file (not downloadable): ${drivePath}`
      );
      await saveFile({
        drive_file_id: driveFileId,
        name,
        mime_type: mimeType,
        drive_path: drivePath,
        local_path: getLocalPath(drivePath),
        parent_drive_id: parents && parents.length > 0 ? parents[0] : null,
        file_size: size || 0,
        md5_checksum: md5Checksum,
        status: "completed",
        download_error: "Google Workspace file (not downloadable)",
      });
      return;
    }

    // Update status to downloading
    await saveFile({
      drive_file_id: driveFileId,
      name,
      mime_type: mimeType,
      drive_path: drivePath,
      local_path: getLocalPath(drivePath),
      parent_drive_id: parents && parents.length > 0 ? parents[0] : null,
      file_size: size || 0,
      md5_checksum: md5Checksum,
      status: "downloading",
    });

    const localFilePath = getLocalPath(drivePath);

    // Create parent directories if they don't exist
    const localDir = path.dirname(localFilePath);
    await createLocalStructure(localDir);

    // Check if file already exists locally and matches size
    if (await fs.pathExists(localFilePath)) {
      const stats = await fs.stat(localFilePath);
      if (size && stats.size === parseInt(size)) {
        console.log(`✓ File already exists locally: ${drivePath}`);
        await updateFileStatus(driveFileId, "completed");
        return;
      }
    }

    // Download the file with retry logic
    const writeStream = createWriteStream(localFilePath);

    await withRetry(
      async () => {
        await downloadFile(driveFileId, { writeStream });
      },
      5,
      2000
    );

    // Verify file was downloaded correctly
    if (size) {
      const stats = await fs.stat(localFilePath);
      if (stats.size !== parseInt(size)) {
        throw new Error(
          `File size mismatch: expected ${size}, got ${stats.size}`
        );
      }
    }

    // Update status to completed
    await updateFileStatus(driveFileId, "completed");
    console.log(
      `✓ Downloaded: ${drivePath} (${
        size ? formatBytes(size) : "unknown size"
      })`
    );
  } catch (error) {
    console.error(`✗ Error downloading ${drivePath}:`, error.message);

    // Update status to failed
    await updateFileStatus(driveFileId, "failed", error.message);
    throw error;
  }
}

/**
 * Format bytes to human-readable string
 * @param {number} bytes - Bytes to format
 * @returns {string} Formatted string
 */
function formatBytes(bytes) {
  if (bytes === 0) return "0 Bytes";
  const k = 1024;
  const sizes = ["Bytes", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + " " + sizes[i];
}

/**
 * Process queue of files with concurrency limit
 * @param {Array} files - Array of files to download
 * @param {number} concurrency - Maximum concurrent downloads
 */
async function processQueue(files, concurrency) {
  let index = 0;
  let completed = 0;
  const total = files.length;

  console.log(
    `\nStarting download of ${total} files with concurrency of ${concurrency}...\n`
  );

  // Process files in batches with concurrency limit
  const workers = [];

  for (let i = 0; i < concurrency; i++) {
    workers.push(
      (async () => {
        while (index < total) {
          const currentIndex = index++;
          const file = files[currentIndex];

          try {
            await downloadSingleFile(file);
            completed++;

            // Log progress
            if (completed % 10 === 0 || completed === total) {
              console.log(
                `Progress: ${completed}/${total} files downloaded (${Math.round(
                  (completed / total) * 100
                )}%)`
              );
            }
          } catch (error) {
            // Error already logged in downloadSingleFile
            completed++;
          }
        }
      })()
    );
  }

  await Promise.all(workers);
  console.log(`\n✓ Completed processing ${completed}/${total} files`);
}

/**
 * Main function to download Google Drive folder
 * @param {string} folderId - Google Drive folder ID
 * @returns {Promise<void>}
 */
export async function downloadDriveFolder(folderId) {
  if (!folderId) {
    throw new Error("Folder ID is required");
  }

  console.log(`\n🚀 Starting Google Drive download for folder: ${folderId}`);
  console.log(`📁 Download directory: ${downloadConfig.downloadDir}`);
  console.log(`⚡ Max concurrent downloads: ${downloadConfig.maxConcurrent}\n`);

  // Ensure download directory exists
  await createLocalStructure(downloadConfig.downloadDir);

  // Get folder metadata to verify it exists
  try {
    const folderMetadata = await getFileMetadata(folderId);
    console.log(`📂 Folder: ${folderMetadata.name}\n`);
  } catch (error) {
    throw new Error(`Failed to access folder ${folderId}: ${error.message}`);
  }

  // List all files in the folder recursively
  console.log("🔍 Scanning Google Drive folder for files...");
  const allFiles = [];

  await withRetry(async () => {
    await listFilesInFolder(folderId, "", allFiles);
  });

  // Also add the root folder itself
  try {
    const rootMetadata = await getFileMetadata(folderId);
    if (rootMetadata.mimeType !== "application/vnd.google-apps.folder") {
      // If root is a file, add it to the list
      allFiles.unshift({
        id: rootMetadata.id,
        name: rootMetadata.name,
        mimeType: rootMetadata.mimeType,
        size: rootMetadata.size ? parseInt(rootMetadata.size) : null,
        md5Checksum: rootMetadata.md5Checksum || null,
        parents: rootMetadata.parents || [],
        path: rootMetadata.name,
      });
    }
  } catch (error) {
    console.warn(
      `Warning: Could not get root folder metadata: ${error.message}`
    );
  }

  console.log(`✓ Found ${allFiles.length} files and folders\n`);

  if (allFiles.length === 0) {
    console.log("No files to download.");
    return;
  }

  // Filter out folders (we only download files)
  const filesToDownload = allFiles.filter(
    (file) => file.mimeType !== "application/vnd.google-apps.folder"
  );

  console.log(`📄 Files to download: ${filesToDownload.length}`);
  console.log(
    `📁 Folders to create: ${allFiles.length - filesToDownload.length}\n`
  );

  // Create folder structure first
  const folders = allFiles.filter(
    (file) => file.mimeType === "application/vnd.google-apps.folder"
  );

  for (const folder of folders) {
    const localFolderPath = getLocalPath(folder.path);
    await createLocalStructure(localFolderPath);

    // Save folder to database
    await saveFile({
      drive_file_id: folder.id,
      name: folder.name,
      mime_type: folder.mimeType,
      drive_path: folder.path,
      local_path: localFolderPath,
      parent_drive_id:
        folder.parents && folder.parents.length > 0 ? folder.parents[0] : null,
      file_size: 0,
      md5_checksum: null,
      status: "completed",
    });
  }

  // Download files with concurrency control
  if (filesToDownload.length > 0) {
    await processQueue(filesToDownload, downloadConfig.maxConcurrent);
  }

  console.log("\n✅ Download process completed!");
}
