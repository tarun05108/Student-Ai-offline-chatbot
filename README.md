# 🎓 Student AI Chatbot

> An **offline AI chatbot** for students, powered by **Llama 3** (via Ollama) and built with **Python Flask**.
> Designed as a college mini-project to demonstrate local LLM integration with a modern web interface.

---

## 📸 Features

- 💬 **ChatGPT-like Interface** — Modern responsive chat UI with dark glassmorphism design
- 🤖 **Llama 3 Powered** — Uses Meta's Llama 3 model running locally via Ollama
- 📡 **100% Offline** — Works entirely without internet after initial model download
- 🎓 **Academic Focus** — Optimized system prompt for student academic questions
- ⌨️ **Typing Animation** — Shows a loading indicator while the AI generates a response
- 📝 **Markdown Support** — Renders code blocks, lists, and bold text from AI responses
- 📋 **Copy Code Buttons** — One-click copy for AI-generated code snippets
- 🟢 **Live Status Indicator** — Shows whether Ollama is online/offline in real-time
- 📱 **Responsive Design** — Works on desktop, tablet, and mobile screens
- 💡 **Quick Prompts** — One-click topic chips for common academic subjects

---

## 🗂️ Project Structure

```
student-ai-chatbot/
│
├── app.py                  ← Flask backend server (main entry point)
├── requirements.txt        ← Python package dependencies
├── README.md               ← This file
│
├── templates/
│   └── index.html          ← Chat interface HTML (rendered by Flask)
│
└── static/
    ├── css/
    │   └── style.css       ← All styles (glassmorphism, animations, responsive)
    └── js/
        └── main.js         ← Chat logic, markdown parser, API calls
```

### How It Works (Architecture Overview)

```
Student (Browser)
       │
       │  HTTP Request (fetch API)
       ▼
Flask Server (app.py :5000)
       │
       │  HTTP Request (requests library)
       ▼
Ollama Local API (:11434)
       │
       │  Llama 3 Model inference
       ▼
  AI Response → Flask → Browser → Rendered in Chat UI
```

---

## ⚙️ Prerequisites

You need the following installed on your computer:

| Tool | Version | Download |
|------|---------|----------|
| Python | 3.8 or higher | https://www.python.org/downloads/ |
| Ollama | Latest | https://ollama.com/download |

---

## 🚀 Installation & Setup

### Step 1: Install Ollama

1. Visit **https://ollama.com/download**
2. Download and install Ollama for your operating system
3. After installation, open a terminal/command prompt and verify:
   ```bash
   ollama --version
   ```

### Step 2: Download the Llama 3 Model

This step requires an internet connection (only once). The model is ~4.7 GB.

```bash
ollama pull llama3.2:3b
```

Wait for the download to complete. After this, the chatbot runs **completely offline**.

### Step 3: Clone or Download This Project

If you downloaded the ZIP, extract it to a folder of your choice.

### Step 4: Install Python Dependencies

Open a terminal in the project folder and run:

```bash
pip install -r requirements.txt
```

This installs:
- **Flask** — The web framework for our backend server
- **requests** — Used to make API calls to Ollama

---

## ▶️ Running the Chatbot

### Step 1: Start Ollama

In a terminal window, start the Ollama server:

```bash
ollama serve
```

Keep this terminal open. Ollama must be running for the chatbot to work.

### Step 2: Start the Flask Server

Open a **new** terminal window in the project folder and run:

```bash
python app.py
```

You should see output like:
```
=======================================================
   Student AI Chatbot - Flask Server
=======================================================
  Model    : llama3.2:3b
  Ollama   : http://localhost:11434
  Chat UI  : http://127.0.0.1:5000
=======================================================
```

### Step 3: Open the Chatbot

Open your web browser and go to:

```
http://127.0.0.1:5000
```

The chatbot is ready to use! 🎉

---

## 🔌 API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/` | Serves the chat interface |
| `GET` | `/api/status` | Checks if Ollama is running and model is available |
| `POST` | `/api/chat` | Sends a message and returns the AI response |

### `/api/chat` Request Format

```json
{
  "message": "Explain Newton's laws of motion",
  "history": [
    { "role": "user", "content": "Hello" },
    { "role": "assistant", "content": "Hi there! How can I help you study today?" }
  ]
}
```

### `/api/chat` Response Format

```json
{
  "response": "Newton's three laws of motion are...",
  "model": "llama3.2:3b"
}
```

---

## 🛠️ Troubleshooting

### ❌ "Cannot connect to Ollama"
- Make sure you ran `ollama serve` in a separate terminal.
- Check that Ollama is running on port `11434` (default).

### ❌ "Model 'llama3.2:3b' not found"
- Run `ollama pull llama3.2:3b` to download the model.
- This requires internet (only once). After download, it works offline.

### ❌ "Module not found" errors
- Run `pip install -r requirements.txt` again.
- Make sure you're using Python 3.8+.

### ❌ Port 5000 already in use
- Change the port in `app.py`: find `port=5000` and change to `port=5001`.
- Then access the app at `http://127.0.0.1:5001`.

---

## 📚 Key Concepts (For Project Report)

### 1. Flask (Backend Framework)
Flask is a lightweight Python web framework used to create web servers. In this project, it:
- Serves the HTML chat interface to the browser
- Provides API endpoints that the frontend JavaScript calls
- Acts as a middleware between the browser and Ollama

### 2. Ollama (Local AI Runtime)
Ollama is a tool that lets you run large language models locally on your computer. It:
- Downloads and manages AI model files
- Exposes a REST API (similar to OpenAI's API) for generating text
- Runs entirely offline after the model is downloaded

### 3. Llama 3 (AI Model)
Llama 3 is an open-source large language model created by Meta AI. It:
- Is capable of understanding and generating natural language
- Can answer academic questions, write code, and explain concepts
- Runs locally so no data is sent to external servers

### 4. REST API Communication
The frontend JavaScript uses the `fetch()` API to send HTTP POST requests to Flask.
Flask then forwards the request to Ollama's local API and returns the AI's response.

### 5. Conversation History
The chatbot maintains context by sending previous messages along with each new request.
This lets the AI understand follow-up questions (e.g., "Can you explain that more?").

---

## 👨‍💻 Technologies Used

| Category | Technology |
|----------|-----------|
| Backend | Python 3.10, Flask 3.x |
| AI Runtime | Ollama |
| AI Model | Meta Llama 3 (8B parameters) |
| Frontend | HTML5, CSS3, Vanilla JavaScript |
| Design | Glassmorphism, CSS Animations |
| API Protocol | REST / JSON |

---

## 📄 License

This project is created for **educational purposes** as a college mini-project demonstration.
The Llama 3 model is subject to [Meta's Llama 3 Community License](https://llama.meta.com/llama3/license/).
