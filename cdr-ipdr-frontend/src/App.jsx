import React, { useState, useEffect, useContext, createContext, useMemo, useRef, useCallback } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useNavigate, Link, useLocation, Outlet } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import axios from 'axios';
import Plotly from 'plotly.js/dist/plotly';
import { useForm } from 'react-hook-form';

// --- MUI Imports ---
import { 
  CssBaseline, ThemeProvider, createTheme, Box, Typography, Paper, 
  TextField, Button, Stack, Alert, Chip, AppBar, Toolbar, IconButton, 
  Drawer, List, ListItem, ListItemIcon, ListItemText, Autocomplete, 
  FormControlLabel, Checkbox, RadioGroup, Radio, LinearProgress, Divider,
  Slider 
} from '@mui/material';
import MenuIcon from '@mui/icons-material/Menu';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import SearchIcon from '@mui/icons-material/Search';
import DashboardIcon from '@mui/icons-material/Dashboard';
import LinkIcon from '@mui/icons-material/Link';
import CallSplitIcon from '@mui/icons-material/CallSplit'; 
import LocationOnIcon from '@mui/icons-material/LocationOn';
import SmartToyIcon from '@mui/icons-material/SmartToy';
import DescriptionIcon from '@mui/icons-material/Description';
import ExitToAppIcon from '@mui/icons-material/ExitToApp';

// --- 1. API Service Layer Logic ---
const API_BASE_URL = 'http://localhost:5000'; 

// Custom paramsSerializer to handle arrays correctly for Flask
const api = axios.create({
  baseURL: API_BASE_URL,
  headers: { 'Content-Type': 'application/json' },
  paramsSerializer: {
    serialize: (params) => {
      const searchParams = new URLSearchParams();
      for (const key in params) {
        const val = params[key];
        if (Array.isArray(val)) {
          val.forEach(v => searchParams.append(key, v));
        } else if (val !== undefined && val !== null) {
          searchParams.append(key, val);
        }
      }
      return searchParams.toString();
    }
  }
});

api.interceptors.request.use(config => {
  const token = localStorage.getItem('authToken');
  if (token) {
    config.headers['Authorization'] = `Bearer ${token}`;
  }
  return config;
}, error => {
  return Promise.reject(error);
});

export const login = (credentials) => api.post('/auth/login', credentials);
export const registerUser = (userData) => api.post('/auth/register', userData);

export const fetchAnalytics = (params) => api.get('/analytics/overview', { params });
export const fetchTopCallers = (params) => api.get('/analytics/top_callers', { params });
export const fetchHeatmap = (params) => api.get('/analytics/heatmap', { params });
export const fetchTimeline = (params) => api.get('/analytics/timeline', { params });

export const fetchLinkAnalysis = (number1, number2) => {
  return api.get('/analysis/link', { params: { number1, number2 } });
};

export const fetchSimImeiSwap = (term, type) => {
  return api.get('/analysis/swap', { params: { term, type } });
};

export const fetchCoLocations = (number1, number2, time_window) => {
    return api.get('/analysis/colocation', { params: { number1, number2, time_window } });
}

export const askAI = (data) => api.post('/ai/ask', data);
export const fetchAISummary = (data) => api.post('/ai/summary', data);
export const fetchAIDraftNotes = (data) => api.post('/ai/draft_notes', data);

export const generateReport = (reportConfig) => {
  return api.post('/report/generate', reportConfig, { responseType: 'arraybuffer' });
};

export const uploadData = (file) => {
  const formData = new FormData();
  formData.append('file', file);
  return api.post('/data/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
};

export const fetchCdr = (params) => {
  return api.get('/data/cdr', { params });
};


// --- 2. Auth Context Logic ---
const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }) {
  const [token, setToken] = useState(localStorage.getItem('authToken'));
  const [user, setUser] = useState(localStorage.getItem('userName'));

  useEffect(() => {
    if (token) {
      localStorage.setItem('authToken', token);
      localStorage.setItem('userName', user);
    } else {
      localStorage.removeItem('authToken');
      localStorage.removeItem('userName');
    }
  }, [token, user]);

  const value = useMemo(() => ({
    token,
    user,
    setToken: (newToken) => {
      setToken(newToken);
    },
    setUser: (newUser) => {
      setUser(newUser);
    },
    logout: () => {
      setToken(null);
      setUser(null);
    }
  }), [token, user]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// --- Utility: Markdown to HTML Converter ---
const formatMarkdownToHtml = (markdown) => {
  if (!markdown) return { __html: '' };
  markdown = markdown.replace(/^### (.*$)/gim, '<h3>$1</h3>');
  markdown = markdown.replace(/\*\*(.*?)\*\*/gim, '<b>$1</b>');
  markdown = markdown.replace(/^- (.*$)/gim, '<li>$1</li>');
  if (markdown.includes('<li>')) {
      markdown = '<ul>' + markdown + '</ul>';
      markdown = markdown.replace(/<\/ul>(\s*?)<ul>/gim, ''); 
  }
  markdown = markdown.replace(/^---$/gim, '<hr>');
  markdown = markdown.replace(/(\r\n|\n|\r)/g, '<br>');
  markdown = markdown.replace(/<br>(?=<\/?(h3|ul|hr))/gim, '');
  markdown = markdown.replace(/(<\/?(h3|ul|hr))><br>/gim, '$1');
  return { __html: markdown };
};

// --- Utility: Date Formatter ---
// [ADDED] Helper to safely format dates or return original string if invalid
const formatDate = (dateString) => {
  if (!dateString) return 'N/A';
  try {
    const date = new Date(dateString);
    if (isNaN(date.getTime())) {
        // If standard parsing fails, try to parse manually if it looks like ISO
        return dateString; // Fallback to raw string
    }
    return date.toLocaleString();
  } catch (e) {
    return dateString;
  }
};


// --- 3. Utility Components and Pages ---

function Login() {
  const { setToken, setUser } = useAuth();
  const navigate = useNavigate();
  const { register, handleSubmit } = useForm();
  const [error, setError] = useState('');

  const onSubmit = async (data) => {
    try {
      setError('');
      const res = await login(data);
      setToken(res.data.token);
      setUser(res.data.name);
      navigate('/upload');
    } catch (e) {
      setError(e.response?.data?.detail || 'Login failed');
    }
  };
  
  return (
    <Box sx={{ display:'flex', justifyContent:'center', alignItems:'center', height:'100vh', p:2, bgcolor: 'grey.50' }}>
      <Paper sx={{ p:4, width: 380 }} elevation={3}>
        <Typography variant="h5" gutterBottom>📡 Investigator Login</Typography>
        {error && <Alert severity="error" sx={{ mb:2 }}>{error}</Alert>}
        <form onSubmit={handleSubmit(onSubmit)}>
          <Stack spacing={2}>
            <TextField label="Username" {...register('username', { required:true })} />
            <TextField label="Password" type="password" {...register('password', { required:true })} />
            <Button type="submit" variant="contained">Login</Button>
            <Typography variant="body2">No account? <Link to="/register">Register</Link></Typography>
          </Stack>
        </form>
      </Paper>
    </Box>
  )
}

function Register() {
  const navigate = useNavigate();
  const { register, handleSubmit } = useForm();
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const onSubmit = async (data) => {
    try {
      setError(''); setSuccess('');
      if (data.password !== data.confirm) {
        setError('Passwords do not match');
        return;
      }
      const res = await registerUser({ name: data.name, username: data.username, password: data.password });
      setSuccess('Account created. Please login.');
      setTimeout(() => navigate('/login'), 1500);
    } catch (e) {
      setError(e.response?.data?.detail || 'Registration failed');
    }
  }

  return (
    <Box sx={{ display:'flex', justifyContent:'center', alignItems:'center', height:'100vh', p:2, bgcolor: 'grey.50' }}>
      <Paper sx={{ p:4, width: 380 }} elevation={3}>
        <Typography variant="h5" gutterBottom>📝 Register New User</Typography>
        {error && <Alert severity="error" sx={{ mb:2 }}>{error}</Alert>}
        {success && <Alert severity="success" sx={{ mb:2 }}>{success}</Alert>}
        <form onSubmit={handleSubmit(onSubmit)}>
          <Stack spacing={2}>
            <TextField label="Full Name" {...register('name', { required:true })} />
            <TextField label="Username" {...register('username', { required:true })} />
            <TextField label="Password" type="password" {...register('password', { required:true })} />
            <TextField label="Confirm Password" type="password" {...register('confirm', { required:true })} />
            <Button type="submit" variant="contained">Create Account</Button>
            <Typography variant="body2">Have an account? <Link to="/login">Login</Link></Typography>
          </Stack>
        </form>
      </Paper>
    </Box>
  )
}

const drawerWidth = 240;
const navItems = [
  { text: 'Upload Data', icon: <UploadFileIcon />, path: '/upload' },
  { text: 'Search & Filter', icon: <SearchIcon />, path: '/search' },
  { text: 'Analytics Dashboard', icon: <DashboardIcon />, path: '/analytics' },
  { text: 'Link Analysis', icon: <LinkIcon />, path: '/link-analysis' },
  { text: 'SIM/IMEI Swap', icon: <CallSplitIcon />, path: '/sim-imei-swap' },
  { text: 'Co-Location Finder', icon: <LocationOnIcon />, path: '/colocation' },
  { text: 'Ask AI', icon: <SmartToyIcon />, path: '/ai' },
  { text: 'Export Report', icon: <DescriptionIcon />, path: '/report' },
];

function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleDrawerToggle = () => {
    setMobileOpen(!mobileOpen);
  };

  const drawer = (
    <div>
      <Toolbar>
        <Typography variant="h6" color="primary" sx={{ my: 1 }}>CDR Investigator</Typography>
      </Toolbar>
      <Divider />
      <List>
        {navItems.map((item) => (
          <ListItem 
            button 
            key={item.text} 
            onClick={() => { navigate(item.path); setMobileOpen(false); }}
            selected={location.pathname === item.path}
            sx={{ 
              '&.Mui-selected': { 
                backgroundColor: 'primary.main', 
                color: 'white',
                '& .MuiListItemIcon-root': { color: 'white' }
              },
              '&:hover': { backgroundColor: 'primary.light' },
            }}
          >
            <ListItemIcon>{item.icon}</ListItemIcon>
            <ListItemText primary={item.text} />
          </ListItem>
        ))}
        <Divider />
        <ListItem button onClick={() => { logout(); navigate('/login'); }}>
          <ListItemIcon><ExitToAppIcon /></ListItemIcon>
          <ListItemText primary="Logout" />
        </ListItem>
      </List>
    </div>
  );

  return (
    <Box sx={{ display: 'flex' }}>
      <AppBar position="fixed" sx={{ width: { sm: `calc(100% - ${drawerWidth}px)` }, ml: { sm: `${drawerWidth}px` } }}>
        <Toolbar>
          <IconButton
            color="inherit"
            aria-label="open drawer"
            edge="start"
            onClick={handleDrawerToggle}
            sx={{ mr: 2, display: { sm: 'none' } }}
          >
            <MenuIcon />
          </IconButton>
          <Typography variant="h6" noWrap component="div" sx={{ flexGrow: 1 }}>
            {navItems.find(i => i.path === location.pathname)?.text || 'Dashboard'}
          </Typography>
          <Typography variant="body1">Welcome, {user || 'User'}</Typography>
        </Toolbar>
      </AppBar>
      <Box component="nav" sx={{ width: { sm: drawerWidth }, flexShrink: { sm: 0 } }}>
        <Drawer
          variant="temporary"
          open={mobileOpen}
          onClose={handleDrawerToggle}
          ModalProps={{ keepMounted: true }}
          sx={{ display: { xs: 'block', sm: 'none' }, '& .MuiDrawer-paper': { boxSizing: 'border-box', width: drawerWidth } }}
        >
          {drawer}
        </Drawer>
        <Drawer
          variant="permanent"
          sx={{ display: { xs: 'none', sm: 'block' }, '& .MuiDrawer-paper': { boxSizing: 'border-box', width: drawerWidth } }}
          open
        >
          {drawer}
        </Drawer>
      </Box>
      <Box component="main" sx={{ flexGrow: 1, p: 3, width: { sm: `calc(100% - ${drawerWidth}px)` } }}>
        <Toolbar /> 
        <Outlet /> 
      </Box>
    </Box>
  );
}

function UploadData() {
  const [file, setFile] = useState(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState(null);

  const handleFileUpload = async () => {
    if (!file) {
      setMessage({ type: 'error', text: 'Please select a file first.' });
      return;
    }
    setLoading(true);
    setMessage(null);
    try {
      const res = await uploadData(file);
      setMessage({ type: 'success', text: res.data.message });
      setFile(null);
    } catch (e) {
      setMessage({ type: 'error', text: e.response?.data?.detail || 'File upload failed.' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Box>
      <Typography variant="h5" gutterBottom>📂 Upload Data</Typography>
      <Paper sx={{ p: 3 }}>
        <Stack spacing={2}>
          <input type="file" onChange={e => setFile(e.target.files[0])} accept=".csv" />
          <Button variant="contained" onClick={handleFileUpload} disabled={loading || !file}>
            {loading ? <LinearProgress sx={{ width: '100%' }} /> : 'Upload and Ingest CSV Data'}
          </Button>
          {message && <Alert severity={message.type}>{message.text}</Alert>}
        </Stack>
      </Paper>
    </Box>
  );
}

function SearchFilter() {
  const [searchTerm, setSearchTerm] = useState('');
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [summary, setSummary] = useState('');
  const [summaryLoading, setSummaryLoading] = useState(false);

  const handleSearch = async () => {
    if (!searchTerm.trim()) {
      setRecords([]);
      setSummary('');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await fetchCdr({ term: searchTerm });
      setRecords(res.data.records || []);
      setSummary('');
    } catch (e) {
      setError(e.response?.data?.detail || 'Search failed');
      setRecords([]);
    } finally {
      setLoading(false);
    }
  };

  const handleSummarize = async () => {
    if (records.length === 0) {
      setError('Search results are empty. Cannot summarize.');
      return;
    }
    setSummaryLoading(true);
    setError('');
    try {
      const dataToSummarize = records.slice(0, 50);
      const res = await fetchAISummary({ records: dataToSummarize, searchTerm });
      setSummary(res.data.summary);
    } catch (e) {
      setError(e.response?.data?.detail || 'AI Summary failed.');
    } finally {
      setSummaryLoading(false);
    }
  };

  return (
    <Box>
      <Typography variant="h5" gutterBottom>🔍 Search & Filter</Typography>
      <Paper sx={{ p: 3, mb: 2 }}>
        <Stack spacing={2} direction="row" alignItems="center">
          <TextField 
            label="Search Phone Number or IMEI" 
            fullWidth 
            value={searchTerm} 
            onChange={e => setSearchTerm(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleSearch(); }}
          />
          <Button variant="contained" onClick={handleSearch} disabled={loading} sx={{ height: '56px' }}>
            {loading ? 'Searching...' : 'Search'}
          </Button>
        </Stack>
      </Paper>
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      <Paper sx={{ p: 3 }}>
        <Typography variant="subtitle1" gutterBottom>Results ({records.length})</Typography>
        <Stack direction="row" spacing={2} sx={{ mb: 2 }}>
            <Button 
                variant="outlined" 
                onClick={handleSummarize} 
                disabled={records.length === 0 || summaryLoading}
            >
                {summaryLoading ? 'AI Summarizing...' : '✨ AI Summarize Results'}
            </Button>
        </Stack>
        {summary && (
            <Box sx={{ mt: 2, mb: 2 }}>
                <Typography variant="subtitle2">AI Summary:</Typography>
                <Paper variant="outlined" sx={{ p: 2, bgcolor: 'grey.50' }} dangerouslySetInnerHTML={formatMarkdownToHtml(summary)} />
            </Box>
        )}
        <Box sx={{ maxHeight: 400, overflowY: 'auto' }}>
            <Stack spacing={1}>
            {records.length > 0 ? records.slice(0, 10).map((r, i) => (
                <Box key={i} sx={{ p: 1, bgcolor: 'action.hover', borderRadius: 1 }}>
                    {/* [FIXED] Use formatDate() to handle dates */}
                    <Typography variant="caption" display="block">Time: {formatDate(r.timestamp)}</Typography>
                    <Typography variant="body2">Caller: {r.caller} &gt; Callee: {r.callee}</Typography>
                </Box>
            )) : <Typography color="text.secondary">No records found or start a search.</Typography>}
            </Stack>
        </Box>
      </Paper>
    </Box>
  );
}

function AnalyticsDashboard() {
  const [overview, setOverview] = useState(null)
  const [topCallers, setTopCallers] = useState([])
  const [heatmap, setHeatmap] = useState([])
  const [timeline, setTimeline] = useState([])
  const [numbers, setNumbers] = useState([])
  const [focusNumbers, setFocusNumbers] = useState([])
  const chartRefs = useRef({});

  useEffect(() => {
    const loadData = async () => {
      try {
        console.log("Fetching analytics with filter:", focusNumbers);
        
        const filterParams = {
          limit: 15,
          focus_numbers: focusNumbers
        };

        const [ov, tc, hm, tl] = await Promise.all([
          fetchAnalytics(filterParams),
          fetchTopCallers(filterParams),
          fetchHeatmap(filterParams),
          fetchTimeline(filterParams)
        ]);

        setOverview(ov.data);
        setTopCallers(tc.data.items);
        setHeatmap(hm.data.matrix);
        setTimeline(tl.data.points);

        if (focusNumbers.length === 0 && numbers.length === 0) {
          setNumbers(ov.data.unique_numbers || []);
        }
        
      } catch (e) {
        console.error(e.response?.data?.detail || 'Failed loading analytics');
      }
    };

    loadData();
  }, [focusNumbers, numbers.length]);

  const renderPlotlyChart = useCallback((id, data, layout) => {
    if (document.getElementById(id)) {
        Plotly.newPlot(id, data, { ...layout, template: 'plotly_white', margin: { l: 40, r: 20, t: 40, b: 40 } });
    }
  }, []);

  // [FIXED] Added type: 'category' to prevent number formatting (e.g., 912B)
  useEffect(() => {
    if (topCallers.length) {
      const labels = topCallers.map(d => String(d.caller)).reverse() // Ensure string here too
      const counts = topCallers.map(d => d.count).reverse()
      
      renderPlotlyChart('topCallers', [{
        type:'bar', 
        x: counts, 
        y: labels, 
        orientation:'h', 
        text: counts, 
        textposition:'auto', 
        marker: {color: '#F63366'}
      }], { 
          title: 'Top Callers', 
          margin:{l:150, r:20, t:40, b:40}, // Increased left margin for long numbers
          yaxis: { 
            automargin: true, 
            title: 'Phone Number',
            type: 'category', // <--- THIS IS THE CRITICAL FIX
            dtype: 'string'
          }, 
          xaxis: { title: 'Call Count' } 
      })
    }
  }, [topCallers, renderPlotlyChart])

  useEffect(() => {
    if (heatmap.length) {
      const x_labels = heatmap.length > 0 ? heatmap[0].call_types : [];
      const z_values = heatmap.map(r => r.values);
      const y_labels = heatmap.map(r => r.hour);
      
      renderPlotlyChart('heatmapChart', [{
        z: z_values, x: x_labels, y: y_labels, type:'heatmap', colorscale:'Reds'
      }], { 
          title:'Hourly Activity Heatmap', 
          yaxis: { title: 'Hour of Day', dtick: 1 }, 
          xaxis: { title: 'Call Type' } 
      })
    }
  }, [heatmap, renderPlotlyChart])

  useEffect(() => {
    if (timeline.length) {
      renderPlotlyChart('timelineChart', [{
        x: timeline.map(p => p.date), y: timeline.map(p => p.count), type:'scatter', mode:'lines', line: { color: '#F63366' }
      }], { 
          title:'Call Volume Timeline',
          xaxis: { title: 'Date' }, 
          yaxis: { title: 'Total Calls' } 
      })
    }
  }, [timeline, renderPlotlyChart])

  useEffect(() => {
    if (overview?.geo?.points?.length && document.getElementById('geoMap')) {
      const { points, center_lat, center_lon } = overview.geo;
      const data = [{
        type: 'scattergeo', mode: 'markers',
        lon: points.map(p => p.lon), lat: points.map(p => p.lat),
        text: points.map(p => `Caller: ${p.caller}<br>Callee: ${p.callee}<br>Time: ${p.timestamp}`),
        marker: { size: 8, opacity: 0.7, color: '#007bff', line: { width: 1, color: '#F63366' } },
        name: 'Call Locations'
      }];
      const layout = {
        title: 'Geospatial Call Distribution',
        geo: {
          scope: 'asia', resolution: 50, showland: true,
          landcolor: 'rgb(243, 243, 243)', countrycolor: 'rgb(204, 204, 204)',
          projection: { type: 'mercator' },
          center: { lon: center_lon, lat: center_lat },
          domain: { x: [0, 1], y: [0, 1] }
        },
        height: 500, margin: { l: 0, r: 0, t: 40, b: 0 }
      };
      Plotly.newPlot('geoMap', data, layout);
    }
  }, [overview])

  return (
    <Box>
      <Typography variant="h5" gutterBottom>📊 Interactive Analytics Dashboard</Typography>
      {overview && (
        <Paper sx={{ p:2, mb:2 }}>
          <Stack direction={{ xs:'column', sm:'row' }} spacing={4} divider={<Divider orientation="vertical" flexItem />}>
            <Box><Typography variant="subtitle2">Total Records</Typography><Typography variant="h6">{overview.total_records}</Typography></Box>
            <Box><Typography variant="subtitle2">Total Call Minutes</Typography><Typography variant="h6">{overview.total_call_minutes}</Typography></Box>
            <Box><Typography variant="subtitle2">Avg Duration (s)</Typography><Typography variant="h6">{overview.avg_duration}</Typography></Box>
            <Box><Typography variant="subtitle2">Unique Numbers</Typography><Typography variant="h6">{overview.unique_numbers_count}</Typography></Box>
          </Stack>
        </Paper>
      )}

      <Paper sx={{ p:2, mb:2 }}>
        <Autocomplete 
          multiple 
          options={numbers} 
          value={focusNumbers} 
          onChange={(e,v) => setFocusNumbers(v)} 
          renderInput={(params) => <TextField {...params} label="Focus Numbers" placeholder="Select numbers" />} 
        />
      </Paper>

      <Stack direction={{ xs:'column', md:'row' }} spacing={2} sx={{ mb: 2 }}>
        <Paper sx={{ p:2, flex:1 }}><div id="topCallers" style={{ height:400 }} ref={el => chartRefs.current['topCallers'] = el} /></Paper>
        <Paper sx={{ p:2, flex:1 }}><div id="heatmapChart" style={{ height:400 }} ref={el => chartRefs.current['heatmapChart'] = el} /></Paper>
      </Stack>

      <Paper sx={{ p:2, mb:2 }}><div id="timelineChart" style={{ height:400 }} ref={el => chartRefs.current['timelineChart'] = el} /></Paper>

      {overview?.geo?.points?.length > 0 ? (
        <Paper sx={{ p:2, mt:2 }}>
          <Typography variant="subtitle1" gutterBottom>Geospatial Call Distribution</Typography>
          <div id="geoMap" style={{ height: 500 }} />
        </Paper>
      ) : (
        <Alert severity="info" sx={{ mt: 2 }}>No geospatial data available to display call locations.</Alert>
      )}
    </Box>
  )
}

function LinkAnalysis() {
  const [number1, setNumber1] = useState('')
  const [number2, setNumber2] = useState('')
  const [commonContacts, setCommonContacts] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const findCommonContacts = async () => {
    if (!number1 || !number2) {
      setError('Please enter both phone numbers')
      return
    }
    setLoading(true); setError('')
    try {
      const res = await fetchLinkAnalysis(number1, number2)
      setCommonContacts(res.data.common_contacts || [])
    } catch (e) {
      setError(e.response?.data?.detail || 'Failed to analyze links')
    } finally {
      setLoading(false)
    }
  }

  return (
    <Box>
      <Typography variant="h5" gutterBottom>🕵‍♂ Link Analysis</Typography>
      <Paper sx={{ p: 3, mb: 2 }}>
        <Stack spacing={2}>
          <TextField label="Phone Number 1" value={number1} onChange={e => setNumber1(e.target.value)} placeholder="+919876543210" />
          <TextField label="Phone Number 2" value={number2} onChange={e => setNumber2(e.target.value)} placeholder="+919123456789" />
          <Button variant="contained" onClick={findCommonContacts} disabled={loading}>{loading ? 'Analyzing...' : 'Find Common Contacts'}</Button>
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </Paper>

      {commonContacts.length > 0 && (
        <Paper sx={{ p: 3 }}>
          <Typography variant="h6" gutterBottom>Common Contacts Found: {commonContacts.length}</Typography>
          <Stack spacing={1}>
            {commonContacts.map((contact, i) => (
              <Box key={i} sx={{ p: 1, bgcolor: 'action.hover', borderRadius: 1 }}>
                <Typography variant="body1" fontFamily="monospace">{contact}</Typography>
              </Box>
            ))}
          </Stack>
        </Paper>
      )}
    </Box>
  )
}

function SimImeiSwap() {
  const [searchTerm, setSearchTerm] = useState('');
  const [results, setResults] = useState([]);
  const [type, setType] = useState('imei'); 
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSearch = async (searchType) => {
    if (!searchTerm.trim()) {
      setError('Please enter a number or IMEI');
      return;
    }
    setLoading(true); setError(''); setResults([]);
    try {
      const reqType = searchType === 'imei' ? 'sim' : 'handset';
      const res = await fetchSimImeiSwap(searchTerm, reqType);
      setResults(res.data.results || []);
      setType(res.data.type);
    } catch (e) {
      setError(e.response?.data?.detail || `Search for ${searchType} failed`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Box>
      <Typography variant="h5" gutterBottom>📱 SIM/IMEI Swap Analysis</Typography>
      <Paper sx={{ p: 3, mb: 2 }}>
        <Stack spacing={2}>
          <TextField label="Search Term (Phone Number or IMEI)" value={searchTerm} onChange={e => setSearchTerm(e.target.value)} placeholder="+919876543210 or 358..." />
          <Stack direction="row" spacing={2}>
            <Button variant="contained" fullWidth onClick={() => handleSearch('imei')} disabled={loading}>{loading ? 'Searching...' : 'Find All IMEIs for this Number'}</Button>
            <Button variant="outlined" fullWidth onClick={() => handleSearch('number')} disabled={loading}>{loading ? 'Searching...' : 'Find All Numbers for this IMEI'}</Button>
          </Stack>
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </Paper>

      {results.length > 0 && (
        <Paper sx={{ p: 3 }}>
          <Typography variant="h6" gutterBottom>Found {results.length} {type === 'imei' ? 'Handsets (IMEIs)' : 'SIMs (Numbers)'}:</Typography>
          <Stack spacing={1}>
            {results.map((r, i) => (
              <Box key={i} sx={{ p: 1, bgcolor: 'action.hover', borderRadius: 1 }}>
                <Typography variant="body1" fontFamily="monospace">{r}</Typography>
              </Box>
            ))}
          </Stack>
        </Paper>
      )}
    </Box>
  );
}

function CoLocationFinder() {
  const [number1, setNumber1] = useState('')
  const [number2, setNumber2] = useState('')
  const [timeWindow, setTimeWindow] = useState(15) 
  const [colocations, setColocations] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  
  const findColocations = async () => {
    if (!number1 || !number2) {
      setError('Please enter both phone numbers')
      return
    }
    setLoading(true); setError('');
    try {
      const res = await fetchCoLocations(number1, number2, timeWindow)
      setColocations(res.data.events || [])
      if (res.data.detail) setError(res.data.detail);
    } catch (e) {
      setError(e.response?.data?.detail || 'Failed to find co-locations')
    } finally {
      setLoading(false)
    }
  }

  return (
    <Box>
      <Typography variant="h5" gutterBottom>📍 Co-Location Finder</Typography>
      <Paper sx={{ p: 3, mb: 2 }}>
        <Stack spacing={2}>
          <TextField label="Phone Number 1" value={number1} onChange={e => setNumber1(e.target.value)} placeholder="+919876543210" />
          <TextField label="Phone Number 2" value={number2} onChange={e => setNumber2(e.target.value)} placeholder="+919123456789" />
          <Box>
            <Typography gutterBottom>Time Window: {timeWindow} minutes (Tower Match)</Typography>
            <Slider value={timeWindow} onChange={(e, v) => setTimeWindow(v)} min={1} max={60} step={1} valueLabelDisplay="auto" />
          </Box>
          <Button variant="contained" onClick={findColocations} disabled={loading}>{loading ? 'Searching...' : 'Find Co-Locations'}</Button>
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </Paper>

      {colocations.length > 0 && (
        <>
          <Alert severity="success" sx={{ mb: 2 }}>Found {colocations.length} co-location instances</Alert>
          <Paper sx={{ p: 2, mb: 2, maxHeight: 200, overflow: 'auto' }}>
            <Stack spacing={1}>
              {colocations.map((col, i) => (
                <Box key={i} sx={{ p: 1, bgcolor: 'action.hover', borderRadius: 1 }}>
                  <Typography variant="body2"><b>Match {i + 1}:</b> Time diff: {col.time_diff_minutes}min | Tower: {col.tower_id}</Typography>
                  {/* [FIXED] Use formatDate() to safely display dates */}
                  <Typography variant="caption">{number1}: {formatDate(col.time1)} / {number2}: {formatDate(col.time2)}</Typography>
                </Box>
              ))}
            </Stack>
          </Paper>
        </>
      )}
    </Box>
  )
}

function AskAI() {
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('');

  const submit = async () => {
    if (!question.trim()) return
    setLoading(true); setError(''); setAnswer('');
    try {
      const res = await askAI({ question })
      setAnswer(res.data.answer)
    } catch (e) {
      setError(e.response?.data?.detail || 'AI request failed');
    } finally {
      setLoading(false)
    }
  }

  return (
    <Box>
      <Typography variant="h5" gutterBottom>🤖 Ask Your Data with AI</Typography>
      <Paper sx={{ p:2 }}>
        <Stack spacing={2}>
          <TextField label="Your question" multiline minRows={3} value={question} onChange={e => setQuestion(e.target.value)} placeholder="e.g., What are the most common call types?" />
          <Button variant="contained" onClick={submit} disabled={loading}>{loading ? 'Analyzing...' : 'Submit to AI'}</Button>
          {error && <Alert severity="error">{error}</Alert>}
          {answer && (
            <Box sx={{ mt: 2 }}>
              <Typography variant="subtitle1">AI Analysis</Typography>
              <Paper variant="outlined" sx={{ p: 2, bgcolor: 'grey.50', overflowX: 'auto' }} dangerouslySetInnerHTML={formatMarkdownToHtml(answer)} />
            </Box>
          )}
        </Stack>
      </Paper>
    </Box>
  )
}

function ExportReport() {
  const [title, setTitle] = useState('CDR Investigation Summary')
  const [orientation, setOrientation] = useState('Portrait')
  const [notes, setNotes] = useState('')
  const [sections, setSections] = useState({ summary:true, topCallers:true, heatmap:true, datatable:false })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const toggle = key => setSections(s => ({ ...s, [key]: !s[key] }))

  const submit = async () => {
    setLoading(true); setError(''); setSuccess('');
    try {
      const res = await generateReport({
        title, orientation, notes,
        include_summary: sections.summary,
        include_top_callers: sections.topCallers,
        include_heatmap: sections.heatmap,
        include_datatable: sections.datatable
      })
      const blob = new Blob([res.data], { type: 'application/pdf' })
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url; a.download = title.replace(/\s+/g,'_').toLowerCase()+'.pdf'; a.click();
      window.URL.revokeObjectURL(url)
      setSuccess('PDF report generated successfully!');
    } catch (e) {
      setError(e.response?.data?.detail || 'Failed to generate report')
    } finally {
      setLoading(false)
    }
  }

  return (
    <Box>
      <Typography variant="h5" gutterBottom>📑 Generate and Export PDF Report</Typography>
      <Paper sx={{ p:2 }}>
        <Stack spacing={2}>
          <TextField label="Report Title" value={title} onChange={e => setTitle(e.target.value)} />
          <RadioGroup row value={orientation} onChange={e => setOrientation(e.target.value)}>
            <FormControlLabel value="Portrait" control={<Radio />} label="Portrait" />
            <FormControlLabel value="Landscape" control={<Radio />} label="Landscape" />
          </RadioGroup>
          <TextField label="Investigator Notes" multiline minRows={4} value={notes} onChange={e => setNotes(e.target.value)} fullWidth />
          <Typography variant="subtitle1">Include Sections</Typography>
          <FormControlLabel control={<Checkbox checked={sections.summary} onChange={() => toggle('summary')} />} label="Summary Statistics" />
          <FormControlLabel control={<Checkbox checked={sections.topCallers} onChange={() => toggle('topCallers')} />} label="Top Callers Chart" />
          <FormControlLabel control={<Checkbox checked={sections.heatmap} onChange={() => toggle('heatmap')} />} label="Hourly Activity Heatmap" />
          <FormControlLabel control={<Checkbox checked={sections.datatable} onChange={() => toggle('datatable')} />} label="Data Table (First 200 rows)" />
          {error && <Alert severity="error">{error}</Alert>}
          {success && <Alert severity="success">{success}</Alert>}
          <Button variant="contained" onClick={submit} disabled={loading}>{loading ? <LinearProgress sx={{ width: '100%' }} /> : 'Generate PDF Report'}</Button>
        </Stack>
      </Paper>
    </Box>
  )
}

function ProtectedRoute({ children }) {
  const { token } = useAuth();
  if (!token) return <Navigate to="/login" replace />;
  return children;
}

const queryClient = new QueryClient();
const theme = createTheme({ palette: { mode: 'light', primary: { main: '#F63366' } } });

// Main Component
export default function App() {
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/login" element={<Login />} />
              <Route path="/register" element={<Register />} />
              <Route path="/" element={<ProtectedRoute><Layout /></ProtectedRoute>}>
                 <Route index element={<Navigate to="upload" replace />} />
                 <Route path="upload" element={<UploadData />} />
                 <Route path="search" element={<SearchFilter />} />
                 <Route path="analytics" element={<AnalyticsDashboard />} />
                 <Route path="link-analysis" element={<LinkAnalysis />} />
                 <Route path="sim-imei-swap" element={<SimImeiSwap />} />
                 <Route path="colocation" element={<CoLocationFinder />} />
                 <Route path="ai" element={<AskAI />} />
                 <Route path="report" element={<ExportReport />} />
              </Route>
              <Route path="*" element={<Navigate to="/" />} />
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}

// Styles Placeholder (Safely simplified)
export function CDRAppWithStyles() {
  return (
    <>
      <style>{`
        .map-placeholder-container { width: 100%; height: 100%; border-radius: 8px; }
        .MuiPaper-root .MuiPaper-root:has(h3) h3 { margin-top: 1em; margin-bottom: 0.5em; font-weight: 700; font-size: 1.17em; color: #F63366; }
        .MuiPaper-root .MuiPaper-root:has(ul) ul { list-style-type: disc; margin-left: 20px; padding-left: 0; }
        .MuiPaper-root .MuiPaper-root hr { border-color: #ccc; margin: 1.5em 0; }
      `}</style>
      <App />
    </>
  )
}