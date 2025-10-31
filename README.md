# Google Drive Downloader

A Node.js script that downloads all files and folders from a Google Drive folder, maintaining the folder structure and supporting resume functionality using Postgres Neon DB for caching.

## Features

- ✅ Downloads all files and folders from a Google Drive folder recursively
- ✅ Maintains folder structure and file names
- ✅ Resume capability - picks up where it left off if interrupted
- ✅ Parallel downloads with configurable concurrency
- ✅ Uses Postgres Neon DB for caching and state management
- ✅ Handles API rate limiting with exponential backoff
- ✅ Error handling and retry logic
- ✅ Supports both API key (public folders) and OAuth2 (private folders)
- ✅ Automatic database schema initialization
- ✅ Graceful shutdown handling

## Prerequisites

- Node.js (v14 or higher)
- Google Drive API credentials (API key for public folders, OAuth2 for private folders)
- Postgres Neon database account
- npm or yarn

## Setup

### 1. Install Dependencies

```bash
npm install
```

### 2. Set Up Environment Variables

Copy `env.example` to `.env`:

```bash
copy env.example .env
```

Then fill in your configuration values in `.env`.

### 3. Google Drive Authentication

You need authentication to access Google Drive. Choose one option based on your needs:

#### Option A: API Key (Public Folders Only)

API keys only work for **public folders** or files shared with "Anyone with the link". If your folder is private, use OAuth2 instead.

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create a new project or select an existing one
3. Enable the **Google Drive API**:
   - Navigate to "APIs & Services" > "Library"
   - Search for "Google Drive API"
   - Click "Enable"
4. Create API key credentials:
   - Go to "APIs & Services" > "Credentials"
   - Click "Create Credentials" > "API key"
   - Copy the API key to your `.env` file as `GOOGLE_DRIVE_API_KEY`

#### Option B: OAuth2 (Private Folders - RECOMMENDED)

OAuth2 is required for **private folders**. Follow these steps:

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Enable the Google Drive API
3. Create OAuth2 credentials (Desktop app type)
4. Download credentials as `credentials.json`
5. Run authorization: `npm run authorize`

### 4. Set Up Postgres Neon Database

1. Sign up at [Neon](https://neon.tech/)
2. Create a new database
3. Copy the connection string to `DATABASE_URL` in your `.env` file
4. Run database setup:

   ```bash
   npm run setup-db
   ```

   Or the schema will be created automatically on first run.

### 5. Configure Download Settings

In your `.env` file:

- Set `GOOGLE_DRIVE_FOLDER_ID` (or use command-line argument)
- Configure `DOWNLOAD_DIR` (where files will be saved)
- Set `MAX_CONCURRENT_DOWNLOADS` (default: 5)

### 6. Get Your Google Drive Folder ID

1. Open the folder in Google Drive
2. The folder ID is in the URL: `https://drive.google.com/drive/folders/FOLDER_ID_HERE`
3. Copy the folder ID and use it in your `.env` or command line

## Usage

### Command-Line Usage

```bash
# Download a specific folder
node index.js --folder-id YOUR_FOLDER_ID

# Or use the short form
node index.js -f YOUR_FOLDER_ID

# Show help
node index.js --help
```

### Environment Variable Usage

Set `GOOGLE_DRIVE_FOLDER_ID` in your `.env` file and run:

```bash
npm start
```

Or:

```bash
node index.js
```

### Available Scripts

```bash
npm start          # Start the download process
npm run setup-db   # Initialize database schema
npm run authorize  # Authorize OAuth2 for private folders
```

## Environment Variables

### Required Variables

| Variable                                                      | Description                              | Example                                                            |
| ------------------------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------ |
| `DATABASE_URL`                                                | Postgres Neon database connection string | `postgresql://user:password@host.neon.tech/dbname?sslmode=require` |
| `GOOGLE_DRIVE_API_KEY` _or_ `GOOGLE_DRIVE_OAUTH2_CREDENTIALS` | Authentication method (see below)        | See authentication section                                         |

**Note:** You need either `GOOGLE_DRIVE_API_KEY` (for public folders) OR OAuth2 setup (for private folders).

### Optional Variables

| Variable                          | Required | Description                                                           | Default       |
| --------------------------------- | -------- | --------------------------------------------------------------------- | ------------- |
| `GOOGLE_DRIVE_API_KEY`            | No\*     | Google Drive API key (for public folders)                             | -             |
| `GOOGLE_DRIVE_OAUTH2_CREDENTIALS` | No\*     | OAuth2 credentials JSON string (alternative to credentials.json file) | -             |
| `OAUTH2_TOKEN_PATH`               | No       | Path where OAuth2 token is stored                                     | `token.json`  |
| `GOOGLE_DRIVE_FOLDER_ID`          | No\*\*   | Default folder ID to download                                         | -             |
| `DOWNLOAD_DIR`                    | No       | Local directory for downloads                                         | `./downloads` |
| `MAX_CONCURRENT_DOWNLOADS`        | No       | Maximum concurrent downloads                                          | `5`           |

\*Required for authentication (use API key OR OAuth2, not both)
\*\*Required if not provided via command-line argument

### Environment Variable Examples

```env
# Google Drive API Configuration
# Option 1: API Key (for public folders only)
GOOGLE_DRIVE_API_KEY=AIzaSyC...your_api_key_here

# Option 2: OAuth2 Credentials (for private folders - RECOMMENDED)
# Set this as JSON string or create a credentials.json file
# GOOGLE_DRIVE_OAUTH2_CREDENTIALS={"installed":{"client_id":"...","client_secret":"...","redirect_uris":["urn:ietf:wg:oauth:2.0:oob"]}}
OAUTH2_TOKEN_PATH=token.json

GOOGLE_DRIVE_FOLDER_ID=your_default_folder_id_here

# Postgres Neon Database Configuration
DATABASE_URL=postgresql://user:password@host.neon.tech/dbname?sslmode=require

# Download Configuration
DOWNLOAD_DIR=./downloads
MAX_CONCURRENT_DOWNLOADS=5
```

## How It Works

### Process Flow

1. **Initialization**:

   - Connects to the Postgres database
   - Initializes the schema if needed (creates tables and indexes)
   - Authenticates with Google Drive (API key or OAuth2)

2. **Scanning**:

   - Recursively scans the Google Drive folder
   - Discovers all files and subfolders
   - Collects metadata (name, size, path, MIME type)

3. **Database Caching**:

   - Each file's metadata is stored in the `drive_files` table
   - Status is tracked for resume capability
   - File paths and structure are preserved

4. **Resume Capability**:

   - Before downloading, checks database for existing record
   - If status is `completed`, skips the file
   - If status is `failed` or `pending`, attempts download
   - If file exists locally and size matches, marks as completed

5. **Parallel Downloads**:

   - Files are downloaded concurrently (configurable limit)
   - Respects API rate limits with exponential backoff retry
   - Progress is logged and tracked

6. **Error Handling**:
   - Failed downloads are retried with exponential backoff
   - Errors are logged to the database
   - Script continues with other files even if one fails

## Database Schema

### `drive_files` Table

The script creates a `drive_files` table in your Postgres database to track all files and their download status.

#### Table Structure

| Column            | Type          | Description                                                                            |
| ----------------- | ------------- | -------------------------------------------------------------------------------------- |
| `id`              | SERIAL        | Primary key (auto-increment)                                                           |
| `drive_file_id`   | VARCHAR(255)  | Unique Google Drive file ID (unique constraint)                                        |
| `name`            | VARCHAR(1000) | File or folder name                                                                    |
| `mime_type`       | VARCHAR(255)  | Google Drive MIME type (e.g., `application/pdf`, `application/vnd.google-apps.folder`) |
| `drive_path`      | TEXT          | Full path in Google Drive (e.g., `My Folder/Subfolder/file.pdf`)                       |
| `local_path`      | TEXT          | Relative local path where file is saved                                                |
| `parent_drive_id` | VARCHAR(255)  | Parent folder's Google Drive ID                                                        |
| `file_size`       | BIGINT        | File size in bytes                                                                     |
| `md5_checksum`    | VARCHAR(32)   | Google Drive MD5 checksum (for verification)                                           |
| `status`          | VARCHAR(20)   | Download status (see Status Values below)                                              |
| `download_error`  | TEXT          | Error message if status is `failed`                                                    |
| `created_at`      | TIMESTAMP     | When the record was created                                                            |
| `updated_at`      | TIMESTAMP     | When the record was last updated (auto-updated)                                        |

#### Indexes

- `idx_drive_file_id`: Fast lookups by Google Drive file ID
- `idx_status`: Fast queries by download status (for resume functionality)
- `idx_parent_drive_id`: Fast parent folder lookups

### Status Values in `drive_files` Table

The `status` column tracks the download state of each file. Here are all possible status values:

#### `pending` (Default)

- **Meaning**: File needs to be downloaded
- **When**: Set when a file is first discovered in Google Drive
- **Action**: Script will attempt to download this file
- **Next Status**: `downloading` → `completed` or `failed`

#### `downloading`

- **Meaning**: File is currently being downloaded
- **When**: Set when download starts
- **Action**: Download is in progress
- **Next Status**: `completed` or `failed`
- **Resume**: If script stops while status is `downloading`, it will be retried as `pending` or `failed` on next run

#### `completed`

- **Meaning**: File has been successfully downloaded
- **When**: Set after successful download and verification
- **Action**: File is skipped on subsequent runs (no re-download)
- **Verification**: File exists locally and size matches (if available)
- **Final Status**: This is the final successful state

#### `failed`

- **Meaning**: File download failed or encountered an error
- **When**: Set when download fails after retries
- **Action**: Script will retry on next run
- **Error Details**: Error message stored in `download_error` column
- **Resume**: On next run, script will attempt to download failed files again

#### Status Flow

```
pending → downloading → completed ✓
                   ↓
                 failed (retry on next run)
```

### Querying Status in Database

You can query the database to check download progress:

```sql
-- Check how many files are in each status
SELECT status, COUNT(*)
FROM drive_files
GROUP BY status;

-- Get all failed files
SELECT drive_path, download_error
FROM drive_files
WHERE status = 'failed';

-- Get all pending files
SELECT drive_path, file_size
FROM drive_files
WHERE status = 'pending';

-- Get completed files count
SELECT COUNT(*)
FROM drive_files
WHERE status = 'completed';
```

## File Structure Preservation

The script maintains the exact folder structure from Google Drive:

**Google Drive Structure:**

```
📁 Project Files/
  📁 2024/
    📁 January/
      📄 report.pdf
      📄 budget.xlsx
    📁 February/
      📄 presentation.pptx
  📁 Documents/
    📄 notes.txt
```

**Downloaded Local Structure:**

```
📁 downloads/
  📁 Project Files/
    📁 2024/
      📁 January/
        📄 report.pdf
        📄 budget.xlsx
      📁 February/
        📄 presentation.pptx
    📁 Documents/
      📄 notes.txt
```

## Resume Capability

### How Resume Works

1. **First Run**: Script scans folder, saves all file metadata to database with `pending` status
2. **Downloads**: Files are downloaded, status changes to `downloading` → `completed`
3. **If Interrupted**: Files with `pending` or `failed` status are retried
4. **On Resume**: Script checks database:
   - Files with `completed` status are skipped
   - Files with `pending` or `failed` status are downloaded
   - Files that exist locally with matching size are marked `completed`

### Manually Resetting Status

To re-download files, you can update their status in the database:

```sql
-- Reset all completed files to pending (to re-download everything)
UPDATE drive_files SET status = 'pending' WHERE status = 'completed';

-- Reset specific failed files to pending
UPDATE drive_files SET status = 'pending' WHERE status = 'failed';

-- Clear download errors
UPDATE drive_files SET download_error = NULL WHERE status = 'failed';
```

## Troubleshooting

### "File not found" or "Permission denied" Error

**For Private Folders:**

- You need OAuth2 authentication, not just an API key
- See the OAuth2 setup section above (Option B under Google Drive Authentication)
- Run `npm run authorize` to authorize access

**For Public Folders:**

- Ensure folder is shared with "Anyone with the link"
- Verify your API key is correct
- Check that Google Drive API is enabled in Google Cloud Console

### API Rate Limits

If you encounter rate limit errors (HTTP 429):

- Reduce `MAX_CONCURRENT_DOWNLOADS` in your `.env` file (try 2 or 3)
- Wait a few minutes and run again
- The script automatically retries with exponential backoff

### Database Connection Issues

**Error: "Database pool not initialized"**

- Ensure `DATABASE_URL` is set correctly in `.env`
- Run `npm run setup-db` to initialize the schema
- Check your Neon database connection string format

**Connection Timeout:**

- Verify your `DATABASE_URL` includes SSL parameters: `?sslmode=require`
- Check network connectivity to Neon database
- Verify database credentials are correct

### OAuth2 Authorization Issues

**"No OAuth2 token found"**

- Run `npm run authorize` to get authorization
- Ensure `credentials.json` exists in project root
- Check that OAuth2 consent screen is configured

**"Token expired"**

- Run `npm run authorize` again to refresh the token
- Tokens can be refreshed automatically, but may need re-authorization

**"Invalid credentials"**

- Verify `credentials.json` format is correct
- Ensure you're using Desktop app credentials (not Web application)
- Download credentials again from Google Cloud Console

### Missing Files

Some Google Workspace files cannot be downloaded directly:

- Google Docs (`.gdoc`)
- Google Sheets (`.gsheet`)
- Google Slides (`.gslides`)
- Google Forms (`.gform`)

These files are:

- Logged in the database with `status = 'completed'`
- Marked with `download_error = 'Google Workspace file (not downloadable)'`
- Skipped during download

To download these, you need to export them manually or use Google's export formats.

### Resume After Error

Simply run the script again:

```bash
npm start
```

The script will:

- Skip files with `completed` status
- Retry files with `pending` or `failed` status
- Continue from where it left off

### Progress Tracking

Monitor progress by checking the database:

```sql
-- See download progress
SELECT
  status,
  COUNT(*) as count,
  SUM(file_size) as total_size_bytes
FROM drive_files
GROUP BY status;
```

### Large Folders

For folders with thousands of files:

- The script processes files in batches
- Progress is logged every 10 files
- Database indexes ensure fast lookups
- Increase `MAX_CONCURRENT_DOWNLOADS` for faster downloads (but watch for rate limits)

## Scripts Reference

### `npm start` or `node index.js`

Main download script. Downloads files from Google Drive folder.

**Options:**

- `--folder-id <id>` or `-f <id>`: Specify folder ID
- `--help` or `-h`: Show help message

### `npm run setup-db` or `node scripts/setup-db.js`

Initializes database schema. Creates tables and indexes if they don't exist.

### `npm run authorize` or `node scripts/authorize-oauth.js`

Authorizes OAuth2 access for private folders. Opens browser for authorization.

## Project Structure

```
Drive Integration/
├── index.js                 # Main entry point
├── lib/
│   ├── database.js         # Database utilities
│   ├── drive-client.js     # Google Drive API client
│   └── downloader.js       # Download logic
├── scripts/
│   ├── setup-db.js         # Database initialization script
│   └── authorize-oauth.js  # OAuth2 authorization script
├── schema.sql              # Database schema SQL
├── package.json            # Dependencies and scripts
├── env.example            # Environment variables template
└── README.md              # This file
```

## Security Notes

- **Never commit** sensitive files to git:
  - `.env` (already in `.gitignore`)
  - `credentials.json` (already in `.gitignore`)
  - `token.json` (already in `.gitignore`)
- Keep OAuth2 credentials and tokens secure on your server
- If credentials are compromised, revoke them in Google Cloud Console
- Database connection strings contain passwords - keep them secret

## License

ISC

## Support

For issues or questions:

1. Check the troubleshooting section above
2. Review the setup instructions in this README
3. Check your database logs for detailed error messages
4. Verify your environment variables are set correctly
