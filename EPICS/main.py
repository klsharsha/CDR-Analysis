"""
CDR/IPDR AI-Powered Investigative Platform (v5 - Direct AI)

A comprehensive Streamlit application for uploading, analyzing, visualizing,
and reporting on Call Detail Records (CDR) and IP Detail Records (IPDR).

This upgraded script includes:
- User authentication (login/registration) via MongoDB Atlas.
- Clean DB connection flow with hard UI error on failure.
- "📍 Co-Location Finder" page to find if suspects were together.
- "📱 SIM/IMEI Swap Analysis" page to track handset/number changes.
- "🕵‍♂ Link Analysis" page to find common contacts.
- **REMOVED: All statistical summary logic.**
- **ENHANCED: "Ask AI" now uses a large random sample for general queries.**
- AI-powered Q&A with "Search & Analyze" for specific number lookups.
- PDF report generation with user-specific filtering and more chart options.
- Secure loading of secrets (.env or Streamlit Secrets).
"""
from __future__ import annotations

import io
import os
import random
import hashlib
import datetime as dt
from datetime import timezone # Import timezone
import warnings
import textwrap
from pathlib import Path
import re # UPDATE: Added for specific number searching

# --- Core Streamlit and Data Handling ---
import streamlit as st
import pandas as pd
import numpy as np

# --- Plotting and Visualization ---
import plotly.express as px
import plotly.graph_objects as go
import folium
from streamlit_folium import st_folium
import networkx as nx

# --- Utility and Helper Libraries ---
from tenacity import retry, wait_random_exponential, stop_after_attempt

# --- Optional Dependency Handling ---
# Each optional library is imported within a try-except block.
# A corresponding boolean flag is set to enable/disable features gracefully.

try:
    from pymongo import MongoClient
    MONGO_OK = True
except ImportError:
    MONGO_OK = False
    # Moved st.sidebar.warning to main script

try:
    import google.generativeai as genai
    GENAI_OK = True
except ImportError:
    GENAI_OK = False

try:
    from dotenv import load_dotenv
    DOTENV_OK = True
except ImportError:
    DOTENV_OK = False

try:
    from st_aggrid import AgGrid, GridOptionsBuilder, GridUpdateMode
    AGGRID_OK = True
except ImportError:
    AGGRID_OK = False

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

try:
    import kaleido
    KALEIDO_OK = True
except ImportError:
    KALEIDO_OK = False

# --- Global Configuration ---
warnings.filterwarnings("ignore", category=FutureWarning)

st.set_page_config(
    page_title="CDR/IPDR Investigator",
    page_icon="📡",
    layout="wide"
)

# Load .env file if it exists (for local development)
if DOTENV_OK:
    load_dotenv()
else:
    if "st.secrets" not in st.runtime.secrets:
         # Moved st.sidebar.warning to main script
         pass

# --- Constants & Secrets Loading ---
APP_SALT = "cdr_salt_v70"
DB_NAME = "cdr_db_v70"
COLL_CDR = "records"
COLL_USERS = "users"
LOGO_PATH = "logo.png"

# Securely load secrets
MONGO_URI = st.secrets.get("MONGO_URI", os.environ.get("MONGO_URI"))
GEMINI_API_KEY = st.secrets.get("GEMINI_API_KEY", os.environ.get("GEMINI_API_KEY"))

# --- Theme and Style Settings ---
THEME = st.get_option("theme.base") or "light"
PLOTLY_THEME = "plotly_dark" if THEME == "dark" else "plotly_white"
ACCENT_COLOR = st.get_option("theme.primaryColor") or "#F63366"
BORDER_COLOR = "#444" if THEME == "dark" else "#DDD"

# --- Helper Functions ---
def human_format(n: int | float) -> str:
    """Formats a number to a human-readable string, e.g., 12345 -> '12,345'."""
    return f"{n:,.0f}"

def hash_password(password: str) -> str:
    """Hashes a password with a salt using SHA256 for basic security."""
    return hashlib.sha256((APP_SALT + password).encode()).hexdigest()

@st.cache_data
def get_schema_descriptions() -> str:
    """
    Returns a markdown string describing the data schema.
    This gives the AI "knowledge" about what the columns mean.
    """
    return textwrap.dedent("""
    - **timestamp**: The date and time the call or event occurred.
    - **caller**: The phone number of the person originating the call/SMS.
    - **callee**: The phone number of the person receiving the call/SMS.
    - **duration**: The length of the call in seconds (for SMS, this might be 1).
    - **imei**: A unique 15-digit number identifying the physical handset (phone) of the caller.
    - **lat**: The latitude coordinate of the call's location.
    - **lon**: The longitude coordinate of the call's location.
    - **call_type**: The type of event (e.g., 'voice', 'sms', 'data').
    - **tower_id**: The identifier of the cell tower that handled the call.
    - **network**: The mobile network used (e.g., '4G', '5G').
    - **roaming**: A boolean (True/False) indicating if the user was outside their home network.
    """)

# --- Data Abstraction Layer (Upgraded for Atlas) ---
class DataLayer:
    """
    Abstraction layer for data operations.
    """
    def __init__(self):
        """Initializes the connection or the fallback in-memory store."""
        self.use_mongo = False
        self.connection_status = ""
        self.connection_error = None # NEW: Store the exception object
        self.warnings = []

        if MONGO_URI and MONGO_OK:
            try:
                # UPDATE: Increased connection timeout to 5 seconds
                self.client = MongoClient(MONGO_URI, serverSelectionTimeoutMS=5000)
                self.client.admin.command("ping")  # Test connection
                self.db = self.client[DB_NAME]
                self.cdr_coll = self.db[COLL_CDR]
                self.users_coll = self.db[COLL_USERS]
                self.use_mongo = True
                self.connection_status = "Connected"
            except Exception as e:
                # UPDATE: Store the actual error
                self.connection_status = "Failed"
                self.connection_error = e
                print(f"MongoDB Atlas connection error: {e}")
                # We no longer init session state here. We let the app fail.
        else:
            if not MONGO_OK:
                 self.warnings.append("`pymongo` not found. Using in-memory data store.")
            if not MONGO_URI:
                self.connection_status = "In-Memory" # Using fallback
                self._init_session_state() # Only init session state if NO URI is provided.
            else:
                # This case means MONGO_OK is False but a URI was provided.
                self.connection_status = "Failed"
                self.connection_error = ImportError("`pymongo` is not installed. Please run `pip install pymongo`.")


    def _init_session_state(self):
        """Initializes session state for the in-memory fallback."""
        if 'cdr_data' not in st.session_state:
            st.session_state.cdr_data = pd.DataFrame()
        if 'user_data' not in st.session_state:
            st.session_state.user_data = pd.DataFrame(
                columns=["username", "password", "name", "created"]
            )

    def add_user(self, username: str, password_hash: str, name: str):
        """Adds a new user to the database or in-memory store."""
        doc = {
            "username": username,
            "password": password_hash,
            "name": name,
            "created": dt.datetime.now(timezone.utc) # FIX: Use timezone-aware datetime
        }
        if self.use_mongo:
            self.users_coll.insert_one(doc)
        else:
            new_user_df = pd.DataFrame([doc])
            st.session_state.user_data = pd.concat(
                [st.session_state.user_data, new_user_df], ignore_index=True
            )

    def get_user(self, username: str) -> dict | None:
        """Retrieves a user's record by their username."""
        if self.use_mongo:
            return self.users_coll.find_one({"username": username})

        users_df = st.session_state.user_data
        user_record = users_df[users_df["username"] == username]
        return user_record.to_dict('records')[0] if not user_record.empty else None

    def get_user_count(self) -> int:
        """Returns the total number of registered users."""
        if self.use_mongo:
            return self.users_coll.count_documents({})
        return len(st.session_state.user_data)

    def insert_cdr_many(self, records: list[dict]):
        """Inserts a list of CDR documents into the database."""
        if not records:
            return
        if self.use_mongo:
            self.cdr_coll.insert_many(records)
        else:
            st.session_state.cdr_data = pd.concat(
                [st.session_state.cdr_data, pd.DataFrame(records)],
                ignore_index=True
            )

    def fetch_all_cdr(self) -> pd.DataFrame:
        """Fetches all CDR records and returns them as a Pandas DataFrame."""
        if self.use_mongo:
            df = pd.DataFrame(list(self.cdr_coll.find({}, {"_id": 0})))
        else:
            df = st.session_state.cdr_data.copy()

        if not df.empty:
            if 'timestamp' in df.columns:
                df['timestamp'] = pd.to_datetime(df['timestamp'])
            
            # FIX: Explicitly cast columns to string to prevent Arrow serialization error
            for col in ['caller', 'callee', 'imei', 'tower_id']:
                if col in df.columns:
                    df[col] = df[col].astype(str)
                    
        return df

# --- Authentication Flow ---
def ensure_default_admin():
    """Creates a default 'admin' user if no users exist in the database."""
    if DL.get_user_count() == 0:
        DL.add_user("admin", hash_password("admin123"), "Administrator")
        st.toast("Default user created: admin / admin123", icon="ℹ")

def auth_flow():
    """
    Renders the login and registration UI.
    If the user is not authenticated, this function stops the app execution.
    """
    if st.session_state.get("auth"):
        return

    st.title("📡 CDR/IPDR AI-Powered Investigative Platform")
    ensure_default_admin()

    login_tab, register_tab = st.tabs(["🔑 Login", "📝 Register New User"])

    with login_tab:
        with st.form("login_form"):
            username = st.text_input("Username", key="login_user")
            password = st.text_input("Password", type="password", key="login_pass")
            if st.form_submit_button("Login", type="primary"):
                user = DL.get_user(username)
                if user and user["password"] == hash_password(password):
                    st.session_state["auth"] = True
                    st.session_state["user"] = user["name"]
                    st.rerun()
                else:
                    st.error("Invalid username or password.")

    with register_tab:
        with st.form("register_form"):
            name = st.text_input("Full Name", key="reg_name")
            new_username = st.text_input("New Username", key="reg_user")
            new_pass1 = st.text_input("Password", type="password", key="reg_pass1")
            new_pass2 = st.text_input("Confirm Password", type="password", key="reg_pass2")
            if st.form_submit_button("Create Account"):
                if not all([name, new_username, new_pass1]):
                    st.warning("Please fill out all fields.")
                elif new_pass1 != new_pass2:
                    st.error("Passwords do not match.")
                elif DL.get_user(new_username):
                    st.error("Username already exists.")
                else:
                    DL.add_user(new_username, hash_password(new_pass1), name)
                    st.success("Account created! Please proceed to the login tab.")
    st.stop()


# --- Main App Logic ---

@st.cache_resource
def get_data_layer():
    """Creates and caches the DataLayer instance."""
    return DataLayer()

# Initialize data layer (cached)
DL = get_data_layer()

# --- UPDATE: "Clean Flow" for Database Connection ---
# This block runs *before* authentication.
if 'init_messages_shown' not in st.session_state:
    if DL.connection_status == "Failed":
        # This is a hard stop. The app cannot run.
        st.title("📡 CDR/IPDR AI-Powered Investigative Platform")
        st.header("Fatal Database Connection Error")
        st.error("Could not connect to MongoDB Atlas. The application cannot start.")
        st.exception(DL.connection_error)
        st.warning("Please check your `MONGO_URI` in your `.env` file or Streamlit Secrets. Also, ensure your current IP address is whitelisted in the MongoDB Atlas console.")
        st.stop()
        
    elif DL.connection_status == "In-Memory":
        st.toast("No MONGO_URI found. Using in-memory storage for this session.", icon="ℹ")
        
    elif DL.connection_status == "Connected":
        st.toast("Connected to MongoDB Atlas.", icon="☁")
    
    # Show other one-time warnings
    for warning in DL.warnings:
        st.sidebar.warning(warning)
    if not DOTENV_OK and "st.secrets" not in st.runtime.secrets:
        st.sidebar.warning("`python-dotenv` not found. Cannot load `.env`.")

    st.session_state['init_messages_shown'] = True

# Run authentication
auth_flow()

# --- Sidebar and Navigation ---
st.sidebar.header(f"Welcome, {st.session_state['user']}")
if st.sidebar.button("🚪 Logout"):
    st.session_state.clear()
    st.rerun()

st.sidebar.divider()
# UPDATE: Removed "AI Anomaly Detection" page
PAGE = st.sidebar.radio(
    "Main Menu",
    [
        "📂 Upload Data",
        "🔍 Search & Filter",
        "📊 Analytics Dashboard",
        "🕵‍♂ Link Analysis",
        "📱 SIM/IMEI Swap Analysis",
        "📍 Co-Location Finder",
        "🤖 Ask AI",
        "📑 Export Report"
    ],
    captions=[
        "Ingest new records",
        "Query and view data",
        "Visualize patterns",
        "Find common contacts",
        "Track SIMs and Handsets",
        "Find suspects together",
        "Natural language Q&A",
        "Generate PDF reports"
    ]
)

# --- Page: Upload Data ---
if PAGE == "📂 Upload Data":
    st.header("📂 Upload or Seed Data")
    st.markdown("Upload a CSV file with CDR/IPDR data, or load a synthetic dataset for demonstration.")

    with st.form("upload_form"):
        uploaded_file = st.file_uploader("Choose a CSV file", type="csv")
        submitted = st.form_submit_button("Upload and Ingest Data")
        if submitted and uploaded_file:
            try:
                # FIX: Define dtypes at read-time to prevent mis-inference
                column_dtypes = {
                    'caller': str,
                    'callee': str,
                    'imei': str,
                    'tower_id': str
                }
                df = pd.read_csv(uploaded_file, dtype=column_dtypes)
                # Basic data type enforcement
                df['timestamp'] = pd.to_datetime(df['timestamp'])
                df['duration'] = pd.to_numeric(df['duration'])
                
                # Ingest into database
                DL.insert_cdr_many(df.to_dict("records"))
                st.success(f"Successfully ingested {len(df)} records from '{uploaded_file.name}'.")
                
                # REMOVED: All summary generation logic
                
                st.dataframe(df.head())
            except Exception as e:
                st.error(f"Failed to process file: {e}")

    @st.cache_data(show_spinner="Generating synthetic data...")
    def generate_sample_data(n_records=250):
        """Generates n synthetic CDR rows for demonstration."""
        cities = {"Mumbai": (19.076, 72.877), "Delhi": (28.613, 77.209), "Bangalore": (12.971, 77.594)}
        suspects = ["+919876543210", "+919123456789", "+918765432109"]
        base_time = dt.datetime.now() - dt.timedelta(days=45)
        records = []
        for _ in range(n_records):
            ts = base_time + dt.timedelta(
                days=random.randint(0, 44),
                hours=random.randint(0, 23),
                minutes=random.randint(0, 59)
            )
            call_type = random.choices(["voice", "sms", "data"], [0.6, 0.3, 0.1])[0]
            duration = random.randint(1, 10) if call_type == "sms" else random.randint(10, 3600)
            caller = random.choice(suspects) if random.random() < 0.2 else f"+91{random.randint(7000000000, 9999999999)}"
            callee = f"+91{random.randint(7000000000, 9999999999)}"
            lat, lon = random.choice(list(cities.values()))
            lat += random.uniform(-0.3, 0.3)
            lon += random.uniform(-0.3, 0.3)
            records.append({
                "timestamp": ts,
                "caller": caller,
                "callee": callee,
                "duration": duration,
                "imei": str(random.randint(10**14, 10**15 - 1)),
                "lat": round(lat, 6),
                "lon": round(lon, 6),
                "call_type": call_type,
                "tower_id": f"TWR{random.randint(1000, 9999)}",
                "network": random.choice(["4G", "5G"]),
                "roaming": random.choice([True, False]),
            })
        # UPDATE: Return a DataFrame
        return pd.DataFrame(records)

    if st.button("Load Demo Dataset (250 rows)"):
        demo_records_df = generate_sample_data()
        DL.insert_cdr_many(demo_records_df.to_dict("records"))
        st.success("Demo dataset loaded successfully.")
        
        # REMOVED: All summary generation logic


# --- Page: Search & Filter ---
elif PAGE == "🔍 Search & Filter":
    st.header("🔍 Search, Filter, and View Records")
    df_raw = DL.fetch_all_cdr()

    if df_raw.empty:
        st.warning("No data found. Please upload records on the 'Upload Data' page.")
        st.stop()

    with st.expander("🔎 Filter and Search Options", expanded=True):
        c1, c2 = st.columns(2)
        search_term = c1.text_input("Search for Phone Number or IMEI")
        min_duration = c2.number_input("Minimum Call Duration (seconds)", min_value=0, step=10)
        
        min_date = df_raw['timestamp'].min().date()
        max_date = df_raw['timestamp'].max().date()
        date_range = st.date_input("Filter by Date Range",
                                   value=(min_date, max_date),
                                   min_value=min_date,
                                   max_value=max_date)

    # Apply filters
    df_filtered = df_raw.copy()
    if search_term:
        df_filtered = df_filtered[
            df_filtered[['caller', 'callee', 'imei']].astype(str).apply(
                lambda s: s.str.contains(search_term, case=False, na=False)
            ).any(axis=1)
        ]
    if min_duration > 0:
        df_filtered = df_filtered[df_filtered['duration'] >= min_duration]
    if len(date_range) == 2:
        start_date = pd.to_datetime(date_range[0])
        end_date = pd.to_datetime(date_range[1]) + pd.Timedelta(days=1)
        df_filtered = df_filtered[
            (df_filtered['timestamp'] >= start_date) & (df_filtered['timestamp'] < end_date)
        ]

    st.metric(
        f"Showing {human_format(len(df_filtered))} of {human_format(len(df_raw))} Records",
        f"{len(df_filtered) / len(df_raw) * 100 if len(df_raw) > 0 else 0:.1f}%"
    )

    # Display data grid
    if AGGRID_OK:
        gb = GridOptionsBuilder.from_dataframe(df_filtered)
        gb.configure_default_column(filter=True, sortable=True, resizable=True)
        gb.configure_side_bar()
        AgGrid(
            df_filtered,
            gridOptions=gb.build(),
            height=500,
            width='100%',
            theme="balham-dark" if THEME == "dark" else "streamlit",
            update_mode=GridUpdateMode.NO_UPDATE
        )
    else:
        st.dataframe(df_filtered)

    st.download_button(
        "⬇ Download Filtered Data as CSV",
        df_filtered.to_csv(index=False).encode('utf-8'),
        "filtered_cdr_data.csv", "text/csv"
    )

# --- Page: Analytics Dashboard ---
elif PAGE == "📊 Analytics Dashboard":
    st.header("📊 Interactive Analytics Dashboard")
    df = DL.fetch_all_cdr()

    if df.empty:
        st.warning("No data to analyze. Please upload records first.")
        st.stop()

    caller = df['caller'] if 'caller' in df.columns else pd.Series(dtype=str)
    callee = df['callee'] if 'callee' in df.columns else pd.Series(dtype=str)

    # Convert everything to string before sorting
    all_numbers = sorted(pd.concat([caller, callee], ignore_index=True).dropna().astype(str).unique())

    focus_numbers = st.multiselect(
        "Drill-down by Focus Numbers",
        options=all_numbers,
        placeholder="Select one or more numbers to analyze"
    )

    df_focus = df[df['caller'].isin(focus_numbers) | df['callee'].isin(focus_numbers)] if focus_numbers else df

    st.subheader("Key Performance Indicators")
    k1, k2, k3, k4 = st.columns(4)
    k1.metric("Total Records", human_format(len(df_focus)))
    k2.metric("Total Call Minutes", human_format(df_focus['duration'].sum() / 60))
    k3.metric("Average Duration (s)", f"{df_focus['duration'].mean():.1f}")
    k4.metric("Unique Numbers Involved", human_format(pd.concat([df_focus['caller'], df_focus['callee']]).nunique()))

    st.divider()
    c1, c2 = st.columns(2)

    with c1:
        # Top Callers Bar Chart
        st.subheader("Top Callers by Volume")
        top_callers = df_focus['caller'].value_counts().head(15).reset_index()
        top_callers.columns = ["Caller", "Call Count"]
        fig_bar = px.bar(
            top_callers, x="Call Count", y="Caller", orientation='h',
            text="Call Count", template=PLOTLY_THEME, title="Top 15 Most Active Callers"
        )
        fig_bar.update_layout(yaxis={'categoryorder': 'total ascending'})
        st.plotly_chart(fig_bar, use_container_width=True)

        # Call Network Graph
        st.subheader("Call Network Graph (Top 100 Connections)")
        G = nx.from_pandas_edgelist(df_focus.head(100), "caller", "callee", create_using=nx.DiGraph)
        pos = nx.spring_layout(G, k=0.5, seed=42)
        edge_x, edge_y = [], []
        for u, v in G.edges():
            edge_x.extend([pos[u][0], pos[v][0], None])
            edge_y.extend([pos[u][1], pos[v][1], None])
        
        node_x, node_y, node_text, node_size = [], [], [], []
        for node in G.nodes():
            x, y = pos[node]
            node_x.append(x)
            node_y.append(y)
            degree = G.degree(node)
            node_text.append(f"{node}<br>Degree: {degree}")
            node_size.append(degree * 3 + 5)

        fig_net = go.Figure(data=[
            go.Scatter(x=edge_x, y=edge_y, mode='lines', line=dict(width=0.5, color=BORDER_COLOR), hoverinfo='none'),
            go.Scatter(x=node_x, y=node_y, mode='markers', hoverinfo='text', text=node_text,
                       marker=dict(size=node_size, color=node_size, colorscale='Viridis', showscale=True))
        ])
        fig_net.update_layout(
            title='Who-Calls-Whom Network (sample of 100)', showlegend=False,
            template=PLOTLY_THEME, margin=dict(b=20, l=5, r=5, t=40),
            xaxis=dict(showgrid=False, zeroline=False, showticklabels=False),
            yaxis=dict(showgrid=False, zeroline=False, showticklabels=False)
        )
        st.plotly_chart(fig_net, use_container_width=True)

    with c2:
        # Hourly Activity Heatmap
        st.subheader("Hourly Activity Heatmap")
        df_focus['hour'] = df_focus['timestamp'].dt.hour
        heatmap_data = df_focus.pivot_table(index='hour', columns='call_type', values='duration', aggfunc='count').fillna(0)
        fig_heat = px.imshow(
            heatmap_data, labels=dict(color="Call Count"),
            template=PLOTLY_THEME, color_continuous_scale="Reds",
            title="Call Volume by Hour and Type"
        )
        st.plotly_chart(fig_heat, use_container_width=True)

        # Call Volume Timeline
        st.subheader("Call Volume Timeline")
        timeline_data = df_focus.set_index('timestamp').resample('D').size().reset_index(name='count')
        fig_line = px.line(
            timeline_data, x='timestamp', y='count', template=PLOTLY_THEME,
            title="Total Calls per Day", labels={'timestamp': 'Date', 'count': 'Number of Calls'}
        )
        st.plotly_chart(fig_line, use_container_width=True)

    # Geospatial Map
    if {"lat", "lon"} <= set(df_focus.columns) and not df_focus[['lat', 'lon']].isnull().all().all():
        st.divider()
        st.subheader("Geospatial Call Distribution")
        map_center = [df_focus['lat'].mean(), df_focus['lon'].mean()]
        m = folium.Map(location=map_center, zoom_start=5, tiles="cartodbpositron")
        for _, row in df_focus.iterrows():
            is_focus = row['caller'] in focus_numbers or row['callee'] in focus_numbers
            folium.CircleMarker(
                [row['lat'], row['lon']], radius=4,
                color=ACCENT_COLOR if is_focus and focus_numbers else 'blue',
                fill=True, fill_color=ACCENT_COLOR if is_focus and focus_numbers else 'blue',
                popup=f"Caller: {row['caller']}<br>Callee: {row['callee']}<br>Time: {row['timestamp']}"
            ).add_to(m)
        st_folium(m, width='100%', height=500)

# --- Page: Link Analysis ---
elif PAGE == "🕵‍♂ Link Analysis":
    st.header("🕵‍♂ Link Analysis: Find Common Contacts")
    st.markdown("Find out which numbers two different people have *both* contacted.")
    
    df = DL.fetch_all_cdr()
    if df.empty:
        st.warning("No data available. Please upload records first.")
        st.stop()
        
    c1, c2 = st.columns(2)
    number_a = c1.text_input("Target Number A", placeholder="e.g., +919876543210")
    number_b = c2.text_input("Target Number B", placeholder="e.g., +918765432109")

    if st.button("Find Common Contacts", type="primary"):
        if not number_a or not number_b:
            st.error("Please enter two numbers to compare.")
        elif number_a == number_b:
            st.error("Please enter two *different* numbers.")
        else:
            with st.spinner(f"Analyzing calls for {number_a} and {number_b}..."):
                # Find all unique numbers called by Target A
                callees_a = set(df[df['caller'] == number_a]['callee'])
                # Find all unique numbers called by Target B
                callees_b = set(df[df['caller'] == number_b]['callee'])
                
                # Find the intersection
                common_contacts = callees_a.intersection(callees_b)
                
                if common_contacts:
                    st.success(f"Found {len(common_contacts)} common contacts:")
                    st.dataframe(pd.DataFrame(list(common_contacts), columns=["Phone Number"]))
                else:
                    st.warning("No common contacts found between these two numbers.")

# --- NEW PAGE: SIM/IMEI Swap Analysis ---
elif PAGE == "📱 SIM/IMEI Swap Analysis":
    st.header("📱 SIM/IMEI Swap Analysis")
    st.markdown("Track handset and SIM card usage. Find all numbers used on one phone, or all phones used with one number.")
    
    df = DL.fetch_all_cdr()
    if df.empty:
        st.warning("No data available. Please upload records first.")
        st.stop()
        
    search_term = st.text_input("Enter Phone Number (SIM) or IMEI (Handset)", placeholder="e.g., +919876543210 or 358..._")
    
    c1, c2 = st.columns(2)
    if c1.button("Find all IMEIs for this Number (SIM)"):
        if search_term:
            with st.spinner(f"Searching for IMEIs used by {search_term}..."):
                # Find all records where this number was the caller
                imeis = set(df[df['caller'] == search_term]['imei'])
                
                if imeis:
                    st.success(f"Found {len(imeis)} unique IMEIs (handsets) used by {search_term}:")
                    st.dataframe(pd.DataFrame(list(imeis), columns=["IMEI"]))
                else:
                    st.warning(f"No IMEIs found associated with {search_term} (as caller).")
        else:
            st.error("Please enter a phone number to search.")
            
    if c2.button("Find all Numbers for this IMEI (Handset)"):
        if search_term:
            with st.spinner(f"Searching for numbers used on IMEI {search_term}..."):
                # Find all records with this IMEI
                df_filtered = df[df['imei'] == search_term]
                # Get all unique callers from those records
                numbers = set(df_filtered['caller'])
                
                if numbers:
                    st.success(f"Found {len(numbers)} unique numbers (SIMs) used on IMEI {search_term}:")
                    st.dataframe(pd.DataFrame(list(numbers), columns=["Phone Number (SIM)"]))
                else:
                    st.warning(f"No numbers found associated with IMEI {search_term}.")
        else:
            st.error("Please enter an IMEI to search.")

# --- NEW PAGE: Co-Location Finder ---
elif PAGE == "📍 Co-Location Finder":
    st.header("📍 Co-Location Finder")
    st.markdown("Find if two target numbers were at the *same cell tower* at the *same time*.")
    
    df = DL.fetch_all_cdr()
    if df.empty:
        st.warning("No data available. Please upload records first.")
        st.stop()
        
    c1, c2 = st.columns(2)
    number_a = c1.text_input("Target Number A", placeholder="e.g., +919876543210")
    number_b = c2.text_input("Target Number B", placeholder="e.g., +918765432109")
    
    time_window = st.slider(
        "Time Window (Minutes)", 
        min_value=1, 
        max_value=60, 
        value=15, 
        help="Find events where Target B was at the same tower within this many minutes of Target A."
    )
    
    if st.button("Find Co-Location Events", type="primary"):
        if not number_a or not number_b:
            st.error("Please enter two numbers to analyze.")
        elif number_a == number_b:
            st.error("Please enter two *different* numbers.")
        else:
            with st.spinner(f"Analyzing co-location for {number_a} and {number_b}..."):
                # Get all records for Target A (as caller or callee)
                df_a = df[
                    (df['caller'] == number_a) | (df['callee'] == number_a)
                ][['timestamp', 'tower_id', 'lat', 'lon']].dropna().drop_duplicates()
                
                # Get all records for Target B (as caller or callee)
                df_b = df[
                    (df['caller'] == number_b) | (df['callee'] == number_b)
                ][['timestamp', 'tower_id']].dropna().drop_duplicates()
                
                if df_a.empty or df_b.empty:
                    st.warning("One or both targets have no location data. Cannot perform analysis.")
                    st.stop()

                # Merge the two dataframes on the *same tower ID*
                merged_df = pd.merge(df_a, df_b, on='tower_id', suffixes=('_A', '_B'))
                
                # Calculate the time difference in minutes
                merged_df['time_diff_minutes'] = (merged_df['timestamp_A'] - merged_df['timestamp_B']).abs() / pd.Timedelta(minutes=1)
                
                # Find events within the time window
                co_location_events = merged_df[
                    merged_df['time_diff_minutes'] <= time_window
                ].sort_values(by='timestamp_A')
                
                if not co_location_events.empty:
                    st.success(f"Found {len(co_location_events)} potential co-location events!")
                    st.dataframe(co_location_events[[
                        'tower_id', 'lat', 'lon', 'timestamp_A', 'timestamp_B', 'time_diff_minutes'
                    ]])
                else:
                    st.warning("No co-location events found within the specified time window.")


# --- Page: Ask AI (Upgraded for Gemini) ---
elif PAGE == "🤖 Ask AI":
    st.header("🤖 AI-Powered Q&A")
    st.markdown("Ask general questions (based on a sample) or search for a *specific* phone number or IMEI.")

    df = DL.fetch_all_cdr()
    if df.empty:
        st.warning("No data available. Please upload records to use the AI assistant.")
        st.stop()

    if not GENAI_OK:
        st.error("Google Gemini AI dependencies not found. `pip install google-generativeai`")
        st.stop()
    
    if not GEMINI_API_KEY:
        st.error("GEMINI_API_KEY not found. Please set it in your .env file or Streamlit Secrets.")
        st.info("To get a key, visit: https://aistudio.google.com/app/apikey")
        st.stop()
    
    try:
        genai.configure(api_key=GEMINI_API_KEY)
        model = genai.GenerativeModel('gemini-2.5-flash-preview-09-2025')
    except Exception as e:
        st.error(f"Failed to configure Gemini AI: {e}")
        st.stop()

    with st.form("ai_form"):
        question = st.text_area(
            "Your Question:", height=100,
            placeholder="e.g., 'What are the most common call types?' or 'Tell me about 9746317213'"
        )
        submitted = st.form_submit_button("Submit to AI")

        if submitted and question.strip():
            with st.spinner("The AI is analyzing..."):
                try:
                    schema_description = get_schema_descriptions()
                    
                    # UPDATE: Implement the "Search vs. Sample" pipeline
                    match = re.search(r'\b(\d{10,15})\b', question)
                    
                    if match:
                        # --- PATH 1: SPECIFIC SEARCH ---
                        search_term = match.group(1)
                        st.info(f"Searching dataset for specific number: {search_term}...")
                        
                        filtered_df = df[
                            (df['caller'] == search_term) |
                            (df['callee'] == search_term) |
                            (df['imei'] == search_term)
                        ]
                        
                        if not filtered_df.empty:
                            st.success(f"Found {len(filtered_df)} records for {search_term}.")
                            st.dataframe(filtered_df)
                            
                            data_sample = filtered_df.to_markdown(index=False)
                            
                            prompt = textwrap.dedent(f"""
                                You are an expert digital forensics analyst. You have searched the dataset for the number `{search_term}` and found the following {len(filtered_df)} records.

                                Data Schema:
                                {schema_description}

                                Specific Data Found:
                                {data_sample}

                                Investigator's Question:
                                {question}

                                Your Concise Analysis (Summarize the data for the investigator. What did you find?):
                            """)
                        
                        else:
                            st.warning(f"No records found for {search_term}.")
                            prompt = textwrap.dedent(f"""
                                You are an expert digital forensics analyst.
                                The investigator asked about the number `{search_term}`.
                                You have searched the entire dataset (using `caller`, `callee`, and `imei` columns) and found **zero records** for this number.
                                
                                Please inform the investigator that this number was not found in the dataset.
                            """)
                    
                    else:
                        # --- PATH 2: GENERAL QUESTION (USING A SAMPLE) ---
                        st.info("Answering general question based on a 250-row random sample...")
                        
                        # Use a sample of 250 or the whole dataset if it's smaller
                        sample_size = min(len(df), 250)
                        data_sample = df.sample(n=sample_size).to_markdown(index=False)
                        
                        prompt = textwrap.dedent(f"""
                            You are an expert digital forensics analyst. Your task is to answer the investigator's general question.
                            
                            You cannot see the full dataset. You must base your answer *only* on the following **{sample_size}-row random sample** from the dataset.
                            
                            If the question is about "most common", "average", etc., answer it based on this sample.
                            If the question is specific (e.g., "find number X"), and you were not given that data, you MUST state that you can only see a random sample and cannot find specific records.

                            Data Schema (for context):
                            {schema_description}

                            Random Data Sample:
                            {data_sample}

                            Investigator's Question:
                            {question}

                            Your Concise Analysis (based *only* on the random sample provided):
                        """)

                    response = model.generate_content(prompt)
                    
                    st.success("AI Analysis Complete")
                    st.markdown(response.text)
                except Exception as e:
                    st.error(f"The Gemini AI model failed to respond. Error: {e}")
                    # The 'tabulate' error will appear here if not installed
                    if 'tabulate' in str(e):
                         st.error("Error: Missing optional dependency 'tabulate'. Please run: pip install tabulate")
                    print(f"Gemini API Error: {e}")


# --- Page: Export Report ---
elif PAGE == "📑 Export Report":
    st.header("📑 Generate and Export PDF Report")
    df = DL.fetch_all_cdr()

    if df.empty:
        st.warning("No data available to generate a report.")
        st.stop()
    if not REPORTLAB_OK:
        st.error("`reportlab` is not installed. `pip install reportlab`")
        st.stop()

    caller = df['caller'] if 'caller' in df.columns else pd.Series(dtype=str)
    callee = df['callee'] if 'callee' in df.columns else pd.Series(dtype=str)
    all_numbers = sorted(pd.concat([caller, callee], ignore_index=True).dropna().astype(str).unique())

    with st.form("pdf_config_form"):
        st.subheader("Report Configuration")
        c1, c2 = st.columns(2)
        report_title = c1.text_input("Report Title", "CDR Investigation Summary")
        orientation = c2.radio("Page Orientation", ["Portrait", "Landscape"], horizontal=True)
        investigator_notes = st.text_area(
            "Investigator Notes (optional)",
            placeholder="Add case details, observations, or conclusions here..."
        )
        
        focus_numbers_report = st.multiselect(
            "Filter Report by Focus Numbers (optional)",
            options=all_numbers,
            placeholder="Leave blank to report on all data"
        )

        st.subheader("Include Sections in Report")
        inc_summary = st.checkbox("Summary Statistics", True)
        inc_top_callers = st.checkbox("Top Callers Chart", True)
        inc_heatmap = st.checkbox("Hourly Activity Heatmap", True)
        inc_network_graph = st.checkbox("Call Network Graph (Top 100)", True)
        inc_datatable = st.checkbox("Data Table (First 200 rows)", False,
                                    help="Warning: Can make the PDF large.")

        submitted = st.form_submit_button("Generate PDF Report", type="primary")

    if submitted:
        with st.spinner("Building your report... This may take a moment."):
            
            if focus_numbers_report:
                df_report = df[df['caller'].isin(focus_numbers_report) | df['callee'].isin(focus_numbers_report)].copy()
                report_title = f"{report_title} (Filtered)"
            else:
                df_report = df.copy()

            buf = io.BytesIO()
            pagesize = portrait(A4) if orientation == "Portrait" else landscape(A4)
            doc = SimpleDocTemplate(
                buf, pagesize=pagesize, leftMargin=inch*0.5, rightMargin=inch*0.5,
                topMargin=inch*0.5, bottomMargin=inch*0.5
            )
            styles = getSampleStyleSheet()
            story = []

            def fig_to_image(fig, title="Chart"):
                """Converts a Plotly figure to a ReportLab Image object."""
                if not KALEIDO_OK:
                    st.warning(f"⚠ Cannot generate '{title}'. `pip install kaleido`.")
                    return None
                try:
                    fig.update_layout(template='plotly_white')
                    img_bytes = fig.to_image(format="png", scale=2)
                    return Image(io.BytesIO(img_bytes), width=doc.width, height=doc.width * 0.55)
                except Exception as e:
                    st.warning(f"⚠ Failed to render '{title}' for PDF. Error: {e}")
                    return None

            story.append(Paragraph(report_title, styles['h1']))
            story.append(Paragraph(f"Generated by: {st.session_state['user']} on {dt.datetime.now():%Y-%m-%d %H:%M:%S}", styles['Normal']))
            story.append(Spacer(1, inch * 0.25))

            if investigator_notes:
                story.append(Paragraph("Investigator Notes", styles['h2']))
                story.append(Paragraph(investigator_notes.replace('\n', '<br/>'), styles['BodyText']))
                story.append(Spacer(1, inch * 0.25))

            if inc_summary:
                story.append(Paragraph("Summary Statistics", styles['h2']))
                summary_text = f"""
                • <b>Total Records:</b> {human_format(len(df_report))}<br/>
                • <b>Total Call Minutes:</b> {human_format(df_report.duration.sum()/60)}<br/>
                • <b>Date Range:</b> {df_report.timestamp.min():%d-%b-%Y} to {df_report.timestamp.max():%d-%b-%Y}
                """
                story.append(Paragraph(summary_text, styles['BodyText']))
                story.append(Spacer(1, inch * 0.25))

            if inc_top_callers:
                story.append(Paragraph("Top Callers by Volume", styles['h2']))
                top_callers = df_report['caller'].value_counts().head(10).reset_index()
                top_callers.columns = ["Caller", "Count"]
                fig = px.bar(top_callers, x="Count", y="Caller", orientation='h')
                if img := fig_to_image(fig, "Top Callers"):
                    story.append(img)
                story.append(Spacer(1, inch * 0.2))

            if inc_heatmap:
                story.append(Paragraph("Hourly Activity Heatmap", styles['h2']))
                df_report['hour'] = df_report.timestamp.dt.hour
                heat = df_report.pivot_table(index='hour', columns='call_type', values='duration', aggfunc='count').fillna(0)
                fig = px.imshow(heat, labels=dict(color="Calls"))
                if img := fig_to_image(fig, "Hourly Heatmap"):
                    story.append(img)
                story.append(Spacer(1, inch * 0.2))

            if inc_network_graph:
                story.append(Paragraph("Call Network Graph (Top 100 Connections)", styles['h2']))
                G = nx.from_pandas_edgelist(df_report.head(100), "caller", "callee", create_using=nx.DiGraph)
                pos = nx.spring_layout(G, k=0.5, seed=42)
                edge_x, edge_y = [], []
                for u, v in G.edges():
                    edge_x.extend([pos[u][0], pos[v][0], None])
                    edge_y.extend([pos[u][1], pos[v][1], None])
                
                node_x, node_y, node_text, node_size = [], [], [], []
                for node in G.nodes():
                    x, y = pos[node]
                    node_x.append(x)
                    node_y.append(y)
                    degree = G.degree(node)
                    node_text.append(f"{node}<br>Degree: {degree}")
                    node_size.append(degree * 3 + 5)

                fig_net = go.Figure(data=[
                    go.Scatter(x=edge_x, y=edge_y, mode='lines', line=dict(width=0.5, color=BORDER_COLOR), hoverinfo='none'),
                    go.Scatter(x=node_x, y=node_y, mode='markers', hoverinfo='text', text=node_text,
                               marker=dict(size=node_size, color=node_size, colorscale='Viridis', showscale=True))
                ])
                fig_net.update_layout(
                    title='Who-Calls-Whom Network (sample of 100)', showlegend=False,
                    margin=dict(b=20, l=5, r=5, t=40),
                    xaxis=dict(showgrid=False, zeroline=False, showticklabels=False),
                    yaxis=dict(showgrid=False, zeroline=False, showticklabels=False)
                )
                if img := fig_to_image(fig_net, "Network Graph"):
                    story.append(img)
                story.append(Spacer(1, inch * 0.2))

            if inc_datatable:
                story.append(Paragraph("Data Table (First 200 Rows)", styles['h2']))
                df_str = df_report.head(200).astype(str)
                table_data = [list(df_str.columns)] + df_str.values.tolist()
                tbl = Table(table_data, repeatRows=1)
                tbl.setStyle(TableStyle([
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor(ACCENT_COLOR)),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                    ("GRID", (0, 0), (-1, -1), 0.5, colors.grey),
                    ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                    ("FONTSIZE", (0, 0), (-1, -1), 6),
                    ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.whitesmoke, colors.white]),
                ]))
                story.append(tbl)

            doc.build(story)
            pdf_bytes = buf.getvalue()
            st.success("✅ Report generated successfully!")
            st.download_button(
                "⬇ Download PDF Report", pdf_bytes,
                file_name=f"{report_title.replace(' ', '_').lower()}.pdf",
                mime="application/pdf"
            )

st.sidebar.markdown("---")
st.sidebar.caption("CDR/IPDR AI Platform v5.0 (Direct AI)")