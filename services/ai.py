import json
import time
import urllib.error
import urllib.request

from config import Config


class AIServiceError(Exception):
    def __init__(self, message, status_code=503):
        super().__init__(message)
        self.status_code = status_code


def _post_json(url, headers, payload):
    request = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={**headers, "Content-Type": "application/json"},
        method="POST",
    )
    for attempt in range(2):
        try:
            with urllib.request.urlopen(request, timeout=45) as response:
                try:
                    return json.loads(response.read().decode("utf-8"))
                except (UnicodeDecodeError, json.JSONDecodeError) as exc:
                    raise AIServiceError("The AI service returned an unreadable response. Please try again.", 502) from exc
        except urllib.error.HTTPError as exc:
            try:
                error_body = json.loads(exc.read().decode("utf-8"))
                provider_message = error_body.get("error", {}).get("message")
            except (UnicodeDecodeError, json.JSONDecodeError, AttributeError):
                provider_message = None
            finally:
                exc.close()
            if exc.code in (401, 403):
                message = (
                    "Gemini denied this request. Check that the key is active, permitted for the Gemini API, "
                    "and that its associated project or service account is authorized."
                    if Config.AI_PROVIDER == "gemini"
                    else "The AI provider rejected the API key. Check your server configuration."
                )
                if provider_message:
                    message = f"{message} Provider details: {provider_message}"
                raise AIServiceError(message) from exc
            if exc.code == 429:
                raise AIServiceError("The AI service is busy or its usage limit was reached. Please try again shortly.", 503) from exc
            if 500 <= exc.code < 600:
                if attempt == 0:
                    time.sleep(1)
                    continue
                raise AIServiceError(
                    f"The AI service is temporarily unavailable (HTTP {exc.code}). Please try again shortly.",
                    503,
                ) from exc
            message = f"The AI service rejected the request (HTTP {exc.code})."
            if provider_message:
                message = f"{message} Provider details: {provider_message[:300]}"
            raise AIServiceError(message, 502) from exc
        except (urllib.error.URLError, TimeoutError) as exc:
            if attempt == 0:
                time.sleep(1)
                continue
            reason = exc.reason if isinstance(exc, urllib.error.URLError) else exc
            if isinstance(reason, TimeoutError):
                message = "The AI service took too long to respond. Please try again."
            else:
                message = "Could not reach the AI service. Check your connection and try again."
            raise AIServiceError(message, 502) from exc


def _extract_json(text):
    text = text.strip()
    if text.startswith("```"):
        text = text.split("\n", 1)[-1]
        if text.endswith("```"):
            text = text[:-3]
        text = text.strip()
    try:
        result = json.loads(text)
    except json.JSONDecodeError as exc:
        raise AIServiceError("The AI service returned an unreadable response. Please try again.", 502) from exc
    if not isinstance(result, dict):
        raise AIServiceError("The AI service returned an unexpected response. Please try again.", 502)
    return result


def generate_json(task, data, system_instruction):
    provider = Config.AI_PROVIDER
    history = data.get("history", [])
    task_data = {key: value for key, value in data.items() if key != "history"}
    if provider == "openai":
        if not Config.OPENAI_API_KEY:
            raise AIServiceError("AI is not configured. Add OPENAI_API_KEY to your .env file and restart the app.")
        prompt = (
            f"Task: {task}\nInput data: {json.dumps(task_data, ensure_ascii=False)}\n"
            "Return only a JSON object."
        )
        messages = [{"role": "system", "content": system_instruction}]
        if isinstance(history, list):
            messages.extend(
                {"role": item["role"], "content": item["content"]}
                for item in history[-12:]
                if isinstance(item, dict)
                and item.get("role") in ("user", "assistant")
                and isinstance(item.get("content"), str)
            )
        messages.append({"role": "user", "content": prompt})
        result = _post_json(
            "https://api.openai.com/v1/chat/completions",
            {"Authorization": f"Bearer {Config.OPENAI_API_KEY}"},
            {
                "model": Config.OPENAI_MODEL,
                "response_format": {"type": "json_object"},
                "messages": messages,
            },
        )
        try:
            content = result["choices"][0]["message"]["content"]
        except (KeyError, IndexError, TypeError) as exc:
            raise AIServiceError("The AI service returned an unexpected response. Please try again.", 502) from exc
        return _extract_json(content)
    if provider != "gemini":
        raise AIServiceError("AI_PROVIDER must be set to either 'gemini' or 'openai'.")
    if not Config.GEMINI_API_KEY:
        raise AIServiceError("AI is not configured. Add GEMINI_API_KEY to your .env file and restart the app.")

    prompt = (
        f"Task: {task}\nInput data: {json.dumps(task_data, ensure_ascii=False)}\n"
        "Return only a JSON object."
    )
    contents = []
    if isinstance(history, list):
        contents.extend(
            {
                "role": "model" if item["role"] == "assistant" else "user",
                "parts": [{"text": item["content"]}],
            }
            for item in history[-12:]
            if isinstance(item, dict)
            and item.get("role") in ("user", "assistant")
            and isinstance(item.get("content"), str)
        )
    contents.append({"role": "user", "parts": [{"text": prompt}]})
    result = _post_json(
        f"https://generativelanguage.googleapis.com/v1beta/models/{Config.GEMINI_MODEL}:generateContent",
        {"x-goog-api-key": Config.GEMINI_API_KEY},
        {
            "system_instruction": {"parts": [{"text": system_instruction}]},
            "contents": contents,
            "generationConfig": {
                "responseMimeType": "application/json",
                "temperature": 0.7,
                "maxOutputTokens": 512,
            },
        },
    )
    try:
        content = result["candidates"][0]["content"]["parts"][0]["text"]
    except (KeyError, IndexError, TypeError) as exc:
        raise AIServiceError("The AI service returned an unexpected response. Please try again.", 502) from exc
    return _extract_json(content)
