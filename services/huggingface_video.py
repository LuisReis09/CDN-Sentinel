"""Remote catalog access for the Hugging Face video dataset."""

from __future__ import annotations

from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import requests

from services.content_provider import DATASET_REPO_ID


DATASET_VIEWER_ROWS_URL = "https://datasets-server.huggingface.co/rows"
DEFAULT_PAGE_SIZE = 10
MAX_PAGE_SIZE = 100
REQUEST_TIMEOUT_SECONDS = 10
MAX_REMOTE_VIDEO_BYTES = 250 * 1024 * 1024


class HuggingFaceVideoError(RuntimeError):
    """Raised when Hugging Face cannot provide a valid video page."""


def download_video_to_path(
    url: str,
    destination: str | Path,
    *,
    max_bytes: int = MAX_REMOTE_VIDEO_BYTES,
) -> int:
    """Stream an approved Hugging Face media URL to disk with a size limit."""
    parsed = urlparse(url)
    if parsed.scheme != "https" or parsed.hostname != "huggingface.co":
        raise ValueError("a URL do vídeo precisa pertencer ao Hugging Face via HTTPS")
    target = Path(destination)
    try:
        with requests.get(url, stream=True, timeout=(10, 120)) as response:
            response.raise_for_status()
            declared_size = int(response.headers.get("Content-Length", "0") or 0)
            if declared_size > max_bytes:
                raise ValueError(f"o clipe remoto excede o limite de {max_bytes // (1024 * 1024)} MB")
            written = 0
            with target.open("wb") as output:
                for chunk in response.iter_content(chunk_size=1024 * 1024):
                    if not chunk:
                        continue
                    written += len(chunk)
                    if written > max_bytes:
                        raise ValueError(f"o clipe remoto excede o limite de {max_bytes // (1024 * 1024)} MB")
                    output.write(chunk)
            if written == 0:
                raise HuggingFaceVideoError("O Hugging Face retornou um clipe vazio")
            return written
    except requests.RequestException as exc:
        raise HuggingFaceVideoError("Não foi possível baixar o clipe do Hugging Face") from exc


class HuggingFaceVideoCatalog:
    """Fetch video URLs from the Dataset Viewer without fetching media bytes."""

    def __init__(
        self,
        dataset_id: str = DATASET_REPO_ID,
        timeout: float = REQUEST_TIMEOUT_SECONDS,
    ) -> None:
        self._dataset_id = dataset_id
        self._timeout = timeout

    def list_videos(
        self,
        offset: int = 0,
        length: int = DEFAULT_PAGE_SIZE,
    ) -> dict[str, Any]:
        """Return a page of rows with validated Hugging Face video URLs."""
        if offset < 0:
            raise ValueError("offset deve ser maior ou igual a zero")
        if not 1 <= length <= MAX_PAGE_SIZE:
            raise ValueError(f"length deve estar entre 1 e {MAX_PAGE_SIZE}")

        params = {
            "dataset": self._dataset_id,
            "config": "default",
            "split": "train",
            "offset": offset,
            "length": length,
        }
        try:
            response = requests.get(
                DATASET_VIEWER_ROWS_URL,
                params=params,
                timeout=self._timeout,
            )
            response.raise_for_status()
            payload = response.json()
        except (requests.RequestException, ValueError) as exc:
            raise HuggingFaceVideoError(
                "Não foi possível consultar os vídeos no Hugging Face"
            ) from exc

        rows = payload.get("rows") if isinstance(payload, dict) else None
        if not isinstance(rows, list):
            raise HuggingFaceVideoError(
                "Resposta inválida do Hugging Face: rows ausente"
            )

        videos: list[dict[str, Any]] = []
        for item in rows:
            if not isinstance(item, dict):
                continue
            row = item.get("row")
            video = row.get("video") if isinstance(row, dict) else None
            video_url = video.get("src") if isinstance(video, dict) else None
            row_id = item.get("row_idx")
            if (
                not isinstance(row_id, int)
                or not isinstance(video_url, str)
                or not self._is_huggingface_url(video_url)
            ):
                continue
            videos.append({"id": row_id, "video_url": video_url})

        return {
            "dataset": payload.get("dataset", self._dataset_id),
            "config": payload.get("config", "default"),
            "split": payload.get("split", "train"),
            "offset": offset,
            "length": length,
            "total": payload.get("num_rows_total"),
            "videos": videos,
        }

    def resolve_video_url(self, row_id: int) -> str:
        """Resolve one row through the Dataset Viewer, without accepting a URL from callers."""
        if row_id < 0:
            raise ValueError("row_id deve ser maior ou igual a zero")
        page = self.list_videos(offset=row_id, length=1)
        video = next((item for item in page["videos"] if item["id"] == row_id), None)
        if video is None:
            raise HuggingFaceVideoError(f"O clipe {row_id} não foi encontrado no dataset")
        return video["video_url"]

    @staticmethod
    def _is_huggingface_url(value: str) -> bool:
        parsed = urlparse(value)
        return parsed.scheme == "https" and parsed.hostname == "huggingface.co"
