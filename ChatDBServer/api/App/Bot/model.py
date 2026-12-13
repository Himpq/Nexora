from App.Core.model import Model


class BotModel(Model):
    """Use Bot's own memory when the shared engine rebuilds its system prompt."""

    def _build_effective_system_prompt(self, *args, **kwargs):
        kwargs["include_profile_context"] = False
        return super()._build_effective_system_prompt(*args, **kwargs)
