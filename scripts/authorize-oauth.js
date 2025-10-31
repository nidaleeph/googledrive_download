import { google } from "googleapis";
import { readFileSync } from "fs";
import dotenv from "dotenv";
import readline from "readline";

// Load environment variables
dotenv.config();

/**
 * Get OAuth2 authorization token for Google Drive
 */
async function authorizeOAuth() {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  // Try to load credentials from env or file
  let credentials;
  if (process.env.GOOGLE_DRIVE_OAUTH2_CREDENTIALS) {
    try {
      credentials = JSON.parse(process.env.GOOGLE_DRIVE_OAUTH2_CREDENTIALS);
    } catch (e) {
      console.error("Error parsing GOOGLE_DRIVE_OAUTH2_CREDENTIALS:", e.message);
      console.log("Trying to load from credentials.json...");
      try {
        credentials = JSON.parse(readFileSync("credentials.json", "utf8"));
      } catch (err) {
        console.error(
          "❌ Error: Could not find OAuth2 credentials.\n" +
            "   Please set GOOGLE_DRIVE_OAUTH2_CREDENTIALS in .env or create credentials.json file.\n" +
            "   See README.md for instructions on getting OAuth2 credentials."
        );
        process.exit(1);
      }
    }
  } else {
    try {
      credentials = JSON.parse(readFileSync("credentials.json", "utf8"));
    } catch (err) {
      console.error(
        "❌ Error: Could not find OAuth2 credentials.\n" +
          "   Please set GOOGLE_DRIVE_OAUTH2_CREDENTIALS in .env or create credentials.json file.\n" +
          "   See README.md for instructions on getting OAuth2 credentials."
      );
      process.exit(1);
    }
  }

  // Get OAuth2 client from credentials
  if (credentials.installed) {
    credentials = credentials.installed;
  }

  if (!credentials.client_id || !credentials.client_secret) {
    console.error(
      "❌ Error: Credentials must include client_id and client_secret"
    );
    process.exit(1);
  }

  const oauth2Client = new google.auth.OAuth2(
    credentials.client_id,
    credentials.client_secret,
    credentials.redirect_uris ? credentials.redirect_uris[0] : "urn:ietf:wg:oauth:2.0:oob"
  );

  // Check if token already exists
  const tokenPath = process.env.OAUTH2_TOKEN_PATH || "token.json";
  try {
    const token = JSON.parse(readFileSync(tokenPath, "utf8"));
    oauth2Client.setCredentials(token);
    console.log(`✅ Token already exists at ${tokenPath}`);
    console.log("If you need to re-authorize, delete the token.json file first.");
    return;
  } catch (err) {
    // Token doesn't exist, need to get authorization
  }

  // Get authorization URL
  const SCOPES = ["https://www.googleapis.com/auth/drive.readonly"];
  const authUrl = oauth2Client.generateAuthUrl({
    access_type: "offline",
    scope: SCOPES,
  });

  console.log("\n📝 Authorization required for Google Drive access");
  console.log("================================================");
  console.log("\n1. Open this URL in your browser:");
  console.log(`\n   ${authUrl}\n`);
  console.log("2. Sign in with your Google account");
  console.log("3. Click 'Allow' to grant permission");
  console.log("4. Copy the authorization code from the page");
  console.log("\n");

  // Get authorization code from user
  const question = (query) =>
    new Promise((resolve) => rl.question(query, resolve));

  const code = await question("Enter the authorization code: ");
  rl.close();

  try {
    // Exchange code for token
    const { tokens } = await oauth2Client.getToken(code);
    oauth2Client.setCredentials(tokens);

    // Save token to file
    const fs = await import("fs");
    fs.writeFileSync(tokenPath, JSON.stringify(tokens, null, 2));
    console.log(`\n✅ Token saved to ${tokenPath}`);
    console.log("You can now use OAuth2 authentication to access private folders.\n");
  } catch (error) {
    console.error("\n❌ Error getting token:", error.message);
    console.error("Please try again.\n");
    process.exit(1);
  }
}

// Run authorization
authorizeOAuth();

