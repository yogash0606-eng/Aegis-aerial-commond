import unittest

from disaster_ai.perception.damage_classifier import (
    classify_xbd_damage,
    compute_patch_change_metrics,
)


class TestM4Damage(unittest.TestCase):
    def test_pre_post_patch_change_classification(self) -> None:
        w, h = 8, 8
        pre = [(170.0, 165.0, 160.0) for _ in range(w * h)]
        post_clean = [(171.0, 164.0, 161.0) for _ in range(w * h)]
        post_ruined = [
            (40.0, 88.0, 118.0) if i % 2 == 0 else (112.0, 96.0, 84.0)
            for i in range(w * h)
        ]

        m_clean = compute_patch_change_metrics(pre, post_clean, w, h)
        cls_clean, _ = classify_xbd_damage(m_clean)
        self.assertEqual(cls_clean, "no_damage")

        m_ruined = compute_patch_change_metrics(pre, post_ruined, w, h)
        cls_ruined, conf = classify_xbd_damage(m_ruined)
        self.assertIn(cls_ruined, ("major", "destroyed"))
        self.assertGreater(conf, 0.70)


if __name__ == "__main__":
    unittest.main()
