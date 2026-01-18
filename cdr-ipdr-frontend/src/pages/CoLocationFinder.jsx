import React, { useState } from 'react'
import { Box, Typography, Paper, TextField, Button, Stack, Alert, Slider } from '@mui/material'
import { MapContainer, TileLayer, CircleMarker, Popup } from 'react-leaflet'
import { fetchCdr } from '../services/api'

export default function CoLocationFinder() {
  const [number1, setNumber1] = useState('')
  const [number2, setNumber2] = useState('')
  const [timeWindow, setTimeWindow] = useState(60) // minutes
  const [distanceThreshold, setDistanceThreshold] = useState(0.5) // km
  const [colocations, setColocations] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const calculateDistance = (lat1, lon1, lat2, lon2) => {
    // Haversine formula to calculate distance in km
    const R = 6371 // Earth's radius in km
    const dLat = (lat2 - lat1) * Math.PI / 180
    const dLon = (lon2 - lon1) * Math.PI / 180
    const a = 
      Math.sin(dLat/2) * Math.sin(dLat/2) +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
      Math.sin(dLon/2) * Math.sin(dLon/2)
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a))
    return R * c
  }

  const findColocations = async () => {
    if (!number1 || !number2) {
      setError('Please enter both phone numbers')
      return
    }
    
    setLoading(true)
    setError('')
    try {
      const res1 = await fetchCdr({ term: number1 })
      const res2 = await fetchCdr({ term: number2 })
      
      const records1 = (res1.data.records || []).filter(r => 
        (r.caller === number1 || r.callee === number1) && r.lat && r.lon
      )
      const records2 = (res2.data.records || []).filter(r => 
        (r.caller === number2 || r.callee === number2) && r.lat && r.lon
      )
      
      const matches = []
      
      records1.forEach(r1 => {
        const time1 = new Date(r1.timestamp)
        
        records2.forEach(r2 => {
          const time2 = new Date(r2.timestamp)
          const timeDiff = Math.abs(time2 - time1) / (1000 * 60) // minutes
          
          if (timeDiff <= timeWindow) {
            const distance = calculateDistance(r1.lat, r1.lon, r2.lat, r2.lon)
            
            if (distance <= distanceThreshold) {
              matches.push({
                time1: r1.timestamp,
                time2: r2.timestamp,
                lat1: r1.lat,
                lon1: r1.lon,
                lat2: r2.lat,
                lon2: r2.lon,
                distance: distance.toFixed(2),
                timeDiff: timeDiff.toFixed(1)
              })
            }
          }
        })
      })
      
      setColocations(matches)
      
    } catch (e) {
      setError(e.response?.data?.detail || 'Failed to find co-locations')
    } finally {
      setLoading(false)
    }
  }

  const mapCenter = colocations.length > 0 
    ? [colocations[0].lat1, colocations[0].lon1]
    : [20.5937, 78.9629] // India center

  return (
    <Box>
      <Typography variant="h5" gutterBottom>📍 Co-Location Finder</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Find instances when two suspects were at the same location around the same time
      </Typography>
      
      <Paper sx={{ p: 3, mb: 2 }}>
        <Stack spacing={2}>
          <TextField 
            label="Phone Number 1" 
            value={number1} 
            onChange={e => setNumber1(e.target.value)}
            placeholder="+919876543210"
          />
          <TextField 
            label="Phone Number 2" 
            value={number2} 
            onChange={e => setNumber2(e.target.value)}
            placeholder="+919123456789"
          />
          <Box>
            <Typography gutterBottom>Time Window: {timeWindow} minutes</Typography>
            <Slider 
              value={timeWindow} 
              onChange={(e, v) => setTimeWindow(v)}
              min={10}
              max={180}
              step={10}
            />
          </Box>
          <Box>
            <Typography gutterBottom>Distance Threshold: {distanceThreshold} km</Typography>
            <Slider 
              value={distanceThreshold} 
              onChange={(e, v) => setDistanceThreshold(v)}
              min={0.1}
              max={5}
              step={0.1}
            />
          </Box>
          <Button 
            variant="contained" 
            onClick={findColocations} 
            disabled={loading}
          >
            {loading ? 'Searching...' : 'Find Co-Locations'}
          </Button>
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </Paper>

      {colocations.length > 0 && (
        <>
          <Alert severity="success" sx={{ mb: 2 }}>
            Found {colocations.length} co-location instances
          </Alert>
          <Paper sx={{ p: 2, mb: 2, maxHeight: 200, overflow: 'auto' }}>
            <Stack spacing={1}>
              {colocations.map((col, i) => (
                <Box key={i} sx={{ p: 1, bgcolor: 'action.hover', borderRadius: 1 }}>
                  <Typography variant="body2">
                    <strong>Match {i + 1}:</strong> Distance: {col.distance}km, Time diff: {col.timeDiff}min
                  </Typography>
                  <Typography variant="caption">
                    {new Date(col.time1).toLocaleString()} / {new Date(col.time2).toLocaleString()}
                  </Typography>
                </Box>
              ))}
            </Stack>
          </Paper>
          <Paper sx={{ p: 2 }}>
            <MapContainer center={mapCenter} zoom={12} style={{ height: 500 }}>
              <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
              {colocations.map((col, i) => (
                <React.Fragment key={i}>
                  <CircleMarker center={[col.lat1, col.lon1]} radius={8} color="#F63366">
                    <Popup>Number 1: {new Date(col.time1).toLocaleString()}</Popup>
                  </CircleMarker>
                  <CircleMarker center={[col.lat2, col.lon2]} radius={8} color="#3366F6">
                    <Popup>Number 2: {new Date(col.time2).toLocaleString()}</Popup>
                  </CircleMarker>
                </React.Fragment>
              ))}
            </MapContainer>
          </Paper>
        </>
      )}
      
      {!loading && colocations.length === 0 && number1 && number2 && !error && (
        <Alert severity="info">No co-locations found with current parameters</Alert>
      )}
    </Box>
  )
}
