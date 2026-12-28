"""Typed application settings — the single source of truth for configuration.

CLAUDE.md ("single source of truth for configuration", "fail fast and loudly"):
all configuration is loaded once into a typed, validated ``AppSettings`` object.
No other module reads ``os.environ``. Invalid or missing configuration stops the
process at start-up — never deep inside a request.

Only the settings the API reads today are defined here. Later phases add their
own fields when they first need them, matching the variables documented in
``.env.example`` (CLAUDE.md "introduce technology only when a concrete feature
requires it").
"""

from __future__ import annotations

import base64
import binascii
import re
import sys
from enum import StrEnum
from typing import Literal

import structlog
from pydantic import Field, SecretStr, ValidationError, ValidationInfo, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

logger = structlog.get_logger(__name__)

# Stable error code emitted when configuration is invalid (see docs/ERRORS.md).
CFG_INVALID = "CFG_INVALID"

# Placeholder marker used in .env.example; rejected outside APP_ENV=local.
_PLACEHOLDER = "change-me"

# SQLAlchemy URL scheme for PostgreSQL through psycopg 3 (ADR-0004).
_DATABASE_URL_PREFIX = "postgresql+psycopg://"

_MIN_SIGNING_KEY_LENGTH = 32

# M4-P5: patient link keys. The development key is used only when none is set in local or test.
_LINK_KEY_ID = re.compile(r"[A-Za-z0-9_-]{1,16}")
_DEV_LINK_KEY = "dev:change-me-local-only-patient-link-key-0001"

# M5-P2: phone encryption (Fernet keys, url-safe base64 of 32 bytes). The development key is used
# only when none is set in local or test; it is not secret and must never protect real numbers.
_DEV_PHONE_KEY = base64.urlsafe_b64encode(b"mediease-local-phone-key-32bytes").decode("ascii")
_DEV_TOKEN_KEY = base64.urlsafe_b64encode(b"mediease-local-token-key-32bytes").decode("ascii")
_FERNET_KEY_BYTES = 32


class AppEnv(StrEnum):
    """Deployment environment. Drives environment-specific validation."""

    LOCAL = "local"
    TEST = "test"
    STAGING = "staging"
    PRODUCTION = "production"

    @property
    def is_deployed(self) -> bool:
        """True for environments that must meet production-grade safety rules."""
        return self in (AppEnv.STAGING, AppEnv.PRODUCTION)


LogLevel = Literal["DEBUG", "INFO", "WARNING", "ERROR"]
BlobBackend = Literal["local", "s3"]
# M7b: which jobs a worker claims (prescription-uploads R4).
WorkerQueue = Literal["default", "uploads", "all"]
# M5-P2: the console provider; M5-P3 adds the WhatsApp Cloud API; M9-P1 `disabled` (sends nothing,
# says so on each message, allowed in production).
MessagingProvider = Literal["console", "whatsapp_cloud", "disabled"]
# M5-P5: the SMS fallback's provider; a real one follows L-03.
SmsProvider = Literal["console"]
# M6a-P3: Google sign-in, or the local-only fake (ADR-0015 decision 6).
OidcProvider = Literal["fake", "google"]
# M6a-P4: email over SMTP, or the console for tests (ADR-0016).
EmailProvider = Literal["console", "smtp"]
# M7a-P2 (ADR-0013): the assistant's model; M7c-P5 adds Mistral and NVIDIA.
LlmProvider = Literal["console", "groq", "deepinfra", "openai", "mistral", "nvidia"]
SmtpSecurity = Literal["starttls", "tls", "none"]
# M7e-E3 (ADR-0025): web push through the browsers' push services, or the console.
PushProvider = Literal["console", "webpush"]
# M5-P3: Graph API v26.0 (released July 2026); overridable without a code change.
_WHATSAPP_API_VERSION = "v26.0"
_WHATSAPP_GRAPH_URL = "https://graph.facebook.com"


def _app_env(info: ValidationInfo) -> AppEnv | None:
    """APP_ENV as already validated, or None if it was itself invalid.

    Fields are validated in declaration order, so every field declared after
    APP_ENV can read it here. When APP_ENV is invalid, its own error is reported
    and environment-dependent rules are skipped rather than guessed.
    """
    value = info.data.get("APP_ENV")
    return value if isinstance(value, AppEnv) else None


class AppSettings(BaseSettings):
    """Validated application configuration.

    Field names map 1:1 to the environment variables in ``.env.example``.
    Each rule is a field validator so a failure is reported against the field
    that must change (``config.invalid`` lists them in ``invalid_fields``).
    """

    model_config = SettingsConfigDict(
        env_file=None,  # the process environment is the source; compose loads .env
        case_sensitive=True,
        extra="ignore",  # variables for later milestones are not errors here
        frozen=True,
    )

    # Declaration order matters: APP_ENV must come first (see _app_env).
    APP_ENV: AppEnv = AppEnv.LOCAL
    LOG_LEVEL: LogLevel = "INFO"
    # SQL parameter logging. Must stay false everywhere (parameters can hold patient data).
    DB_ECHO_PARAMS: bool = False
    # Required from M0-P2 so a missing value fails at start-up, not at the first query.
    DATABASE_URL: str = Field(min_length=1)
    # false only for local http; must be true anywhere served over https.
    COOKIE_SECURE: bool = False
    # Where the web app lives, used to build links we hand to people (staff
    # invitations from M1-P5, patient links from M4).
    PUBLIC_BASE_URL: str = "http://localhost:3000"
    # HS256 key for access tokens (M1-P2). Never logged: SecretStr hides it from repr.
    JWT_SIGNING_KEY: SecretStr
    # HMAC key for the IP fingerprints in audit events (M1-P4). Separate from the
    # JWT key so either can be rotated alone; rotating it makes older
    # fingerprints incomparable, which is the accepted trade-off.
    AUDIT_IP_SALT: SecretStr
    # Access token lifetime: 15 min by default (spec R4); 1-60 minutes allowed.
    ACCESS_TOKEN_TTL_SECONDS: int = Field(default=900, ge=60, le=3600)
    # M7e (booking-requests R15): reads of the public pages, availability and search a minute per
    # client address. 60 in production; compose raises it for the journeys, whose browsers all
    # share one address.
    PUBLIC_READS_PER_MINUTE: int = Field(default=60, ge=10, le=10_000)
    # M9-P3: password sign-ins a minute per client address, staff and patients (30 in production,
    # the default). Locally and in CI every browser shares one address, so .env.example raises it.
    SIGN_INS_PER_MINUTE: int = Field(default=30, ge=5, le=10_000)
    # M7e, A11 (ARCHITECTURE §9): the secret the web server sends with the browser's address
    # (X-MediEase-Proxy-Secret with X-MediEase-Client-IP). Empty: the API ignores both headers
    # and uses the connection's address, as before A11.
    TRUSTED_PROXY_SECRET: SecretStr = SecretStr("")
    # M7e-E2 (ADR-0025): the VAPID public key browsers subscribe with, base64url of an uncompressed
    # P-256 point. Empty: push is not offered (the config endpoint says so).
    VAPID_PUBLIC_KEY: str = ""
    # M7e-E3: how the worker sends push. `console` only logs (refused in production by the
    # worker); `webpush` signs with VAPID_PRIVATE_KEY (base64url of the raw 32-byte P-256 key, the
    # pair of VAPID_PUBLIC_KEY) and names VAPID_SUBJECT (mailto: or https:) to the push services.
    PUSH_PROVIDER: PushProvider = "console"
    VAPID_PRIVATE_KEY: SecretStr = SecretStr("")
    VAPID_SUBJECT: str = ""
    # Refresh token lifetime: 14 days by default (spec R4); 1 hour to 30 days allowed.
    REFRESH_TOKEN_TTL_SECONDS: int = Field(default=1_209_600, ge=3600, le=2_592_000)
    # Generated files such as prescription PDFs (M4-P4, ADR-0012). `local`: a directory (the
    # compose volume `blobs`); `s3`: an S3-compatible bucket, credentials from the standard
    # AWS chain (environment or instance role), never from these settings.
    BLOB_STORAGE: BlobBackend = "local"
    BLOB_LOCAL_DIR: str = Field(default="/var/lib/mediease/blobs", min_length=1)
    S3_BUCKET: str = ""
    S3_REGION: str = "ap-south-1"
    # Empty for AWS itself; the endpoint of another S3-compatible store otherwise.
    S3_ENDPOINT_URL: str = ""
    # Patient link keys (M4-P5, spec R9): "kid:secret,kid:secret"; the first signs, all verify.
    # Empty in local and test means a fixed development key; required when deployed.
    PATIENT_LINK_SIGNING_KEYS: SecretStr = SecretStr("")
    PATIENT_LINK_TTL_DAYS: int = Field(default=90, ge=1, le=90)
    # The background worker (M5-P1): seconds to sleep when no job is due, and jobs claimed per poll.
    WORKER_POLL_SECONDS: int = Field(default=2, ge=1, le=60)
    WORKER_BATCH_SIZE: int = Field(default=10, ge=1, le=100)
    # M7b (prescription-uploads R4): which jobs this worker claims. `default`: everything except
    # the upload jobs; `uploads`: only them (the upload worker, beside ClamAV); `all`: both, for a
    # single local worker. Two workers split the queue so a slow scan never delays a reminder.
    WORKER_QUEUE: WorkerQueue = "all"
    # M7b (R5): the clamd daemon that scans every uploaded file before anything parses it. An
    # unreachable scanner is retried and then rejects the upload; it is never skipped.
    CLAMD_HOST: str = Field(default="clamav", min_length=1)
    CLAMD_PORT: int = Field(default=3310, ge=1, le=65535)
    CLAMD_TIMEOUT_SECONDS: int = Field(default=30, ge=1, le=120)
    # Messaging (M5-P2). `console` writes a log line instead of sending; the worker refuses it in
    # production (bootstrap.build_worker), the API never sends. `disabled` (M9-P1) sends nothing
    # and closes each message with MSG_CHANNEL_DISABLED; allowed in production.
    MESSAGING_PROVIDER: MessagingProvider = "console"
    # Fernet keys for the phone numbers stored on messages, comma-separated; the first encrypts,
    # all decrypt. Empty in local and test means a fixed development key; required when deployed.
    MESSAGING_PHONE_KEYS: SecretStr = SecretStr("")
    # M8-P1 (Q-P1-6): Fernet keys for clinics' own WhatsApp tokens and app secrets, kept apart
    # from the phone keys. Comma-separated, the encrypting key first; required when deployed.
    WHATSAPP_TOKEN_KEYS: SecretStr = SecretStr("")
    # Prescriptions R15: a pending link is sent only within this many hours of issue (max 24).
    RX_LINK_SEND_WINDOW_HOURS: int = Field(default=24, ge=1, le=24)
    # M5-P5 (FR-REM-06): a reminder WhatsApp could not deliver falls back to one SMS, if the
    # patient consented to SMS. Off by default. `console` is the only SMS provider until L-03 (a
    # real provider with DLT templates); the worker refuses the fallback on with it in production.
    MESSAGING_SMS_FALLBACK_ENABLED: bool = False
    SMS_PROVIDER: SmsProvider = "console"
    # WhatsApp Cloud API (M5-P3). Every value is required when MESSAGING_PROVIDER=whatsapp_cloud;
    # the app secret and verify token also guard the webhook, which refuses everything without them.
    WHATSAPP_API_VERSION: str = _WHATSAPP_API_VERSION
    WHATSAPP_GRAPH_URL: str = _WHATSAPP_GRAPH_URL
    WHATSAPP_PHONE_NUMBER_ID: str = ""
    WHATSAPP_ACCESS_TOKEN: SecretStr = SecretStr("")
    WHATSAPP_APP_SECRET: SecretStr = SecretStr("")
    WHATSAPP_VERIFY_TOKEN: SecretStr = SecretStr("")
    # Google sign-in (M6a-P3, ADR-0015 decision 6). `fake` skips Google and signs in the email
    # given as the login hint; the composition root refuses it outside APP_ENV local and test.
    # `google` needs the OAuth client (L-09); its redirect URI is PUBLIC_BASE_URL +
    # /api/v1/auth/google/callback.
    GOOGLE_OIDC_PROVIDER: OidcProvider = "fake"
    GOOGLE_CLIENT_ID: str = ""
    GOOGLE_CLIENT_SECRET: SecretStr = SecretStr("")
    # Email (M6a-P4, ADR-0016). `smtp` sends through SMTP_* (Brevo, Resend, SES, or the local
    # Mailpit); `console` only logs and is refused in production by the worker. Only the worker
    # sends: the API enqueues.
    EMAIL_PROVIDER: EmailProvider = "console"
    EMAIL_FROM: str = "MediEase <no-reply@mediease.example>"
    SMTP_HOST: str = ""
    SMTP_PORT: int = Field(default=587, ge=1, le=65535)
    SMTP_SECURITY: SmtpSecurity = "starttls"
    SMTP_USERNAME: str = ""
    SMTP_PASSWORD: SecretStr = SecretStr("")
    # M9-P2: where the VM's watch (scripts/watch.sh) and `make alert-test` send operational alerts,
    # through the email settings above. Empty: alerts are only written to the watch's journal.
    OPS_ALERT_EMAIL: str = ""
    # M8-P6 (Q-P6-1): MediEase's own details on its invoices to clinics; not secrets. An empty
    # value is left off the invoice. The production values are the developer's (VM .env).
    INVOICE_SELLER_NAME: str = Field(default="MediEase", min_length=1, max_length=100)
    INVOICE_SELLER_ADDRESS: str = Field(default="", max_length=300)
    INVOICE_SELLER_EMAIL: str = ""
    INVOICE_UPI_ID: str = ""
    # The assistant's model (M7a-P2, ADR-0013, spec assistant R1). `console` answers by rules
    # (offline; refused in production); the others share one OpenAI-compatible adapter. Empty
    # LLM_BASE_URL / LLM_MODEL mean the provider's defaults (adapters/llm/openai_compatible.py).
    LLM_PROVIDER: LlmProvider = "console"
    LLM_BASE_URL: str = ""
    LLM_MODEL: str = Field(default="", max_length=100)
    LLM_API_KEY: SecretStr = SecretStr("")
    LLM_TIMEOUT_SECONDS: int = Field(default=20, ge=1, le=60)
    # ADR-0024: in staging and production a real provider is refused until this records that the
    # provider contract and the privacy review are done (SECURITY_AND_COMPLIANCE.md §4).
    LLM_PATIENT_DATA_ALLOWED: bool = False

    @field_validator("LLM_API_KEY")
    @classmethod
    def _llm_api_key(cls, value: SecretStr, info: ValidationInfo) -> SecretStr:
        raw = value.get_secret_value().strip()
        if not raw and info.data.get("LLM_PROVIDER", "console") != "console":
            raise ValueError("is required unless LLM_PROVIDER=console")
        return SecretStr(raw)

    @field_validator("LLM_BASE_URL")
    @classmethod
    def _llm_base_url(cls, value: str, info: ValidationInfo) -> str:
        value = value.strip().rstrip("/")
        if not value:
            return value
        env = _app_env(info)
        if value.startswith("http://") and env is not None and env.is_deployed:
            raise ValueError(f"must use https when APP_ENV={env.value}")
        if not value.startswith(("http://", "https://")):
            raise ValueError("must be an absolute http(s) URL or empty")
        return value

    @field_validator("EMAIL_FROM")
    @classmethod
    def _email_from(cls, value: str) -> str:
        value = value.strip()
        if "@" not in value or any(c in value for c in "\r\n"):
            raise ValueError("must be an address like 'MediEase <no-reply@example.com>'")
        return value

    @field_validator("OPS_ALERT_EMAIL")
    @classmethod
    def _ops_alert_email(cls, value: str) -> str:
        value = value.strip()
        if value and not re.fullmatch(r"[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+", value):
            raise ValueError("must be one plain address like you@example.com, or empty")
        return value

    @field_validator("INVOICE_SELLER_EMAIL")
    @classmethod
    def _invoice_seller_email(cls, value: str) -> str:
        value = value.strip()
        if value and not re.fullmatch(r"[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+", value):
            raise ValueError("must be one plain address like billing@example.com, or empty")
        return value

    @field_validator("INVOICE_UPI_ID")
    @classmethod
    def _invoice_upi_id(cls, value: str) -> str:
        value = value.strip()
        if value and not re.fullmatch(r"[A-Za-z0-9._-]{2,256}@[A-Za-z]{2,64}", value):
            raise ValueError("must be a UPI ID like name@bank, or empty")
        return value

    @field_validator("INVOICE_SELLER_NAME", "INVOICE_SELLER_ADDRESS")
    @classmethod
    def _invoice_text(cls, value: str) -> str:
        value = " ".join(value.split())
        if any(ch in value for ch in "<>"):
            raise ValueError("must be plain text")
        return value

    @field_validator("SMTP_HOST")
    @classmethod
    def _smtp_host(cls, value: str, info: ValidationInfo) -> str:
        value = value.strip()
        if not value and info.data.get("EMAIL_PROVIDER") == "smtp":
            raise ValueError("is required when EMAIL_PROVIDER=smtp")
        return value

    @field_validator("SMTP_SECURITY")
    @classmethod
    def _smtp_security(cls, value: str, info: ValidationInfo) -> str:
        env = _app_env(info)
        if (
            value == "none"
            and env is not None
            and env is not AppEnv.LOCAL
            and env is not AppEnv.TEST
        ):
            raise ValueError(f"must be starttls or tls when APP_ENV={env.value}")
        return value

    @field_validator("SMTP_PASSWORD")
    @classmethod
    def _smtp_password(cls, value: SecretStr, info: ValidationInfo) -> SecretStr:
        raw = value.get_secret_value().strip()
        env = _app_env(info)
        if raw and _PLACEHOLDER in raw and env is not AppEnv.LOCAL and env is not AppEnv.TEST:
            raise ValueError(f"contains a '{_PLACEHOLDER}' placeholder; set the real value")
        return SecretStr(raw)

    @field_validator("GOOGLE_CLIENT_ID")
    @classmethod
    def _google_client_id(cls, value: str, info: ValidationInfo) -> str:
        value = value.strip()
        if not value and info.data.get("GOOGLE_OIDC_PROVIDER") == "google":
            raise ValueError("is required when GOOGLE_OIDC_PROVIDER=google")
        return value

    @field_validator("GOOGLE_CLIENT_SECRET")
    @classmethod
    def _google_client_secret(cls, value: SecretStr, info: ValidationInfo) -> SecretStr:
        raw = value.get_secret_value().strip()
        if not raw:
            if info.data.get("GOOGLE_OIDC_PROVIDER") == "google":
                raise ValueError("is required when GOOGLE_OIDC_PROVIDER=google")
            return SecretStr("")
        env = _app_env(info)
        if _PLACEHOLDER in raw and env is not AppEnv.LOCAL and env is not AppEnv.TEST:
            raise ValueError(f"contains a '{_PLACEHOLDER}' placeholder; set the real value")
        return SecretStr(raw)

    @field_validator("WHATSAPP_API_VERSION", mode="before")
    @classmethod
    def _api_version(cls, value: object) -> object:
        value = value or _WHATSAPP_API_VERSION  # an empty line in .env means the default
        if not isinstance(value, str) or not re.fullmatch(r"v\d{2,3}\.\d", value):
            raise ValueError("must look like v26.0")
        return value

    @field_validator("WHATSAPP_GRAPH_URL", mode="before")
    @classmethod
    def _graph_url(cls, value: object, info: ValidationInfo) -> object:
        if value is None or value == "":
            value = _WHATSAPP_GRAPH_URL
        if not isinstance(value, str) or not value.startswith(("https://", "http://")):
            raise ValueError("must be an absolute URL")
        env = _app_env(info)
        if env is not None and env.is_deployed and not value.startswith("https://"):
            raise ValueError(f"must use https when APP_ENV={env.value}")
        return value.rstrip("/")

    @field_validator("WHATSAPP_PHONE_NUMBER_ID")
    @classmethod
    def _phone_number_id(cls, value: str, info: ValidationInfo) -> str:
        value = value.strip()
        if value and not value.isdigit():
            raise ValueError("must be the numeric phone number ID from Meta")
        if not value and info.data.get("MESSAGING_PROVIDER") == "whatsapp_cloud":
            raise ValueError("is required when MESSAGING_PROVIDER=whatsapp_cloud")
        return value

    @field_validator("WHATSAPP_ACCESS_TOKEN", "WHATSAPP_APP_SECRET", "WHATSAPP_VERIFY_TOKEN")
    @classmethod
    def _whatsapp_secret(cls, value: SecretStr, info: ValidationInfo) -> SecretStr:
        raw = value.get_secret_value().strip()
        if not raw:
            if info.data.get("MESSAGING_PROVIDER") == "whatsapp_cloud":
                raise ValueError("is required when MESSAGING_PROVIDER=whatsapp_cloud")
            return SecretStr("")
        env = _app_env(info)
        if _PLACEHOLDER in raw and env is not AppEnv.LOCAL and env is not AppEnv.TEST:
            raise ValueError(f"contains a '{_PLACEHOLDER}' placeholder; set the real value")
        if info.field_name == "WHATSAPP_VERIFY_TOKEN" and len(raw) < 16:
            raise ValueError("must be at least 16 characters")
        return SecretStr(raw)

    @field_validator("MESSAGING_PHONE_KEYS", "WHATSAPP_TOKEN_KEYS")
    @classmethod
    def _phone_keys(cls, value: SecretStr, info: ValidationInfo) -> SecretStr:
        env = _app_env(info)
        raw = value.get_secret_value().strip()
        dev_key = _DEV_TOKEN_KEY if info.field_name == "WHATSAPP_TOKEN_KEYS" else _DEV_PHONE_KEY
        if not raw:
            if env is not None and env.is_deployed:
                raise ValueError(f"is required when APP_ENV={env.value}")
            return SecretStr(dev_key)
        for key in raw.split(","):
            try:
                decoded = base64.urlsafe_b64decode(key.strip().encode("ascii"))
            except (binascii.Error, ValueError, UnicodeError):
                decoded = b""
            if len(decoded) != _FERNET_KEY_BYTES:
                raise ValueError("each key must be a Fernet key (url-safe base64 of 32 bytes)")
        if env is not None and env.is_deployed and (_DEV_PHONE_KEY in raw or _DEV_TOKEN_KEY in raw):
            raise ValueError("must not contain the development key when deployed")
        return SecretStr(raw)

    def messaging_phone_keys(self) -> list[bytes]:
        """The keys in order, the encrypting key first (``FernetPhoneCipher``)."""
        return [
            key.strip().encode("ascii")
            for key in self.MESSAGING_PHONE_KEYS.get_secret_value().split(",")
        ]

    def whatsapp_token_keys(self) -> list[bytes]:
        """M8-P1: the keys for clinics' WhatsApp credentials, the encrypting key first."""
        return [
            key.strip().encode("ascii")
            for key in self.WHATSAPP_TOKEN_KEYS.get_secret_value().split(",")
        ]

    @field_validator("PATIENT_LINK_SIGNING_KEYS")
    @classmethod
    def _link_keys(cls, value: SecretStr, info: ValidationInfo) -> SecretStr:
        env = _app_env(info)
        raw = value.get_secret_value().strip()
        if not raw:
            if env is not None and env.is_deployed:
                raise ValueError(f"is required when APP_ENV={env.value}")
            return SecretStr(_DEV_LINK_KEY)
        seen: set[str] = set()
        for pair in raw.split(","):
            kid, sep, secret = pair.strip().partition(":")
            if not sep or not _LINK_KEY_ID.fullmatch(kid):
                raise ValueError("must be kid:secret pairs; a kid is 1-16 letters, digits, - or _")
            if kid in seen:
                raise ValueError("names a key ID twice")
            seen.add(kid)
            placeholder = _PLACEHOLDER in secret
            if placeholder and env is not AppEnv.LOCAL and env is not AppEnv.TEST:
                raise ValueError(f"contains a '{_PLACEHOLDER}' placeholder; set real keys")
            if not placeholder and len(secret) < _MIN_SIGNING_KEY_LENGTH:
                raise ValueError(
                    f"each secret must be at least {_MIN_SIGNING_KEY_LENGTH} characters"
                )
        return SecretStr(raw)

    def patient_link_keys(self) -> dict[str, bytes]:
        """The keys in order, the signing key first (``HmacLinkSigner``)."""
        keys: dict[str, bytes] = {}
        for pair in self.PATIENT_LINK_SIGNING_KEYS.get_secret_value().split(","):
            kid, _, secret = pair.strip().partition(":")
            keys[kid] = secret.encode("utf-8")
        return keys

    @field_validator("LOG_LEVEL")
    @classmethod
    def _no_debug_when_deployed(cls, value: str, info: ValidationInfo) -> str:
        env = _app_env(info)
        if env is not None and env.is_deployed and value == "DEBUG":
            raise ValueError(f"must not be DEBUG when APP_ENV={env.value}")
        return value

    @field_validator("DB_ECHO_PARAMS")
    @classmethod
    def _echo_params_always_off(cls, value: bool) -> bool:
        if value:
            raise ValueError(
                "must be false in every environment (SQL parameters may hold patient data)"
            )
        return value

    @field_validator("DATABASE_URL")
    @classmethod
    def _psycopg_driver(cls, value: str) -> str:
        # A bare postgresql:// URL makes SQLAlchemy load psycopg2, which is not
        # installed; catch it at start-up with a clear message instead.
        if not value.startswith(_DATABASE_URL_PREFIX):
            raise ValueError(f"must start with '{_DATABASE_URL_PREFIX}' (psycopg 3 driver)")
        return value

    @field_validator("DATABASE_URL")
    @classmethod
    def _no_placeholder_outside_local(cls, value: str, info: ValidationInfo) -> str:
        env = _app_env(info)
        if env is not None and env is not AppEnv.LOCAL and _PLACEHOLDER in value:
            raise ValueError(
                f"contains a '{_PLACEHOLDER}' placeholder; set a real value for APP_ENV={env.value}"
            )
        return value

    @field_validator("COOKIE_SECURE")
    @classmethod
    def _secure_cookies_when_deployed(cls, value: bool, info: ValidationInfo) -> bool:
        env = _app_env(info)
        if env is not None and env.is_deployed and not value:
            raise ValueError(f"must be true when APP_ENV={env.value}")
        return value

    @field_validator("PUBLIC_BASE_URL")
    @classmethod
    def _absolute_public_url(cls, value: str, info: ValidationInfo) -> str:
        # Links built from it are sent to people, so a relative or empty value
        # would produce a dead link rather than an obvious failure.
        if not value.startswith(("http://", "https://")):
            raise ValueError("must be an absolute http(s) URL")
        env = _app_env(info)
        if env is not None and env.is_deployed and value.startswith("http://"):
            raise ValueError(f"must use https when APP_ENV={env.value}")
        return value.rstrip("/")

    @field_validator("JWT_SIGNING_KEY")
    @classmethod
    def _strong_signing_key(cls, value: SecretStr, info: ValidationInfo) -> SecretStr:
        key = value.get_secret_value()
        # HS256 produces a 256-bit tag; a shorter key is the weakest link.
        if len(key) < _MIN_SIGNING_KEY_LENGTH:
            raise ValueError(f"must be at least {_MIN_SIGNING_KEY_LENGTH} characters")
        env = _app_env(info)
        if env is not None and env is not AppEnv.LOCAL and _PLACEHOLDER in key:
            raise ValueError(
                f"contains a '{_PLACEHOLDER}' placeholder; set a real value for APP_ENV={env.value}"
            )
        return value

    @field_validator("S3_BUCKET")
    @classmethod
    def _bucket_for_s3(cls, value: str, info: ValidationInfo) -> str:
        if info.data.get("BLOB_STORAGE") == "s3" and not value.strip():
            raise ValueError("is required when BLOB_STORAGE=s3")
        return value.strip()

    @field_validator("S3_ENDPOINT_URL")
    @classmethod
    def _absolute_endpoint(cls, value: str) -> str:
        if value and not value.startswith(("http://", "https://")):
            raise ValueError("must be an absolute http(s) URL or empty")
        return value

    @field_validator("VAPID_PUBLIC_KEY")
    @classmethod
    def _vapid_public_key(cls, value: str) -> str:
        """Empty, or the 65-byte uncompressed P-256 point a browser's push manager accepts."""
        value = value.strip()
        if not value:
            return value
        try:
            raw = base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))
        except (binascii.Error, ValueError) as exc:
            raise ValueError("must be base64url") from exc
        if len(raw) != 65 or raw[0] != 0x04:
            raise ValueError("must be an uncompressed P-256 public key (65 bytes)")
        return value

    @field_validator("VAPID_PRIVATE_KEY")
    @classmethod
    def _vapid_private_key(cls, value: SecretStr, info: ValidationInfo) -> SecretStr:
        """Empty, or the raw 32-byte P-256 private key as base64url; required for `webpush`."""
        raw = value.get_secret_value().strip()
        webpush = info.data.get("PUSH_PROVIDER") == "webpush"
        if not raw:
            if webpush:
                raise ValueError("is required when PUSH_PROVIDER=webpush")
            return SecretStr("")
        try:
            key = base64.urlsafe_b64decode(raw + "=" * (-len(raw) % 4))
        except (binascii.Error, ValueError) as exc:
            raise ValueError("must be base64url") from exc
        if len(key) != 32:
            raise ValueError("must be a raw P-256 private key (32 bytes, base64url)")
        if webpush and not info.data.get("VAPID_PUBLIC_KEY"):
            raise ValueError("needs VAPID_PUBLIC_KEY, its public half, when PUSH_PROVIDER=webpush")
        return SecretStr(raw)

    @field_validator("VAPID_SUBJECT")
    @classmethod
    def _vapid_subject(cls, value: str, info: ValidationInfo) -> str:
        """Who the push services may contact about our sending: a mailto: or an https URL."""
        value = value.strip()
        if not value:
            if info.data.get("PUSH_PROVIDER") == "webpush":
                raise ValueError("is required when PUSH_PROVIDER=webpush")
            return value
        if not re.fullmatch(r"mailto:[^@\s]+@[^@\s]+|https://[^\s]+", value) or len(value) > 200:
            raise ValueError("must be mailto:address or an https URL")
        return value

    @field_validator("TRUSTED_PROXY_SECRET")
    @classmethod
    def _proxy_secret(cls, value: SecretStr, info: ValidationInfo) -> SecretStr:
        """A11: empty, or a strong secret; a placeholder only in local and test."""
        raw = value.get_secret_value().strip()
        if not raw:
            return SecretStr("")
        env = _app_env(info)
        if _PLACEHOLDER in raw and env is not AppEnv.LOCAL and env is not AppEnv.TEST:
            raise ValueError(f"contains a '{_PLACEHOLDER}' placeholder; set the real value")
        if len(raw) < _MIN_SIGNING_KEY_LENGTH:
            raise ValueError(f"must be at least {_MIN_SIGNING_KEY_LENGTH} characters")
        return SecretStr(raw)

    @field_validator("AUDIT_IP_SALT")
    @classmethod
    def _strong_audit_salt(cls, value: SecretStr, info: ValidationInfo) -> SecretStr:
        # Same strength rules as the signing key: it keys an HMAC-SHA256.
        return cls._strong_signing_key(value, info)


def load_settings() -> AppSettings:
    """Load and validate settings, or exit the process with a clear message.

    The only entry point the composition root uses. On failure it logs a
    structured ``config.invalid`` event naming the offending field(s) and exits
    with status 1 (``CFG_INVALID``). Input values are never echoed, so secrets
    in a malformed variable do not reach the log.
    """
    try:
        return AppSettings()  # type: ignore[call-arg]  # values come from the environment
    except ValidationError as exc:
        fields = sorted({str(err["loc"][0]) for err in exc.errors() if err["loc"]})
        detail = _summarise(exc)
        logger.error(
            "config.invalid",
            code=CFG_INVALID,
            invalid_fields=fields,
            error_count=exc.error_count(),
            detail=detail,
        )
        # Plain stderr line as well: logging may not be configured yet, and an
        # operator reading `docker compose logs` should see the cause immediately.
        print(
            f"[{CFG_INVALID}] Invalid configuration in field(s): {', '.join(fields)}. {detail}",
            file=sys.stderr,
        )
        raise SystemExit(1) from exc


def _summarise(exc: ValidationError) -> str:
    """Human-readable summary of validation errors without input values."""
    return " | ".join(
        f"{'.'.join(str(p) for p in err['loc']) or '<root>'}: {err['msg']}" for err in exc.errors()
    )
