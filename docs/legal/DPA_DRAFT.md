# Data Processing Addendum — DRAFT FOR LEGAL REVIEW

- **Roles:** Organization = controller; Digital Solution Pvt. Ltd. = processor for employee data.
- **Subject matter:** attendance, leave, scheduling and employee records submitted by the organization.
- **Categories of data subjects:** the organization's employees, contractors, interns; administrators.
- **Categories of data:** identity and contact data, employment data, attendance events, point-in-time location at attendance events, device metadata; optionally selfie images (only if enabled and storage configured); no biometric templates.
- **Instructions:** processing only to provide the service and as configured by the organization (policies, retention periods).
- **Confidentiality:** staff access is role-restricted; platform staff cannot view employee-level records through the product; any exceptional access requires a documented justification and is audited.
- **Security measures:** see docs/SECURITY_PRIVACY.md (tenant isolation via database row-level security, encryption in transit, access control, audit logging, backups).
- **Sub-processors:** [list hosting, database, email, SMS, push, payment providers once selected]; notice of changes.
- **Data subject requests:** processor assists via export/correction/deletion tools.
- **Breach notification:** without undue delay after becoming aware [timeline per law].
- **Deletion/return:** on termination, export available for [N] days, then deletion from production within [N] days and from backups within the backup retention window.
- **International transfers:** [depends on hosting region selection].
