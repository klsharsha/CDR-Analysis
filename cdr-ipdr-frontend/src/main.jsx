import React from 'react';
import ReactDOM from 'react-dom/client';
import { CDRAppWithStyles } from './App.jsx'; // Assuming this file path is correct

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <CDRAppWithStyles />
  </React.StrictMode>
);
// ... inside App component
<BrowserRouter>
  <Routes>
    {/* Public routes */}
    <Route path="/login" element={<Login />} />
    <Route path="/register" element={<Register />} />
    
    {/* Protected routes wrapper */}
    <Route element={<ProtectedRoute><Layout /></ProtectedRoute>}>
      {/* Protected routes handled by Layout's internal <Routes> */}
    </Route>
    
    {/* ... 404 route ... */}
  </Routes>
</BrowserRouter>