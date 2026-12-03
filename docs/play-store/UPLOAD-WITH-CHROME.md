# Upload SAMAY to Play Console with Claude in Chrome

For a Claude Code session on the owner's computer with the Claude in Chrome extension connected and
Play Console signed in as digitalsolution2079@gmail.com.

## Files (on this computer)
| File | Where |
|---|---|
| `SAMAY-1.0.0-1.aab` (≈107 MB, versionCode 1, signed with the upload key) | Downloaded from the Claude chat (not in git: over GitHub's 100 MB limit). Usually `~/Downloads/` |
| Listing text, data safety, content rating answers | `docs/play-store/LISTING.md` |
| App icon 512×512 | `docs/play-store/icon-512.png` |
| Feature graphic 1024×500 | `docs/play-store/feature-graphic-1024x500.png` |
| Phone screenshots (upload in order) | `docs/play-store/screenshots/01-home.png` … `06-profile.png` |

## Steps
1. **Create app** — App name `SAMAY — Hajiri App`, default language English (United States), App, Free. Accept the declarations.
2. **Test and release → Internal testing → Create new release** — keep Google Play App Signing (default),
   upload the AAB, release name `1.0.0 (1)`, notes "First release of SAMAY — A Hajiri App.", Save → Review.
   Roll out to internal testing only if Play Console allows it at this stage.
3. **Testers** — create an email list with the addresses the owner gives; copy the opt-in link for the owner.
4. **Grow users → Store presence → Main store listing** — English text from LISTING.md §2, graphics above.
   Add translation **Nepali (ne-NP)** with LISTING.md §3.
5. **Policy and programs → App content** — fill from LISTING.md §5: privacy policy URL, ads (No),
   app access, content rating questionnaire, target audience (18+), news/COVID/government (No),
   data safety, account deletion URL.
6. **App access:** the demo reviewer account does not exist yet (the live server is not installed). Select
   "All or some functionality is restricted" and leave the credentials as a draft, or skip this section and report it.

## Rules
- Do **not** submit for review, start a closed/open/production track, or pay anything.
- Stop and ask the owner at any identity verification, payment, account-type, or legal declaration step.
- Package name `com.digitalsolutionnepal.samay` is permanent — confirm before the first upload.
- Report at the end: what was completed, what is left, and the internal-testing opt-in link.
