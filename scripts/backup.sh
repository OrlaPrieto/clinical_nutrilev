#!/bin/bash

# =========================================================================
# CLINICAL NUTRILEV - AUTOMATED DATABASE BACKUP SCRIPT
# =========================================================================
# Performs a full PostgreSQL dump of the Supabase database, stores it
# locally, and prunes old copies.
# =========================================================================

# --- PARAMETER CONFIGURATION ---

# 1. Supabase project reference ID.
# Defaults to fhzoyojghnaimmczefyc (Staging).
# Replace with your production project ID when appropriate.
PROJECT_REF="fhzoyojghnaimmczefyc"

# 2. Supabase database password.
# Enter the password defined when creating the project.
DB_PASSWORD="YOUR_SUPABASE_PASSWORD"

# 3. Backup destination directory.
# Recommended: point this to your local Google Drive folder, for example:
# BACKUP_DIR="/Users/orla09i/Library/CloudStorage/GoogleDrive-your_email@gmail.com/My Drive/Backups/Nutrilev"
BACKUP_DIR="$HOME/Backups/Clinical_Nutrilev"

# 4. Backup retention (how many days to keep old archives)
RETENTION_DAYS=30

# =========================================================================

# Create directory if it does not exist
mkdir -p "$BACKUP_DIR"

# Timestamped filename
TIMESTAMP=$(date +"%Y-%m-%d_%H-%M-%S")
FILENAME="backup_nutrilev_${TIMESTAMP}.sql"
OUTPUT_FILE="${BACKUP_DIR}/${FILENAME}"

# Verify pg_dump is installed
if ! command -v pg_dump &> /dev/null; then
    echo "❌ ERROR: 'pg_dump' is not installed on this system."
    echo "👉 On macOS, you can install it via Homebrew by running:"
    echo "   brew install libpq"
    echo "   echo 'export PATH=\"/opt/homebrew/opt/libpq/bin:\$PATH\"' >> ~/.zshrc"
    echo "   source ~/.zshrc"
    echo "   (Or by installing Postgres.app from https://postgresapp.com/)"
    exit 1
fi

echo "🚀 Starting Supabase backup ($PROJECT_REF)..."

# Run pg_dump passing the password via PGPASSWORD
export PGPASSWORD="$DB_PASSWORD"
pg_dump \
  -h "db.${PROJECT_REF}.supabase.co" \
  -U "postgres" \
  -d "postgres" \
  -p "5432" \
  -F p \
  -f "$OUTPUT_FILE"

# Check exit status
if [ $? -eq 0 ]; then
    echo "✅ Backup completed successfully."
    echo "File saved at: $OUTPUT_FILE"
    
    # Compress archive to save space (optional, recommended)
    gzip "$OUTPUT_FILE"
    echo "📦 Compressed archive: ${OUTPUT_FILE}.gz"
    
    # Prune backups older than retention window
    echo "🧹 Cleaning up old backups (older than $RETENTION_DAYS days)..."
    find "$BACKUP_DIR" -name "backup_nutrilev_*.sql.gz" -mtime +$RETENTION_DAYS -exec rm {} \;
    echo "✨ All up to date."
else
    echo "❌ ERROR: Failed to back up the database."
    exit 1
fi
