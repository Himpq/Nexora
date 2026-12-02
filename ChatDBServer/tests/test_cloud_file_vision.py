import io
import json
import os
import shutil
import tempfile
import threading
import unittest
import uuid

from PIL import Image

from App.Storage.file_sandbox import UserFileSandbox
from App.Core.model import Model
from basis.Model.image_input import MAX_EDGE_PX, normalize_image_input
from basis.Tool import ToolResultPresenter


class _VisionAdapter:
    def __init__(self, supported):
        self.supported = supported

    def supports_vision_input(self, model_name):
        return self.supported


class _ImageToolExecutor:
    def __init__(self):
        self.calls = []

    def prepare_cloud_file_image_input(self, file_ref):
        self.calls.append(file_ref)
        return {
            "url": "data:image/png;base64,AAAA",
            "mime": "image/png",
            "name": "chart.png",
            "size": 4,
        }


class CloudFileVisionTest(unittest.TestCase):
    def setUp(self):
        case_dir = os.path.join(tempfile.gettempdir(), f"cloud-file-vision-{uuid.uuid4().hex}")
        os.makedirs(case_dir)
        self.root = case_dir
        self.addCleanup(shutil.rmtree, case_dir, ignore_errors=True)

    def _build_sandbox(self, root, image_bytes):
        sandbox = UserFileSandbox.__new__(UserFileSandbox)
        sandbox.username = "vision-test"
        sandbox.base_dir = root
        sandbox.temp_dir = root
        sandbox.user_dir = root
        sandbox.index_path = os.path.join(root, "file_sandbox.json")
        sandbox._lock = threading.Lock()

        image_path = os.path.join(root, "chart.png")
        with open(image_path, "wb") as f:
            f.write(image_bytes)

        with open(sandbox.index_path, "w", encoding="utf-8") as f:
            json.dump({
                "files": {
                    "chart.png": {
                        "alias": "chart.png",
                        "original_name": "chart.png",
                        "stored_path": "chart.png",
                        "sandbox_path": "vision-test/files/chart.png",
                        "source_ext": ".png",
                        "parser_mode": "image",
                        "size": len(image_bytes),
                    }
                }
            }, f)

        return sandbox

    def _build_model(self, supported, config):
        model = Model.__new__(Model)
        model.provider = "test"
        model.model_name = "test-model"
        model.provider_adapter = _VisionAdapter(supported)
        model.tool_executor = _ImageToolExecutor()
        model._pending_tool_image_inputs = {}
        model._model_vision_input_capability = None
        model.config = config

        return model

    def _image_tool_result(self):
        return json.dumps({
            "success": True,
            "content_type": "image",
            "file": {"mime": "image/png"},
        }, ensure_ascii=False)

    def test_image_read_returns_metadata_without_binary_content(self):
        image_bytes = b"fake-png-content"
        sandbox = self._build_sandbox(self.root, image_bytes)

        payload = sandbox.read_file("chart.png", include_image_metadata=True)

        self.assertTrue(payload["success"])
        self.assertEqual(payload["content_type"], "image")
        self.assertFalse(payload["readable_as_text"])
        self.assertEqual(payload["file"]["mime"], "image/png")
        self.assertNotIn("bytes", payload)
        self.assertNotIn("base64", json.dumps(payload, ensure_ascii=False))

    def test_default_file_read_still_rejects_image_text_reading(self):
        sandbox = self._build_sandbox(self.root, b"fake-png-content")

        with self.assertRaisesRegex(ValueError, "图片文件不支持文本读取"):
            sandbox.read_file("chart.png")

    def test_image_asset_reader_returns_original_bytes_for_internal_delivery(self):
        image_bytes = b"fake-png-content"
        sandbox = self._build_sandbox(self.root, image_bytes)

        asset = sandbox.read_image_asset("chart.png")

        self.assertEqual(asset["mime"], "image/png")
        self.assertEqual(asset["bytes"], image_bytes)

    def test_model_attaches_image_only_when_provider_supports_vision(self):
        model = self._build_model(True, {"models": {}})

        updated = model._prepare_tool_image_attachment(
            "cloud_file_read",
            {"file_path": "chart.png"},
            self._image_tool_result(),
            "call_1",
        )
        payload = json.loads(updated)

        self.assertTrue(payload["image_input"]["attached"])
        self.assertEqual(model.tool_executor.calls, ["chart.png"])
        self.assertIn("call_1", model._pending_tool_image_inputs)
        self.assertNotIn("base64", updated)

    def test_model_does_not_read_image_bytes_for_non_vision_model(self):
        model = self._build_model(False, {"models": {}})

        updated = model._prepare_tool_image_attachment(
            "cloud_file_read",
            {"file_path": "chart.png"},
            self._image_tool_result(),
            "call_1",
        )
        payload = json.loads(updated)

        self.assertFalse(payload["image_input"]["attached"])
        self.assertEqual(model.tool_executor.calls, [])
        self.assertNotIn("call_1", model._pending_tool_image_inputs)

    def test_model_declared_vision_overrides_provider_probe(self):
        model = self._build_model(False, {"models": {"test-model": {"vision": True}}})

        updated = model._prepare_tool_image_attachment(
            "cloud_file_read",
            {"file_path": "chart.png"},
            self._image_tool_result(),
            "call_1",
        )

        self.assertTrue(json.loads(updated)["image_input"]["attached"])
        self.assertEqual(model.tool_executor.calls, ["chart.png"])

    def test_model_declared_text_only_overrides_provider_probe(self):
        model = self._build_model(True, {"models": {"test-model": {"vision": False}}})

        updated = model._prepare_tool_image_attachment(
            "cloud_file_read",
            {"file_path": "chart.png"},
            self._image_tool_result(),
            "call_1",
        )

        self.assertFalse(json.loads(updated)["image_input"]["attached"])
        self.assertEqual(model.tool_executor.calls, [])

    def test_file_read_render_reports_attached_image_input(self):
        presenter = ToolResultPresenter()
        payload = {
            "success": True,
            "mode": "image",
            "content_type": "image",
            "readable_as_text": False,
            "file": {"mime": "image/png", "size": 12},
            "content": "",
            "image_input": {"attached": True, "mime": "image/png", "size": 1024},
        }

        rendered = presenter.render(
            "cloud_file_read",
            {"file_path": "chart.png"},
            json.dumps(payload, ensure_ascii=False),
        )

        self.assertIn("原图已随本轮请求发送给模型", rendered)
        self.assertNotIn("```text", rendered)

    def test_file_read_render_reports_blocked_image_input(self):
        presenter = ToolResultPresenter()
        payload = {
            "success": True,
            "mode": "image",
            "content_type": "image",
            "readable_as_text": False,
            "message": "图片文件已找到，但当前模型不支持图片输入，无法读取图像内容。",
            "file": {"mime": "image/png", "size": 12},
            "content": "",
            "image_input": {"attached": False, "reason": "current_model_does_not_support_vision"},
        }

        rendered = presenter.render(
            "cloud_file_read",
            {"file_path": "chart.png"},
            json.dumps(payload, ensure_ascii=False),
        )

        self.assertIn("当前模型不支持图片输入", rendered)
        self.assertIn("不要根据文件名或元数据推测图片内容", rendered)
        self.assertNotIn("```text", rendered)

    def test_image_input_normalizer_downscales_oversized_photo(self):
        buffer = io.BytesIO()
        Image.new("RGB", (4000, 1200), (18, 64, 128)).save(buffer, format="PNG")
        raw = buffer.getvalue()

        normalized = normalize_image_input("image/png", raw)

        self.assertEqual(normalized.mime, "image/jpeg")
        self.assertEqual(max(normalized.width, normalized.height), MAX_EDGE_PX)
        self.assertEqual(normalized.original_bytes, len(raw))
        self.assertLess(normalized.size, len(raw))

    def test_image_input_normalizer_keeps_small_image_bytes(self):
        buffer = io.BytesIO()
        Image.new("RGB", (64, 64), (200, 40, 40)).save(buffer, format="PNG")
        raw = buffer.getvalue()

        normalized = normalize_image_input("image/png", raw)

        self.assertEqual(normalized.mime, "image/png")
        self.assertEqual(normalized.data, raw)

    def test_image_input_normalizer_applies_exif_orientation_to_jpeg(self):
        buffer = io.BytesIO()
        image = Image.new("RGB", (40, 80), (30, 120, 200))
        exif = Image.Exif()
        exif[274] = 6  # EXIF Orientation: 顺时针旋转 90 度
        image.save(buffer, format="JPEG", exif=exif)
        raw = buffer.getvalue()

        normalized = normalize_image_input("image/jpeg", raw)

        self.assertEqual(normalized.mime, "image/jpeg")
        self.assertEqual((normalized.width, normalized.height), (80, 40))
        self.assertNotEqual(normalized.data, raw)


if __name__ == "__main__":
    unittest.main()
