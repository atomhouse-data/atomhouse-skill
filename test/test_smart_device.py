"""Run with the smart-device demo's Python dependencies installed."""
import importlib.util
from pathlib import Path
import unittest
from unittest.mock import Mock, patch

spec = importlib.util.spec_from_file_location(
    "device", Path(__file__).resolve().parents[1] / "skill/scripts/smart-device.py")
device = importlib.util.module_from_spec(spec)
spec.loader.exec_module(device)


class DeviceTests(unittest.TestCase):
    @patch.object(device.time, "monotonic", return_value=0)
    def test_renewal_margin(self, clock):
        self.assertEqual(device.renewal_deadline(3600), 3540)
        with patch.object(device.random, "uniform", return_value=2100) as jitter:
            self.assertEqual(device.renewal_deadline(86400), 84300)
            jitter.assert_called_once_with(1800, 3600)

    @patch.object(device.time, "sleep")
    def test_lost_renewal_response_gets_new_challenge(self, sleep):
        key = Mock()
        key.sign.return_value = b"signature"
        api = Mock(side_effect=[
            device.Expired(),
            {"challenge": "atomhouse:refresh:id:1"}, device.requests.Timeout(),
            {"challenge": "atomhouse:refresh:id:2"},
            {"access_token": "new", "expires_in": 86400}, {"desired": {}},
        ])
        device.run_device(api, "", "id", key, {"access_token": "old", "expires_in": 3600}, True)
        key.sign.assert_called_with(b"atomhouse:refresh:id:2")
        self.assertEqual(api.call_args.args[-1], "new")
        self.assertEqual(sleep.call_count, 2)

    @patch.object(device.time, "sleep")
    def test_bounded_wake_and_revocation(self, sleep):
        api = Mock(side_effect=ConnectionError())
        with self.assertRaises(SystemExit):
            device.run_device(api, "", "id", None, None, True)
        self.assertEqual(api.call_count, 4)
        self.assertEqual(sleep.call_count, 3)
        with self.assertRaises(SystemExit):
            device.check_status(401, 200, False)
        for status in (408, 429, 503):
            with self.assertRaises(ConnectionError):
                device.check_status(status, 200, True)


if __name__ == "__main__":
    unittest.main()
