# Biometric Device Integration

## Model
Physical attendance machines (fingerprint / face / RFID) usually sit on the office LAN and speak vendor protocols. SAMAY uses a **gateway** model:

```
[Device(s)] --LAN/vendor SDK--> [SAMAY Gateway (office PC/RPi)] --HTTPS + X-Device-Key--> POST /v1/devices/ingest
```

- The gateway pulls punch logs (user id + timestamp + optional direction) and pushes them in batches (≤ 1000).
- **No biometric templates ever leave the device or reach SAMAY.** Only the device's numeric user id and the punch time.
- Ingestion is idempotent (device + user id + timestamp), so the gateway can resend safely after outages.
- Direction `auto` alternates check-in/check-out based on the employee's current state; explicit `in`/`out`/break directions are honoured.
- Unmapped device user ids are rejected and reported in `device_sync_logs`.
- Punches are recorded with method `biometric` and the organization's policy/shift rules.

## Admin setup
1. Integrations → Devices → Register device (Business plan). Copy the one-time device key.
2. Map device user ids to employees (`PUT /v1/devices/:id/users`).
3. Install/configure the gateway with the API URL and device key.

## Supported-device compatibility list
| Vendor / model | Protocol | Status |
|---|---|---|
| *(none yet)* | — | No device has been tested. Do not advertise compatibility until a device passes the test plan below. |

ZKTeco-compatible devices are a likely first target (their push/pull protocols are widely deployed), but compatibility is **not claimed** until tested with real hardware.

## Device test plan (per model)
- Pull/push of ≥ 1,000 punches; resend same batch → all duplicates.
- Clock drift on device vs server (document handling; device time is trusted only within the offline window policy).
- Network loss for 24 h then catch-up.
- Mapping changes (employee leaves, id reused).
