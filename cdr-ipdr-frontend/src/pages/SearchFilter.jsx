import React, { useEffect, useState } from 'react'
import { Box, Typography, Paper, TextField, Stack, Button } from '@mui/material'
import { fetchCdr } from '../services/api'
import { saveAs } from 'file-saver'
import Papa from 'papaparse'

export default function SearchFilter() {
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(false)
  const [term, setTerm] = useState('')
  const [minDuration, setMinDuration] = useState(0)
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')

  const load = async () => {
    setLoading(true)
    try {
      const res = await fetchCdr({ term, min_duration: minDuration, date_from: dateFrom, date_to: dateTo })
      setRows(res.data.records)
    } catch (e) {
      alert(e.response?.data?.detail || 'Failed to fetch records')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  const downloadCsv = () => {
    const csv = Papa.unparse(rows)
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    saveAs(blob, 'filtered_cdr_data.csv')
  }

  return (
    <Box>
      <Typography variant="h5" gutterBottom>🔍 Search, Filter, and View Records</Typography>
      <Paper sx={{ p:2, mb:2 }}>
        <Stack direction={{ xs:'column', sm:'row' }} spacing={2}>
          <TextField label="Search (Phone/IMEI)" value={term} onChange={e => setTerm(e.target.value)} />
          <TextField label="Min Duration (s)" type="number" value={minDuration} onChange={e => setMinDuration(Number(e.target.value))} />
          <TextField label="Date From" type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} InputLabelProps={{ shrink: true }} />
          <TextField label="Date To" type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} InputLabelProps={{ shrink: true }} />
          <Button variant="contained" onClick={load} disabled={loading}>Apply</Button>
          <Button variant="outlined" onClick={downloadCsv}>Download CSV</Button>
        </Stack>
      </Paper>
      <Paper sx={{ p:2 }}>
        <Typography variant="subtitle2" sx={{ mb:1 }}>Showing {rows.length} records</Typography>
        <Box component="table" sx={{ width:'100%', borderCollapse:'collapse', fontSize:12 }}>
          <thead>
            <tr>
              {['timestamp','caller','callee','duration','imei','lat','lon','call_type','tower_id','network','roaming'].map(h => (
                <th key={h} style={{ border:'1px solid #ddd', padding:4 }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r,i) => (
              <tr key={i}>
                {['timestamp','caller','callee','duration','imei','lat','lon','call_type','tower_id','network','roaming'].map(c => (
                  <td key={c} style={{ border:'1px solid #eee', padding:4 }}>{r[c]}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </Box>
      </Paper>
    </Box>
  )
}
