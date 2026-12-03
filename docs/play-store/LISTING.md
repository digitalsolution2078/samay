# Google Play listing — SAMAY (com.digitalsolutionnepal.samay)

Upload in Play Console (digitalsolution2079@gmail.com). Everything below is copy-paste ready.
Files in this folder: `icon-512.png` (512×512 app icon), `feature-graphic-1024x500.png`, `screenshots/` (6 phone screenshots).

## 1. Create app
| Field | Value |
|---|---|
| App name | SAMAY — Hajiri App |
| Default language | English (United States) – en-US. Add translation: Nepali – ne-NP |
| App or game | App |
| Free or paid | Free (the app is free; organizations subscribe on the website) |
| Category | Business |
| Contact email | *(the support email you want shown publicly)* |
| Website | https://samay.digitalsolutionnepal.com |
| Privacy policy URL | https://samay.digitalsolutionnepal.com/privacy |

**Package name is permanent:** `com.digitalsolutionnepal.samay`.

## 2. Store listing — English (en-US)
**App name (≤30):** SAMAY — Hajiri App

**Short description (≤80):** Staff attendance with GPS, QR & offline check-in, BS calendar and leave.

**Full description (≤4000):**
```
SAMAY — A Hajiri App (समय — हाजिरी एप) is the attendance app for employees of organizations that use SAMAY, built for Nepal by Digital Solution Pvt. Ltd.

CHECK IN AND OUT IN SECONDS
• One large Check in / Check out button with a live clock
• GPS check-in inside your office area, with clear accuracy and distance information
• Scan the rotating office QR code (old screenshots do not work)
• Field and remote staff modes
• Breaks and multiple work sessions per day, including night shifts

WORKS WITHOUT INTERNET
• Attendance is saved on your phone when you are offline and sent automatically when you reconnect
• Clearly marked as "Pending sync" until the server confirms it

NEPALI CALENDAR BUILT IN
• Bikram Sambat (BS) and AD dates, Nepali month names and Devanagari numerals
• Full app in English and नेपाली

YOUR ATTENDANCE, LEAVE AND RECORDS
• Monthly attendance history with status for every day
• Request leave and see your balances; holidays and weekly offs are handled automatically
• Request a correction for a missed check-in or check-out
• Digital employee ID card with a verification QR
• Emergency SOS to alert your organization's chosen contacts (not an emergency service)

PRIVACY FIRST
• Location is recorded only at the moment you check in or out — never in the background
• Your organization's data is kept separate from every other organization
• Delete your account any time from Profile → Delete account

HOW TO START
Your employer creates an organization on samay.digitalsolutionnepal.com (free for up to 10 employees) and invites you. Open the invitation link or enter your organization's code in the app.
```

## 3. Store listing — Nepali (ne-NP)
**App name:** समय — हाजिरी एप

**Short description:** GPS, QR र अफलाइन चेक इन, विक्रम संवत् पात्रो र बिदासहितको कर्मचारी हाजिरी।

**Full description:**
```
समय — हाजिरी एप (SAMAY) समय प्रयोग गर्ने संस्थाका कर्मचारीहरूको हाजिरी एप हो, जुन डिजिटल सोल्युसन प्रा. लि. ले नेपालका लागि बनाएको हो।

केही सेकेन्डमै चेक इन/चेक आउट
• प्रत्यक्ष घडीसहित ठूलो चेक इन / चेक आउट बटन
• कार्यालय क्षेत्रभित्र GPS बाट चेक इन, शुद्धता र दूरीको स्पष्ट जानकारी
• कार्यालयको परिवर्तन भइरहने QR स्क्यान (पुरानो स्क्रिनसट चल्दैन)
• फिल्ड र रिमोट कर्मचारीका लागि छुट्टै मोड
• विश्राम, दिनमा धेरै पटक काम, रातको सिफ्टसमेत

इन्टरनेट नहुँदा पनि
• अफलाइन हुँदा हाजिरी फोनमै सुरक्षित हुन्छ र इन्टरनेट जोडिएपछि आफैँ पठाइन्छ

नेपाली पात्रो
• विक्रम संवत् र अंग्रेजी मिति, नेपाली महिना र अङ्क
• पूरै एप नेपाली र अंग्रेजीमा

हाजिरी, बिदा र अभिलेख
• महिनाभरिको हाजिरी विवरण
• बिदा माग्नुहोस्, बाँकी बिदा हेर्नुहोस्
• छुटेको चेक इन/आउट सच्याउन अनुरोध
• प्रमाणीकरण QR सहितको डिजिटल परिचयपत्र
• आपतकालीन SOS (आपतकालीन सेवा होइन)

गोपनीयता
• स्थान चेक इन/आउट गर्दा मात्र लिइन्छ, पृष्ठभूमिमा कहिल्यै होइन
• प्रोफाइल → खाता मेटाउनुहोस् बाट जुनसुकै बेला खाता मेटाउन सकिन्छ

सुरु गर्न: तपाईंको संस्थाले samay.digitalsolutionnepal.com मा संस्था बनाएर (१० जनासम्म निःशुल्क) तपाईंलाई निम्तो पठाउँछ।
```

## 4. Graphics
| Asset | File / action |
|---|---|
| App icon 512×512 | `icon-512.png` |
| Feature graphic 1024×500 | `feature-graphic-1024x500.png` |
| Phone screenshots (2–8, required) | `screenshots/01-home.png` … `06-profile.png` (6 × 1080×1920, upload in order). Rendered from the app's own code via React Native Web with sample data (demo organization "Himalayan Traders (Demo)"); regenerate with `tools/play-screenshots/`. Replace with captures from a real phone later if you prefer. |

## 5. App content (Policy → App content)
**Privacy policy:** https://samay.digitalsolutionnepal.com/privacy

**Ads:** No, the app does not contain ads.

**App access:** *All or some functionality is restricted* → add instructions:
```
SAMAY is for employees of organizations. Use this demo employee account:
Email: <reviewer email>   Password: <reviewer password>
Sign in with Email on the first screen. Check in works inside the demo office geofence; outside it the app explains why check-in is refused. Use QR check-in by scanning the code at https://samay.digitalsolutionnepal.com/qr-display/<branch-id> (admin login required) or check Attendance/Leave/Profile tabs.
```
*(Create this demo organization + employee on the live server before submitting; reviewers' location is outside Nepal, so set the demo policy "outside geofence" action to "review" or use web/QR-friendly settings.)*

**Content rating (IARC questionnaire):** Category *Utility, Productivity, Communication or Other* → answer **No** to violence, sexuality, language, controlled substances, gambling; **Users can interact/share content: No**; **Shares user location with other users: Yes** (employers/admins see check-in location); **Digital purchases: No** → expected rating Everyone / 3+.

**Target audience:** 18 and over (workplace app). Not designed for children.

**News app:** No. **COVID-19 contact tracing:** No. **Government app:** No. **Financial features:** None.

**Account deletion:** In-app: Profile → Delete account. Web URL: https://samay.digitalsolutionnepal.com/delete-account

### Data safety form
Data is encrypted in transit: **Yes**. Users can request deletion: **Yes**. Data shared with third parties: **No** (service providers acting on our behalf are not "sharing").

| Data type | Collected | Shared | Optional? | Purposes |
|---|---|---|---|---|
| Location → Precise location | Yes | No | Required for GPS check-in (organization's choice) | App functionality, Fraud prevention/security |
| Location → Approximate location | Yes | No | Same as above | App functionality |
| Personal info → Name | Yes | No | Required | App functionality, Account management |
| Personal info → Email address | Yes | No | Optional (phone sign-in possible) | Account management, Developer communications |
| Personal info → Phone number | Yes | No | Optional | Account management |
| Personal info → User IDs | Yes | No | Required | App functionality, Account management |
| Photos | No (QR scanning uses the camera live; nothing stored) | — | — | — |
| App activity → Other user-generated content (leave/correction reasons) | Yes | No | Optional | App functionality |
| App info and performance → Diagnostics | No | — | — | — |
| Device or other IDs | Yes | No | Required | Fraud prevention/security |

Background location: **not requested** (the app has no background-location permission).

### Permissions declared by the build
`ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION` (check-in only), `CAMERA` (QR scan), `INTERNET`, `ACCESS_NETWORK_STATE`, `USE_BIOMETRIC` (secure storage). No background location, no SMS, no contacts.

## 6. Release
1. **Setup → App signing:** use *Google Play App Signing* (default). Upload the bundle signed with the **upload key** (`samay-upload.p12`, kept by you).
2. **Testing → Internal testing → Create release:** upload `SAMAY-1.0.0-1.aab`, release notes: "First release of SAMAY — A Hajiri App."
3. Add testers (your team's Gmail addresses) and install from the opt-in link.
4. **Production access:** if digitalsolution2079@gmail.com is a *personal* developer account created after Nov 2023, Google requires a **closed test with at least 12 testers for 14 days** before you can apply for production. Organization accounts (registered with a D-U-N-S number) skip this.
5. Every new upload needs a higher versionCode: build with `SAMAY_BUILD_NUMBER=2`, `3`, ….
