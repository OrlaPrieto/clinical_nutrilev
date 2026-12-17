---
name: Log Analyzer
description: Analyzes and processes NestJS, PdfUpload, ParsedMenu, and AppointmentsController logs for Clinical Nutrilev quickly and efficiently using a local Python script.
---

# Log Analyzer Skill

This skill provides instructions and a Python helper script to analyze Clinical Nutrilev application logs rapidly, accurately, and without truncation risk from size limits.

## When to Use This Skill
Activate this skill autonomously whenever the user shares application console logs and asks to:
1. Analyze how many users generated or viewed the AI menu.
2. Count sent push notifications (`[Push Sent]`) or new subscriptions (`[Notifications]`).
3. Find appointment controller warnings or database errors (e.g. `PatientRepository Error`, `Skipping event`).
4. Generate tabulated summaries of logins, accesses, and Magic Link requests (`[Auth]`).
5. Quantify direct appointment confirmations and cancellations by patients (`[Appointments]`).
6. Track additions, edits, or deletions of progress measurements (`[PatientProgress]`).
7. Calculate performance metrics and latencies for AI model calls (`[ParsedMenu] Parse completed in`).
8. Generate tabulated summaries by email for all log activity.

## Instructions for the Agent (AI)

1. **Retrieve log content**:
   * If the logs are inside a very long prompt, or if the user points to a file, extract the full text.
   * If the logs are already saved in the conversation, use the local system transcript (`transcript_full.jsonl`) to recover them if they were truncated in the prompt.

2. **Run the automated analyzer**:
   * Write the full log block to a temporary file in the scratch folder (for example: `.agents/skills/log-analyzer/temp_logs.txt`).
   * Run the Python helper script passing the temporary file path:
     ```bash
     python3 .agents/skills/log-analyzer/scripts/parse_logs.py .agents/skills/log-analyzer/temp_logs.txt
     ```
   * *Quick piping alternative*:
     ```bash
     python3 .agents/skills/log-analyzer/scripts/parse_logs.py << 'EOF'
     [PASTE LOG CONTENT HERE]
     EOF
     ```

3. **Present the results**:
   * The script automatically generates Markdown-formatted tables and lists.
   * Include that output directly in your final response to the user.
   * Clean up temporary files created in scratch if needed.
