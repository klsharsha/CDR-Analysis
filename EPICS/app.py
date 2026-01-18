from __future__ import annotations
import io
import os
import random
import hashlib
import datetime as dt
import warnings
import textwrap
import re
import json
import requests

from datetime import timezone


# --- Flask and Dependencies ---
from flask import Flask, request, jsonify, send_file
from flask_cors import CORS

# --- Core Data Handling ---
import pandas as pd
import numpy as np

# --- Plotting and Report ---
import plotly.express as px
import plotly.graph_objects as go
import networkx as nx

GEMINI_API_KEY = os.environ.get("GEMINI_API_KEY")

# Conditional imports
try:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4, landscape, portrait
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.platypus import (
        SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, Image
    )
    from reportlab.lib.units import inch
    REPORTLAB_OK = True
except ImportError:
    REPORTLAB_OK = False
    print("WARNING: reportlab not installed. PDF generation disabled.")

try:
    import kaleido
    KALEIDO_OK = True
except ImportError:
    KALEIDO_OK = False
    print("WARNING: kaleido not installed. Chart images in PDF disabled.")

try:
    from pymongo import MongoClient
    MONGO_OK = True
except ImportError:
    MONGO_OK = False

try:
    import google.generativeai as genai
    GENAI_OK = True
except ImportError:
    GENAI_OK = False
    genai = None  # Set to None if import fails

try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    print("WARNING: python-dotenv not installed. Using environment variables directly.")

# --- Global Configuration ---
APP_SALT = "cdr_salt_v70"
DB_NAME = "cdr_db_v70"
COLL_CDR = "records"
COLL_USERS = "users"

# Securely load secrets
MONGO_URI = os.environ.get("MONGO_URI")
GEMINI_API_KEY = os.environ.get("GEMINI_API_KEY")

# --- Flask App Setup ---
app = Flask(__name__)
CORS(app) 

# --- Helper Functions ---
def human_format(n: int | float) -> str:
    """Formats a number to a human-readable string."""
    try:
        if abs(n) < 1000: return f"{n:,.0f}"
        if abs(n) < 1_000_000: return f"{n/1000:,.1f}K"
        if abs(n) < 1_000_000_000: return f"{n/1_000_000:,.1f}M"
        return f"{n/1_000_000_000:,.1f}B"
    except (TypeError, ValueError):
        return str(n)


def hash_password(password: str) -> str:
    """Hashes a password with a salt using SHA256."""
    return hashlib.sha256((APP_SALT + password).encode()).hexdigest()

def get_schema_descriptions() -> str:
    """Returns a markdown string describing the data schema for the AI."""
    return textwrap.dedent("""
    - **timestamp**: The date and time the call or event occurred.
    - **caller**: The phone number of the person originating the call/SMS.
    - **callee**: The phone number of the person receiving the call/SMS.
    - **duration**: The length of the call in seconds.
    - **imei**: A unique 15-digit number identifying the physical handset (phone).
    - **lat**: The latitude coordinate of the call's location.
    - **lon**: The longitude coordinate of the call's location.
    - **call_type**: The type of event (e.g., 'voice', 'sms', 'data').
    - **tower_id**: The identifier of the cell tower.
    - **network**: The mobile network used (e.g., '4G', '5G').
    - **roaming**: A boolean (True/False).
    """)

# --- Data Abstraction Layer ---
class DataLayer:
    def __init__(self):
        self.use_mongo = False
        self._df_cdr = pd.DataFrame()
        self._df_users = pd.DataFrame(columns=["username", "password", "name", "created"])

        if MONGO_URI and MONGO_OK:
            try:
                self.client = MongoClient(
                    MONGO_URI, 
                    serverSelectionTimeoutMS=20000,
                    connectTimeoutMS=20000,
                    socketTimeoutMS=20000,
                    maxPoolSize=50,
                    retryWrites=True
                )
                self.client.admin.command("ping")
                self.db = self.client[DB_NAME]
                self.cdr_coll = self.db[COLL_CDR]
                self.users_coll = self.db[COLL_USERS]
                self.use_mongo = True
                print("INFO: Connected to MongoDB Atlas.")
                self._ensure_default_admin()
            except Exception as e:
                print(f"ERROR: MongoDB Atlas connection error: {e}. Falling back to in-memory store.")
        else:
            print("INFO: Using in-memory data store. Data will be lost on restart.")
            self._ensure_default_admin()

    def _ensure_default_admin(self):
        if self.get_user_count() == 0:
            self.add_user("admin", hash_password("admin123"), "Administrator")
            print("INFO: Default user created: admin / admin123")

    def add_user(self, username: str, password_hash: str, name: str):
        doc = {
            "username": username,
            "password": password_hash,
            "name": name,
            "created": dt.datetime.now(timezone.utc)
        }
        if self.use_mongo:
            self.users_coll.insert_one(doc)
        else:
            new_user_df = pd.DataFrame([doc])
            self._df_users = pd.concat(
                [self._df_users, new_user_df], ignore_index=True
            )

    def get_user(self, username: str) -> dict | None:
        if self.use_mongo:
            user = self.users_coll.find_one({"username": username}, {"_id": 0})
            if user and 'created' in user:
                user['created'] = user['created'].isoformat()
            return user

        users_df = self._df_users
        user_record = users_df[users_df["username"] == username]
        return user_record.to_dict('records')[0] if not user_record.empty else None

    def get_user_count(self) -> int:
        if self.use_mongo:
            return self.users_coll.count_documents({})
        return len(self._df_users)

    def insert_cdr_many(self, records: list[dict]):
        if not records:
            return
        if self.use_mongo:
            self.cdr_coll.insert_many(records)
        else:
            self._df_cdr = pd.concat(
                [self._df_cdr, pd.DataFrame(records)],
                ignore_index=True
            )

    def fetch_all_cdr(self) -> pd.DataFrame:
        df = self._df_cdr.copy() if not self.use_mongo else pd.DataFrame(list(self.cdr_coll.find({}, {"_id": 0})))

        if not df.empty:
            if 'timestamp' in df.columns:
                # CRITICAL FIX: Robust Date Parsing
                df['timestamp'] = pd.to_datetime(df['timestamp'], errors='coerce', dayfirst=True)
                df = df.dropna(subset=['timestamp'])

            for col in ['caller', 'callee', 'imei', 'tower_id']:
                if col in df.columns:
                    # CRITICAL FIX: Handle NaN/None in number fields before converting to string
                    df[col] = df[col].fillna('').astype(str).str.replace(r'\.\d+', '', regex=True)
            
            # CRITICAL FIX: Handle scientific notation in IMEI if it came in as float
            if 'imei' in df.columns and any('E' in s for s in df['imei'] if isinstance(s, str)):
                    df['imei'] = df['imei'].apply(lambda x: '{:.0f}'.format(float(x)) if x and 'E' in str(x) else x)


            for col in ['lat', 'lon', 'duration']:
                if col in df.columns:
                    df[col] = pd.to_numeric(df[col], errors='coerce')
        
        return df

# Initialize DataLayer globally
DL = DataLayer()

# --- INITIAL DATA LOADING FOR TESTING ---
def load_test_data(filename='cdr_ipdr_3000.csv'):
    """Loads a specific CSV file into the DataLayer for immediate testing."""
    if not DL.use_mongo and DL.fetch_all_cdr().empty:
        try:
            if not os.path.exists(filename):
                print(f"WARNING: Test file {filename} not found. In-memory CDR data is empty.")
                return
            
            df = pd.read_csv(filename, dtype={'caller': str, 'callee': str, 'imei': str})
            
            # Robust pre-ingestion cleaning
            df['timestamp'] = pd.to_datetime(df['timestamp'], dayfirst=True, errors='coerce')
            df['imei'] = df['imei'].apply(lambda x: '{:.0f}'.format(float(x)) if pd.notna(x) and 'E' in str(x) else str(x))
            df = df.dropna(subset=['timestamp'])
            
            DL.insert_cdr_many(df.to_dict("records"))
            print(f"INFO: Loaded {len(df)} test records into in-memory store from {filename}.")
        except Exception as e:
            print(f"ERROR loading test data: {e}")

load_test_data()

# --- Utility Decorator for Authentication ---
def token_required(f):
    def decorated(*args, **kwargs):
        auth_header = request.headers.get('Authorization')
        if not auth_header or not auth_header.startswith('Bearer '):
            return jsonify({'detail': 'Authentication token is missing or invalid'}), 401
        # Mock token validation
        return f(*args, **kwargs)
    decorated.__name__ = f.__name__
    return decorated

# --- Helper function to filter the DataFrame ---
def get_filtered_dataframe(args) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Fetches and filters CDR data based on query args."""
    df_raw = DL.fetch_all_cdr()
    if df_raw.empty:
        return df_raw, df_raw

    # 1. Focus Number Filter (used by Link, Swap, Overview)
    # Accepts 'focus_numbers' and 'focus_numbers[]' for React compatibility
    focus_numbers = args.getlist('focus_numbers') or args.getlist('focus_numbers[]')
    
    df_filtered = df_raw.copy()

    if focus_numbers:
        df_filtered = df_filtered[
            (df_filtered['caller'].isin(focus_numbers)) | 
            (df_filtered['callee'].isin(focus_numbers))
        ]
    
    # 2. Date Filter (used by Analytics Dashboard)
    start_date = args.get('startDate')
    end_date = args.get('endDate')

    if start_date and end_date:
        try:
            start_dt = pd.to_datetime(start_date)
            end_dt = pd.to_datetime(end_date)
            df_filtered = df_filtered[
                (df_filtered['timestamp'] >= start_dt) & 
                (df_filtered['timestamp'] <= end_dt)
            ]
        except ValueError:
            pass # Ignore malformed dates
            
    return df_filtered.copy(), df_raw.copy()

# --- Gemini Setup (FIXED to be stable) ---
GEMINI_CLIENT = None
if GENAI_OK and GEMINI_API_KEY:
    try:
        # 1. Configure the API Key globally
        genai.configure(api_key=GEMINI_API_KEY)
        
        # 2. FIX: We rely on the root 'genai' module itself for stability 
        # against versioning issues.
        GEMINI_CLIENT = genai 
        
        # Test client functionality to catch key/connection issues
        # We must use list_models as a test, as it's typically stable
        test_models = genai.list_models()
        if not test_models:
             # This suggests a key issue or blocked access, even if the object created.
             raise Exception("Client configured, but no models found (key issue or API error).")
             
        print("INFO: Gemini API client configured successfully using stable fallback.")
        
    except Exception as e:
        print(f"ERROR: Failed to configure Gemini client: {e}")


# --- API Endpoints ---

@app.route('/auth/login', methods=['POST'])
def login():
    data = request.get_json()
    username = data.get('username')
    password = data.get('password')
    user = DL.get_user(username)
    if user and user.get('password') == hash_password(password):
        token = hashlib.sha256(os.urandom(16)).hexdigest()
        return jsonify({'token': f'mock-{token}', 'name': user.get('name', username)}), 200
    return jsonify({'detail': 'Invalid username or password'}), 401

@app.route('/auth/register', methods=['POST'])
def register_user():
    data = request.get_json()
    name = data.get('name')
    username = data.get('username')
    password = data.get('password')
    if not all([name, username, password]):
        return jsonify({'detail': 'Missing required fields'}), 400
    if DL.get_user(username):
        return jsonify({'detail': 'Username already exists'}), 409
    DL.add_user(username, hash_password(password), name)
    return jsonify({'message': 'User registered successfully'}), 201

@app.route('/data/upload', methods=['POST'])
@token_required
def upload_data():
    if 'file' not in request.files:
        return jsonify({'detail': 'No file part'}), 400
    file = request.files['file']
    if file.filename == '':
        return jsonify({'detail': 'No selected file'}), 400
    
    try:
        file_bytes = io.BytesIO(file.read())
        column_dtypes = {'caller': str, 'callee': str, 'imei': str, 'tower_id': str}
        df = pd.read_csv(file_bytes, dtype=column_dtypes)
        
        df['timestamp'] = pd.to_datetime(df['timestamp'], errors='coerce', dayfirst=True)
        df['duration'] = pd.to_numeric(df['duration'], errors='coerce')
        df = df.dropna(subset=['timestamp']) 
        
        DL.insert_cdr_many(df.to_dict("records"))
        
        return jsonify({'message': f'Successfully ingested {len(df)} records.', 'count': len(df)}), 200
    except Exception as e:
        app.logger.error(f"File processing failed: {e}")
        return jsonify({'detail': f'Failed to process file: {e}'}), 500

@app.route('/data/cdr', methods=['GET'])
@token_required
def fetch_cdr():
    df_raw = DL.fetch_all_cdr()
    if df_raw.empty:
        return jsonify({'records': [], 'count': 0}), 200

    search_term = request.args.get('term', '').strip()
    df_filtered = df_raw.copy()
    
    if search_term:
        df_filtered = df_filtered[
            df_filtered[['caller', 'callee', 'imei']].astype(str).apply(
                lambda s: s.str.contains(search_term, case=False, na=False)
            ).any(axis=1)
        ]
        
    records = df_filtered.to_dict('records')
    for record in records:
        if isinstance(record.get('timestamp'), dt.datetime):
            record['timestamp'] = record['timestamp'].isoformat()

    return jsonify({'records': records, 'count': len(records)}), 200

# --- Analytics Endpoints ---

@app.route('/analytics/overview', methods=['GET'])
@token_required
def get_analytics_overview():
    """Calculates and returns overview statistics and initial map points."""
    # Use the filter to respect date range from the frontend
    df, df_raw = get_filtered_dataframe(request.args)
    
    if df_raw.empty:
        # NOTE: Returning 200 with empty data if overall data is empty, 
        # but 404 if filtered data is empty and we can't do anything.
        return jsonify({'detail': 'No data available for analysis'}), 404

    geo_df = df.dropna(subset=['lat', 'lon'])
    
    # Calculate statistics using the FILTERED dataframe 'df'
    total_records = len(df)
    total_call_minutes = df['duration'].sum() / 60 if total_records > 0 else 0
    avg_duration = df['duration'].mean() if total_records > 0 else 0
    
    # Get unique numbers from the UNFILTERED data for dropdowns
    all_numbers = pd.concat([df_raw['caller'], df_raw['callee']]).dropna().astype(str).unique().tolist()
    
    # Calculate geo center based on the filtered data
    center_lat, center_lon = (geo_df['lat'].mean(), geo_df['lon'].mean()) if not geo_df.empty else (0, 0)
    
    # Sample a manageable number of points for the map
    geo_points = geo_df.sample(min(500, len(geo_df)))[['caller', 'callee', 'lat', 'lon', 'timestamp']].to_dict('records')
    
    return jsonify({
        'total_records': human_format(total_records),
        'total_call_minutes': human_format(total_call_minutes),
        'avg_duration': f"{avg_duration:.1f}",
        'unique_numbers_count': human_format(len(all_numbers)),
        'unique_numbers': all_numbers,
        'geo': {
            'center_lat': center_lat,
            'center_lon': center_lon,
            'points': [
                {'caller': r['caller'], 'callee': r['callee'], 'lat': r['lat'], 'lon': r['lon'], 'timestamp': r['timestamp'].isoformat()}
                for r in geo_points
            ]
        }
    }), 200

@app.route('/analytics/top_callers', methods=['GET'])
@token_required
def get_top_callers():
    df, _ = get_filtered_dataframe(request.args)
    if df.empty:
        return jsonify({'items': []}), 200

    limit = int(request.args.get('limit', 15))
    top_callers = df['caller'].value_counts().head(limit).reset_index()
    top_callers.columns = ["caller", "count"]
    
    top_callers['caller'] = top_callers['caller'].astype(str)

    return jsonify({'items': top_callers.to_dict('records')}), 200

@app.route('/analytics/heatmap', methods=['GET'])
@token_required
def get_heatmap_data():
    df, _ = get_filtered_dataframe(request.args)
    if df.empty:
        return jsonify({'matrix': []}), 200

    df['hour'] = df['timestamp'].dt.hour
    heatmap_data = df.pivot_table(
        index='hour', 
        columns='call_type', 
        values='duration', 
        aggfunc='count'
    ).fillna(0)
    
    # Ensure all 24 hours are present
    heatmap_data = heatmap_data.reindex(range(24), fill_value=0)
    
    matrix = []
    for hour, row in heatmap_data.iterrows():
        matrix.append({
            'hour': int(hour), 
            'call_types': heatmap_data.columns.tolist(),
            'values': row.values.tolist()
        })

    return jsonify({'matrix': matrix}), 200

@app.route('/analytics/timeline', methods=['GET'])
@token_required
def get_timeline_data():
    df, _ = get_filtered_dataframe(request.args)

    if df.empty:
        return jsonify({'points': []}), 200

    timeline_data = df.set_index('timestamp').resample('D').size().reset_index(name='count')
    timeline_data['date'] = timeline_data['timestamp'].dt.strftime('%Y-%m-%d')
    
    return jsonify({'points': timeline_data[['date', 'count']].to_dict('records')}), 200


# --- Specialized Analysis Endpoints ---

@app.route('/analysis/link', methods=['GET'])
@token_required
def link_analysis():
    number_a = request.args.get('number1')
    number_b = request.args.get('number2')

    if not number_a or not number_b:
        return jsonify({'detail': 'Please provide both number1 and number2'}), 400

    df = DL.fetch_all_cdr()
    if df.empty:
        return jsonify({'common_contacts': []}), 200

    # Get contacts for A
    contacts_a = set(df[df['caller'] == number_a]['callee'].dropna()) | \
                 set(df[df['callee'] == number_a]['caller'].dropna())

    # Get contacts for B
    contacts_b = set(df[df['caller'] == number_b]['callee'].dropna()) | \
                 set(df[df['callee'] == number_b]['caller'].dropna())
    
    common_contacts = contacts_a.intersection(contacts_b)
    common_contacts.discard(number_a)
    common_contacts.discard(number_b)

    return jsonify({'common_contacts': list(common_contacts)}), 200

@app.route('/analysis/swap', methods=['GET'])
@token_required
def sim_imei_swap_analysis():
    search_term = request.args.get('term')
    search_type = request.args.get('type')

    if not search_term or not search_type:
        return jsonify({'detail': 'Missing search term or type'}), 400

    df = DL.fetch_all_cdr()
    if df.empty:
        return jsonify({'results': []}), 200

    if search_type == 'sim': 
        results = set(df[df['caller'] == search_term]['imei'].dropna())
        results.discard('')
        return jsonify({'results': list(results), 'type': 'imei'}), 200
        
    elif search_type == 'handset': 
        df_filtered = df[df['imei'] == search_term]
        results = set(df_filtered['caller'].dropna())
        results.discard('')
        return jsonify({'results': list(results), 'type': 'number'}), 200
    
    return jsonify({'detail': 'Invalid search type'}), 400

@app.route('/analysis/colocation', methods=['GET'])
@token_required
def colocation_finder():
    number_a = request.args.get('number1')
    number_b = request.args.get('number2')
    try:
        time_window = int(request.args.get('time_window', 15)) # minutes
    except ValueError:
        return jsonify({'detail': 'Invalid time window'}), 400

    if not number_a or not number_b:
        return jsonify({'detail': 'Please provide both number1 and number2'}), 400

    df = DL.fetch_all_cdr()
    if df.empty:
        return jsonify({'events': []}), 200

    df_a = df[
        (df['caller'] == number_a) | (df['callee'] == number_a)
    ][['timestamp', 'tower_id', 'lat', 'lon']].dropna().drop_duplicates()
    
    df_b = df[
        (df['caller'] == number_b) | (df['callee'] == number_b)
    ][['timestamp', 'tower_id']].dropna().drop_duplicates()

    if df_a.empty or df_b.empty:
        return jsonify({'events': [], 'detail': 'One or both targets have no location data'}), 200

    merged_df = pd.merge(df_a, df_b, on='tower_id', suffixes=('_A', '_B'))
    
    # Calculate the time difference in minutes
    merged_df['time_diff_minutes'] = (merged_df['timestamp_A'] - merged_df['timestamp_B']).abs() / pd.Timedelta(minutes=1)
    
    co_location_events = merged_df[
        merged_df['time_diff_minutes'] <= time_window
    ].sort_values(by='timestamp_A')
    
    events = co_location_events[[
        'tower_id', 'lat', 'lon', 'timestamp_A', 'timestamp_B', 'time_diff_minutes'
    ]].rename(columns={'timestamp_A': 'time1', 'timestamp_B': 'time2', 'time_diff_minutes': 'timeDiff'}).to_dict('records')
    
    for event in events:
        event['time1'] = event['time1'].isoformat()
        event['time2'] = event['time2'].isoformat()
        event['timeDiff'] = round(event['timeDiff'], 1)
        event['lat'] = round(event['lat'], 6)
        event['lon'] = round(event['lon'], 6)

    return jsonify({'events': events}), 200


# =================================================================
# MODIFIED AI AND REPORT FUNCTIONS (COPY & PASTE OVER OLD ONES)
# =================================================================


def call_gemini_rest(prompt: str) -> str:
    url = (
        "https://generativelanguage.googleapis.com/v1beta/"
        f"models/gemini-2.5-flash-lite:generateContent"
        f"?key={GEMINI_API_KEY}"
    )

    payload = {
        "contents": [
            {"parts": [{"text": prompt}]} 
        ]
    }

    response = requests.post(
        url,
        json=payload,
        headers={"Content-Type": "application/json"},
        timeout=30
    )
    response.raise_for_status()

    return response.json()["candidates"][0]["content"]["parts"][0]["text"]


@app.route('/ai/ask', methods=['POST'])
@token_required
def ask_ai():
    if not GENAI_OK or not GEMINI_API_KEY:
        return jsonify({'detail': 'AI service not configured on server.'}), 503
    
    data = request.get_json()
    question = data.get('question', '').strip()
    
    df, _ = get_filtered_dataframe(request.args)
    if df.empty:
        return jsonify({'detail': 'No data loaded to ask AI questions about.'}), 400
        
    # --- FIX: Convert Timestamp objects to ISO 8601 strings for JSON serialization ---
    df_sample = df.head(50).copy()
    if 'timestamp' in df_sample.columns:
        df_sample['timestamp'] = df_sample['timestamp'].apply(lambda x: x.isoformat() if hasattr(x, 'isoformat') else str(x)) 
    
    sample_records = df_sample.to_dict('records')
    schema = get_schema_descriptions()
    
    prompt = f"""
    You are an expert CDR/IPDR analysis AI. The user has uploaded data with the following schema:
    {schema}

    Here are the first 50 records for context:
    {json.dumps(sample_records, indent=2)}

    Based ONLY on the schema description and the sample data provided, answer the following question:
    Question: {question}
    
    Format your answer using simple markdown (bold, lists, headings) and be precise.
    """
    try:
        # Verified fix: Use the versioned model name and GenerativeModel class
        answer = call_gemini_rest(prompt)
        return jsonify({'answer': answer}), 200

    except Exception as e:
        app.logger.error(f"Gemini API Error in ask_ai: {e}")
        return jsonify({'detail': f'AI request failed: {str(e)}'}), 500


@app.route('/ai/summary', methods=['POST'])
@token_required
def summarize_data():
    if not GENAI_OK or not GEMINI_API_KEY:
        return jsonify({'detail': 'AI service not configured on server.'}), 503
        
    data = request.get_json()
    records = data.get('records', [])
    search_term = data.get('searchTerm', 'the searched number')

    if not records:
        return jsonify({'detail': 'No records provided for summarization.'}), 400

    prompt = f"""
    You are an expert CDR/IPDR analysis AI. Summarize the pattern of communication found in the following search results for the term '{search_term}'.
    
    Summarize the top three observations about the data, focusing on:
    1. Time of day/week most activity occurred.
    2. The most frequent contact numbers found.
    3. Any anomalies or unusual patterns (e.g., IMEI changes, high duration calls).

    Data (First {len(records)} records):
    {json.dumps(records[:50], indent=2)}
    
    Format the summary using markdown bullet points.
    """
    try:
        summary = call_gemini_rest(prompt)
        return jsonify({'summary': summary}), 200

    except Exception as e:
        app.logger.error(f"Gemini API Error in summarize_data: {e}")
        return jsonify({'detail': f'AI Summary failed: {str(e)}'}), 500


def fig_to_reportlab_image(fig, width=500, height=300):
    """Converts a Plotly figure to a ReportLab Image object via Kaleido."""
    if not KALEIDO_OK:
        # Fallback: Create a placeholder image if Kaleido is missing
        placeholder_path = os.path.join(os.path.dirname(__file__), "placeholder_chart.png")
        if not os.path.exists(placeholder_path):
             try:
                 from PIL import Image as PILImage
                 from PIL import ImageDraw
                 img = PILImage.new('RGB', (width, height), color = 'lightgrey')
                 d = ImageDraw.Draw(img)
                 d.text((10,10), "Chart Placeholder (KALEIDO Missing)", fill=(0,0,0))
                 img.save(placeholder_path)
             except ImportError:
                 return None 
        return Image(placeholder_path, width=width * 0.5, height=height * 0.5)

    try:
        # Generate image bytes and return ReportLab Image
        img_bytes = fig.to_image(format="png", width=width, height=height, scale=1.5)
        img_io = io.BytesIO(img_bytes)
        return Image(img_io, width=width * 0.5, height=height * 0.5)
    except Exception as e:
        # If rendering fails, return a paragraph with the error instead of crashing the PDF
        return Paragraph(f"<font color='red'>Chart Error: {str(e)}</font>", getSampleStyleSheet()['Normal'])

# =================================================================
@app.route('/report/generate', methods=['POST'])
@token_required
def generate_report_endpoint():
    if not REPORTLAB_OK:
        return jsonify({'detail': 'Server configuration error: Python library `reportlab` is not installed to generate PDFs.'}), 500
    
    config = request.get_json()
    title = config.get('title', 'CDR Investigation Report')
    notes = config.get('notes', 'No investigator notes provided.')
    orientation = config.get('orientation', 'Portrait')

    # 1. Fetch Data for Report
    df, _ = get_filtered_dataframe(request.args) 
    if df.empty:
        return jsonify({'detail': 'No data loaded or filtered. Cannot generate report.'}), 400

    # 2. Setup ReportLab Document
    pdf_buffer = io.BytesIO()
    page_size = landscape(A4) if orientation == 'Landscape' else portrait(A4)
    doc = SimpleDocTemplate(pdf_buffer, pagesize=page_size, 
                            leftMargin=0.5*inch, rightMargin=0.5*inch, 
                            topMargin=0.5*inch, bottomMargin=0.5*inch)
    styles = getSampleStyleSheet()
    story = []
    
    # Title and Notes Section
    story.append(Paragraph(f'<font size="16"><b>{title}</b></font>', styles['h1']))
    story.append(Spacer(1, 0.2 * inch))
    story.append(Paragraph(f'<font size="10">**Investigator Notes**</font>', styles['h2']))
    story.append(Paragraph(notes.replace('\n', '<br/>'), styles['BodyText']))
    story.append(Spacer(1, 0.4 * inch))

    # 3. Include Sections based on Configuration
    
    # A. Summary Statistics
    if config.get('include_summary'):
        # FIX: Call the function and get the JSON data directly (first item of the tuple)
        overview_data_tuple = get_analytics_overview()
        if overview_data_tuple[1] == 200: # Check status code (second item of the tuple)
             overview_json = overview_data_tuple[0].get_json()
             stats = [
                ["Total Records", overview_json.get('total_records', 'N/A')],
                ["Total Call Minutes", overview_json.get('total_call_minutes', 'N/A')],
                ["Avg Duration (sec)", overview_json.get('avg_duration', 'N/A')],
                ["Unique Numbers", overview_json.get('unique_numbers_count', 'N/A')],
             ]
             t = Table(stats)
             t.setStyle(TableStyle([
                 ('BACKGROUND', (0,0), (-1,0), colors.Color(red=0.9, green=0.9, blue=0.9)),
                 ('GRID', (0,0), (-1,-1), 0.5, colors.black),
                 ('FONTNAME', (0,0), (-1,0), 'Helvetica-Bold'),
                 ('ALIGN', (1,0), (1,-1), 'CENTER'),
             ]))
             story.append(Paragraph('<font size="14">Summary Statistics</font>', styles['h2']))
             story.append(t)
             story.append(Spacer(1, 0.2 * inch))

    # B. Top Callers Chart
    if config.get('include_top_callers'):
        # FIX: Call the function and get the JSON data directly
        top_callers_data_tuple = get_top_callers()
        if top_callers_data_tuple[1] == 200:
            top_callers_data = top_callers_data_tuple[0].get_json().get('items', [])
            if top_callers_data:
                df_tc = pd.DataFrame(top_callers_data)
                fig_tc = px.bar(df_tc, y='caller', x='count', orientation='h', 
                                title='Top Callers Chart',
                                height=400, color_discrete_sequence=['#F63366'])
                fig_tc.update_layout(yaxis={'categoryorder':'total ascending', 'automargin': True}, margin={'l': 150})
                
                story.append(Paragraph('<font size="14">Top Callers Chart</font>', styles['h2']))
                story.append(fig_to_reportlab_image(fig_tc, width=800, height=400))
                story.append(Spacer(1, 0.2 * inch))

    # C. Hourly Activity Heatmap
    if config.get('include_heatmap'):
        # FIX: Call the function and get the JSON data directly
        heatmap_data_tuple = get_heatmap_data()
        if heatmap_data_tuple[1] == 200:
            heatmap_data = heatmap_data_tuple[0].get_json().get('matrix', [])
            if heatmap_data:
                hours = [d['hour'] for d in heatmap_data]
                call_types = heatmap_data[0]['call_types'] if heatmap_data else []
                z_values = [d['values'] for d in heatmap_data]

                fig_hm = go.Figure(data=go.Heatmap(
                        z=z_values, x=call_types, y=hours, 
                        colorscale='Reds', hoverongaps=False
                    ))
                fig_hm.update_layout(title='Hourly Activity Heatmap', height=500,
                                     yaxis={'dtick': 1, 'title': 'Hour of Day'})

                story.append(Paragraph('<font size="14">Hourly Activity Heatmap</font>', styles['h2']))
                story.append(fig_to_reportlab_image(fig_hm, width=800, height=500))
                story.append(Spacer(1, 0.2 * inch))

    # D. Data Table (No internal API call needed, uses the filtered DataFrame 'df')
    if config.get('include_datatable'):
        story.append(Paragraph('<font size="14">Data Table (First 200 Rows)</font>', styles['h2']))
        
        table_data_df = df[['timestamp', 'caller', 'callee', 'duration', 'tower_id']].head(200).copy()
        table_data_df['timestamp'] = table_data_df['timestamp'].dt.strftime('%Y-%m-%d %H:%M:%S')
        
        table_data = [table_data_df.columns.tolist()] + table_data_df.values.tolist()
        
        t_data = Table(table_data)
        t_data.setStyle(TableStyle([
            ('GRID', (0,0), (-1,-1), 0.5, colors.grey),
            ('BACKGROUND', (0,0), (-1,0), colors.Color(red=0.9, green=0.9, blue=0.9)),
            ('FONTSIZE', (0,0), (-1,-1), 7), 
            ('LEFTPADDING', (0,0), (-1,-1), 2),
            ('RIGHTPADDING', (0,0), (-1,-1), 2),
        ]))
        story.append(t_data)
        story.append(Spacer(1, 0.2 * inch))


    # 4. Build and Return PDF
    doc.build(story)
    pdf_buffer.seek(0)
    
    return send_file(
        pdf_buffer, 
        mimetype='application/pdf', 
        as_attachment=True, 
        download_name=f"{title.replace(' ', '_').lower()}.pdf"
    )


if __name__ == '__main__':
    app.run(debug=True, port=5000)