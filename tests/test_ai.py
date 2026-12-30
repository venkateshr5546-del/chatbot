import io
import unittest
import urllib.error
from unittest.mock import MagicMock, patch

from services.ai import AIServiceError, _post_json


class PostJsonTests(unittest.TestCase):
    def test_retries_after_temporary_connection_error(self):
        response = MagicMock()
        response.__enter__.return_value = response
        response.read.return_value = b'{"ok": true}'
        with (
            patch(
                "services.ai.urllib.request.urlopen",
                side_effect=[urllib.error.URLError("temporary failure"), response],
            ) as urlopen,
            patch("services.ai.time.sleep"),
        ):
            result = _post_json("https://example.test", {}, {})

        self.assertEqual(result, {"ok": True})
        self.assertEqual(urlopen.call_count, 2)

    def test_retries_after_temporary_provider_error(self):
        response = MagicMock()
        response.__enter__.return_value = response
        response.read.return_value = b'{"ok": true}'
        provider_error = urllib.error.HTTPError(
            "https://example.test",
            503,
            "Unavailable",
            {},
            io.BytesIO(b'{"error": {"message": "temporary overload"}}'),
        )
        with (
            patch(
                "services.ai.urllib.request.urlopen",
                side_effect=[provider_error, response],
            ) as urlopen,
            patch("services.ai.time.sleep"),
        ):
            result = _post_json("https://example.test", {}, {})

        self.assertEqual(result, {"ok": True})
        self.assertEqual(urlopen.call_count, 2)

    def test_reports_timeout_after_one_retry(self):
        with (
            patch(
                "services.ai.urllib.request.urlopen",
                side_effect=TimeoutError("timed out"),
            ) as urlopen,
            patch("services.ai.time.sleep"),
        ):
            with self.assertRaises(AIServiceError) as error:
                _post_json("https://example.test", {}, {})

        self.assertIn("too long to respond", str(error.exception))
        self.assertEqual(urlopen.call_count, 2)

    def test_reports_provider_details_for_non_transient_rejection(self):
        provider_error = urllib.error.HTTPError(
            "https://example.test",
            400,
            "Bad Request",
            {},
            io.BytesIO(b'{"error": {"message": "invalid request"}}'),
        )
        with patch(
            "services.ai.urllib.request.urlopen",
            side_effect=provider_error,
        ) as urlopen:
            with self.assertRaises(AIServiceError) as error:
                _post_json("https://example.test", {}, {})

        self.assertIn("HTTP 400", str(error.exception))
        self.assertIn("invalid request", str(error.exception))
        self.assertEqual(urlopen.call_count, 1)


if __name__ == "__main__":
    unittest.main()
