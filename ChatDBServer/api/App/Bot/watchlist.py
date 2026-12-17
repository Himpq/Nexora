"""Watchlist module for continuous content monitoring.

Users can ask Bot to watch specific topics (e.g., "帮我盯一下某个项目的稳定版").
The module reuses the existing Exa provider, checks for substantive changes,
and notifies the user only when something genuinely new appears.
"""
import json
import logging
from urllib.parse import urlsplit

from App.Bot import service


LOG = logging.getLogger(__name__)

class WatchlistChecker:
    """Check watchlist entries for substantive changes using Exa search."""

    def __init__(self, store):
        self.store = store

    def check_due(self, users):
        """Check all due watchlist entries across all accounts."""
        entries = self.store.due_watchlist()

        for entry in entries:

            if entry["owner"] not in users:
                continue

            try:
                self._check_entry(entry)
            except Exception as error:
                self.store.defer_watch_check(entry)
                LOG.error("Watchlist check failed id=%s error_type=%s", entry["id"], type(error).__name__)

    def _check_entry(self, entry):
        """Check a single watchlist entry for new results.

        Exa results don't provide version_tag or key_facts fields.
        Use snippet + highlights as content fingerprint (key_facts),
        and published_date as version_tag for change detection.
        """
        owner = entry["owner"]
        keywords = entry["keywords"]

        results = self._search_exa(owner, keywords, entry.get("source_filter"))
        excluded = (entry.get("exclude_filter") or "").casefold()
        records = []

        for result in results:
            url = result.get("url", "")
            title = result.get("title", "")
            facts = self._build_content_fingerprint(result)

            if urlsplit(url).scheme not in ("http", "https"):
                continue

            if excluded and excluded in f"{url} {title} {facts}".casefold():
                continue

            records.append((title, url, result.get("published_date"), facts))

        self.store.record_watch_check(entry, records)

    @staticmethod
    def _build_content_fingerprint(result):
        """Build a content fingerprint from Exa snippet and highlights.

        This serves as key_facts for change detection: if the same URL
        returns different snippet/highlights next time, it's a genuine update.
        """
        parts = []

        snippet = result.get("snippet", "")
        if snippet:
            parts.append(snippet)

        highlights = result.get("highlights", [])
        if highlights:
            parts.extend(highlights)

        return " ".join(" | ".join(parts).split())[:1000] if parts else None

    def _search_exa(self, owner, query, source_filter=None):
        """Use the existing Exa provider to search for content."""
        model = service.create_model(owner, "You are a search assistant.", "chat")
        search_args = {"query": query, "num_results": 6}

        if source_filter:
            search_args["include_domains"] = [source_filter]

        payload = json.loads(model.tool_executor.handlers["exa_web_search"](search_args))

        if not payload.get("success"):
            raise RuntimeError("Exa watch search failed")

        return payload["results"]


class WatchlistNotifier:
    """Generate and deliver notifications for new watchlist results."""

    def __init__(self, store):
        self.store = store

    def collect_notifications(self, owner):
        """Collect all new results across the owner's watchlist entries."""
        watchlist = self.store.list_watchlist(owner)
        notifications = []

        for entry in watchlist:
            results = self.store.new_watchlist_results(owner, entry["id"])

            if results:
                notifications.append({
                    "watchlist_id": entry["id"],
                    "topic": entry["topic"],
                    "results": results
                })

        return notifications

    def mark_notified(self, watchlist_id, result_ids):
        """Mark results as notified after delivery."""
        self.store.mark_results_notified(watchlist_id, result_ids)