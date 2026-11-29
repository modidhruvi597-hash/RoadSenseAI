from io import BytesIO
import warnings
from fastapi import FastAPI, HTTPException, UploadFile, File
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator
from pathlib import Path
from datetime import datetime, timezone
import sqlite3
import uuid
import os
from PIL import Image, UnidentifiedImageError

BASE = Path(__file__).parent
DATA_DIR = Path(os.environ.get("ROADSENSE_DATA_DIR") or BASE).expanduser()
DATA_DIR.mkdir(parents=True, exist_ok=True)
UPLOADS = DATA_DIR / "uploads"
UPLOADS.mkdir(parents=True, exist_ok=True)
DB = DATA_DIR / "roadsense.db"
MAX_IMAGE_PIXELS = 25_000_000

app = FastAPI(
    title="RoadSense AI API",
    description="Intelligent Road Damage Detection and Complaint Management System",
    version="2.0.0"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        origin.strip()
        for origin in os.environ.get(
            "FRONTEND_ORIGINS",
            "http://localhost:5173,http://127.0.0.1:5173"
        ).split(",")
        if origin.strip()
    ],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"]
)

app.mount("/uploads", StaticFiles(directory=str(UPLOADS)), name="uploads")

def connect():
    conn = sqlite3.connect(DB)
    conn.row_factory = sqlite3.Row
    return conn

def initialize():
    with connect() as db:
        db.execute("""
        CREATE TABLE IF NOT EXISTS complaints (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            location TEXT NOT NULL,
            description TEXT NOT NULL,
            damage_type TEXT NOT NULL,
            severity TEXT NOT NULL,
            score INTEGER NOT NULL,
            latitude REAL,
            longitude REAL,
            image TEXT,
            status TEXT NOT NULL DEFAULT 'Pending',
            created_at TEXT NOT NULL
        )
        """)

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
    return {"status": "healthy", "database": DB.exists()}

@app.post("/complaints")
def create_complaint(data: ComplaintCreate):
    severity, score = calculate_severity(data.damage_type, data.description)
    complaint_id = "RS-" + uuid.uuid4().hex[:8].upper()
    created = datetime.now(timezone.utc).isoformat()

    with connect() as db:
        db.execute("""
        INSERT INTO complaints
        (id,name,location,description,damage_type,severity,score,
         latitude,longitude,status,created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)
        """, (
            complaint_id, data.name, data.location, data.description,
            data.damage_type, severity, score, data.latitude,
            data.longitude, "Pending", created
        ))

    return {
        "message": "Complaint registered successfully",
        "complaint_id": complaint_id,
        "severity": severity,
        "score": score,
        "status": "Pending"
    }

@app.get("/complaints")
def get_complaints():
    with connect() as db:
        rows = db.execute(
            "SELECT * FROM complaints ORDER BY created_at DESC"
        ).fetchall()
    return [dict(row) for row in rows]

@app.get("/complaints/{complaint_id}")
def get_complaint(complaint_id: str):
    with connect() as db:
        row = db.execute(
            "SELECT * FROM complaints WHERE id=?", (complaint_id,)
        ).fetchone()
    if not row:
        raise HTTPException(404, "Complaint not found")
    return dict(row)

@app.patch("/complaints/{complaint_id}/status")
def update_status(complaint_id: str, status: str):
    allowed = ["Pending", "In Progress", "Resolved", "Rejected"]
    if status not in allowed:
        raise HTTPException(400, "Invalid status")
    with connect() as db:
        result = db.execute(
            "UPDATE complaints SET status=? WHERE id=?",
            (status, complaint_id)
        )
        if result.rowcount == 0:
            raise HTTPException(404, "Complaint not found")
    return {"message": "Status updated", "status": status}

@app.post("/complaints/{complaint_id}/image")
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
            "SELECT id FROM complaints WHERE id=?", (complaint_id,)
        ).fetchone()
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
    (UPLOADS / filename).write_bytes(content)
    image_url = "/uploads/" + filename

    with connect() as db:
        db.execute(
            "UPDATE complaints SET image=? WHERE id=?",
            (image_url, complaint_id)
        )

    return {"message": "Image uploaded", "image": image_url}

@app.get("/dashboard")
def dashboard():
    with connect() as db:
        total = db.execute("SELECT COUNT(*) FROM complaints").fetchone()[0]
        status_rows = db.execute(
            "SELECT status, COUNT(*) AS count FROM complaints GROUP BY status"
        ).fetchall()
        severity_rows = db.execute(
            "SELECT severity, COUNT(*) AS count FROM complaints GROUP BY severity"
        ).fetchall()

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
