# Sahayak AI: Project Review & System Architecture

## 🎯 1. High-Level Project Overview
**Sahayak AI** is an intelligent, AI-powered teaching assistant designed to help educators and students. At its core, the system takes heavy educational materials (like textbook PDFs), processes them, and uses Artificial Intelligence to break them down into digestible chunks. It can automatically detect chapters, translate content, and generate useful study materials like **summaries, quizzes, and worksheets**.

Think of it as a digital teaching assistant: you hand it a textbook, and it hands you back a structured curriculum with quizzes and lesson plans.

---

## 🎨 2. Frontend Architecture (The User Interface)
**The face of the application where teachers and students interact.**
- **Core Framework:** React.js
- **Styling:** Tailwind CSS (for rapid, modern, and responsive UI design).
- **Routing:** React Router (handles navigation between different pages like uploading books, viewing chapters, or taking quizzes).
- **Key Features:** 
  - **PDF Integration (`react-pdf`, `pdfjs-dist`):** Allows users to read and interact with textbooks directly within the browser without needing external software.
  - **Localization (`i18next`):** Multilingual support to ensure the app can be used by people who speak different languages (crucial for rural or diverse educational settings).
  - **State Management:** Handled via standard React hooks.

*Easiest Explanation:* The frontend is a fast, multilingual website where a user can seamlessly upload a PDF, click a button to generate a quiz, and view everything cleanly on their screen.

---

## ⚙️ 3. Backend Architecture (The Brains)
**The engine that processes PDFs, talks to the AI, and manages data.**
- **Core Framework:** FastAPI (Python)
- **Server:** Uvicorn (A lightning-fast ASGI web server).
- **AI Integration:** Connects to powerful Large Language Models (LLMs) via the Groq API (using the OpenAI SDK standard) to perform complex reasoning tasks like summarization and quiz generation.
- **Key Features:**
  - **PDF Processing Engine:** Extracts text, Table of Contents (TOC), and splits large PDFs into manageable chapter-sized files.
  - **RESTful API:** Structured beautifully into domains (e.g., `/api/v1/textbooks`, `/api/v1/chapters`).
  - **AI Prompting Pipeline:** Takes raw textbook text, wraps it in highly specific prompts, and sends it to the AI model to reliably return structured JSON data (like multiple-choice questions).

*Easiest Explanation:* The backend acts as a smart middleman. It takes the PDF from the user, reads the text, sends the text to an AI brain (Groq/OpenAI) asking "Make a quiz out of this", and then sends the generated quiz back to the frontend.

---

## 🗄️ 4. Database Architecture (The Memory)
**Where all the textbooks, chapters, and generated materials are stored.**
- **Database Engine:** SQLite (`teaching_assistant.db`)
- **Structure:** Relational Database.
- **Why SQLite?:** It is file-based and requires zero configuration. This makes it incredibly easy to set up, perfect for local development, and easily portable without needing a heavy background service like PostgreSQL or MySQL.
- **What it stores:**
  - Textbook metadata (Title, Author, Total Pages).
  - Chapter records (Chapter Name, Start Page, End Page).
  - Relationships (Linking a generated Quiz specifically to Chapter 1 of Textbook A).

*Easiest Explanation:* It's a structured filing cabinet stored in a single file on the computer. It remembers which chapters belong to which books, so the AI doesn't have to re-read the book every time you open the app.

---

## 🎓 5. Viva / External Examiner Questions (With Answers)

If you are presenting this project, an examiner will test your understanding of *why* you chose certain technologies and *how* the system works.

**Q1: Why did you choose FastAPI for the backend instead of Django, Flask, or Express/Node.js?**
> **Answer:** FastAPI is inherently asynchronous, which is critical for an AI application. When we send a request to the AI model (Groq/OpenAI), the network call takes time. FastAPI handles these asynchronous I/O bound tasks extremely efficiently without blocking the server. Additionally, it auto-generates our API documentation (Swagger UI), saving massive development time.

**Q2: How does the system handle large PDFs without crashing?**
> **Answer:** Instead of sending a massive 500-page PDF directly to the AI (which would exceed token limits and cause errors), our system extracts the Table of Contents, splits the PDF into smaller, distinct chapter files, and processes them one by one. The AI only reads the specific chapter it needs.

**Q3: Why are you using SQLite? Isn't it meant for small applications? Will it scale?**
> **Answer:** SQLite was chosen for rapid prototyping, simplicity, and ease of deployment. Since this application currently serves local instances for educators, concurrent write-heavy traffic isn't an issue. However, because we use a standard ORM, migrating to PostgreSQL in the future for a cloud-based, multi-user SaaS deployment requires changing just a single line of code (the `DATABASE_URL`).

**Q4: How do you guarantee the AI doesn't just invent fake information (Hallucination) when generating quizzes?**
> **Answer:** We mitigate hallucination through "Context-Grounding". When we prompt the AI to create a quiz, we don't just ask "Create a quiz about Algebra." We extract the literal text from the PDF chapter and send it to the AI, instructing it: *"Generate a quiz based STRICTLY on the provided text."* 

**Q5: What happens if the AI API key fails or the Groq API goes down?**
> **Answer:** The application is built with error handling layers. The FastAPI backend catches connection/authentication exceptions and surfaces a clean `HTTP 500` error to the frontend, which then displays a user-friendly message rather than crashing the application. 

**Q6: What role does Tailwind CSS play in your frontend?**
> **Answer:** Tailwind CSS is a utility-first framework that allowed us to style components directly within our React files. It eliminated the need to maintain huge, messy CSS files, ensured a consistent design system (colors, spacing), and automatically stripped unused CSS for faster load times.
