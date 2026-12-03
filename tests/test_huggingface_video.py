import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import requests

from services.huggingface_video import (
    DATASET_VIEWER_ROWS_URL,
    HuggingFaceVideoCatalog,
    HuggingFaceVideoError,
    download_video_to_path,
)


class HuggingFaceVideoCatalogTests(unittest.TestCase):
    def test_lists_video_urls_without_fetching_media(self):
        payload = {
            "dataset": "kishan51/youtube_clipped_videos",
            "config": "default",
            "split": "train",
            "num_rows_total": 42,
            "rows": [
                {
                    "row_idx": 7,
                    "row": {
                        "video": {
                            "src": "https://huggingface.co/datasets/kishan51/youtube_clipped_videos/resolve/abc/clip.mp4"
                        }
                    },
                },
                {
                    "row_idx": 8,
                    "row": {"video": {"src": "https://example.com/clip.mp4"}},
                },
            ],
        }
        response = Mock()
        response.json.return_value = payload

        with patch("services.huggingface_video.requests.get", return_value=response) as get:
            result = HuggingFaceVideoCatalog().list_videos(offset=7, length=2)

        get.assert_called_once_with(
            DATASET_VIEWER_ROWS_URL,
            params={
                "dataset": "kishan51/youtube_clipped_videos",
                "config": "default",
                "split": "train",
                "offset": 7,
                "length": 2,
            },
            timeout=10,
        )
        response.raise_for_status.assert_called_once_with()
        self.assertEqual(result["total"], 42)
        self.assertEqual(
            result["videos"],
            [{
                "id": 7,
                "video_url": "https://huggingface.co/datasets/kishan51/youtube_clipped_videos/resolve/abc/clip.mp4",
            }],
        )

    def test_rejects_invalid_pagination_before_request(self):
        with patch("services.huggingface_video.requests.get") as get:
            with self.assertRaises(ValueError):
                HuggingFaceVideoCatalog().list_videos(offset=-1)
            with self.assertRaises(ValueError):
                HuggingFaceVideoCatalog().list_videos(length=101)

        get.assert_not_called()

    def test_translates_dataset_viewer_request_errors(self):
        with patch(
            "services.huggingface_video.requests.get",
            side_effect=requests.Timeout("timed out"),
        ):
            with self.assertRaises(HuggingFaceVideoError):
                HuggingFaceVideoCatalog().list_videos()

    def test_rejects_unexpected_dataset_viewer_payload(self):
        response = Mock()
        response.json.return_value = {"features": []}

        with patch("services.huggingface_video.requests.get", return_value=response):
            with self.assertRaises(HuggingFaceVideoError):
                HuggingFaceVideoCatalog().list_videos()

    def test_resolves_a_row_id_to_a_validated_video_url(self):
        catalog = HuggingFaceVideoCatalog()
        with patch.object(
            catalog,
            "list_videos",
            return_value={"videos": [{"id": 17, "video_url": "https://huggingface.co/clip.mp4"}]},
        ) as list_videos:
            self.assertEqual(catalog.resolve_video_url(17), "https://huggingface.co/clip.mp4")
        list_videos.assert_called_once_with(offset=17, length=1)

    def test_streams_video_to_disk_and_enforces_size_limit(self):
        response = Mock()
        response.__enter__ = Mock(return_value=response)
        response.__exit__ = Mock(return_value=False)
        response.headers = {"Content-Length": "6"}
        response.iter_content.return_value = [b"abc", b"", b"def"]

        with tempfile.TemporaryDirectory() as directory:
            destination = Path(directory) / "clip.mp4"
            with patch("services.huggingface_video.requests.get", return_value=response) as get:
                written = download_video_to_path(
                    "https://huggingface.co/datasets/example/resolve/main/clip.mp4",
                    destination,
                    max_bytes=6,
                )
            self.assertEqual(written, 6)
            self.assertEqual(destination.read_bytes(), b"abcdef")
            get.assert_called_once_with(
                "https://huggingface.co/datasets/example/resolve/main/clip.mp4",
                stream=True,
                timeout=(10, 120),
            )

        with tempfile.TemporaryDirectory() as directory:
            destination = Path(directory) / "clip.mp4"
            response.headers = {"Content-Length": "7"}
            with patch("services.huggingface_video.requests.get", return_value=response):
                with self.assertRaises(ValueError):
                    download_video_to_path("https://huggingface.co/clip.mp4", destination, max_bytes=6)

    def test_stream_download_rejects_non_huggingface_hosts(self):
        with patch("services.huggingface_video.requests.get") as get:
            with self.assertRaises(ValueError):
                download_video_to_path("https://example.com/clip.mp4", "ignored.mp4")
        get.assert_not_called()


if __name__ == "__main__":
    unittest.main()
