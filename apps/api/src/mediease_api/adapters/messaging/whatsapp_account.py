"""A clinic's own WhatsApp number: Meta's check and the send adapter (M8-P1; Q-P1-5, Q-P1-8).

``GraphAccountCheck`` asks the Graph API about the phone number with the clinic's token
(``GET {graph}/{version}/{phone-number-id}?fields=display_phone_number,verified_name,
quality_rating``) before ops can save a connection, so a wrong ID or token is refused with
Meta's reason instead of failing every message later.

The console pair is the local and CI stand-in (Q-P1-8): it checks nothing with Meta and logs
instead of sending, as the console messaging adapter does. Which pair is used follows
``MESSAGING_PROVIDER``: ``console`` gives the console pair (refused in production);
``whatsapp_cloud`` and ``disabled`` give the real ones, so a clinic's own number sends even while
the platform's messaging is off (Q-P1-5).
"""

from __future__ import annotations

import json
import socket
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable, Mapping

import structlog

from mediease_api.adapters.messaging.console import ConsoleMessagingAdapter
from mediease_api.adapters.messaging.whatsapp_cloud import HttpResult, WhatsAppCloudAdapter
from mediease_api.domain.messaging.connection import AccountInfo, ConnectionCheckFailed
from mediease_api.ports.messaging import MessagingPort

logger = structlog.get_logger(__name__)

CHECK_TIMEOUT_SECONDS = 10.0
_FIELDS = "display_phone_number,verified_name,quality_rating"

# (url, headers, timeout) -> the response, raising OSError when no response came back.
GetTransport = Callable[[str, Mapping[str, str], float], HttpResult]


def urllib_get(url: str, headers: Mapping[str, str], timeout: float) -> HttpResult:
    request = urllib.request.Request(url, headers=dict(headers), method="GET")
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return HttpResult(response.status, response.read())
    except urllib.error.HTTPError as error:
        return HttpResult(error.code, error.read())


class GraphAccountCheck:
    def __init__(
        self,
        *,
        api_version: str,
        graph_url: str = "https://graph.facebook.com",
        get: GetTransport = urllib_get,
        timeout: float = CHECK_TIMEOUT_SECONDS,
    ) -> None:
        self._base = f"{graph_url.rstrip('/')}/{api_version}"
        self._get = get
        self._timeout = timeout

    def check(self, phone_number_id: str, access_token: str) -> AccountInfo:
        query = urllib.parse.urlencode({"fields": _FIELDS})
        url = f"{self._base}/{urllib.parse.quote(phone_number_id, safe='')}?{query}"
        headers = {"Authorization": f"Bearer {access_token}"}
        try:
            result = self._get(url, headers, self._timeout)
        except (TimeoutError, OSError, socket.gaierror):
            raise ConnectionCheckFailed("Meta could not be reached; try again") from None
        try:
            document = json.loads(result.body or b"{}")
        except ValueError:
            document = {}
        if not isinstance(document, dict):
            document = {}
        if 200 <= result.status < 300:
            return AccountInfo(
                display_phone=str(document.get("display_phone_number") or ""),
                verified_name=str(document.get("verified_name") or ""),
                quality_rating=str(document.get("quality_rating") or ""),
            )
        error = document.get("error") if isinstance(document.get("error"), dict) else {}
        code = error.get("code") if isinstance(error, dict) else None
        # The code and status only: never the token, and Meta's text is not needed.
        logger.warning("whatsapp.check_refused", http_status=result.status, meta_code=code)
        if result.status == 401 or code == 190:
            raise ConnectionCheckFailed("the access token was refused")
        if code == 100 or result.status == 404:
            raise ConnectionCheckFailed("this token cannot see that phone number ID")
        raise ConnectionCheckFailed(f"Meta refused the request (code {code or result.status})")


class ConsoleAccountCheck:
    """Local and CI only: no call to Meta; the details are marked as not checked."""

    def check(self, phone_number_id: str, access_token: str) -> AccountInfo:
        logger.info("whatsapp.console_check", phone_number_id=f"…{phone_number_id[-4:]}")
        return AccountInfo(
            display_phone=f"Test number …{phone_number_id[-4:]}",
            verified_name="Not checked with Meta (console)",
            quality_rating="UNKNOWN",
        )


class CloudClinicMessaging:
    def __init__(self, *, api_version: str, graph_url: str) -> None:
        self._api_version = api_version
        self._graph_url = graph_url

    def for_connection(self, phone_number_id: str, access_token: str) -> MessagingPort:
        return WhatsAppCloudAdapter(
            phone_number_id=phone_number_id,
            access_token=access_token,
            api_version=self._api_version,
            graph_url=self._graph_url,
        )


class ConsoleClinicMessaging:
    """Local and CI only: a clinic's own number logs instead of sending."""

    def __init__(self) -> None:
        self._console = ConsoleMessagingAdapter()

    def for_connection(self, phone_number_id: str, access_token: str) -> MessagingPort:
        return self._console
