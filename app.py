import json
import sqlite3
import uuid
from contextlib import contextmanager
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from flask import Flask, jsonify, render_template, request

from config import Config
from services.ai import AIServiceError, generate_json


ROOT = Path(__file__).resolve().parent
CHALLENGES = [
    ("five_sentences", "Write five sentences", "Write five sentences about a topic you enjoy."),
    ("five_words", "Learn five new words", "Explore and save five useful vocabulary words."),
    ("conversation", "Complete a conversation", "Have a short conversation with your English tutor."),
    ("grammar", "Correct five grammar mistakes", "Practise grammar with five sentences."),
    ("describe_day", "Describe your day", "Write a few sentences about your day."),
]
SCENARIOS = {
    "Introducing yourself": "You are meeting the student for the first time at a friendly social event.",
    "Talking with friends": "You are the student's friendly peer having a relaxed conversation.",
    "Job interviews": "You are an interviewer conducting a supportive job interview.",
    "College conversations": "You are a fellow college student discussing classes and campus life.",
    "Shopping": "You are a helpful shop assistant helping the student find something.",
    "Travelling": "You are a local travel helper discussing the student's trip.",
    "Ordering food": "You are a friendly restaurant server taking the student's order.",
    "Talking with strangers": "You have just met the student in a polite public setting.",
    "Workplace communication": "You are the student's colleague discussing a practical work topic.",
    "Group discussions": "You are a thoughtful participant in a group discussion.",
}


@contextmanager
def get_db():
    connection = sqlite3.connect(Config.DATABASE_PATH)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    try:
        yield connection
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()


def init_db():
    Path(Config.DATABASE_PATH).parent.mkdir(parents=True, exist_ok=True)
    with get_db() as db:
        db.executescript(
            """
            CREATE TABLE IF NOT EXISTS conversations (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                scenario TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
                role TEXT NOT NULL CHECK(role IN ('user', 'assistant')),
                content TEXT NOT NULL,
                feedback_json TEXT,
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS saved_words (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                word TEXT NOT NULL UNIQUE COLLATE NOCASE,
                meaning TEXT NOT NULL,
                tamil_meaning TEXT,
                example TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS practice_days (
                day TEXT PRIMARY KEY
            );
            CREATE TABLE IF NOT EXISTS grammar_checks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                original TEXT NOT NULL,
                corrected TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS challenge_completions (
                day TEXT NOT NULL,
                challenge_id TEXT NOT NULL,
                completed_at TEXT NOT NULL,
                PRIMARY KEY(day, challenge_id)
            );
            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            INSERT OR IGNORE INTO settings(key, value) VALUES ('level', 'Beginner');
            """
        )


app = Flask(__name__)
app.config.from_object(Config)
init_db()


def utc_now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def json_error(message, status=400):
    return jsonify({"error": message}), status


def request_data():
    data = request.get_json(silent=True)
    return data if isinstance(data, dict) else None


def valid_level(value):
    return value in {"Beginner", "Intermediate", "Advanced"}


def get_level(db):
    row = db.execute("SELECT value FROM settings WHERE key='level'").fetchone()
    return row["value"] if row else "Beginner"


def saved_level():
    with get_db() as db:
        return get_level(db)


def mark_practice(db):
    db.execute("INSERT OR IGNORE INTO practice_days(day) VALUES (?)", (date.today().isoformat(),))


def ask_for_json(task, data, system_instruction):
    try:
        return generate_json(task, data, system_instruction)
    except AIServiceError as exc:
        app.logger.warning("AI request failed: %s", exc)
        raise


def run_chat(data, scenario=None):
    message = data.get("message")
    if not isinstance(message, str) or not message.strip():
        return json_error("Please enter a message.")
    message = message.strip()
    if len(message) > 4000:
        return json_error("Messages must be 4,000 characters or fewer.")

    level = data.get("level")
    if level is not None and not valid_level(level):
        return json_error("Choose Beginner, Intermediate, or Advanced as your English level.")
    conversation_id = data.get("conversation_id")
    if conversation_id is not None and not isinstance(conversation_id, str):
        return json_error("Invalid conversation identifier.")

    with get_db() as db:
        if conversation_id:
            conversation = db.execute(
                "SELECT id, scenario FROM conversations WHERE id=?", (conversation_id,)
            ).fetchone()
            if conversation is None:
                return json_error("That conversation could not be found.", 404)
            scenario = scenario or conversation["scenario"]
        else:
            conversation_id = str(uuid.uuid4())

        recent = []
        if db.execute("SELECT 1 FROM conversations WHERE id=?", (conversation_id,)).fetchone():
            recent = db.execute(
                "SELECT role, content FROM messages WHERE conversation_id=? "
                "ORDER BY id DESC LIMIT 12",
                (conversation_id,),
            ).fetchall()
        history = [{"role": row["role"], "content": row["content"]} for row in reversed(recent)]
        chosen_level = level or get_level(db)

        scenario_instruction = ""
        if scenario:
            scenario_instruction = (
                f"Role-play scenario: {SCENARIOS.get(scenario, scenario)} "
                "Stay in character, keep the exchange realistic, and correct the student gently "
                "without interrupting the natural conversation."
            )
        system = (
            "You are SpeakSmart, a friendly and professional English-speaking tutor. "
            "Always use simple, understandable English and adapt complexity to the student's level. "
            "Be patient, encouraging, practical, and concise. Never embarrass the student. "
            "For every user message return valid JSON with exactly these keys: "
            '"reply" (natural tutor response that also asks a relevant follow-up question), '
            '"correction" (object with "original", "corrected", "explanation", "rule", "example"; '
            'use null if the sentence is already correct), '
            '"improved" (a more natural version or null), '
            '"vocabulary" (object with "word", "meaning", "example" or null). '
            "Correct errors politely; if no correction is needed, say so naturally in the reply. "
            "Keep explanations short. Do not provide Tamil unless explicitly requested. "
            f"Student level: {chosen_level}. {scenario_instruction}"
        )
        payload = {"message": message, "history": history}
        try:
            result = ask_for_json("conversation", payload, system)
        except AIServiceError as exc:
            return json_error(str(exc), exc.status_code)

        if not isinstance(result.get("reply"), str) or not result["reply"].strip():
            return json_error("The tutor returned an incomplete response. Please try again.", 502)
        correction = result.get("correction")
        if correction is not None and not isinstance(correction, dict):
            correction = None
        improved = result.get("improved")
        vocabulary = result.get("vocabulary")
        now = utc_now()

        exists = db.execute("SELECT 1 FROM conversations WHERE id=?", (conversation_id,)).fetchone()
        if not exists:
            title = " ".join(message.split())[:55]
            db.execute(
                "INSERT INTO conversations(id, title, scenario, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
                (conversation_id, title, scenario, now, now),
            )
        db.execute(
            "INSERT INTO messages(conversation_id, role, content, created_at) VALUES (?, 'user', ?, ?)",
            (conversation_id, message, now),
        )
        feedback = {
            "correction": correction,
            "improved": improved if isinstance(improved, str) else None,
            "vocabulary": vocabulary if isinstance(vocabulary, dict) else None,
        }
        db.execute(
            "INSERT INTO messages(conversation_id, role, content, feedback_json, created_at) "
            "VALUES (?, 'assistant', ?, ?, ?)",
            (conversation_id, result["reply"].strip(), json.dumps(feedback), now),
        )
        db.execute("UPDATE conversations SET updated_at=? WHERE id=?", (now, conversation_id))
        mark_practice(db)
        return jsonify(
            {
                "conversation_id": conversation_id,
                "reply": result["reply"].strip(),
                **feedback,
            }
        )


@app.get("/")
def home():
    return render_template("index.html", page="dashboard", scenarios=list(SCENARIOS))


@app.get("/<page>")
def app_page(page):
    pages = {"dashboard", "chat", "grammar", "vocabulary", "improve", "scenarios", "challenges", "progress", "settings"}
    if page not in pages:
        return render_template("index.html", page="dashboard", scenarios=list(SCENARIOS)), 404
    return render_template("index.html", page=page, scenarios=list(SCENARIOS))


@app.post("/api/chat")
def chat():
    data = request_data()
    if data is None:
        return json_error("Send a valid JSON request.")
    return run_chat(data)


@app.post("/api/conversation")
def conversation():
    data = request_data()
    if data is None:
        return json_error("Send a valid JSON request.")
    scenario = data.get("scenario")
    if scenario not in SCENARIOS:
        return json_error("Choose one of the available conversation scenarios.")
    return run_chat(data, scenario=scenario)


@app.post("/api/grammar")
def grammar():
    data = request_data()
    if data is None or not isinstance(data.get("sentence"), str) or not data["sentence"].strip():
        return json_error("Enter a sentence to check.")
    sentence = data["sentence"].strip()
    if len(sentence) > 2000:
        return json_error("Sentences must be 2,000 characters or fewer.")
    level = data.get("level")
    if level is not None and not valid_level(level):
        return json_error("Choose a valid English level.")
    level = level or saved_level()
    system = (
        "You are SpeakSmart, a kind grammar tutor. Reply as valid JSON with keys "
        '"original", "corrected", "explanation", "rule", "example". '
        f"Keep explanations clear, short, and adjusted to the student's {level} level. "
        "If the input is correct, keep corrected equal to original and explain briefly."
    )
    try:
        result = ask_for_json("grammar", {"sentence": sentence, "level": level}, system)
    except AIServiceError as exc:
        return json_error(str(exc), exc.status_code)
    if not all(isinstance(result.get(key), str) for key in ("original", "corrected", "explanation", "rule", "example")):
        return json_error("The tutor returned incomplete grammar feedback. Please try again.", 502)
    if result["corrected"].strip() != result["original"].strip():
        with get_db() as db:
            db.execute(
                "INSERT INTO grammar_checks(original, corrected, created_at) VALUES (?, ?, ?)",
                (result["original"], result["corrected"], utc_now()),
            )
    mark_day()
    return jsonify(result)


@app.post("/api/improve-sentence")
def improve_sentence():
    data = request_data()
    if data is None or not isinstance(data.get("sentence"), str) or not data["sentence"].strip():
        return json_error("Enter a sentence to improve.")
    sentence = data["sentence"].strip()
    if len(sentence) > 2000:
        return json_error("Sentences must be 2,000 characters or fewer.")
    level = data.get("level")
    if level is not None and not valid_level(level):
        return json_error("Choose a valid English level.")
    level = level or saved_level()
    system = (
        "You are SpeakSmart, an English communication coach. Return valid JSON with keys "
        '"original", "corrected", "natural", "professional", "explanation". '
        f"Preserve the intended meaning, adapt vocabulary to the student's {level} level, "
        "and explain the improvements simply."
    )
    try:
        result = ask_for_json("sentence improvement", {"sentence": sentence, "level": level}, system)
    except AIServiceError as exc:
        return json_error(str(exc), exc.status_code)
    if not all(isinstance(result.get(key), str) for key in ("original", "corrected", "natural", "professional", "explanation")):
        return json_error("The tutor returned incomplete sentence suggestions. Please try again.", 502)
    mark_day()
    return jsonify(result)


@app.post("/api/vocabulary")
def vocabulary():
    data = request_data()
    if data is None:
        return json_error("Send a valid JSON request.")
    include_tamil = data.get("include_tamil", False)
    if not isinstance(include_tamil, bool):
        return json_error("include_tamil must be true or false.")
    level = data.get("level")
    if level is not None and not valid_level(level):
        return json_error("Choose a valid English level.")
    level = level or saved_level()
    system = (
        "You are SpeakSmart's vocabulary coach. Return valid JSON with keys "
        '"word", "meaning", "tamil_meaning", "example", "synonyms", "antonyms", "level", '
        '"challenge". Give a useful real-world English word, concise meaning, natural example, '
        "and accurate synonyms/antonyms as arrays. tamil_meaning must be null unless requested. "
        f"Choose a word suitable for a student at {level} level. "
        "The challenge should be one short activity using the word."
    )
    try:
        result = ask_for_json(
            "daily vocabulary", {"include_tamil": include_tamil, "level": level}, system
        )
    except AIServiceError as exc:
        return json_error(str(exc), exc.status_code)
    if not all(isinstance(result.get(key), str) for key in ("word", "meaning", "example", "challenge")):
        return json_error("The tutor returned incomplete vocabulary details. Please try again.", 502)
    mark_day()
    return jsonify(result)


@app.get("/api/vocabulary")
def saved_vocabulary():
    with get_db() as db:
        words = db.execute(
            "SELECT word, meaning, tamil_meaning, example, created_at FROM saved_words ORDER BY created_at DESC"
        ).fetchall()
        return jsonify({"words": [dict(row) for row in words]})


@app.get("/api/history")
def history():
    with get_db() as db:
        conversations = db.execute(
            "SELECT id, title, scenario, created_at, updated_at FROM conversations "
            "ORDER BY updated_at DESC LIMIT 50"
        ).fetchall()
        selected = request.args.get("conversation_id")
        messages = []
        if selected:
            rows = db.execute(
                "SELECT role, content, feedback_json, created_at FROM messages "
                "WHERE conversation_id=? ORDER BY id",
                (selected,),
            ).fetchall()
            messages = [
                {
                    "role": row["role"],
                    "content": row["content"],
                    "feedback": json.loads(row["feedback_json"]) if row["feedback_json"] else None,
                    "created_at": row["created_at"],
                }
                for row in rows
            ]
        return jsonify({"conversations": [dict(row) for row in conversations], "messages": messages})


@app.post("/api/save-word")
def save_word():
    data = request_data()
    if data is None:
        return json_error("Send a valid JSON request.")
    required = ("word", "meaning", "example")
    if any(not isinstance(data.get(key), str) or not data[key].strip() for key in required):
        return json_error("Word, meaning, and example are required.")
    try:
        with get_db() as db:
            db.execute(
                "INSERT INTO saved_words(word, meaning, tamil_meaning, example, created_at) "
                "VALUES (?, ?, ?, ?, ?)",
                (
                    data["word"].strip()[:100],
                    data["meaning"].strip()[:1000],
                    data.get("tamil_meaning") if isinstance(data.get("tamil_meaning"), str) else None,
                    data["example"].strip()[:1000],
                    utc_now(),
                ),
            )
    except sqlite3.IntegrityError:
        return json_error("That word is already in your vocabulary list.", 409)
    return jsonify({"saved": True}), 201


def mark_day():
    with get_db() as db:
        mark_practice(db)


@app.get("/api/challenges")
def challenges():
    today = date.today().isoformat()
    with get_db() as db:
        completed_rows = db.execute(
            "SELECT challenge_id FROM challenge_completions WHERE day=?", (today,)
        ).fetchall()
        completed = {row["challenge_id"] for row in completed_rows}
        return jsonify(
            {
                "date": today,
                "challenges": [
                    {"id": item[0], "title": item[1], "description": item[2], "completed": item[0] in completed}
                    for item in CHALLENGES
                ],
            }
        )


@app.post("/api/challenges/complete")
def complete_challenge():
    data = request_data()
    challenge_id = data.get("challenge_id") if data else None
    if challenge_id not in {item[0] for item in CHALLENGES}:
        return json_error("Choose a valid daily challenge.")
    with get_db() as db:
        db.execute(
            "INSERT OR IGNORE INTO challenge_completions(day, challenge_id, completed_at) VALUES (?, ?, ?)",
            (date.today().isoformat(), challenge_id, utc_now()),
        )
        mark_practice(db)
    return jsonify({"completed": True, "challenge_id": challenge_id})


@app.get("/api/progress")
def progress():
    with get_db() as db:
        conversations = db.execute("SELECT COUNT(*) AS n FROM conversations").fetchone()["n"]
        messages = db.execute("SELECT COUNT(*) AS n FROM messages WHERE role='user'").fetchone()["n"]
        feedback_rows = db.execute(
            "SELECT feedback_json FROM messages WHERE role='assistant' AND feedback_json IS NOT NULL"
        ).fetchall()
        corrections = sum(
            1 for row in feedback_rows
            if isinstance(json.loads(row["feedback_json"]).get("correction"), dict)
        )
        corrections += db.execute("SELECT COUNT(*) AS n FROM grammar_checks").fetchone()["n"]
        words = db.execute("SELECT COUNT(*) AS n FROM saved_words").fetchone()["n"]
        today = date.today()
        days = {
            row["day"]
            for row in db.execute("SELECT day FROM practice_days WHERE day <= ?", (today.isoformat(),)).fetchall()
        }
        streak = 0
        cursor = today
        while cursor.isoformat() in days:
            streak += 1
            cursor -= timedelta(days=1)
        challenge_done = db.execute(
            "SELECT COUNT(*) AS n FROM challenge_completions WHERE day=?", (today.isoformat(),)
        ).fetchone()["n"]
        return jsonify(
            {
                "total_conversations": conversations,
                "total_messages": messages,
                "grammar_corrections": corrections,
                "vocabulary_words": words,
                "streak_days": streak,
                "challenge_completion": round((challenge_done / len(CHALLENGES)) * 100),
                "level": get_level(db),
            }
        )


@app.get("/api/settings")
def settings():
    with get_db() as db:
        return jsonify({"level": get_level(db)})


@app.post("/api/settings")
def save_settings():
    data = request_data()
    level = data.get("level") if data else None
    if not valid_level(level):
        return json_error("Choose Beginner, Intermediate, or Advanced.")
    with get_db() as db:
        db.execute("UPDATE settings SET value=? WHERE key='level'", (level,))
    return jsonify({"level": level})


@app.errorhandler(404)
def not_found(_error):
    if request.path.startswith("/api/"):
        return json_error("API endpoint not found.", 404)
    return render_template("index.html", page="dashboard", scenarios=list(SCENARIOS)), 404


if __name__ == "__main__":
    app.run(host=Config.HOST, port=Config.PORT, debug=Config.DEBUG)
