import hashlib
import importlib.util
import json
import sys
import tempfile
import types
import unittest
from pathlib import Path
from types import SimpleNamespace

from PIL import Image


ROOT = Path(__file__).resolve().parents[1]


def module(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    result = importlib.util.module_from_spec(spec)
    sys.modules[name] = result
    spec.loader.exec_module(result)
    return result


def has_image_part(messages):
    for message in messages:
        content = message.get("content")

        if isinstance(content, list):
            for part in content:
                if isinstance(part, dict) and part.get("type") == "image_url":
                    return True

    return False


class Executor:
    def __init__(self, images):
        self.images = images

    def list_tools_llm_format(self):
        return [{
            "type": "function",
            "function": {
                "name": "local_file_read",
                "parameters": {
                    "type": "object",
                    "properties": {"path": {"type": "string"}},
                    "required": ["path"],
                },
            },
        }]

    def execute(self, tool_name, args, context):
        path = Path(str(args.get("path") or ""))
        sha256_value = self.images[str(path)]

        return {
            "success": True,
            "result": {
                "success": True,
                "content_type": "image",
                "path": str(path),
                "mime": "image/png",
                "size": path.stat().st_size,
                "sha256": sha256_value,
            },
        }


class SingleFailureProvider:
    def __init__(self, image_path, provider_error):
        self.image_path = image_path
        self.provider_error = provider_error
        self.config = SimpleNamespace(
            name="test",
            model="test-model",
            context_window=128000,
            max_tokens=4096,
        )
        self.calls = []
        self.image_flags = []

    def stream_chat(self, messages, **kwargs):
        self.calls.append(messages)
        self.image_flags.append(has_image_part(messages))

        if len(self.calls) == 1:
            yield {
                "type": "tool_call",
                "index": 0,
                "id": "call_a",
                "name": "local_file_read",
                "arguments_delta": json.dumps({"path": str(self.image_path)}),
            }
            yield {"type": "finish", "finish_reason": "tool_calls"}
            return

        if len(self.calls) == 2:
            raise self.provider_error(
                "Provider HTTP 400: invalid_request_error：model does not support image input"
            )

        yield {"type": "content", "delta": "无法读取图片，已按服务商错误处理"}
        yield {"type": "finish", "finish_reason": "stop"}

    def cancel(self):
        pass


class TwoRoundProvider:
    def __init__(self, first_image, second_image, provider_error):
        self.first_image = first_image
        self.second_image = second_image
        self.provider_error = provider_error
        self.config = SimpleNamespace(
            name="test",
            model="test-model",
            context_window=128000,
            max_tokens=4096,
        )
        self.calls = []
        self.image_flags = []

    def stream_chat(self, messages, **kwargs):
        self.calls.append(messages)
        self.image_flags.append(has_image_part(messages))

        if len(self.calls) == 1:
            yield self._tool_call("call_a", self.first_image)
            yield {"type": "finish", "finish_reason": "tool_calls"}
            return

        if len(self.calls) == 2:
            yield self._tool_call("call_b", self.second_image)
            yield {"type": "finish", "finish_reason": "tool_calls"}
            return

        if len(self.calls) == 3:
            raise self.provider_error("Provider HTTP 400: image input rejected")

        yield {"type": "content", "delta": "第一张图仍然保留"}
        yield {"type": "finish", "finish_reason": "stop"}

    @staticmethod
    def _tool_call(call_id, image_path):
        return {
            "type": "tool_call",
            "index": 0,
            "id": call_id,
            "name": "local_file_read",
            "arguments_delta": json.dumps({"path": str(image_path)}),
        }

    def cancel(self):
        pass


class ImageFallbackTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.saved_modules = dict(sys.modules)
        package = types.ModuleType("test_model")
        package.__path__ = [str(ROOT / "model")]
        sys.modules["test_model"] = package
        core = types.ModuleType("core.config")
        core.get_app_root = lambda: Path(self.temp.name)
        core.get_bundle_root = lambda: Path(self.temp.name) / "bundle"
        core.config = {}
        sys.modules["core.config"] = core
        local = types.ModuleType("local")
        local.ToolExecutor = object
        local.build_default_executor = lambda *args, **kwargs: None
        sys.modules["local"] = local
        path_guard = types.ModuleType("local.PathGuard")
        path_guard.grant_temporary_permission = lambda *args, **kwargs: None
        sys.modules["local.PathGuard"] = path_guard
        self.provider_module = module("test_model.Provider", ROOT / "model/Provider.py")
        self.store_module = module("test_model.ConversationStore", ROOT / "model/ConversationStore.py")
        module("test_model.ContextManager", ROOT / "model/ContextManager.py")
        self.agent_module = module("test_model.AgentLoop", ROOT / "model/AgentLoop.py")
        self.agent_module.evaluate_tool_call = lambda *args, **kwargs: {
            "decision": "allow",
            "mode": "auto",
            "call": {"tool_name": "local_file_read", "operation": "read"},
        }
        self.store = self.store_module.ConversationStore()
        self.cid = self.store.create(title="Existing conversation")["conversation_id"]

    def tearDown(self):
        for name in set(sys.modules) - set(self.saved_modules):
            del sys.modules[name]
        sys.modules.update(self.saved_modules)
        self.temp.cleanup()

    def make_image(self, name, size, color):
        path = Path(self.temp.name) / name
        Image.new("RGB", size, color).save(path)
        return path, hashlib.sha256(path.read_bytes()).hexdigest()

    def build_loop(self, provider, executor):
        return self.agent_module.AgentLoop(provider, executor, self.store)

    def tool_message(self, call_id):
        for message in self.store.get(self.cid)["messages"]:
            if (
                str(message.get("role") or "") == "tool"
                and str(message.get("tool_call_id") or "") == call_id
            ):
                return message

        return None

    def test_provider_error_rolls_back_only_the_pending_image(self):
        image_path, sha256_value = self.make_image("screen.png", (20, 10), (10, 20, 30))
        provider = SingleFailureProvider(image_path, self.provider_module.ProviderError)
        executor = Executor({str(image_path): sha256_value})
        loop = self.build_loop(provider, executor)

        events = list(loop.stream_send(self.cid, "读图", system_prompt="system"))

        self.assertEqual(provider.image_flags, [False, True, False])
        tool_message = self.tool_message("call_a")
        self.assertIn("Image Input: 发送失败", tool_message["content"])
        self.assertIn("model does not support image input", tool_message["content"])
        self.assertFalse((tool_message.get("metadata") or {}).get("image_inputs"))
        self.assertTrue(any(
            event.get("type") == "content" and "无法读取图片" in event.get("content", "")
            for event in events
        ))
        self.assertFalse(any(event.get("type") == "error" for event in events))

    def test_rolled_back_image_does_not_remove_an_earlier_round_image(self):
        first_path, first_sha = self.make_image("first.png", (20, 10), (1, 2, 3))
        second_path, second_sha = self.make_image("second.png", (30, 10), (4, 5, 6))
        provider = TwoRoundProvider(first_path, second_path, self.provider_module.ProviderError)
        executor = Executor({
            str(first_path): first_sha,
            str(second_path): second_sha,
        })
        loop = self.build_loop(provider, executor)

        events = list(loop.stream_send(self.cid, "读两张图", system_prompt="system"))

        self.assertEqual(provider.image_flags, [False, True, True, True])
        self.assertEqual(
            self.agent_module.count_image_parts(provider.calls[-1]),
            1,
        )
        first_message = self.tool_message("call_a")
        second_message = self.tool_message("call_b")
        self.assertTrue((first_message.get("metadata") or {}).get("image_inputs"))
        self.assertFalse((second_message.get("metadata") or {}).get("image_inputs"))
        self.assertIn("Image Input: 发送失败", second_message["content"])
        self.assertTrue(any(
            event.get("type") == "content" and "第一张图仍然保留" in event.get("content", "")
            for event in events
        ))


if __name__ == "__main__":
    unittest.main()
