import axios from 'axios';

// --- CONFIGURATION ---
// IMPORTANT: Change this base URL to match where your Flask server is running.
// Default for development is port 5000.
const API_BASE_URL = 'http://localhost:5000'; 

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Interceptor to attach the token for authenticated requests
api.interceptors.request.use(config => {
  const token = localStorage.getItem('authToken');
  if (token) {
    config.headers['Authorization'] = `Bearer ${token}`;
  }
  return config;
}, error => {
  return Promise.reject(error);
});

// --- AUTHENTICATION ---

export const login = (credentials) => {
  return api.post('/auth/login', credentials);
};

export const registerUser = (userData) => {
  return api.post('/auth/register', userData);
};

// --- DATA & SEARCH ---

export const uploadData = (file) => {
  const formData = new FormData();
  formData.append('file', file);
  
  // NOTE: Axios handles setting the correct Content-Type for FormData
  return api.post('/data/upload', formData, {
    headers: {
      'Content-Type': 'multipart/form-data',
    },
  });
};

// Fetch CDR records (used by SearchFilter, LinkAnalysis, CoLocationFinder)
export const fetchCdr = (params) => {
  return api.get('/data/cdr', { params });
};

// --- ANALYTICS DASHBOARD ---

export const fetchAnalytics = () => {
  return api.get('/analytics/overview');
};

export const fetchTopCallers = (params) => {
  // params should include { limit: 15 }
  return api.get('/analytics/top_callers', { params });
};

export const fetchHeatmap = () => {
  return api.get('/analytics/heatmap');
};

export const fetchTimeline = () => {
  return api.get('/analytics/timeline');
};

// --- SPECIALIZED ANALYSIS ---

// Used by LinkAnalysis.jsx
export const fetchLinkAnalysis = (number1, number2) => {
  return api.get('/analysis/link', { params: { number1, number2 } });
};

// Used by SimImeiSwap.jsx (assumed)
export const fetchSimImeiSwap = (term, type) => {
  // type is 'sim' or 'handset'
  return api.get('/analysis/swap', { params: { term, type } });
};

// Used by CoLocationFinder.jsx
export const fetchCoLocations = (number1, number2, time_window) => {
    return api.get('/analysis/colocation', { params: { number1, number2, time_window } });
}

// --- AI Q&A ---

export const askAI = (data) => {
  // data should be { question: '...' }
  return api.post('/ai/ask', data);
};

// --- REPORTING ---

export const generateReport = (reportConfig) => {
  // reportConfig contains title, orientation, notes, and include flags
  return api.post('/report/generate', reportConfig, {
    responseType: 'arraybuffer', // Crucial for receiving PDF file bytes
  });
};

export default api;