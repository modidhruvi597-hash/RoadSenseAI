# RoadSense AI – Intelligent Road Damage Detection and Complaint Management System

## 1. Project Overview

RoadSense AI is a B.Tech project prototype for collecting road-damage complaints and helping maintainers monitor their resolution. The application provides a React dashboard, a FastAPI backend, and a configurable SQL database (SQLite locally, PostgreSQL when `DATABASE_URL` is set).

Citizens or operators can submit a complaint with a road location, damage type, description, and optional road image. The system generates a complaint ID, stores the complaint, calculates a rule-based severity score and label, and allows the complaint status to be updated.

**Important:** The current implementation does not perform trained-model or computer-vision-based road damage detection. Severity is assigned by predefined damage-type weights and keyword-based description rules. Genuine AI-based image detection is future scope.

## 2. Problem Statement

Road damage such as potholes, cracks, and water logging is often reported through informal channels, making it difficult to maintain a structured record or track resolution. RoadSense AI provides a centralized complaint workflow in which reports can be registered, searched, filtered, prioritized, and monitored.

## 3. Objectives

- Provide a structured digital complaint registration workflow.
- Store complaint details and optional road images.
- Assign a transparent rule-based severity score and label.
- Present complaint status and severity distributions in a dashboard.
- Allow complaint status updates and detailed record viewing.
- Demonstrate a complete frontend, backend, and database prototype for academic submission.

## 4. Key Features

- Complaint registration with name, location, damage type, and description.
- Optional JPG, PNG, or WEBP image upload with a 5 MB limit.
- Server-side image type and file-signature validation.
- Unique `RS-XXXXXXXX` complaint IDs.
- Rule-based severity classification:
  - Pothole: base score 80
  - Crack: base score 45
  - Road Breakage: base score 90
  - Water Logging: base score 60
  - Other: base score 40
- Severity levels: High, Medium, and Low.
- Complaint status workflow: Pending, In Progress, Resolved, and Rejected.
- Dashboard totals and status/severity distributions.
- Complaint search and status/severity filters.
- Complaint detail modal.
- Static image preview and full-size image access.
- Automatic dashboard refresh and backend health indication.
- Responsive React interface.

## 5. Technology Stack

### Backend

- Python
- FastAPI
- Pydantic
- Uvicorn
- SQLAlchemy
- SQLite for local development; PostgreSQL with psycopg when configured
- Optional Supabase Storage for private image storage

### Frontend

- React 19
- Vite
- JavaScript and JSX
- CSS
- Native Fetch API

### Development Tools

- npm
- ESLint
- Python virtual environment

## 6. System Architecture

```text
React/Vite Frontend
        |
        | HTTP/JSON and multipart image upload
        v
FastAPI Backend
        |
        +--> SQLite or PostgreSQL complaints database
        |
        +--> Local backend/uploads or private Supabase Storage
```

The frontend communicates directly with a locally hosted FastAPI server at `http://127.0.0.1:8000`. FastAPI validates and stores complaint data, updates complaint statuses, stores uploaded images, and serves dashboard statistics. Local filesystem and SQLite remain the defaults. When configured, PostgreSQL and private Supabase Storage are used without automatic fallback.

## 7. Project Folder Structure

```text
RoadSenseAI/
├── backend/
│   ├── main.py
│   ├── roadsense.db
│   ├── uploads/
│   │   └── .gitkeep
│   └── .venv/
├── frontend/
│   ├── public/
│   ├── src/
│   │   ├── App.jsx
│   │   ├── App.css
│   │   ├── index.css
│   │   └── main.jsx
│   ├── .env.example
│   ├── package.json
│   ├── package-lock.json
│   ├── vite.config.js
│   └── eslint.config.js
├── .env.example
├── .gitignore
└── README.md
```

`backend/.venv/`, `frontend/node_modules/`, and `frontend/dist/` are local/generated directories and are excluded by the project ignore rules.

`backend/roadsense.db` and files under `backend/uploads/` are excluded from Git except for `backend/uploads/.gitkeep`, so existing local data and images are not added to a public repository.

## 8. Installation and Setup

### Prerequisites

- Python 3.10 or newer
- Node.js and npm
- Git

The backend dependencies are listed in `backend/requirements.txt`. Install them using the project virtual environment from the `RoadSenseAI` project root. SQLAlchemy, psycopg, and the Supabase Python SDK are included for optional PostgreSQL and Storage deployments.

### 1. Clone or open the project

```bash
cd RoadSenseAI
```

### 2. Set up the backend

From the `RoadSenseAI` project root, create and use the existing backend virtual-environment location:

```powershell
python -m venv backend\.venv
.\backend\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
```

Copy the root environment template and enter your backend settings locally:

```powershell
Copy-Item .env.example .env
```

For Supabase PostgreSQL, set `DATABASE_URL`, `SUPABASE_URL`, and `SUPABASE_ANON_KEY` in the root `.env`. For local SQLite, leave those three values blank. Never commit `.env` or share its contents.

PowerShell activation is optional. You can activate the environment if you prefer:

```powershell
.\backend\.venv\Scripts\Activate.ps1
```

Command Prompt activation is also available if needed:

```bat
backend\.venv\Scripts\activate.bat
```

Pydantic is installed as a FastAPI dependency. The verified run command below uses the virtual-environment Python directly, so activating the environment is not required.

### 3. Set up the frontend

In a separate terminal:

```bash
cd frontend
npm install
```

Create `frontend/.env` from `frontend/.env.example`. Set `VITE_API_URL` to the FastAPI origin, and set both `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` to enable Supabase sign-in in the existing frontend. Restart Vite after changing these values.

## 9. How to Run the Backend

From the `RoadSenseAI` project root, run:

```powershell
$env:ROADSENSE_ALLOW_INSECURE_LOCAL_AUTH = "true"
.\backend\.venv\Scripts\python.exe -m uvicorn backend.main:app --reload
```

The explicit flag enables unauthenticated maintainer routes only for local SQLite development without Supabase. Do not set it for a public or PostgreSQL deployment. PowerShell activation is optional; this command uses the backend virtual-environment Python directly. You do not need to change into the `backend` directory.

The API will be available at:

- API root: `http://127.0.0.1:8000/`
- Health endpoint: `http://127.0.0.1:8000/health`
- Interactive Swagger documentation: `http://127.0.0.1:8000/docs`

## 10. How to Run the Frontend

From the `frontend` directory:

```bash
npm run dev
```

Open the local URL printed by Vite, normally `http://localhost:5173/`.

Other available frontend commands:

```bash
npm run build
npm run lint
npm run preview
```

## 11. API Overview

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/` | Returns the API welcome message and running status. |
| `GET` | `/health` | Returns service and database health information. |
| `POST` | `/complaints` | Creates a complaint and calculates rule-based severity. |
| `GET` | `/complaints` | Returns all complaints ordered by creation time, newest first. |
| `GET` | `/complaints/{complaint_id}` | Returns one complaint. |
| `PATCH` | `/complaints/{complaint_id}/status?status=VALUE` | Updates status to Pending, In Progress, Resolved, or Rejected. |
| `POST` | `/complaints/{complaint_id}/image` | Uploads an image for an existing complaint. |
| `GET` | `/dashboard` | Returns dashboard totals and status/severity counts. |
| `GET` | `/uploads/{filename}` | Serves an uploaded image. |

Example complaint request body:

```json
{
  "name": "Citizen Name",
  "location": "Road location or landmark",
  "description": "Detailed description of the road damage",
  "damage_type": "Pothole",
  "latitude": null,
  "longitude": null
}
```

The frontend can only send the name, location, description, and damage type. Although latitude and longitude exist in the backend schema and database, the current frontend does not provide GPS or coordinate capture.

## 12. Database Overview

By default, the backend uses `backend/roadsense.db`, a SQLite database initialized by `backend/main.py`. Setting `DATABASE_URL` switches SQLAlchemy to the configured database; PostgreSQL URLs use psycopg. A database connection failure is reported and does not switch back to SQLite.

### `complaints` table

| Column | Type | Purpose |
|---|---|---|
| `id` | TEXT | Primary complaint identifier. |
| `name` | TEXT | Citizen or reporter name. |
| `location` | TEXT | Road location or landmark. |
| `description` | TEXT | Description of the road damage. |
| `damage_type` | TEXT | Pothole, Crack, Road Breakage, Water Logging, or Other. |
| `severity` | TEXT | High, Medium, or Low. |
| `score` | INTEGER | Rule-based score from 40 to 100. |
| `latitude` | REAL | Optional coordinate; not captured by the current frontend. |
| `longitude` | REAL | Optional coordinate; not captured by the current frontend. |
| `image` | TEXT | Stored image URL path. |
| `status` | TEXT | Pending, In Progress, Resolved, or Rejected. |
| `created_at` | TEXT | UTC submission timestamp. |

The database may contain personal or project-demonstration information. It is intentionally excluded from public GitHub publication by the root `.gitignore`.

## 13. Current Implementation and Limitations

### Implemented

- FastAPI complaint and dashboard APIs.
- SQLite persistence.
- React dashboard and complaint form.
- Complaint status management.
- Image upload and static serving.
- Search and filtering.
- Complaint detail display.
- Rule-based severity scoring.

### Limitations

- No trained AI model or computer-vision-based road damage detection is implemented.
- Uploaded images are not automatically analyzed.
- Severity depends on the selected damage type and keywords in the description.
- The frontend API URL defaults to `http://127.0.0.1:8000` for local development and can be set for deployment.
- Latitude and longitude are supported by the backend schema but are not captured or displayed by the frontend.
- Maintainer dashboard, complaint reads, status changes, and image operations require a Supabase Auth user whose trusted `app_metadata.role` is `maintainer` when Supabase is configured.
- The public complaint-submission endpoint remains unauthenticated; local development without Supabase also keeps the existing unauthenticated behavior.
- Citizen accounts, complaint ownership, and public-submission abuse controls are not implemented.
- No email, SMS, or push notifications are implemented.
- No map view or geolocation workflow is implemented.
- No pagination or audit history is implemented.
- No automated backend or frontend test suite is included.
- The backend can be configured for PostgreSQL and private Supabase Storage, but data migration, production deployment hardening, and operational verification are not included in this phase.
- No production hosting or cloud deployment is configured.
- CORS allows local development origins by default and can be restricted to configured frontend origins.
- Existing personal or demo complaint data and uploaded images should not be published publicly without review and anonymization.

## 14. Future Scope

- Integrate a verified and trained computer-vision model for road image analysis.
- Automatically classify damage types and estimate severity from images.
- Add confidence scores and explainable detection results.
- Add browser geolocation or map-based coordinate capture.
- Add maps for viewing and prioritizing complaint locations.
- Add citizen authentication, complaint ownership, and abuse controls for public submissions.
- Add email/SMS/push notifications.
- Add complaint edit, deletion, assignment, and resolution history features.
- Add pagination, audit logs, and API rate limiting.
- Configure environment variables for API URLs and deployment settings.
- Add automated backend and frontend tests.
- Add a backend dependency lock file or migration to `requirements.txt` or `pyproject.toml`.
- Replace SQLite with a production database if concurrent multi-user deployment is required.
- Deploy the frontend and backend as managed services.

## 15. Team / Contributors

Team member names have not been recorded in this repository. Add approved contributor names and roles here before submission.

## 16. License

No license has been selected yet. The code is currently not accompanied by a publication license. A license should be added explicitly before anyone relies on this repository for reuse or redistribution.

## 17. Storage Configuration and Deployment (Render + Vercel)

### Local development (defaults)

With no `DATABASE_URL` or Supabase variables configured, the backend uses SQLite at `backend/roadsense.db` and saves images under `backend/uploads/`. Set `ROADSENSE_ALLOW_INSECURE_LOCAL_AUTH=true` to run this local mode without sign-in; the flag is rejected when PostgreSQL or Supabase Auth is configured. `ROADSENSE_DATA_DIR` can point to another local data directory; it contains the SQLite database and `uploads` folder. `FRONTEND_ORIGINS` is a comma-separated list of allowed browser origins and defaults to the local Vite origins.

The backend loads the project-root `.env` using `python-dotenv` without overriding variables already set by the process. Vite loads `frontend/.env` automatically. The tracked `.env.example` files contain names and safe defaults only; copy them to the corresponding `.env` paths and enter real values there. `.env` files are ignored by Git.

To connect this application to Supabase:

| Supabase value | Put it here |
|---|---|
| Project URL (Supabase Project Settings → API) | Root `.env`: `SUPABASE_URL`; frontend `.env`: `VITE_SUPABASE_URL` |
| Anon/public API key (Project Settings → API) | Root `.env`: `SUPABASE_ANON_KEY`; frontend `.env`: `VITE_SUPABASE_ANON_KEY` |
| PostgreSQL connection URI (Database connection settings) | Root `.env` only: `DATABASE_URL` |
| Service-role key (only if enabling private Supabase Storage) | Root `.env` only: `SUPABASE_SERVICE_ROLE_KEY` |

Set the project URL and anon/public key in both backend and frontend files to enable the existing maintainer sign-in. `DATABASE_URL` is needed only to use Supabase PostgreSQL instead of SQLite. The service-role key is optional and must never be added to a `VITE_*` variable or frontend file. The database URI contains a password; keep it private and URL-encode special characters as required by the URI format. Do not send credentials in chat or commit `.env` files.

### Production storage settings

Configure these only in the backend environment (for example, Render environment variables):

| Variable | Required | Behavior |
|---|---|---|
| `DATABASE_URL` | Optional | When set, use this database. For PostgreSQL, supply its connection URL; SQLAlchemy connects through psycopg. If omitted, SQLite is used. Connection failures do not fall back to SQLite. |
| `SUPABASE_URL` | With anon key | Supabase project URL used for Auth and, optionally, Storage. |
| `SUPABASE_ANON_KEY` | With Supabase URL | Supabase anon/public key used by the backend to validate Auth access tokens. |
| `SUPABASE_SERVICE_ROLE_KEY` | Optional, with Supabase URL | Server-only secret that enables private Supabase Storage. Never put it in frontend variables or return it from an API. |
| `SUPABASE_STORAGE_BUCKET` | Optional, with service-role key | Private bucket name; defaults to `road-damage-images`. Create this bucket as private in Supabase before enabling remote image uploads. |
| `SUPABASE_SIGNED_URL_TTL_SECONDS` | Optional | Lifetime for image-view signed URLs; defaults to `300` seconds and must be positive. |
| `ROADSENSE_DATA_DIR` | Optional | Local data directory used for SQLite and filesystem uploads. |
| `FRONTEND_ORIGINS` | Optional | Comma-separated frontend origins allowed by CORS. |
| `ROADSENSE_ALLOW_INSECURE_LOCAL_AUTH` | Local development only | Set to `true` only for local SQLite without Supabase; it is rejected when PostgreSQL or Supabase Auth is configured. |

Set `SUPABASE_URL` and `SUPABASE_ANON_KEY` together; partial configuration fails at startup. Without Supabase Auth, startup fails unless `ROADSENSE_ALLOW_INSECURE_LOCAL_AUTH=true` is set; this bypass is accepted only with local SQLite and no Supabase configuration. A configured `DATABASE_URL` requires Supabase Auth values, so protected maintainer routes cannot silently run without authentication. `SUPABASE_SERVICE_ROLE_KEY` is optional and enables remote image storage; when omitted, images stay on the local filesystem. When Supabase Auth is configured, dashboard/complaint reads, status changes, image uploads, and image retrieval require a valid access token for a user with `app_metadata.role` set to `maintainer`. Create maintainer accounts and assign this trusted app metadata from a server-side administrative workflow; do not use user-editable `user_metadata` for authorization. The public `POST /complaints` intake remains unauthenticated. Local development without Supabase Auth is not suitable for public deployment.

For the Vite frontend, use these variables in `frontend/.env`:

| Variable | Required | Behavior |
|---|---|---|
| `VITE_API_URL` | Optional | FastAPI origin; defaults to `http://127.0.0.1:8000`. |
| `VITE_SUPABASE_URL` | With anon key | Supabase Project URL used for browser sign-in. |
| `VITE_SUPABASE_ANON_KEY` | With Supabase URL | Browser-safe anon/public key; never use the service-role key here. |

The frontend provides maintainer email/password sign-in and sends access tokens only to protected backend endpoints. Public complaint reports remain available without signing in; image attachments require maintainer sign-in.

Supabase Storage is selected only when `SUPABASE_SERVICE_ROLE_KEY` is set. Uploads keep a stable `/uploads/<filename>` value in the database; for remote images, that endpoint redirects to a short-lived signed URL. Signed URLs are generated on access and are not stored in complaint records.

This phase does not migrate existing SQLite records or local images. Existing local files are left untouched. Configure database schema and bucket access separately before deployment; this work does not establish production readiness.

### Render backend

Create a Python Web Service from the repository root with:

- Build command: `pip install -r backend/requirements.txt`
- Start command: `python -m uvicorn backend.main:app --host 0.0.0.0 --port $PORT`
- Set `FRONTEND_ORIGINS=https://<your-vercel-project>.vercel.app`.
- For local-style SQLite/filesystem persistence, attach a persistent disk and set `ROADSENSE_DATA_DIR=/var/data`.
- For any public backend, set `SUPABASE_URL` and `SUPABASE_ANON_KEY` to enable maintainer authentication, even when using local filesystem image storage. A PostgreSQL `DATABASE_URL` also requires these Auth values.
- Set `DATABASE_URL` to use PostgreSQL. Add `SUPABASE_SERVICE_ROLE_KEY` only when enabling private Supabase Storage; set the optional bucket and signed URL TTL variables as needed.
- Set backend `SUPABASE_URL` and `SUPABASE_ANON_KEY` for maintainer token verification, and set frontend `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` for sign-in.

Add any Vercel preview/custom-domain origins that need browser access to `FRONTEND_ORIGINS`, separated by commas. Do not place the Supabase service-role key in the frontend.

### Vercel frontend

Import the same repository and configure:

- Root directory: `frontend`
- Framework preset: Vite
- Build command: `npm run build`
- Output directory: `dist`
- Environment variable: `VITE_API_URL=https://<your-render-service>.onrender.com`
- Environment variables: `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`

Redeploy the frontend after setting `VITE_API_URL`. For local development, it falls back to `http://127.0.0.1:8000`.



Live Deployed website :
Road Sense AI - https://roadsenseai-frontend.vercel.app?utm_source=chatgpt.com
