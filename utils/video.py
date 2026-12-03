from __future__ import annotations

import base64
import hashlib
import io
import os
import re
import subprocess
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
from pathlib import Path
from typing import Tuple

from services.content_provider import DatasetContentProvider, default_content_id
from utils.video_watermark import VIDEO_STRENGTH, embed_video, transcode_video, probe_video_limits
from utils.qim_watermark import qim_detection_map
from PIL import Image
from utils.image_watermark import (
    ADAPTIVE_MASK_FLOOR,
    CARRIER_CANONICAL_SIZE,
    CODED_DATA_BITS,
    DATA_BITS,
    DATA_REPETITIONS,
    SYNC_BITS,
    SYNC_REPETITIONS,
    visual_marker,
)


MEDIA_ROOT = Path(__file__).resolve().parents[1] / "data" / "media"
GENERATED_ROOT = MEDIA_ROOT / "generated"
VISUAL_WATERMARK_VERSION = "independent-v10-adaptive-perceptual-spread-48bit-secded"
VISUAL_WATERMARK_ALGORITHM = "adaptive-spread"
VIDEO_CATALOG = (
    ("bigbuckbunny", "Big Buck Bunny · clipe real", "bigbuckbunny.mp4"),
    ("cdn_sentinel_demo", "CDN-Sentinel demo · original", "cdn-sentinel-demo-original.mp4"),
    ("cdn_sentinel_demo_watermarked", "CDN-Sentinel demo · luminância watermark", "cdn-sentinel-demo-watermarked.mp4"),
    ("cdn_sentinel_demo_difference", "CDN-Sentinel demo · diferença amplificada", "cdn-sentinel-demo-difference.mp4"),
    ("bikes", "Bikes", "bikes.mp4"),
    ("carphone_pristine", "Carphone · original", "carphone_pristine.mp4"),
    ("carphone_distorted", "Carphone · variante", "carphone_distorted.mp4"),
)
_SAFE_GENERATED_ID = re.compile(r"^[a-f0-9]{16}$")


@lru_cache(maxsize=1)
def _dataset_root() -> Path:
    """Resolve the optional local scikit-video dataset directory."""
    from skvideo.datasets import bigbuckbunny

    return Path(bigbuckbunny()).parent


def list_video_examples() -> list[dict[str, str]]:
    """Return valid local MP4 examples, including downloaded dataset clips."""
    return [dict(item) for item in _cached_video_examples(
        os.getenv("CDN_DATASET_ROOT", ""),
        os.getenv("USE_BIGBUCKBUNNY_DATASET", "0"),
        int(time.monotonic() // 30),
    )]


@lru_cache(maxsize=8)
def _cached_video_examples(dataset_root: str, include_scikit: str, refresh_window: int) -> tuple[dict[str, str], ...]:
    del dataset_root, include_scikit, refresh_window
    examples: list[dict[str, str]] = []
    for video_id, label, filename in VIDEO_CATALOG[:4]:
        path = MEDIA_ROOT / filename
        if path.is_file():
            examples.append(
                {
                    "video_id": video_id,
                    "label": label,
                    "filename": filename,
                    "content_type": "video/mp4",
                    "source": "Big Buck Bunny real · Blender Foundation / CC-BY-3.0"
                    if video_id == "bigbuckbunny"
                    else "versioned-local-demo",
                    "resolution": "1280x720" if video_id == "bigbuckbunny" else "320x180",
                    "size_bytes": str(path.stat().st_size),
                }
            )
    if os.getenv("USE_BIGBUCKBUNNY_DATASET", "0") == "1":
        try:
            root = _dataset_root()
        except (ImportError, OSError, TypeError):
            root = None
        if root:
            examples.extend(
                {
                    "video_id": video_id,
                    "label": label,
                    "filename": filename,
                    "content_type": "video/mp4",
                    "source": "scikit-video-local",
                }
                for video_id, label, filename in VIDEO_CATALOG[4:]
                if (root / filename).is_file()
            )
    dataset_provider = DatasetContentProvider()
    for item in dataset_provider.list_catalog():
        relative_path = item.content_id.removeprefix("youtube_clipped_videos/")
        path = dataset_provider.root / relative_path
        content_type = item.content_type
        examples.append(
            {
                "video_id": item.content_id,
                "label": item.title,
                "filename": path.relative_to(dataset_provider.root).as_posix(),
                "content_type": content_type,
                "source": item.source,
                "resolution": "dataset",
                "size_bytes": str(path.stat().st_size),
            }
        )
    return tuple(examples)


def choose_video_example(exclude_video_id: str | None = None) -> dict[str, str]:
    """Choose a deterministic local example, preferring the downloaded dataset."""
    examples = list_video_examples()
    if not examples:
        raise FileNotFoundError("nenhum vídeo MP4 local está disponível")
    dataset_examples = [
        item for item in examples if item["source"] == "kishan51/youtube_clipped_videos"
    ]
    if dataset_examples:
        candidates = [item for item in dataset_examples if item["video_id"] != exclude_video_id]
        if candidates:
            return candidates[0]
    preferred = next((item for item in examples if item["video_id"] == "bigbuckbunny"), None)
    if preferred and preferred["video_id"] != exclude_video_id:
        return preferred
    candidates = [item for item in examples if item["video_id"] != exclude_video_id] or examples
    return candidates[0]


def _generated_variant_path(generated_id: str, variant: str) -> Path:
    if not _SAFE_GENERATED_ID.fullmatch(generated_id):
        raise ValueError("identificador de variante gerada inválido")
    if variant not in {"original", "control", "watermarked", "residual", "difference", "detection_map"}:
        raise ValueError("variante gerada inválida")
    path = GENERATED_ROOT / f"{generated_id}-{variant}.{'png' if variant == 'detection_map' else 'mp4'}"
    if not path.is_file():
        raise FileNotFoundError(f"variante gerada não encontrada: {generated_id}/{variant}")
    if variant == "difference" and not _difference_is_valid(path):
        raise FileNotFoundError(f"variante de diferença inválida: {generated_id}; execute a demonstração novamente")
    return path


def get_video_asset(
    video_id: str | None = None,
    variant: str = "original",
    generated_id: str | None = None,
) -> tuple[Path, str]:
    """Resolve a named MP4 asset and MIME type without allowing path traversal."""
    video_id = video_id or default_content_id()
    if generated_id:
        return _generated_variant_path(generated_id, variant), "image/png" if variant == "detection_map" else "video/mp4"
    dataset_provider = DatasetContentProvider()
    if dataset_provider.supports(video_id):
        return dataset_provider.resolve_asset(video_id)
    aliases = {
        "original": default_content_id(),
        "watermarked": "cdn_sentinel_demo_watermarked",
        "difference": "cdn_sentinel_demo_difference",
    }
    selected_id = aliases.get(video_id, video_id)
    if video_id == "cdn_sentinel_demo" and variant in {"watermarked", "difference"}:
        selected_id = f"cdn_sentinel_demo_{variant}"
    examples = {item["video_id"]: item for item in list_video_examples()}
    selected = examples.get(selected_id)
    if selected is None:
        raise ValueError(f"exemplo de vídeo inválido: {selected_id}")
    path = MEDIA_ROOT / selected["filename"]
    if selected["source"] == "scikit-video-local":
        path = _dataset_root() / selected["filename"]
    elif selected["source"] == "kishan51/youtube_clipped_videos":
        path, _ = dataset_provider.resolve_asset(selected_id)
    if not path.is_file():
        raise FileNotFoundError(f"vídeo não encontrado: {selected_id}")
    return path, selected["content_type"]


def _probe_dimensions(path: Path) -> tuple[int, int]:
    result = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=s=x:p=0", str(path)],
        check=True,
        capture_output=True,
        text=True,
    )
    width, height = result.stdout.strip().split("x", 1)
    return int(width), int(height)


def _difference_is_valid(path: Path) -> bool:
    """Reject stale/buggy cached difference videos that render as a white card."""
    try:
        frame = subprocess.run(
            ["ffmpeg", "-v", "error", "-i", str(path), "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "gray", "pipe:1"],
            check=True,
            capture_output=True,
        ).stdout
    except (OSError, subprocess.CalledProcessError):
        return False
    if not frame:
        return False
    average = sum(frame) / len(frame)
    return average < 128 and max(frame) - min(frame) >= 8


def generate_visual_variants(video_id: str, token: str, secret_key: str | None = None) -> str:
    """Create cached MP4 variants with the keyed visual marker embedded in frames."""
    source, _ = get_video_asset(video_id, "original")
    generated_id = hashlib.sha256(
        f"{VISUAL_WATERMARK_VERSION}:{VISUAL_WATERMARK_ALGORITHM}:{VIDEO_STRENGTH}:"
        f"{ADAPTIVE_MASK_FLOOR}:{CARRIER_CANONICAL_SIZE}:{DATA_BITS}:{SYNC_BITS}:{SYNC_REPETITIONS}:{DATA_REPETITIONS}:{CODED_DATA_BITS}:"
        f"diagnostic-lut8:{source}:{source.stat().st_mtime_ns}:{token}".encode()
    ).hexdigest()[:16]
    watermarked = GENERATED_ROOT / f"{generated_id}-watermarked.mp4"
    difference = GENERATED_ROOT / f"{generated_id}-difference.mp4"
    if watermarked.is_file() and difference.is_file() and _difference_is_valid(difference):
        return generated_id

    GENERATED_ROOT.mkdir(parents=True, exist_ok=True)
    partial_watermarked = watermarked.with_suffix(".part.mp4")
    partial_difference = difference.with_suffix(".part.mp4")
    partial_control = watermarked.with_suffix(".control.part.mp4")
    try:
        embed_video(
            source,
            partial_watermarked,
            token,
            secret_key or os.getenv("CDN_SECRET_KEY", "local-development-secret"),
            strength=VIDEO_STRENGTH,
            adaptive=True,
            algorithm=VISUAL_WATERMARK_ALGORITHM,
        )
        transcode_video(source, partial_control, crf=24, preset="veryfast")
        subprocess.run(
            [
                "ffmpeg", "-y", "-loglevel", "error", "-i", str(partial_control), "-i", str(partial_watermarked),
                "-filter_complex", "[1:v][0:v]blend=all_mode=difference,format=gray,lut=y=val*8[diff]",
                "-map", "[diff]", "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-movflags", "+faststart", str(partial_difference),
            ],
            check=True,
            capture_output=True,
        )
        if not _difference_is_valid(partial_difference):
            raise RuntimeError("a diferença visual gerada ficou saturada; variante descartada")
        partial_watermarked.replace(watermarked)
        partial_difference.replace(difference)
    finally:
        for partial in (partial_watermarked, partial_difference, partial_control):
            if partial.exists():
                partial.unlink()
    return generated_id


def generate_forensic_variants(video_id: str, token: str, secret_key: str, algorithm: str) -> str:
    """Create synchronized diagnostic assets from a real CDNWM4 embedding.

    The residual is captured before H.264 inside embed_video. The difference
    compares separately encoded control and marked streams. Both displays
    apply an 8x gain and are diagnostics, not source media.
    """
    if algorithm not in {"qim2", "qim3"}:
        raise ValueError("algoritmo QIM desconhecido")
    source, _ = get_video_asset(video_id, "original")
    if probe_video_limits(source)["duration_seconds"] < 3:
        raise ValueError("o Studio forense requer ao menos 3 s para conferir o conteudo")
    generated_id = hashlib.sha256(
        f"CDNWM4-studio-v2:{algorithm}:{source.resolve()}:{source.stat().st_mtime_ns}:{token}".encode()
    ).hexdigest()[:16]
    variants = ("original", "control", "watermarked", "residual", "difference", "detection_map")
    if all((GENERATED_ROOT / f"{generated_id}-{variant}.{'png' if variant == 'detection_map' else 'mp4'}").is_file() for variant in variants):
        return generated_id
    GENERATED_ROOT.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="forensic-studio-", dir=GENERATED_ROOT) as temporary:
        root = Path(temporary)
        clip = root / "original.mp4"
        control = root / "control.mp4"
        marked = root / "watermarked.mp4"
        residual = root / "residual.mp4"
        difference = root / "difference.mp4"
        detection_map = root / "detection_map.png"
        source_fps = probe_video_limits(source)["fps"]
        subprocess.run(
            ["ffmpeg", "-y", "-v", "error", "-i", str(source), "-t", "4", "-map", "0:v:0", "-map", "0:a?",
             "-vf", f"fps={source_fps:.6f}", "-c:v", "libx264", "-preset", "veryfast", "-crf", "24", "-pix_fmt", "yuv420p", "-c:a", "aac", str(clip)],
            check=True, capture_output=True, timeout=180,
        )
        # Both outputs read the same normalized source and write distinct
        # files. Run the FFmpeg control transcode alongside frame embedding.
        with ThreadPoolExecutor(max_workers=2, thread_name_prefix="studio-encode") as executor:
            control_job = executor.submit(transcode_video, clip, control, crf=24, preset="veryfast")
            marked_job = executor.submit(
                embed_video, clip, marked, token, secret_key,
                algorithm=algorithm, diagnostic_residual_path=residual,
            )
            control_job.result()
            marked_job.result()
        subprocess.run(
            ["ffmpeg", "-y", "-v", "error", "-i", str(control), "-i", str(marked),
             "-filter_complex", "[0:v]format=gbrp[a];[1:v]format=gbrp[b];[a][b]blend=all_expr='min(255,abs(A-B)*8)'[diff]",
             "-map", "[diff]", "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", str(difference)],
            check=True, capture_output=True, timeout=180,
        )
        frame = subprocess.run(
            ["ffmpeg", "-v", "error", "-i", str(marked), "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "pipe:1"],
            check=True, capture_output=True, timeout=30,
        ).stdout
        with Image.open(io.BytesIO(frame)) as image:
            qim_detection_map(image, secret_key, visual_marker(token),
                              version="v3" if algorithm == "qim3" else "v2").save(detection_map)
        if not _difference_is_valid(difference):
            raise RuntimeError("a diferenca apos codec nao tem variacao visual valida")
        for variant in variants:
            source_file = root / f"{variant}.{'png' if variant == 'detection_map' else 'mp4'}"
            source_file.replace(GENERATED_ROOT / f"{generated_id}-{variant}{source_file.suffix}")
    return generated_id


def video_frame_timestamps(path: Path) -> list[float]:
    """Decode presentation timestamps for Studio alignment checks."""
    result = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "frame=best_effort_timestamp_time",
         "-of", "csv=p=0", str(path)],
        check=True, capture_output=True, text=True, timeout=30,
    )
    return [float(line.split(",", 1)[0]) for line in result.stdout.splitlines() if line.split(",", 1)[0].strip()]


def get_video_chunk(chunk_number: int = 0, video_id: str | None = None) -> Tuple[bytes, str]:
    """Legacy whole-asset compatibility for chunk zero only.

    Temporal segments are served by the HLS path; returning the same whole MP4
    for every chunk number would silently misrepresent the delivery contract.
    """
    if chunk_number != 0:
        raise ValueError("legacy whole-asset route has no temporal chunks; use HLS")
    return get_video_asset_bytes(video_id)


def get_video_asset_bytes(video_id: str | None = None) -> Tuple[bytes, str]:
    """Read a complete local asset for the explicitly legacy demo."""
    path, content_type = get_video_asset(video_id, "original")
    return path.read_bytes(), content_type


def encode_payload(payload: bytes) -> str:
    return base64.b64encode(payload).decode("ascii")


def extract_watermark_token(encoded_payload: str) -> str:
    """Extract the forensic prefix from a Base64 encoded leaked chunk."""
    raw = base64.b64decode(encoded_payload.encode("ascii"), validate=True)
    token = raw.split(b"\n", 1)[0].decode("utf-8")
    if not token.startswith(("CDNWM1.", "CDNWM2.", "CDNWM3.")):
        raise ValueError("chunk não contém prefixo de watermark")
    return token
