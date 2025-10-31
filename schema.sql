-- Database schema for Google Drive download caching
-- Run this script on your Postgres Neon database to create the required tables

-- Table to store file metadata and download status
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
);

-- Index for fast lookups by Google Drive file ID
CREATE INDEX IF NOT EXISTS idx_drive_file_id ON drive_files(drive_file_id);

-- Index for querying files by status (for resume functionality)
CREATE INDEX IF NOT EXISTS idx_status ON drive_files(status);

-- Index for parent folder lookups
CREATE INDEX IF NOT EXISTS idx_parent_drive_id ON drive_files(parent_drive_id);

-- Trigger to automatically update updated_at timestamp
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ language 'plpgsql';

CREATE TRIGGER update_drive_files_updated_at 
    BEFORE UPDATE ON drive_files 
    FOR EACH ROW 
    EXECUTE FUNCTION update_updated_at_column();

