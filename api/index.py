import os
import sys

# Add the Python backend root directory to sys.path so Vercel can resolve modules
backend_path = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'apps', 'api-python'))
if backend_path not in sys.path:
    sys.path.insert(0, backend_path)

# Expose the Flask application for Vercel Serverless Functions
from app import app
