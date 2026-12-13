from typing import Any


DISABLED_MODEL_STATUSES = {
    'disabled',
    'off',
    'stopped',
    'quota_disabled',
    'quota_exhausted',
    'archived',
}


def _normalize_model_status_text(raw_status: Any) -> str:
    status = str(raw_status or 'normal').strip().lower()
    if not status:
        return 'normal'

    alias = {
        'enable': 'normal',
        'enabled': 'normal',
        'normal': 'normal',
        'active': 'normal',
        'ok': 'normal',
        'on': 'normal',
        'disable': 'disabled',
        'disabled': 'disabled',
        'off': 'off',
        'stopped': 'stopped',
        'stop': 'stopped',
        'quota-disabled': 'quota_disabled',
        'quota disabled': 'quota_disabled',
        'quota_exhausted': 'quota_exhausted',
        'quota exhausted': 'quota_exhausted',
        'ban': 'disabled',
        'banned': 'disabled',
        'forbidden': 'disabled',
        'inactive': 'disabled',
        '禁用': 'disabled',
        '停用': 'disabled',
        '关闭': 'off',
        '已关闭': 'off',
        '停止': 'stopped',
        '已停用': 'disabled',
        '已禁用': 'disabled',
    }
    return alias.get(status, status)


def _is_model_disabled_status(raw_status: Any) -> bool:
    return _normalize_model_status_text(raw_status) in DISABLED_MODEL_STATUSES


def _is_model_disabled_entry(model_info: Any) -> bool:
    info = model_info if isinstance(model_info, dict) else {}
    return _is_model_disabled_status(info.get('status', 'normal'))
