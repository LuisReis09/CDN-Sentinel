"""The Studio stream must expose real progress before its final result."""

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

from app import create_app
from services.forensic_investigation_service import ForensicInvestigationService
from services.watermark_demo_service import _studio_recovery
from services.watermark_registry import WatermarkRegistry
from services.watermark_service import WatermarkService
from utils.image_watermark import visual_marker


class ForensicStreamTests(unittest.TestCase):
    def test_stages_arrive_before_final_result(self):
        app = create_app()
        controller = app.extensions["cdn_controller"]

        def run_forensic(payload, on_progress):
            self.assertEqual(payload["algorithm"], "qim3")
            on_progress("source", {"video_id": "demo"})
            on_progress("media", {"video_variants": {"watermarked": "/api/demo.mp4"}})
            return {"pipeline": "CDNWM4"}

        with patch.object(controller.watermark_demo_service, "run_forensic", side_effect=run_forensic):
            response = app.test_client().post(
                "/api/security/watermark/demo/forensic/stream",
                json={"algorithm": "qim3"},
                buffered=False,
            )
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.mimetype, "application/x-ndjson")
            events = [json.loads(chunk) for chunk in response.response]
            self.assertEqual([event["type"] for event in events], ["stage", "stage", "result"])
            self.assertEqual(events[0]["stage"], "source")
            self.assertEqual(events[1]["stage"], "media")
            self.assertEqual(events[2]["data"]["pipeline"], "CDNWM4")

    def test_issuer_claim_is_not_misreported_as_recovered_claim(self):
        issued = {"client_id": "client-a"}
        candidate = _studio_recovery("001122334455", issued, {"status": "CANDIDATE", "forensic_status": "CANDIDATE", "marker": "aabbccddeeff"})
        self.assertIsNone(candidate["claim"])
        self.assertEqual(candidate["verdict"]["status"], "UNVERIFIED")
        self.assertFalse(candidate["verdict"]["marker_matches_issued"])
        verified = _studio_recovery("001122334455", issued, {"status": "CANDIDATE", "forensic_status": "VALID", "marker": "001122334455", "claim": {**issued, "signature": "verified-hmac"}})
        self.assertEqual(verified["claim"]["client_id"], issued["client_id"])
        self.assertEqual(verified["verdict"]["status"], "MATCH")

    def test_short_studio_clip_retries_only_with_independent_ledger_check(self):
        service = Mock()
        service.secret_key = "test-secret"
        claim = {"content_id": "demo", "client_id": "viewer", "session_id": "session", "watermark_id": "wm"}
        service.detect_forensic_video.side_effect = [
            {"status": "INCONCLUSIVE", "forensic_status": "INCONCLUSIVE"},
            {"status": "CANDIDATE", "forensic_status": "VALID", "marker": "001122334455", "claim": claim},
        ]
        with tempfile.TemporaryDirectory() as directory:
            media = Path(directory) / "clip.mp4"
            media.write_bytes(b"test-media")
            investigator = ForensicInvestigationService(service)
            with patch.object(investigator._catalog, "resolve_asset", return_value=(media, "video/mp4")), patch(
                "services.forensic_investigation_service.match_claimed_content", return_value={"status": "MATCH"}
            ):
                result = investigator.investigate_video(media, algorithm="qim3", studio_recovery=True)
        self.assertEqual(result["decision"], "PENDING_REVIEW")
        self.assertTrue(result["evidence"]["studio_recovery"]["retry_adopted"])
        self.assertEqual(service.detect_forensic_video.call_count, 2)
        self.assertEqual(service.detect_forensic_video.call_args_list[1].kwargs["sample_interval_seconds"], 0.25)
        self.assertTrue(service.detect_forensic_video.call_args_list[1].kwargs["qim3_soft_decode"])
        self.assertTrue(service.detect_forensic_video.call_args_list[1].kwargs["allow_weak_exact_ledger"])

    def test_weak_signal_needs_exact_signed_ledger_marker(self):
        with tempfile.TemporaryDirectory() as directory:
            service = WatermarkService("independent-test-secret", WatermarkRegistry(Path(directory) / "ledger.sqlite3"))
            token, _claim = service.issue_forensic_claim(client_id="viewer", server_id="origin", content_id="demo",
                                                         algorithm_id="dct-qim-v3")
            issued_marker = visual_marker(token)
            visual = {"status": "INCONCLUSIVE", "marker": issued_marker, "ecc_status": "CORRECTED",
                      "sync_confidence": 1.0, "confidence": 0.12, "frame_support": 0.25}
            with patch("services.watermark_service.detect_video", return_value=visual):
                standard = service.detect_forensic_video("unused.mp4", algorithm="qim3")
                recovered = service.detect_forensic_video("unused.mp4", algorithm="qim3", allow_weak_exact_ledger=True)
            self.assertEqual(standard["forensic_status"], "INCONCLUSIVE")
            self.assertEqual(recovered["forensic_status"], "VALID")
            self.assertEqual(recovered["raw_status"], "INCONCLUSIVE")
            self.assertEqual(recovered["claim"]["client_id"], "viewer")
            wrong = {**visual, "marker": "000000000000" if issued_marker != "000000000000" else "ffffffffffff"}
            with patch("services.watermark_service.detect_video", return_value=wrong):
                rejected = service.detect_forensic_video("unused.mp4", algorithm="qim3", allow_weak_exact_ledger=True)
            self.assertNotEqual(rejected["forensic_status"], "VALID")


if __name__ == "__main__":
    unittest.main()
