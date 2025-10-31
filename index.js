import dotenv from "dotenv";
import { initPool, initDatabase, closePool } from "./lib/database.js";
import {
  initDriveClient,
  initDriveClientWithApiKey,
  initDriveClientWithOAuth2,
} from "./lib/drive-client.js";
import { initDownloader, downloadDriveFolder } from "./lib/downloader.js";
import { readFileSync, existsSync } from "fs";

// Load environment variables
dotenv.config();

// Get command-line arguments
const args = process.argv.slice(2);

// Parse command-line arguments for folder ID
function parseArguments() {
  let folderId = null;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--folder-id" || args[i] === "-f") {
      folderId = args[i + 1];
      i++;
    } else if (args[i] === "--help" || args[i] === "-h") {
      printHelp();
      process.exit(0);
    }
  }

  return folderId;
}

/**
 * Print help message
 */
function printHelp() {
  console.log(`
Google Drive Downloader - Download Google Drive folders with resume capability

Usage:
  node index.js [options]

Options:
  --folder-id, -f <id>    Google Drive folder ID to download
  --help, -h              Show this help message

Environment Variables (required):
  GOOGLE_DRIVE_API_KEY     Google Drive API key
  DATABASE_URL             Postgres Neon database connection string

Environment Variables (optional):
  GOOGLE_DRIVE_FOLDER_ID   Default folder ID (can be overridden with --folder-id)
  DOWNLOAD_DIR             Local directory for downloads (default: ./downloads)
  MAX_CONCURRENT_DOWNLOADS Maximum concurrent downloads (default: 5)

Examples:
  node index.js --folder-id 1abc123xyz
  node index.js -f 1abc123xyz
`);
}

/**
 * Handle graceful shutdown
 */
function setupGracefulShutdown() {
  let isShuttingDown = false;

  const shutdown = async (signal) => {
    if (isShuttingDown) {
      return;
    }

    isShuttingDown = true;
    console.log(`\n\n⚠ ${signal} received. Gracefully shutting down...`);

    try {
      // Close database connection
      await closePool();
      console.log("✓ Database connection closed");
    } catch (error) {
      console.error("Error during shutdown:", error);
    }

    process.exit(0);
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGHUP", () => shutdown("SIGHUP"));
}

/**
 * Main execution function
 */
async function main() {
  try {
    // Parse command-line arguments
    const cliFolderId = parseArguments();

    // Get folder ID from CLI argument, environment variable, or error
    const folderId = cliFolderId || process.env.GOOGLE_DRIVE_FOLDER_ID;

    if (!folderId) {
      console.error("❌ Error: Folder ID is required.");
      console.error(
        "   Provide it via --folder-id argument or GOOGLE_DRIVE_FOLDER_ID environment variable.\n"
      );
      printHelp();
      process.exit(1);
    }

    // Validate required environment variables
    if (!process.env.GOOGLE_DRIVE_API_KEY) {
      console.error(
        "❌ Error: GOOGLE_DRIVE_API_KEY environment variable is required."
      );
      console.error("   Please set it in your .env file or environment.\n");
      process.exit(1);
    }

    if (!process.env.DATABASE_URL) {
      console.error("❌ Error: DATABASE_URL environment variable is required.");
      console.error("   Please set it in your .env file or environment.\n");
      process.exit(1);
    }

    // Setup graceful shutdown handlers
    setupGracefulShutdown();

    // Initialize database connection
    console.log("🔌 Connecting to database...");
    initPool(process.env.DATABASE_URL);

    // Initialize database schema
    console.log("📊 Initializing database schema...");
    await initDatabase();

    // Initialize Google Drive client (OAuth2 for private folders, API key for public)
    console.log("🔑 Initializing Google Drive API client...");

    // Check if OAuth2 credentials are available (for private folders)
    if (
      process.env.GOOGLE_DRIVE_OAUTH2_CREDENTIALS ||
      existsSync("credentials.json")
    ) {
      try {
        // Load OAuth2 credentials
        let credentials;
        if (process.env.GOOGLE_DRIVE_OAUTH2_CREDENTIALS) {
          credentials = JSON.parse(process.env.GOOGLE_DRIVE_OAUTH2_CREDENTIALS);
        } else {
          credentials = JSON.parse(readFileSync("credentials.json", "utf8"));
        }

        // Get token path
        const tokenPath = process.env.OAUTH2_TOKEN_PATH || "token.json";

        // Initialize with OAuth2
        await initDriveClientWithOAuth2(credentials, tokenPath);
        console.log("✓ Using OAuth2 authentication (for private folders)");
      } catch (error) {
        console.error("❌ OAuth2 initialization failed:", error.message);
        console.error(
          "\n   If you need to authorize OAuth2, run:\n" +
            "   node scripts/authorize-oauth.js\n"
        );
        throw error;
      }
    } else if (process.env.GOOGLE_DRIVE_API_KEY) {
      // Use API key (for public folders only)
      initDriveClientWithApiKey(process.env.GOOGLE_DRIVE_API_KEY);
      console.log(
        "✓ Using API key authentication (works for public folders only)"
      );
      console.log(
        "⚠ Note: For private folders, you need OAuth2 authentication."
      );
    } else {
      throw new Error(
        "No authentication method configured. " +
          "Set GOOGLE_DRIVE_API_KEY for public folders, " +
          "or GOOGLE_DRIVE_OAUTH2_CREDENTIALS for private folders."
      );
    }

    // Initialize downloader configuration
    const downloadDir = process.env.DOWNLOAD_DIR || "./downloads";
    const maxConcurrent = parseInt(
      process.env.MAX_CONCURRENT_DOWNLOADS || "5",
      10
    );

    initDownloader({
      downloadDir,
      maxConcurrent,
    });

    // Start download process
    await downloadDriveFolder(folderId);

    // Close database connection
    await closePool();
    console.log("\n✓ Script completed successfully");
  } catch (error) {
    console.error("\n❌ Fatal error:", error.message);
    console.error(error.stack);

    try {
      await closePool();
    } catch (closeError) {
      console.error("Error closing database connection:", closeError);
    }

    process.exit(1);
  }
}

// Run main function
main();
