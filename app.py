"""
========================================================
 Student AI Chatbot - Flask Backend
========================================================
 Project     : Student Offline AI Chatbot
 Description : A Flask web server that connects to a
               locally running Ollama instance and serves
               the Llama 3 model for academic Q&A.
 Author      : Mini Project Demo
 Usage       : python app.py
========================================================
"""

import os
import json
import requests
from flask import Flask, render_template, request, jsonify
from dotenv import load_dotenv

# Load environment variables from .env file
load_dotenv()

# ─────────────────────────────────────────────────────────────
#  App Configuration
# ─────────────────────────────────────────────────────────────
app = Flask(__name__)
app.secret_key = os.getenv("FLASK_SECRET_KEY", "fallback-dev-secret-key")

# ── Ollama settings (loaded from .env) ──
OLLAMA_BASE_URL    = os.getenv("OLLAMA_BASE_URL", "http://localhost:11434")
OLLAMA_API_GENERATE = f"{OLLAMA_BASE_URL}/api/generate"
OLLAMA_API_TAGS     = f"{OLLAMA_BASE_URL}/api/tags"
OLLAMA_TIMEOUT      = int(os.getenv("OLLAMA_TIMEOUT", "120"))

# ── Model / generation settings (loaded from .env) ──
MODEL_NAME    = os.getenv("MODEL_NAME", "llama3.2:3b")
TEMPERATURE   = float(os.getenv("TEMPERATURE", "0.7"))
TOP_P         = float(os.getenv("TOP_P", "0.9"))
MAX_TOKENS    = int(os.getenv("MAX_TOKENS", "1024"))
CONTEXT_WINDOW = int(os.getenv("CONTEXT_WINDOW", "10"))

# System prompt to make the AI act as an academic assistant
SYSTEM_PROMPT = """You are StudyBot, a helpful and knowledgeable AI academic assistant for students.
Your role is to:
- Explain complex academic concepts in a clear, easy-to-understand way
- Help students with homework, assignments, and exam preparation
- Provide examples, step-by-step solutions, and analogies
- Cover subjects like Mathematics, Science, History, Computer Science, Literature, and more
- Encourage curiosity and deeper learning

Always be patient, friendly, and educational in your responses.
Use markdown formatting where appropriate (code blocks for code, bullet points for lists, etc.)."""


# ─────────────────────────────────────────────────────────────
#  Routes
# ─────────────────────────────────────────────────────────────

@app.route("/")
def index():
    """
    Serves the main chat interface (index.html).
    Flask will look for this file in the /templates folder.
    """
    return render_template("index.html")


@app.route("/api/status", methods=["GET"])
def status():
    """
    Health-check endpoint that checks if the Ollama service
    is running and if the llama3.2:3b model is available.
    
    Returns:
        JSON object with:
          - ollama_online (bool): Is Ollama server running?
          - model_available (bool): Is llama3.2:3b model downloaded?
          - models (list): All models currently available in Ollama
    """
    try:
        # Try to reach the Ollama API tags endpoint (lists available models)
        response = requests.get(OLLAMA_API_TAGS, timeout=OLLAMA_TIMEOUT)
        
        if response.status_code == 200:
            data = response.json()
            # Extract model names from the response
            available_models = [m["name"] for m in data.get("models", [])]
            
            # Check if any version of llama3.2:3b is available
            model_available = any(
                MODEL_NAME in model_name for model_name in available_models
            )
            
            return jsonify({
                "ollama_online": True,
                "model_available": model_available,
                "models": available_models,
                "message": "Ollama is running" if model_available else f"Ollama is running but '{MODEL_NAME}' model not found. Run: ollama pull {MODEL_NAME}"
            })
    except requests.exceptions.ConnectionError:
        # Ollama is not running at all
        return jsonify({
            "ollama_online": False,
            "model_available": False,
            "models": [],
            "message": "Ollama is not running. Please start Ollama first."
        })
    except Exception as e:
        return jsonify({
            "ollama_online": False,
            "model_available": False,
            "models": [],
            "message": f"Unexpected error: {str(e)}"
        })


@app.route("/api/chat", methods=["POST"])
def chat():
    """
    Main chat endpoint. Receives a user message and conversation
    history, then sends it to Ollama's generate API.
    
    Request Body (JSON):
        - message (str): The current user message
        - history (list): List of previous {"role": ..., "content": ...} dicts
    
    Returns:
        JSON object with:
          - response (str): The AI's generated text response
          - error (str, optional): Error message if something goes wrong
    """
    try:
        # Get the JSON data sent from the frontend JavaScript
        data = request.get_json()
        
        if not data or "message" not in data:
            return jsonify({"error": "No message provided"}), 400
        
        user_message = data.get("message", "").strip()
        history = data.get("history", [])  # Previous messages for context
        
        if not user_message:
            return jsonify({"error": "Message cannot be empty"}), 400
        
        # ── Build the prompt with conversation history ──
        # We format the conversation history into a single prompt string
        # Ollama's /api/generate endpoint takes a single `prompt` string
        conversation_context = SYSTEM_PROMPT + "\n\n"
        
        # Add previous messages to give the model conversation context
        for msg in history[-CONTEXT_WINDOW:]:  # Limit to last N messages to avoid token overflow
            role = msg.get("role", "user")
            content = msg.get("content", "")
            if role == "user":
                conversation_context += f"Student: {content}\n"
            elif role == "assistant":
                conversation_context += f"StudyBot: {content}\n"
        
        # Add the current user message
        conversation_context += f"Student: {user_message}\nStudyBot:"
        
        # ── Send the request to Ollama ──
        payload = {
            "model": MODEL_NAME,
            "prompt": conversation_context,
            "stream": False,  # Get the full response at once (not streaming)
            "options": {
                "temperature": TEMPERATURE,   # Controls creativity (0=deterministic, 1=creative)
                "top_p": TOP_P,               # Nucleus sampling for response diversity
                "num_predict": MAX_TOKENS,    # Max tokens to generate in the response
                "stop": ["Student:", "student:", "\nStudent", "\n\nStudent"],  # Stop before generating fake follow-up questions
            }
        }
        
        # POST the request to the locally running Ollama API
        ollama_response = requests.post(
            OLLAMA_API_GENERATE,
            json=payload,
            timeout=OLLAMA_TIMEOUT  # Allow up to 2 minutes for the AI to respond
        )
        
        if ollama_response.status_code == 200:
            result = ollama_response.json()
            ai_text = result.get("response", "").strip()
            
            return jsonify({
                "response": ai_text,
                "model": MODEL_NAME
            })
        else:
            return jsonify({
                "error": f"Ollama API error: {ollama_response.status_code}",
                "details": ollama_response.text
            }), 500
            
    except requests.exceptions.ConnectionError:
        # Ollama service is not running
        return jsonify({
            "error": "Cannot connect to Ollama. Make sure Ollama is running.\nRun 'ollama serve' in a terminal."
        }), 503
        
    except requests.exceptions.Timeout:
        # The model took too long to respond
        return jsonify({
            "error": "The AI took too long to respond. Please try again with a shorter question."
        }), 504
        
    except Exception as e:
        # Catch-all for unexpected errors
        return jsonify({
            "error": f"An unexpected error occurred: {str(e)}"
        }), 500


# ─────────────────────────────────────────────────────────────
#  Entry Point
# ─────────────────────────────────────────────────────────────

if __name__ == "__main__":
    flask_host  = os.getenv("FLASK_HOST", "0.0.0.0")
    flask_port  = int(os.getenv("FLASK_PORT", "5000"))
    flask_debug = os.getenv("FLASK_DEBUG", "True").lower() in ("true", "1", "yes")

    print("=" * 55)
    print("   Student AI Chatbot - Flask Server")
    print("=" * 55)
    print(f"  Model      : {MODEL_NAME}")
    print(f"  Ollama     : {OLLAMA_BASE_URL}")
    print(f"  Temperature: {TEMPERATURE}  |  Top-P: {TOP_P}  |  Max Tokens: {MAX_TOKENS}")
    print(f"  Chat UI    : http://127.0.0.1:{flask_port}")
    print("=" * 55)
    print("  TIP: Make sure Ollama is running before chatting!")
    print(f"  TIP: Run 'ollama pull {MODEL_NAME}' if model is missing.")
    print("=" * 55)

    app.run(debug=flask_debug, host=flask_host, port=flask_port)
