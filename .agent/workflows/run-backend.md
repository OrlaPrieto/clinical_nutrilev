---
description: How to install dependencies and run the Python backend locally
---

To configure and run the Flask server that processes menus, follow these steps:

1. **Create a virtual environment (Recommended)**:
   This keeps Python dependencies isolated from the system.
   ```bash
   python3 -m venv venv
   ```

2. **Activate the virtual environment**:
   ```bash
   source venv/bin/activate
   ```

// turbo
3. **Install dependencies**:
   ```bash
   pip install -r requirements.txt
   ```

4. **Configure environment variables**:
   Make sure you have a `.env` file in the project root with your API Key:
   ```env
   GEMINI_API_KEY=your_api_key_here
   ```

5. **Run the backend**:
   ```bash
   python api/index.py
   ```

The server will be available at `http://127.0.0.1:5000`. The frontend is already configured to proxy `/api/*` requests to this local server when using `vercel dev` or when the development proxy is active.
