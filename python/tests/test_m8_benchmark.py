import unittest

from disaster_ai.perception.benchmark_edge import (
    detect_runtime_capabilities,
    run_edge_benchmark,
)


class TestM8Benchmark(unittest.TestCase):
    def test_runtime_capability_probe_succeeds(self) -> None:
        caps = detect_runtime_capabilities()
        self.assertIn("active_backend", caps)
        self.assertIn("cuda_available", caps)
        self.assertIsInstance(caps["cuda_available"], bool)

    def test_edge_benchmark_measures_all_strides_without_error(self) -> None:
        report = run_edge_benchmark(num_frames=60, strides=[1, 2, 4])
        self.assertEqual(report["benchmark_kind"], "SYNTHETIC_STREAM_HOST_MEASURED")
        strides = report["strides"]
        self.assertEqual([s["frame_stride"] for s in strides], [1, 2, 4])
        self.assertEqual(strides[0]["processed_frames"], 60)
        self.assertEqual(strides[1]["processed_frames"], 30)
        self.assertEqual(strides[2]["processed_frames"], 15)
        for s in strides:
            self.assertGreater(s["total_elapsed_ms"], 0.0)
            self.assertGreater(s["effective_stream_fps"], 0.0)
            self.assertGreaterEqual(s["unique_tracks"], 6)


if __name__ == "__main__":
    unittest.main()
