from io import BytesIO
import logging
import warnings
from fastapi import Depends, FastAPI, Header, HTTPException, UploadFile, File
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, RedirectResponse
from pydantic import BaseModel, Field, field_validator
from pathlib import Path
from datetime import datetime, timezone
import uuid
import os
from PIL import Image, UnidentifiedImageError
from sqlalchemy import create_engine, text
from sqlalchemy.engine import URL, make_url
from supabase import AuthApiError
from dotenv import load_dotenv
import httpx

BASE = Path(__file__).parent
load_dotenv(BASE.parent / ".env", override=False)
DATA_DIR = Path(os.environ.get("ROADSENSE_DATA_DIR") or BASE).expanduser()
DATA_DIR.mkdir(parents=True, exist_ok=True)
UPLOADS = DATA_DIR / "uploads"
UPLOADS.mkdir(parents=True, exist_ok=True)
DB = DATA_DIR / "roadsense.db"
MAX_IMAGE_PIXELS = 25_000_000

DATABASE_URL = os.environ.get("DATABASE_URL", "").strip()
SUPABASE_URL = os.environ.get("SUPABASE_URL", "").strip()
SUPABASE_ANON_KEY = os.environ.get("SUPABASE_ANON_KEY", "").strip()
LOCAL_AUTH_SETTING = os.environ.get(
    "ROADSENSE_ALLOW_INSECURE_LOCAL_AUTH", ""
).strip().lower()
if LOCAL_AUTH_SETTING not in ("", "0", "false", "no", "1", "true", "yes"):
    raise RuntimeError(
        "ROADSENSE_ALLOW_INSECURE_LOCAL_AUTH must be set to true or false"
    )
ALLOW_INSECURE_LOCAL_AUTH = LOCAL_AUTH_SETTING in ("1", "true", "yes")
SUPABASE_SERVICE_ROLE_KEY = os.environ.get(
    "SUPABASE_SERVICE_ROLE_KEY", ""
).strip()
SUPABASE_STORAGE_BUCKET = os.environ.get(
    "SUPABASE_STORAGE_BUCKET", "road-damage-images"
).strip()
try:
    SUPABASE_SIGNED_URL_TTL_SECONDS = int(
        os.environ.get("SUPABASE_SIGNED_URL_TTL_SECONDS", "300")
    )
except ValueError as exc:
    raise RuntimeError(
        "SUPABASE_SIGNED_URL_TTL_SECONDS must be a positive integer"
    ) from exc

if SUPABASE_SIGNED_URL_TTL_SECONDS <= 0:
    raise RuntimeError(
        "SUPABASE_SIGNED_URL_TTL_SECONDS must be a positive integer"
    )
if bool(SUPABASE_URL) != bool(SUPABASE_ANON_KEY):
    raise RuntimeError(
        "SUPABASE_URL and SUPABASE_ANON_KEY must be configured together"
    )
if DATABASE_URL and not SUPABASE_URL:
    raise RuntimeError(
        "SUPABASE_URL and SUPABASE_ANON_KEY are required with "
        "DATABASE_URL to protect maintainer endpoints"
    )
if not SUPABASE_URL and not ALLOW_INSECURE_LOCAL_AUTH:
    raise RuntimeError(
        "Configure Supabase Auth or set "
        "ROADSENSE_ALLOW_INSECURE_LOCAL_AUTH=true for trusted local development"
    )
if ALLOW_INSECURE_LOCAL_AUTH and (DATABASE_URL or SUPABASE_URL):
    raise RuntimeError(
        "ROADSENSE_ALLOW_INSECURE_LOCAL_AUTH is only allowed with local SQLite "
        "and no Supabase Auth configuration"
    )
if SUPABASE_SERVICE_ROLE_KEY and not SUPABASE_URL:
    raise RuntimeError(
        "SUPABASE_URL is required when SUPABASE_SERVICE_ROLE_KEY is configured"
    )
if not SUPABASE_STORAGE_BUCKET:
    raise RuntimeError("SUPABASE_STORAGE_BUCKET must not be empty")

if DATABASE_URL:
    parsed_database_url = make_url(DATABASE_URL)
    if parsed_database_url.get_backend_name() != "postgresql":
        raise RuntimeError("DATABASE_URL must be a PostgreSQL connection URL")
    parsed_database_url = parsed_database_url.set(
        drivername="postgresql+psycopg"
    )
    database_url = parsed_database_url
else:
    database_url = URL.create("sqlite", database=str(DB))

engine_options = {"pool_pre_ping": True}
if database_url.get_backend_name() == "sqlite":
    engine_options["connect_args"] = {"check_same_thread": False}
engine = create_engine(database_url, **engine_options)

supabase_auth_client = None
storage = None
if SUPABASE_URL:
    from supabase import create_client

    supabase_auth_client = create_client(SUPABASE_URL, SUPABASE_ANON_KEY)
    if SUPABASE_SERVICE_ROLE_KEY:
        storage = create_client(
            SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
        ).storage.from_(SUPABASE_STORAGE_BUCKET)

app = FastAPI(
    title="RoadSense AI API",
    description="Intelligent Road Damage Detection and Complaint Management System",
    version="2.0.0"
)

frontend_origins = [
    origin.strip()
    for origin in os.environ.get(
        "FRONTEND_ORIGINS",
        ""
    ).split(",")
    if origin.strip()
]

for origin in [
    "https://roadsenseai-frontend.vercel.app",
    "http://localhost:5173",
    "http://127.0.0.1:5173"
]:
    if origin not in frontend_origins:
        frontend_origins.append(origin)

logging.getLogger(__name__).warning("CORS allowed origins: %s", frontend_origins)

app.add_middleware(
    CORSMiddleware,
    allow_origins=frontend_origins,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"]
)

def connect():
    return engine.begin()

def require_maintainer(authorization: str | None = Header(default=None)):
    if supabase_auth_client is None:
        if ALLOW_INSECURE_LOCAL_AUTH:
            return
        raise HTTPException(503, "Maintainer authentication is unavailable")

    scheme, separator, access_token = (authorization or "").partition(" ")
    if (
        scheme.lower() != "bearer"
        or not separator
        or not access_token
        or access_token.strip() != access_token
        or " " in access_token
    ):
        raise HTTPException(401, "A valid maintainer access token is required")

    try:
        response = supabase_auth_client.auth.get_user(access_token)
    except AuthApiError as exc:
        status_code = 503 if exc.status == 429 or exc.status >= 500 else 401
        detail = (
            "Authentication service unavailable"
            if status_code == 503
            else "Invalid or expired access token"
        )
        raise HTTPException(status_code, detail) from None
    except httpx.HTTPError:
        raise HTTPException(503, "Authentication service unavailable") from None

    user = response.user if response else None
    if user is None:
        raise HTTPException(401, "Invalid or expired access token")
    if (user.app_metadata or {}).get("role") != "maintainer":
        raise HTTPException(403, "Maintainer access is required")

def initialize():
    with connect() as db:
        db.execute(text("""
        CREATE TABLE IF NOT EXISTS complaints (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            location TEXT NOT NULL,
            description TEXT NOT NULL,
            damage_type TEXT NOT NULL,
            severity TEXT NOT NULL,
            score INTEGER NOT NULL,
            latitude DOUBLE PRECISION,
            longitude DOUBLE PRECISION,
            image TEXT,
            status TEXT NOT NULL DEFAULT 'Pending',
            created_at TEXT NOT NULL
        )
        """))

initialize()

class ComplaintCreate(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    location: str = Field(min_length=3, max_length=250)
    description: str = Field(min_length=5, max_length=1000)
    damage_type: str = "Pothole"
    latitude: float | None = None
    longitude: float | None = None

    @field_validator("name", "location", "description")
    @classmethod
    def reject_whitespace_only(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Field must not be blank.")
        return value

def calculate_severity(damage_type, description):
    weights = {
        "Pothole": 80,
        "Crack": 45,
        "Road Breakage": 90,
        "Water Logging": 60,
        "Other": 40
    }
    score = weights.get(damage_type, 40)
    if any(word in description.lower() for word in ["large", "deep", "dangerous", "major"]):
        score = min(100, score + 10)
    severity = "High" if score >= 75 else "Medium" if score >= 50 else "Low"
    return severity, score

def validate_image_content(content: bytes, content_type: str) -> None:
    formats = {
        "image/jpeg": "JPEG",
        "image/png": "PNG",
        "image/webp": "WEBP"
    }

    if content_type == "image/png" and not content.endswith(
        b"\x00\x00\x00\x00IEND\xaeB`\x82"
    ):
        raise HTTPException(400, "Invalid image file")

    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(BytesIO(content)) as image:
                if image.format != formats[content_type]:
                    raise HTTPException(400, "Invalid image file")
                if image.width * image.height > MAX_IMAGE_PIXELS:
                    raise HTTPException(400, "Image exceeds maximum pixel count")
                image.verify()

            with Image.open(BytesIO(content)) as image:
                if image.format != formats[content_type]:
                    raise HTTPException(400, "Invalid image file")
                if image.width * image.height > MAX_IMAGE_PIXELS:
                    raise HTTPException(400, "Image exceeds maximum pixel count")
                image.load()
    except HTTPException:
        raise
    except (
        Image.DecompressionBombError,
        Image.DecompressionBombWarning,
        UnidentifiedImageError,
        OSError,
        SyntaxError,
        ValueError,
        EOFError
    ):
        raise HTTPException(400, "Invalid image file") from None

@app.get("/")
def home():
    return {"message": "Welcome to RoadSense AI API", "status": "running"}

@app.get("/health")
def health():
    with connect() as db:
        db.execute(text("SELECT 1"))
    return {"status": "healthy", "database": True}

@app.post("/complaints")
def create_complaint(data: ComplaintCreate):
    severity, score = calculate_severity(data.damage_type, data.description)
    complaint_id = "RS-" + uuid.uuid4().hex[:8].upper()
    created = datetime.now(timezone.utc).isoformat()

    with connect() as db:
        db.execute(text("""
        INSERT INTO complaints
        (id,name,location,description,damage_type,severity,score,
         latitude,longitude,status,created_at)
        VALUES (:id,:name,:location,:description,:damage_type,:severity,
                :score,:latitude,:longitude,:status,:created_at)
        """), {
            "id": complaint_id,
            "name": data.name,
            "location": data.location,
            "description": data.description,
            "damage_type": data.damage_type,
            "severity": severity,
            "score": score,
            "latitude": data.latitude,
            "longitude": data.longitude,
            "status": "Pending",
            "created_at": created,
        })

    return {
        "message": "Complaint registered successfully",
        "complaint_id": complaint_id,
        "severity": severity,
        "score": score,
        "status": "Pending"
    }

@app.get("/complaints", dependencies=[Depends(require_maintainer)])
def get_complaints():
    with connect() as db:
        rows = db.execute(text(
            "SELECT * FROM complaints ORDER BY created_at DESC"
        )).mappings().all()
    return [dict(row) for row in rows]

@app.get(
    "/complaints/{complaint_id}", dependencies=[Depends(require_maintainer)]
)
def get_complaint(complaint_id: str):
    with connect() as db:
        row = db.execute(
            text("SELECT * FROM complaints WHERE id=:id"), {"id": complaint_id}
        ).mappings().first()
    if not row:
        raise HTTPException(404, "Complaint not found")
    return dict(row)

@app.patch(
    "/complaints/{complaint_id}/status",
    dependencies=[Depends(require_maintainer)],
)
def update_status(complaint_id: str, status: str):
    allowed = ["Pending", "In Progress", "Resolved", "Rejected"]
    if status not in allowed:
        raise HTTPException(400, "Invalid status")
    with connect() as db:
        result = db.execute(
            text("UPDATE complaints SET status=:status WHERE id=:id"),
            {"status": status, "id": complaint_id},
        )
        if result.rowcount == 0:
            raise HTTPException(404, "Complaint not found")
    return {"message": "Status updated", "status": status}

@app.post(
    "/complaints/{complaint_id}/image",
    dependencies=[Depends(require_maintainer)],
)
async def upload_image(complaint_id: str, file: UploadFile = File(...)):
    extensions = {
        "image/jpeg": ".jpg",
        "image/png": ".png",
        "image/webp": ".webp"
    }
    if file.content_type not in extensions:
        raise HTTPException(400, "Only JPG, PNG and WEBP images are allowed")

    with connect() as db:
        row = db.execute(
            text("SELECT id FROM complaints WHERE id=:id"),
            {"id": complaint_id},
        ).first()
    if not row:
        raise HTTPException(404, "Complaint not found")

    content = await file.read(5 * 1024 * 1024 + 1)
    if len(content) > 5 * 1024 * 1024:
        raise HTTPException(413, "Maximum image size is 5 MB")

    signatures = {
        "image/jpeg": content.startswith(b"\xff\xd8\xff"),
        "image/png": content.startswith(b"\x89PNG\r\n\x1a\n"),
        "image/webp": content.startswith(b"RIFF") and content[8:12] == b"WEBP"
    }
    if not signatures[file.content_type]:
        raise HTTPException(400, "Invalid image file")

    validate_image_content(content, file.content_type)

    filename = uuid.uuid4().hex + extensions[file.content_type]
    if storage is None:
        (UPLOADS / filename).write_bytes(content)
    else:
        storage.upload(
            filename,
            content,
            {"content-type": file.content_type, "upsert": "false"},
        )
    image_url = "/uploads/" + filename

    with connect() as db:
        db.execute(
            text("UPDATE complaints SET image=:image WHERE id=:id"),
            {"image": image_url, "id": complaint_id},
        )

    return {"message": "Image uploaded", "image": image_url}

@app.get("/uploads/{filename}", dependencies=[Depends(require_maintainer)])
def get_uploaded_image(filename: str):
    if Path(filename).name != filename or "/" in filename or "\\" in filename:
        raise HTTPException(404, "Image not found")
    if storage is None:
        image_path = UPLOADS / filename
        if not image_path.is_file():
            raise HTTPException(404, "Image not found")
        return FileResponse(image_path)

    signed_url_response = storage.create_signed_url(
        filename, SUPABASE_SIGNED_URL_TTL_SECONDS
    )
    signed_url = (
        signed_url_response.get("signedURL")
        or signed_url_response.get("signedUrl")
    )
    if not signed_url:
        raise RuntimeError("Supabase Storage did not return a signed image URL")
    return RedirectResponse(signed_url)

@app.get("/dashboard", dependencies=[Depends(require_maintainer)])
def dashboard():
    with connect() as db:
        total = db.execute(text(
            "SELECT COUNT(*) FROM complaints"
        )).scalar_one()
        status_rows = db.execute(
            text("SELECT status, COUNT(*) AS count FROM complaints GROUP BY status")
        ).mappings().all()
        severity_rows = db.execute(
            text(
                "SELECT severity, COUNT(*) AS count FROM complaints GROUP BY severity"
            )
        ).mappings().all()

    status_counts = {row["status"]: row["count"] for row in status_rows}
    severity_counts = {row["severity"]: row["count"] for row in severity_rows}

    return {
        "total": total,
        "pending": status_counts.get("Pending", 0),
        "in_progress": status_counts.get("In Progress", 0),
        "resolved": status_counts.get("Resolved", 0),
        "rejected": status_counts.get("Rejected", 0),
        "high_severity": severity_counts.get("High", 0),
        "medium_severity": severity_counts.get("Medium", 0),
        "low_severity": severity_counts.get("Low", 0)
    }
