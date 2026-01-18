import React, { useEffect, useState } from 'react'
import { Box, Typography, Paper, Stack, Autocomplete, TextField } from '@mui/material'
import { fetchAnalytics, fetchTopCallers, fetchHeatmap, fetchTimeline } from '../services/api'
import Plotly from 'plotly.js/dist/plotly'
import { MapContainer, TileLayer, CircleMarker, Popup } from 'react-leaflet'

export default function AnalyticsDashboard() {
  const [overview, setOverview] = useState(null)
  const [topCallers, setTopCallers] = useState([])
  const [heatmap, setHeatmap] = useState([])
  const [timeline, setTimeline] = useState([])
  const [numbers, setNumbers] = useState([])
  const [focusNumbers, setFocusNumbers] = useState([])

  const load = async () => {
    try {
      const [ov, tc, hm, tl] = await Promise.all([
        fetchAnalytics(),
        fetchTopCallers({ limit: 15 }),
        fetchHeatmap(),
        fetchTimeline()
      ])
      setOverview(ov.data)
      setTopCallers(tc.data.items)
      setHeatmap(hm.data.matrix)
      setTimeline(tl.data.points)
      setNumbers(ov.data.unique_numbers || [])
    } catch (e) {
      alert(e.response?.data?.detail || 'Failed loading analytics')
    }
  }

  useEffect(() => { load() }, [])

  // Charts rendering helpers using Plotly imperative API
  useEffect(() => {
    if (topCallers.length) {
      const labels = topCallers.map(d => d.caller)
      const counts = topCallers.map(d => d.count)
      Plotly.newPlot('topCallers', [{
        type:'bar', x: counts, y: labels, orientation:'h', text: counts, textposition:'auto'
      }], { title: 'Top Callers', margin:{l:100} })
    }
  }, [topCallers])

  useEffect(() => {
    if (heatmap.length) {
      Plotly.newPlot('heatmapChart', [{
        z: heatmap.map(r => r.values), x: heatmap[0].call_types, y: heatmap.map(r => r.hour), type:'heatmap', colorscale:'Reds'
      }], { title:'Hourly Activity Heatmap' })
    }
  }, [heatmap])

  useEffect(() => {
    if (timeline.length) {
      Plotly.newPlot('timelineChart', [{
        x: timeline.map(p => p.date), y: timeline.map(p => p.count), type:'scatter', mode:'lines'
      }], { title:'Call Volume Timeline' })
    }
  }, [timeline])

  return (
    <Box>
      <Typography variant="h5" gutterBottom>📊 Interactive Analytics Dashboard</Typography>
      {overview && (
        <Paper sx={{ p:2, mb:2 }}>
          <Stack direction={{ xs:'column', sm:'row' }} spacing={2}>
            <Box><Typography variant="subtitle2">Total Records</Typography><Typography>{overview.total_records}</Typography></Box>
            <Box><Typography variant="subtitle2">Total Call Minutes</Typography><Typography>{overview.total_call_minutes}</Typography></Box>
            <Box><Typography variant="subtitle2">Avg Duration (s)</Typography><Typography>{overview.avg_duration}</Typography></Box>
            <Box><Typography variant="subtitle2">Unique Numbers</Typography><Typography>{overview.unique_numbers_count}</Typography></Box>
          </Stack>
        </Paper>
      )}

      <Paper sx={{ p:2, mb:2 }}>
        <Autocomplete multiple options={numbers} value={focusNumbers} onChange={(e,v) => setFocusNumbers(v)} renderInput={(params) => <TextField {...params} label="Focus Numbers" placeholder="Select numbers" />} />
      </Paper>

      <Stack direction={{ xs:'column', md:'row' }} spacing={2}>
        <Paper sx={{ p:2, flex:1 }}><div id="topCallers" style={{ height:400 }} /></Paper>
        <Paper sx={{ p:2, flex:1 }}><div id="heatmapChart" style={{ height:400 }} /></Paper>
      </Stack>

      <Paper sx={{ p:2, mt:2 }}><div id="timelineChart" style={{ height:400 }} /></Paper>

      {overview?.geo && (
        <Paper sx={{ p:2, mt:2 }}>
          <Typography variant="subtitle1" gutterBottom>Geospatial Call Distribution</Typography>
          <MapContainer center={[overview.geo.center_lat, overview.geo.center_lon]} zoom={5} style={{ height:500 }}>
            <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
            {overview.geo.points.map((p,i) => (
              <CircleMarker key={i} center={[p.lat, p.lon]} radius={4} color={focusNumbers.includes(p.caller)||focusNumbers.includes(p.callee)?'#F63366':'blue'}>
                <Popup>Caller: {p.caller}<br/>Callee: {p.callee}<br/>Time: {p.timestamp}</Popup>
              </CircleMarker>
            ))}
          </MapContainer>
        </Paper>
      )}
    </Box>
  )
}
