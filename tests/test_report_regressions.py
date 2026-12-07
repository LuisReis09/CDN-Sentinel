import tempfile
import unittest
import io
import os
from pathlib import Path
from unittest.mock import Mock, patch

from models.entities import Client, SimulationState
from node_app import CDNNode
from repositories.in_memory import NodeRepository, SimulationRepository
from services.client_activity_service import ClientActivityService
from services.watermark_service import WatermarkService
from services.watermark_registry import WatermarkRegistry
from tests import test_management


class ReportRegressions(unittest.TestCase):
    def test_scale_limit_matches_supported_configuration(self):
        from config import SimulationConfig
        self.assertEqual(SimulationConfig.from_payload({'num_clients': 5000}).num_clients, 5000)
        with self.assertRaises(ValueError):
            SimulationConfig.from_payload({'num_clients': 5001})

    def test_invalid_upload_does_not_expose_server_paths(self):
        from app import create_app
        with patch('app.load_project_env'), patch.dict(os.environ, {
            'SUPABASE_URL': '', 'SUPABASE_SECRET_KEY': '',
            'CDN_AUTH_MODE': 'local', 'CDN_BIND_HOST': '127.0.0.1',
        }):
            app = create_app()
        with self.assertLogs(app.logger, level='ERROR'):
            response = app.test_client().post('/api/security/watermark/detect',
                data={'file': (io.BytesIO(b'not a video'), 'invalid.mp4')},
                content_type='multipart/form-data')
        self.assertEqual(response.status_code, 400)
        body = response.get_json()
        self.assertEqual(body['status'], 'INCONCLUSIVE')
        for detail in ('ffprobe', 'Users', 'cdn-detect-', 'Command'):
            self.assertNotIn(detail, body['error'])

    def test_reconciliation_survives_seen_gossip_and_repeated_rounds(self):
        with tempfile.TemporaryDirectory() as temporary:
            node = CDNNode.__new__(CDNNode)
            node.server_id = 'cdn-new'
            node.repository = NodeRepository()
            node.watermark_service = WatermarkService('reconciliation-test', WatermarkRegistry(Path(temporary) / 'ledger.sqlite3'))
            token, claim = node.watermark_service.issue('client-1', 'cdn-old', 0)
            entry = {'client_id': 'client-1', 'watermark_server_id': 'cdn-old', 'proof_token': token, 'proof_signature': claim.signature}
            node.repository.mark_message_seen(f'reconcile-client-1-{claim.signature}')
            for _ in range(3):
                self.assertEqual(node.reconcile_blacklist([entry])['accepted'], ['client-1'])
                self.assertEqual(node.repository.blacklist(), [entry])
            self.assertTrue(node.reconcile_blacklist([{**entry, 'client_id': 'forged'}])['rejected'])
            self.assertEqual(node.repository.blacklist(), [])

    def test_resume_continues_absolute_activity_clock(self):
        repo = SimulationRepository()
        repo.replace(SimulationState(initialized=True, lifecycle='running', activity_tick=90))
        service = ClientActivityService(repo, Mock())
        service._advance_virtual_clients = Mock()
        service._emit_server_communications = Mock()
        for expected in (91, 92):
            service._stop_event = Mock()
            service._stop_event.wait.side_effect = [False, True]
            service._run()
            self.assertEqual(repo.state_ref().activity_tick, expected)
            self.assertEqual(service._advance_virtual_clients.call_args.args[2], expected)

    def test_checkpoint_checks_availability_and_interval_before_copying(self):
        persistence = Mock(enabled=False)
        repo = SimulationRepository(persistence)
        with patch.object(repo, 'snapshot', side_effect=AssertionError('unnecessary copy')):
            repo.append_event({'type': 'test'})
        persistence.checkpoint.assert_not_called()
        persistence.enabled = True
        with patch('repositories.in_memory.time.monotonic', return_value=10):
            for _ in range(5):
                repo.append_event({'type': 'test'})
        self.assertEqual(persistence.checkpoint.call_count, 1)

    def test_client_summary_does_not_copy_histories(self):
        repo = SimulationRepository()
        client = Client('client', 0, 0, 'Test', watch_history=[{'video_id': 'a'}])
        repo.add_client(client)
        sample = repo.client_sample(include_history=False)
        self.assertEqual(sample[0].watch_history, [])
        self.assertEqual(repo.get_client('client').watch_history, [{'video_id': 'a'}])
        sample[0].city = 'Changed'
        self.assertEqual(repo.get_client('client').city, 'Test')


class ManagementReportRegressions(unittest.TestCase):
    def setUp(self):
        fixture = test_management.ManagementSimulationTests()
        fixture.setUp()
        self.engine = fixture.engine
        self.repository = fixture.repository

    def test_pending_price_change_blocks_second_submission(self):
        payload = {'action_type': 'price_adjustment', 'parameters': {'monthly_price_usd': 30}}
        self.engine.apply_action(payload)
        with self.assertRaisesRegex(ValueError, 'pendente'):
            self.engine.apply_action(payload)

    def test_preview_matches_actual_cost(self):
        payload = {'action_type': 'vertical_scale', 'parameters': {'server_id': 'cdn-01', 'tier': 'enterprise'}}
        preview = self.engine.preview_action(payload)
        action = self.engine.apply_action(payload)['action']
        self.assertEqual(preview['recurring_delta_usd'], 500)
        self.assertEqual(preview['investment_usd'], action['investment_usd'])
        self.assertEqual(preview['recurring_delta_usd'], action['recurring_delta_usd'])

    def test_final_day_evaluates_every_goal_and_pauses(self):
        state = self.engine._state
        state.day = 30
        state.sla_compliance_pct = 100
        state.customer_satisfaction = 90
        state.monthly_margin_pct = 20
        self.engine._evaluate_objective()
        self.assertEqual(state.result, 'won')
        self.assertTrue(self.repository.state_ref().paused)
        self.assertEqual(self.engine.tick()['day'], 30)
        with self.assertRaises(RuntimeError):
            self.engine.pause(False)
        state.result = None
        state.monthly_margin_pct = -1
        self.engine._evaluate_objective()
        self.assertEqual(state.result, 'lost')

    def test_economics_are_preserved_in_archive(self):
        self.repository.state_ref().management = self.engine.snapshot()
        archived = self.repository.archive_current()
        self.assertEqual(archived['management']['cash_balance_usd'], self.engine.snapshot()['cash_balance_usd'])
