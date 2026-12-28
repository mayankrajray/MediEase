"""Clinic administration errors (docs/ERRORS.md "Auth and permissions").

Onboarding and staff management refuse for reasons the caller can act on: a
slug somebody else took, a member who is already in this clinic, or an
invitation that is no longer usable. An invitation the API has never seen is
"invalid" (404); one it knows but cannot accept says why, because the invitee
holds the link and needs to know whether to ask for a new one.
"""

from __future__ import annotations

from mediease_api.domain.shared.errors import DomainError


class SlugTaken(DomainError):
    """Clinic slugs are unique across the platform: they appear in public URLs (M7)."""

    code = "CLN_SLUG_TAKEN"

    def __init__(self) -> None:
        super().__init__("That clinic URL is already taken. Choose another.")


class MemberExists(DomainError):
    """I2: this user already has an active or pending membership in this clinic."""

    code = "CLN_MEMBER_EXISTS"

    def __init__(self) -> None:
        super().__init__("This person is already a member of this clinic.")


class InvitesRateLimited(DomainError):
    """M6a-P5: over 10 invitations an hour for the clinic, or 3 resends an hour for one member."""

    code = "CLN_INVITE_RATE_LIMITED"

    def __init__(self, retry_after_seconds: int) -> None:
        super().__init__(
            "Too many invitations for now. Try again later.",
            retry_after_seconds=str(retry_after_seconds),
        )
        self.retry_after_seconds = retry_after_seconds


class InviteInvalid(DomainError):
    """Unknown or malformed invitation secret. Answered as 404: nothing is revealed."""

    code = "CLN_INVITE_INVALID"

    def __init__(self) -> None:
        super().__init__("This invitation link is not valid.")


class InviteExpired(DomainError):
    code = "CLN_INVITE_EXPIRED"

    def __init__(self) -> None:
        super().__init__("This invitation has expired. Ask your clinic to invite you again.")


class InviteUsed(DomainError):
    code = "CLN_INVITE_USED"

    def __init__(self) -> None:
        super().__init__("This invitation has already been used. Sign in instead.")


class NoDoctorProfile(DomainError):
    """M6a-P6: a doctor's view (Today's ``view=doctor``, *My Patients*) without a doctor profile."""

    code = "CLN_NO_DOCTOR_PROFILE"

    def __init__(self) -> None:
        super().__init__(
            "You have no doctor profile in this clinic. The owner can link one on the Team page."
        )


class DoctorHasBookings(DomainError):
    """Issue #131 (Q-C3): a doctor with upcoming bookings is not deactivated; those patients
    would keep a booking with a doctor nobody can see. ``count`` says how many."""

    code = "CLN_DOCTOR_HAS_BOOKINGS"

    def __init__(self, count: int) -> None:
        what = "1 upcoming booking" if count == 1 else f"{count} upcoming bookings"
        super().__init__(
            f"This doctor has {what}. Add leave for the doctor in Schedule, move or cancel the"
            " bookings in Bookings to move, then deactivate.",
            count=str(count),
        )
        self.count = count


class TimezoneFixed(DomainError):
    """Issue #131 (Q-C4): a clinic's timezone moves every schedule and reminder, so only
    MediEase changes it."""

    code = "CLN_TIMEZONE_FIXED"

    def __init__(self) -> None:
        super().__init__("The clinic's timezone is changed by MediEase. Contact MediEase.")


class ClinicHasBookings(DomainError):
    """Issue #133 (Q-T1): the clinic's timezone is not changed while it has bookings today or
    later; their times would move. ``count`` says how many."""

    code = "CLN_CLINIC_HAS_BOOKINGS"

    def __init__(self, count: int) -> None:
        what = "1 upcoming booking" if count == 1 else f"{count} upcoming bookings"
        super().__init__(
            f"This clinic has {what}. Its timezone can be changed once they are over, moved"
            " or cancelled.",
            count=str(count),
        )
        self.count = count
