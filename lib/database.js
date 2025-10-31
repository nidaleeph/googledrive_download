import pg from "pg";
const { Pool } = pg;

// Database connection pool
let pool = null;

/**
 * Initialize database connection pool
 * @param {string} connectionString - Postgres connection string
 */
export function initPool(connectionString) {
  pool = new Pool({
    connectionString,
    ssl:
      connectionString.includes("sslmode=require") ||
      connectionString.includes("ssl=true")
        ? { rejectUnauthorized: false }
        : false,
  });

  // Handle connection errors
  pool.on("error", (err) => {
    console.error("Unexpected database error:", err);
  });
}

/**
 * Initialize database schema - create tables if they don't exist
 */
export async function initDatabase() {
  if (!pool) {
    throw new Error("Database pool not initialized. Call initPool() first.");
  }

  const client = await pool.connect();
  try {
    // Create drive_files table
    await client.query(`
      CREATE TABLE IF NOT EXISTS drive_files (
        id SERIAL PRIMARY KEY,
        drive_file_id VARCHAR(255) UNIQUE NOT NULL,
        name VARCHAR(1000) NOT NULL,
        mime_type VARCHAR(255),
        drive_path TEXT NOT NULL,
        local_path TEXT NOT NULL,
        parent_drive_id VARCHAR(255),
        file_size BIGINT,
        md5_checksum VARCHAR(32),
        status VARCHAR(20) NOT NULL DEFAULT 'pending',
        download_error TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Create indexes
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_drive_file_id ON drive_files(drive_file_id)
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_status ON drive_files(status)
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_parent_drive_id ON drive_files(parent_drive_id)
    `);

    // Create updated_at trigger function
    await client.query(`
      CREATE OR REPLACE FUNCTION update_updated_at_column()
      RETURNS TRIGGER AS $$
      BEGIN
          NEW.updated_at = CURRENT_TIMESTAMP;
          RETURN NEW;
      END;
      $$ language 'plpgsql'
    `);

    // Create trigger
    await client.query(`
      DROP TRIGGER IF EXISTS update_drive_files_updated_at ON drive_files
    `);
    await client.query(`
      CREATE TRIGGER update_drive_files_updated_at 
        BEFORE UPDATE ON drive_files 
        FOR EACH ROW 
        EXECUTE FUNCTION update_updated_at_column()
    `);

    console.log("Database schema initialized successfully");
  } catch (error) {
    console.error("Error initializing database:", error);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Get file by Google Drive file ID
 * @param {string} driveFileId - Google Drive file ID
 * @returns {Promise<Object|null>} File record or null if not found
 */
export async function getFileByDriveId(driveFileId) {
  if (!pool) {
    throw new Error("Database pool not initialized");
  }

  const result = await pool.query(
    "SELECT * FROM drive_files WHERE drive_file_id = $1",
    [driveFileId]
  );

  return result.rows.length > 0 ? result.rows[0] : null;
}

/**
 * Save or update file metadata in database
 * @param {Object} fileData - File metadata object
 * @returns {Promise<Object>} Saved file record
 */
export async function saveFile(fileData) {
  if (!pool) {
    throw new Error("Database pool not initialized");
  }

  const {
    drive_file_id,
    name,
    mime_type,
    drive_path,
    local_path,
    parent_drive_id,
    file_size,
    md5_checksum,
    status = "pending",
    download_error = null,
  } = fileData;

  const result = await pool.query(
    `
    INSERT INTO drive_files (
      drive_file_id, name, mime_type, drive_path, local_path,
      parent_drive_id, file_size, md5_checksum, status, download_error
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
    ON CONFLICT (drive_file_id) 
    DO UPDATE SET
      name = EXCLUDED.name,
      mime_type = EXCLUDED.mime_type,
      drive_path = EXCLUDED.drive_path,
      local_path = EXCLUDED.local_path,
      parent_drive_id = EXCLUDED.parent_drive_id,
      file_size = EXCLUDED.file_size,
      md5_checksum = EXCLUDED.md5_checksum,
      status = EXCLUDED.status,
      download_error = EXCLUDED.download_error
    RETURNING *
  `,
    [
      drive_file_id,
      name,
      mime_type,
      drive_path,
      local_path,
      parent_drive_id,
      file_size,
      md5_checksum,
      status,
      download_error,
    ]
  );

  return result.rows[0];
}

/**
 * Get all pending files that need to be downloaded
 * @param {string} status - Status to filter by (default: 'pending')
 * @returns {Promise<Array>} Array of file records
 */
export async function getPendingFiles(status = "pending") {
  if (!pool) {
    throw new Error("Database pool not initialized");
  }

  const result = await pool.query(
    "SELECT * FROM drive_files WHERE status = $1 ORDER BY created_at ASC",
    [status]
  );

  return result.rows;
}

/**
 * Update file download status
 * @param {string} driveFileId - Google Drive file ID
 * @param {string} status - New status (pending/downloading/completed/failed)
 * @param {string|null} error - Error message if status is 'failed'
 * @returns {Promise<Object>} Updated file record
 */
export async function updateFileStatus(driveFileId, status, error = null) {
  if (!pool) {
    throw new Error("Database pool not initialized");
  }

  const result = await pool.query(
    "UPDATE drive_files SET status = $1, download_error = $2 WHERE drive_file_id = $3 RETURNING *",
    [status, error, driveFileId]
  );

  return result.rows.length > 0 ? result.rows[0] : null;
}

/**
 * Close database connection pool
 */
export async function closePool() {
  if (pool) {
    await pool.end();
    pool = null;
  }
}
