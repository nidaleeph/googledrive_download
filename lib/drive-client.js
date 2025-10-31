import { google } from "googleapis";

// Google Drive API client instance
let driveClient = null;

/**
 * Initialize Google Drive API client with API key (for public files only)
 * @param {string} apiKey - Google Drive API key
 */
export function initDriveClientWithApiKey(apiKey) {
  if (!apiKey) {
    throw new Error("Google Drive API key is required");
  }

  // Initialize Google Drive API with API key authentication
  // Note: API key only works for public files or with proper API restrictions
  // For private files, OAuth2 authentication is required
  const auth = new google.auth.GoogleAuth({
    apiKey: apiKey,
  });

  driveClient = google.drive({
    version: "v3",
    auth: auth,
  });
}

/**
 * Initialize Google Drive API client with OAuth2 (for private files)
 * @param {string|Object} credentials - OAuth2 credentials (JSON string or object)
 * @param {string} tokenPath - Path to store/load OAuth2 token (optional)
 */
export async function initDriveClientWithOAuth2(
  credentials,
  tokenPath = "token.json"
) {
  const fs = await import("fs");

  // Parse credentials if string
  let credentialsObj =
    typeof credentials === "string" ? JSON.parse(credentials) : credentials;

  // Handle Google credentials format (has "installed" key)
  if (credentialsObj.installed) {
    credentialsObj = credentialsObj.installed;
  }

  if (!credentialsObj.client_id || !credentialsObj.client_secret) {
    throw new Error(
      "OAuth2 credentials must include client_id and client_secret"
    );
  }

  // Create OAuth2 client
  const oauth2Client = new google.auth.OAuth2(
    credentialsObj.client_id,
    credentialsObj.client_secret,
    credentialsObj.redirect_uris
      ? credentialsObj.redirect_uris[0]
      : "urn:ietf:wg:oauth:2.0:oob"
  );

  // Check if we have a previously authorized token
  try {
    const tokenContent = fs.readFileSync(tokenPath);
    oauth2Client.setCredentials(JSON.parse(tokenContent));
  } catch (err) {
    // No token found, need to get authorization
    throw new Error(
      `No OAuth2 token found at ${tokenPath}. ` +
        `Please run the OAuth2 authorization flow first. ` +
        `See instructions in README.md for setting up OAuth2.`
    );
  }

  driveClient = google.drive({
    version: "v3",
    auth: oauth2Client,
  });
}

/**
 * Initialize Google Drive API client (backwards compatible)
 * Supports both API key and OAuth2
 * @param {string|Object} credentials - API key (string) or OAuth2 credentials (object/path)
 */
export function initDriveClient(credentials) {
  if (typeof credentials === "string") {
    // API key authentication
    return initDriveClientWithApiKey(credentials);
  } else {
    // OAuth2 authentication (requires async, but we keep sync for backwards compat)
    throw new Error(
      "For OAuth2 authentication, use initDriveClientWithOAuth2() instead. " +
        "Or provide an API key string for public files."
    );
  }
}

/**
 * Get file metadata from Google Drive
 * @param {string} fileId - Google Drive file ID
 * @param {Array<string>} fields - Fields to retrieve (optional)
 * @returns {Promise<Object>} File metadata
 */
export async function getFileMetadata(
  fileId,
  fields = ["id", "name", "mimeType", "size", "md5Checksum", "parents"]
) {
  if (!driveClient) {
    throw new Error(
      "Drive client not initialized. Call initDriveClient() first."
    );
  }

  try {
    const response = await driveClient.files.get({
      fileId: fileId,
      fields: fields.join(","),
    });

    return response.data;
  } catch (error) {
    if (error.response && error.response.status === 404) {
      // 404 can mean file not found OR permission denied for private folders
      throw new Error(
        `File not found or permission denied: ${fileId}. ` +
          `If this is a private folder, you need OAuth2 authentication instead of API key.`
      );
    }
    if (error.response && error.response.status === 403) {
      throw new Error(
        `Permission denied: ${fileId}. ` +
          `This folder is private and requires OAuth2 authentication. ` +
          `API keys only work for public files/folders.`
      );
    }
    throw error;
  }
}

/**
 * List all files and folders in a Google Drive folder recursively
 * @param {string} folderId - Google Drive folder ID
 * @param {string} parentPath - Current path in Google Drive (for recursion)
 * @param {Array} accumulatedFiles - Accumulated files array (for recursion)
 * @returns {Promise<Array>} Array of file objects with metadata
 */
export async function listFilesInFolder(
  folderId,
  parentPath = "",
  accumulatedFiles = []
) {
  if (!driveClient) {
    throw new Error(
      "Drive client not initialized. Call initDriveClient() first."
    );
  }

  let pageToken = null;
  const folderFiles = [];

  do {
    try {
      // Query to get all files in the folder
      const query = `'${folderId}' in parents and trashed = false`;

      const response = await driveClient.files.list({
        q: query,
        pageSize: 1000,
        pageToken: pageToken,
        fields:
          "nextPageToken, files(id, name, mimeType, size, md5Checksum, parents)",
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
      });

      const files = response.data.files || [];

      for (const file of files) {
        const currentPath = parentPath
          ? `${parentPath}/${file.name}`
          : file.name;
        const fileData = {
          id: file.id,
          name: file.name,
          mimeType: file.mimeType,
          size: file.size ? parseInt(file.size) : null,
          md5Checksum: file.md5Checksum || null,
          parents: file.parents || [],
          path: currentPath,
        };

        folderFiles.push(fileData);
        accumulatedFiles.push(fileData);

        // If it's a folder, recurse into it
        if (file.mimeType === "application/vnd.google-apps.folder") {
          await listFilesInFolder(file.id, currentPath, accumulatedFiles);
        }
      }

      pageToken = response.data.nextPageToken;
    } catch (error) {
      console.error(
        `Error listing files in folder ${folderId}:`,
        error.message
      );
      throw error;
    }
  } while (pageToken);

  return folderFiles;
}

/**
 * Download file content from Google Drive
 * @param {string} fileId - Google Drive file ID
 * @param {Object} options - Download options
 * @param {NodeJS.WritableStream} options.writeStream - Stream to write file to
 * @returns {Promise<void>}
 */
export async function downloadFile(fileId, options = {}) {
  if (!driveClient) {
    throw new Error(
      "Drive client not initialized. Call initDriveClient() first."
    );
  }

  const { writeStream } = options;

  try {
    const response = await driveClient.files.get(
      {
        fileId: fileId,
        alt: "media",
      },
      { responseType: "stream" }
    );

    // Pipe the response stream to the write stream
    return new Promise((resolve, reject) => {
      response.data
        .on("end", () => {
          resolve();
        })
        .on("error", (err) => {
          reject(err);
        })
        .pipe(writeStream);

      writeStream.on("error", (err) => {
        reject(err);
      });
    });
  } catch (error) {
    if (error.response && error.response.status === 404) {
      throw new Error(`File not found: ${fileId}`);
    }
    throw error;
  }
}

/**
 * Handle rate limiting with exponential backoff
 * @param {Function} fn - Function to retry
 * @param {number} maxRetries - Maximum number of retries (default: 5)
 * @param {number} baseDelay - Base delay in milliseconds (default: 1000)
 * @returns {Promise<any>} Function result
 */
export async function withRetry(fn, maxRetries = 5, baseDelay = 1000) {
  let lastError;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;

      // Check if it's a rate limit error (429) or server error (5xx)
      const isRateLimit = error.response?.status === 429;
      const isServerError =
        error.response?.status >= 500 && error.response?.status < 600;

      if ((isRateLimit || isServerError) && attempt < maxRetries) {
        const delay = baseDelay * Math.pow(2, attempt);
        console.log(
          `Rate limit or server error. Retrying in ${delay}ms... (attempt ${
            attempt + 1
          }/${maxRetries + 1})`
        );
        await new Promise((resolve) => setTimeout(resolve, delay));
        continue;
      }

      // For non-retryable errors or max retries reached, throw the error
      throw error;
    }
  }

  throw lastError;
}
