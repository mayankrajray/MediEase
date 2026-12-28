"""The catalogue of audited actions (FR-AUD-01, spec §7).

One closed set, so a typo cannot invent an action name and "where is
``staff.role_changed`` written?" is a single grep. Names follow the log
convention ``area.past_tense`` (apps/api/CLAUDE.md), because an audit action
is always something that already happened.

Actions are added in the phase that first writes them; M1-P4 covers the
session events and the staff role change, M1-P5 the onboarding and staff
management actions (spec §7).
"""

from __future__ import annotations

from enum import StrEnum


class AuditAction(StrEnum):
    AUTH_SIGNED_IN = "auth.signed_in"
    # Only for a known account: the unknown-identifier path has no lockout, so
    # auditing it would let an anonymous caller grow the table without bound.
    AUTH_SIGN_IN_FAILED = "auth.sign_in_failed"
    AUTH_SIGNED_OUT = "auth.signed_out"
    # A rotated refresh token was presented again: possible token theft (R5).
    AUTH_REFRESH_REUSED = "auth.refresh_reused"
    # M1-P5: onboarding and staff management.
    CLINIC_CREATED = "clinic.created"
    CLINIC_ACTIVATED = "clinic.activated"
    CLINIC_UPDATED = "clinic.updated"
    DOCTOR_ADDED = "doctor.added"
    DOCTOR_UPDATED = "doctor.updated"
    STAFF_INVITED = "staff.invited"
    STAFF_ACCEPTED = "staff.accepted"
    STAFF_ROLE_CHANGED = "staff.role_changed"
    STAFF_DEACTIVATED = "staff.deactivated"
    # M6a-P5: a deactivated member invited back (DEACTIVATED -> INVITED). Like staff.invited, the
    # metadata holds the target user, the role and the delivery (email or link); never an address.
    STAFF_REINVITED = "staff.reinvited"
    # M2-P2: patients. Metadata holds the code and field names, never a name or a phone number.
    PATIENT_CREATED = "patient.created"
    PATIENT_UPDATED = "patient.updated"
    # M2-P3: consent is evidence (DPDP). Metadata holds the flags and on whose behalf, no names.
    PATIENT_CONSENT_CHANGED = "patient.consent_changed"
    PATIENT_OPTED_OUT = "patient.opted_out"
    PATIENT_OPTED_IN = "patient.opted_in"
    # M2-P4: one row per imported patient, by the ops user. Metadata: the code and the import ID.
    PATIENT_IMPORTED = "patient.imported"
    # M9-P3 (RUNBOOK §43): a data request run by support on the clinic owner's written request.
    # Written as SYSTEM (the support command has no session). Metadata: the code and counts only.
    PATIENT_DATA_EXPORTED = "patient.data_exported"
    PATIENT_ERASED = "patient.erased"
    # M3-P1: schedules. Metadata: counts, dates and kinds only.
    SCHEDULE_CHANGED = "schedule.changed"
    SCHEDULE_EXCEPTION_ADDED = "schedule.exception_added"
    SCHEDULE_EXCEPTION_REMOVED = "schedule.exception_removed"
    # M3-P2: bookings. Metadata: IDs, mode, token or slot, source and cancel reason; never a name,
    # the appointment's reason or the cancel note.
    APPOINTMENT_BOOKED = "appointment.booked"
    APPOINTMENT_CANCELLED = "appointment.cancelled"
    APPOINTMENT_RESCHEDULED = "appointment.rescheduled"
    # M3-P3: the queue. Metadata: from, to, session and doctor IDs.
    APPOINTMENT_STATUS_CHANGED = "appointment.status_changed"
    # M4-P1: visits (spec prescriptions R16, R17). Metadata: IDs, revisions, counts and the names of
    # changed fields, never their values. Reads are one row per logical view, never per entity.
    VISIT_STARTED = "visit.started"
    VISIT_UPDATED = "visit.updated"
    VISIT_COMPLETED = "visit.completed"
    VISIT_ADDENDUM_ADDED = "visit.addendum_added"
    VISIT_VIEWED = "visit.viewed"
    PATIENT_VISITS_VIEWED = "patient.visits_viewed"
    # M4-P2: prescriptions. Metadata: visit, version, revision, counts, language and delivery
    # state; never a medicine, a dose or advice text (R17).
    PRESCRIPTION_CREATED = "prescription.created"
    PRESCRIPTION_UPDATED = "prescription.updated"
    PRESCRIPTION_DISCARDED = "prescription.discarded"
    PRESCRIPTION_ISSUED = "prescription.issued"
    PRESCRIPTION_REVISED = "prescription.revised"
    PRESCRIPTION_VIEWED = "prescription.viewed"
    # M4-P4: one row per PDF download (R16, spec D6). Metadata: visit, version, paper size, the
    # caller's role and whether this download rendered it; never content.
    PRESCRIPTION_PDF_DOWNLOADED = "prescription.pdf_downloaded"
    # M4-P5: patient links (R13). Metadata: the link's ID, the version shown, the language, an
    # attempt number; never digits, a phone number or content. Patients act as PATIENT_LINK.
    PATIENT_LINK_OPENED = "patient_link.opened"
    PATIENT_LINK_CHALLENGE_FAILED = "patient_link.challenge_failed"
    PATIENT_LINK_LOCKED = "patient_link.locked"
    PATIENT_LINK_CREATED = "patient_link.created"
    PATIENT_LINK_RESET = "patient_link.reset"
    PATIENT_LINK_REPLACED = "patient_link.replaced"
    # M4-P3: a doctor's favourites and templates. Metadata: none (the entity ID says which);
    # never a name or a medicine. Lists and suggestions are not audited (decision 4A).
    RX_FAVOURITE_CREATED = "rx_favourite.created"
    RX_FAVOURITE_UPDATED = "rx_favourite.updated"
    RX_FAVOURITE_DELETED = "rx_favourite.deleted"
    RX_TEMPLATE_CREATED = "rx_template.created"
    RX_TEMPLATE_UPDATED = "rx_template.updated"
    RX_TEMPLATE_DELETED = "rx_template.deleted"
    # M5-P1: the platform's retention purge, written as SYSTEM. Metadata: row counts only.
    RETENTION_PURGED = "retention.purged"
    # M5-P2 (prescriptions R15): a pending link not sent, written as SYSTEM. Metadata: the
    # version and the reason (``too_old``, ``no_consent`` or ``no_link``).
    PRESCRIPTION_LINK_EXPIRED = "prescription.link_expired"
    # M5-P4 (spec §7): reminders. Metadata: the patient, doctor, source, follow-up date and
    # revision; written as STAFF, or as SYSTEM when a prescription's revision cancels one.
    REMINDER_SCHEDULED = "reminder.scheduled"
    REMINDER_RESCHEDULED = "reminder.rescheduled"
    REMINDER_CANCELLED = "reminder.cancelled"
    # M6a-P3 (ADR-0015): patient accounts, written as PATIENT on the ``patient_account`` entity,
    # and staff Google sign-in, written as STAFF. Metadata: the sign-in method, the session ID,
    # whether a Google identity was linked now, a failure reason; never an email or a name.
    PATIENT_ACCOUNT_CREATED = "patient_account.created"
    PATIENT_SIGNED_IN = "patient.signed_in"
    PATIENT_SIGN_IN_FAILED = "patient.sign_in_failed"
    PATIENT_SIGNED_OUT = "patient.signed_out"
    PATIENT_REFRESH_REUSED = "patient.refresh_reused"
    STAFF_SIGNED_IN_GOOGLE = "staff.signed_in_google"
    # M6a-P4 (ADR-0016): password reset and email verification. Written as STAFF or PATIENT about
    # the account itself. Metadata: which email, how many sessions a reset ended; never an
    # address or a token. A request for an address with no account writes nothing.
    AUTH_PASSWORD_RESET_REQUESTED = "auth.password_reset_requested"
    AUTH_PASSWORD_RESET = "auth.password_reset"
    PATIENT_PASSWORD_RESET = "patient.password_reset"
    PATIENT_EMAIL_VERIFIED = "patient.email_verified"
    # M6a-P7 (decision 8A): a member's notification choices. Metadata: the kinds turned on and
    # off. Reading notifications is not audited (a convenience, not a disclosure).
    NOTIFICATION_PREFERENCES_CHANGED = "notification.preferences_changed"
    # M6a-P8 (FR-AUD-01 "data exports", FR-AUD-03): an owner exported the clinic's audit log.
    # Metadata: the range and the row count.
    AUDIT_EXPORTED = "audit.exported"
    # M6b-P1 (patient portal spec §7): linking a patient account to a clinic record, on the
    # ``patient`` entity. Invited is STAFF; linked is PATIENT; unlinked is PATIENT or STAFF.
    # Metadata: the link or invite ID, the method, who unlinked, the invite's expiry; never an
    # email, a name or a digit. Reading the portal is not audited (decision 7A).
    # M6b-P4: a patient's booking request (PATIENT), and staff booking over its hold (STAFF).
    BOOKING_REQUEST_CREATED = "booking_request.created"
    # M6c-P1 (clinic-onboarding R20): an application and its confirmed email (APPLICANT, no
    # clinic). Metadata: the application ID, kind and doctor count only.
    APPLICATION_SUBMITTED = "application.submitted"
    APPLICATION_EMAIL_VERIFIED = "application.email_verified"
    # M6c-P2 (R26-R34): the review, by an OPS_REVIEWER (OPS actor, no clinic). Metadata: IDs, the
    # check's result and the rejection reason code; never the note or the message.
    APPLICATION_VIEWED = "application.viewed"
    APPLICATION_CERTIFICATE_VIEWED = "application.certificate_viewed"
    APPLICATION_TAKEN = "application.taken"
    APPLICATION_DOCTOR_CHECKED = "application.doctor_checked"
    APPLICATION_REJECTED = "application.rejected"
    # M6c-P3 (R41): approval creates the clinic; verification of clinics and doctors.
    APPLICATION_APPROVED = "application.approved"
    CLINIC_VERIFIED = "clinic.verified"
    DOCTOR_VERIFIED = "doctor.verified"
    # M6c-P4 (R50-R58): suspension and listing.
    CLINIC_SUSPENDED = "clinic.suspended"
    CLINIC_REACTIVATED = "clinic.reactivated"
    CLINIC_LISTING_CHANGED = "clinic.listing_changed"
    DOCTOR_VISIBILITY_CHANGED = "doctor.visibility_changed"
    # M6d-P1 (FR-BIL-01): the fee schedule. IDs, the kind and amounts in paise only.
    FEES_SERVICE_ADDED = "fees.service_added"
    FEES_SERVICE_CHANGED = "fees.service_changed"
    FEES_DOCTOR_PRICE_SET = "fees.doctor_price_set"
    # M6d-P2 (FR-BIL-02, 07): bills and credit notes. IDs, numbers and amounts only.
    BILL_DRAFTED = "bill.drafted"
    BILL_CHANGED = "bill.changed"
    BILL_DISCARDED = "bill.discarded"
    BILL_ISSUED = "bill.issued"
    BILL_CREDITED = "bill.credited"
    # M6d-P3 (FR-BIL-03): payments and refunds. IDs, the kind, mode and amount only.
    PAYMENT_RECORDED = "payment.recorded"
    PAYMENT_VOIDED = "payment.voided"
    # M6d-P4 (FR-BIL-04): receipts and their patient links. IDs and the state only.
    BILL_RECEIPT_DOWNLOADED = "bill.receipt_downloaded"
    RECEIPT_LINK_CREATED = "receipt_link.created"
    RECEIPT_LINK_OPENED = "receipt_link.opened"
    RECEIPT_LINK_DOWNLOADED = "receipt_link.downloaded"
    # M6d-P5 (FR-BIL-06): the day's collection exported as CSV (the day and the row count).
    COLLECTION_EXPORTED = "collection.exported"
    # M6d-P6 (FR-VIS-04): reports on visits. IDs, the type and size only, never the file name.
    VISIT_ATTACHMENT_ADDED = "visit.attachment_added"
    VISIT_ATTACHMENT_OPENED = "visit.attachment_opened"
    VISIT_ATTACHMENT_DELETED = "visit.attachment_deleted"
    VISIT_ATTACHMENT_SHARED = "visit.attachment_shared"
    VISIT_ATTACHMENT_UNSHARED = "visit.attachment_unshared"
    # M6d-P7 (FR-SUB-01): ops changed a clinic's plan (from and to).
    SUBSCRIPTION_PLAN_CHANGED = "subscription.plan_changed"
    # M8-P5 (FR-BIL-WA-02, Q8): ops on the clinic's MediEase invoice (its ID, month and number;
    # the UPI reference never).
    INVOICE_DRAFTED = "invoice.drafted"
    INVOICE_ISSUED = "invoice.issued"
    INVOICE_PAID = "invoice.paid"
    INVOICE_VOIDED = "invoice.voided"
    # M8 credit notes: the invoice cancelled in full (its number and the credit note's; the
    # reason is on the credit note, not here).
    INVOICE_CREDITED = "invoice.credited"
    # M8-P1 (Q1): ops connected, replaced or disconnected the clinic's own WhatsApp number
    # (the number's ID only; never the token or the app secret).
    WHATSAPP_CONNECTED = "whatsapp.connected"
    WHATSAPP_DISCONNECTED = "whatsapp.disconnected"
    # Issue #133 (Q-T2): MediEase changed the clinic's timezone (from and to).
    CLINIC_TIMEZONE_CHANGED = "clinic.timezone_changed"
    # M6b-P5 (R34-R43, R32): the answers. IDs and the decline reason code only, never the note.
    BOOKING_REQUEST_ACCEPTED = "booking_request.accepted"
    BOOKING_REQUEST_DECLINED = "booking_request.declined"
    BOOKING_REQUEST_PROPOSED = "booking_request.proposed"
    BOOKING_REQUEST_EXPIRED = "booking_request.expired"
    APPOINTMENT_HOLD_OVERRIDDEN = "appointment.hold_overridden"
    PATIENT_PORTAL_INVITED = "patient.portal_invited"
    PATIENT_PORTAL_LINKED = "patient.portal_linked"
    PATIENT_PORTAL_UNLINKED = "patient.portal_unlinked"
    # M7b (prescription-uploads R11, R12, R19): an upload verified (the clinic, the prescription and
    # the access) and a wrong last-4 answer on one (the attempt number). Actor PATIENT; IDs only.
    PRESCRIPTION_UPLOAD_VERIFIED = "prescription_upload.verified"
    PRESCRIPTION_UPLOAD_CHALLENGE_FAILED = "prescription_upload.challenge_failed"
    # M7e-E2 (ADR-0025): a device added for web push or removed, by its owner (actor PATIENT or
    # STAFF; no clinic). Metadata holds the device's ID and fixed-vocabulary label only, never the
    # endpoint or keys.
    PUSH_DEVICE_ADDED = "push_device.added"
    PUSH_DEVICE_REMOVED = "push_device.removed"
