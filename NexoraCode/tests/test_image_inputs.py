import importlib.util
import json
import sys
import tempfile
import types
import unittest
from pathlib import Path

from PIL import Image


ROOT = Path(__file__).resolve().parents[1]


def load_module(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


class ImageInputTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.image_inputs = load_module("test_image_inputs", ROOT / "model/ImageInputs.py")
        self.image_file = load_module("test_image_file", ROOT / "local/tools/ImageFile.py")
        self.encoder = self.image_inputs.LocalImageEncoder()

    def tearDown(self):
        self.temp.cleanup()
        sys.modules.pop("test_image_inputs", None)
        sys.modules.pop("test_image_file", None)

    def write_image(self, name, size, fmt="PNG", mode="RGB"):
        path = self.root / name
        color = (10, 20, 30) if mode == "RGB" else (10, 20, 30, 128)
        Image.new(mode, size, color).save(path, format=fmt)
        return path

    def test_detect_image_mime_uses_magic_not_extension(self):
        png_path = self.write_image("screen.png", (20, 10))
        text_path = self.root / "fake.png"
        text_path.write_text("not an image", encoding="utf-8")

        self.assertEqual(self.image_file.detect_image_mime(png_path), "image/png")
        self.assertEqual(self.image_file.detect_image_mime(text_path), "")

    def test_small_png_is_passed_through_without_reencode(self):
        png_path = self.write_image("screen.png", (20, 10))
        attachment = self.encoder.encode(str(png_path))

        self.assertEqual(attachment.mime, "image/png")
        self.assertEqual((attachment.width, attachment.height), (20, 10))
        self.assertEqual(attachment.size, png_path.stat().st_size)
        self.assertTrue(attachment.data_url.startswith("data:image/png;base64,"))

    def test_same_file_produces_identical_data_url(self):
        png_path = self.write_image("screen.png", (20, 10))

        first = self.encoder.encode(str(png_path))
        second = self.encoder.encode(str(png_path))

        self.assertEqual(first.data_url, second.data_url)

    def test_large_image_is_scaled_and_compressed(self):
        bmp_path = self.write_image("large.bmp", (3000, 1200), fmt="BMP")
        attachment = self.encoder.encode(str(bmp_path))

        self.assertLessEqual(max(attachment.width, attachment.height), 1568)
        self.assertLessEqual(attachment.size, self.image_inputs.MAX_IMAGE_BYTES)
        self.assertIn(attachment.mime, {"image/png", "image/jpeg"})

    def test_changed_file_is_rejected_when_sha_mismatches(self):
        png_path = self.write_image("screen.png", (20, 10))

        with self.assertRaisesRegex(ValueError, "已修改"):
            self.encoder.encode(str(png_path), expected_sha256="0" * 64)

    def test_materializer_reuses_encoded_attachment(self):
        png_path = self.write_image("screen.png", (20, 10))
        materializer = self.image_inputs.ImageMaterializer()

        first = materializer.prepare(str(png_path))
        second = materializer.prepare(str(png_path))

        self.assertIs(first, second)
        self.assertTrue(materializer.materialize(first.to_metadata())[0].startswith("data:image/png;base64,"))

    def test_missing_file_returns_error_instead_of_raising(self):
        materializer = self.image_inputs.ImageMaterializer()
        data_url, error = materializer.materialize({
            "path": str(self.root / "missing.png"),
            "sha256": "0" * 64,
        })

        self.assertEqual(data_url, "")
        self.assertIn("无法访问", error)

    def test_image_budget_skips_image_that_would_exceed_limit(self):
        first_path = self.write_image("first.png", (20, 10))
        second_path = self.write_image("second.png", (20, 10))
        materializer = self.image_inputs.ImageMaterializer()
        first = materializer.prepare(str(first_path)).to_metadata()
        second = materializer.prepare(str(second_path)).to_metadata()

        message, used = self.image_inputs.build_user_message(
            [first, second],
            materializer,
            max_bytes=first["size"],
        )

        self.assertEqual(used, first["size"])
        self.assertEqual(
            sum(1 for part in message["content"] if part.get("type") == "image_url"),
            1,
        )
        self.assertIn("超过上限", message["content"][0]["text"])

    def test_token_estimator_masks_image_payload(self):
        token_estimator = load_module("test_token_estimator", ROOT / "model/TokenEstimator.py")
        payload = {
            "messages": [{
                "role": "user",
                "content": [
                    {"type": "text", "text": "看图"},
                    {"type": "image_url", "image_url": {"url": "data:image/png;base64," + "A" * 200000}},
                ],
            }]
        }

        masked, image_count = token_estimator.TokenEstimator.mask_data_image_urls(
            json.dumps(payload, ensure_ascii=False)
        )

        self.assertEqual(image_count, 1)
        self.assertIn("omitted", masked)
        self.assertLess(token_estimator.TokenEstimator.count(payload), 5000)
        sys.modules.pop("test_token_estimator", None)


if __name__ == "__main__":
    unittest.main()
