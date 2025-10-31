import dotenv from "dotenv";
import { initPool, initDatabase, closePool } from "../lib/database.js";

// Load environment variables
dotenv.config();

/**
 * Setup database schema
 */
async function setupDatabase() {
  try {
    // Validate required environment variable
    if (!process.env.DATABASE_URL) {
      console.error("❌ Error: DATABASE_URL environment variable is required.");
      console.error("   Please set it in your .env file or environment.\n");
      process.exit(1);
    }

    console.log("🔌 Connecting to database...");
    
    // Initialize database connection pool
    initPool(process.env.DATABASE_URL);

    // Initialize database schema
    console.log("📊 Initializing database schema...");
    await initDatabase();

    console.log("\n✅ Database setup completed successfully!");

    // Close database connection
    await closePool();
  } catch (error) {
    console.error("\n❌ Error setting up database:", error.message);
    console.error(error.stack);

    try {
      await closePool();
    } catch (closeError) {
      console.error("Error closing database connection:", closeError);
    }

    process.exit(1);
  }
}

// Run setup
setupDatabase();

