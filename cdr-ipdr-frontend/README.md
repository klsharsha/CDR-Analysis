# CDR/IPDR Investigator – React Frontend

A React (Vite) frontend for the CDR/IPDR AI-Powered Investigative Platform. Features include:

- **Authentication** (login/registration)
- **Upload Data** - CSV upload or seed demo synthetic data
- **Search & Filter** - Query records with filters and CSV download
- **Analytics Dashboard** - Top callers, hourly heatmap, timeline charts, and interactive map
- **Link Analysis** - Find common contacts between two suspects
- **SIM/IMEI Swap Analysis** - Track when a number switches handsets
- **Co-Location Finder** - Identify when two suspects were at the same place/time
- **Ask AI** - Natural language Q&A via backend Google Gemini API
- **Export Report** - Generate PDF investigation reports

This app expects a backend API (FastAPI or compatible) exposing endpoints and using MongoDB Atlas for storage.

## Setup

1. Create an `.env` file from the example:

```
copy .env.example .env
```

Edit `VITE_API_BASE_URL` to your backend URL.

2. (Optional) Enable debug logging by adding to `.env`:

```
VITE_DEBUG_LOGS=true
```

3. (Optional) Enable mock auth to test without backend:

```
VITE_USE_MOCK_AUTH=true
```

Sample mock credentials:
```
admin / admin123
investigator / Inv3stig@tor!
analyst / Analyst#2025
demo / DemoUser1!
```

4. Install dependencies and run:

```
npm install
npm run dev
```

The app opens on http://localhost:5173.

## Debugging Registration / Login

Set `VITE_DEBUG_LOGS=true` to emit request/response details in the browser console (`F12 > Console`). Sensitive headers are masked. Look for tags `[API] Request`, `[API] Response`, `[API] Error`, `[Login]`, `[Register]`.

If registration fails:
1. Check network tab for `/auth/register` status code/body.
2. Ensure FastAPI backend returns JSON `{ token, name }` on login and appropriate error messages on failure.
3. Verify CORS settings allow the frontend origin (e.g., `http://localhost:5173`).
4. Confirm MongoDB Atlas connectivity in backend logs.

## Folder Structure

- `src/context/AuthContext.jsx` – auth state (token/user).
- `src/services/api.js` – axios client and API methods.
- `src/components/Layout.jsx` – App shell (AppBar + Drawer).
- Pages under `src/pages/`:
  - `Login.jsx`, `Register.jsx`
  - `UploadData.jsx`
  - `SearchFilter.jsx`
  - `AnalyticsDashboard.jsx`
  - `AskAI.jsx`
  - `ExportReport.jsx`

## Expected Backend Endpoints

- `POST /auth/register` – { name, username, password }
- `POST /auth/login` – returns { token, name }
- `POST /cdr/upload` – multipart/form-data file
- `POST /cdr/seed` – { size }
- `GET /cdr` – query params: term, min_duration, date_from, date_to
- `GET /analytics/overview`
- `GET /analytics/top-callers?limit=15`
- `GET /analytics/heatmap`
- `GET /analytics/timeline`
- `POST /ai/ask` – { question } – server should call Google Gemini API
- `POST /report/pdf` – returns PDF blob

## Notes

- The AI feature should be implemented in the backend using Google APIs (Gemini/Vertex AI) instead of local models.
- For the map, OpenStreetMap tiles are used via `react-leaflet`.
- Replace the simple HTML table in Search & Filter with AG Grid or MUI DataGrid if you prefer richer interactions.
