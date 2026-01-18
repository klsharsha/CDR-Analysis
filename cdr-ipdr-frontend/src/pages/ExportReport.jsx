import React, { useState } from 'react'
import { Box, Typography, Paper, TextField, Button, Stack, FormControlLabel, Checkbox, RadioGroup, Radio } from '@mui/material'
import { generateReport } from '../services/api'

export default function ExportReport() {
  const [title, setTitle] = useState('CDR Investigation Summary')
  const [orientation, setOrientation] = useState('Portrait')
  const [notes, setNotes] = useState('')
  const [sections, setSections] = useState({ summary:true, topCallers:true, heatmap:true, datatable:false })
  const [loading, setLoading] = useState(false)

  const toggle = key => setSections(s => ({ ...s, [key]: !s[key] }))

  const submit = async () => {
    setLoading(true)
    try {
      const res = await generateReport({
        title,
        orientation,
        notes,
        include_summary: sections.summary,
        include_top_callers: sections.topCallers,
        include_heatmap: sections.heatmap,
        include_datatable: sections.datatable
      })
      const blob = new Blob([res.data], { type: 'application/pdf' })
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = title.replace(/\s+/g,'_').toLowerCase()+'.pdf'
      a.click()
      window.URL.revokeObjectURL(url)
    } catch (e) {
      alert(e.response?.data?.detail || 'Failed to generate report')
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
          <TextField label="Investigator Notes" multiline minRows={4} value={notes} onChange={e => setNotes(e.target.value)} placeholder="Add case details, observations, or conclusions here..." />
          <Typography variant="subtitle1">Include Sections</Typography>
          <FormControlLabel control={<Checkbox checked={sections.summary} onChange={() => toggle('summary')} />} label="Summary Statistics" />
          <FormControlLabel control={<Checkbox checked={sections.topCallers} onChange={() => toggle('topCallers')} />} label="Top Callers Chart" />
          <FormControlLabel control={<Checkbox checked={sections.heatmap} onChange={() => toggle('heatmap')} />} label="Hourly Activity Heatmap" />
          <FormControlLabel control={<Checkbox checked={sections.datatable} onChange={() => toggle('datatable')} />} label="Data Table (First 500 rows)" />
          <Button variant="contained" onClick={submit} disabled={loading}>Generate PDF Report</Button>
        </Stack>
      </Paper>
    </Box>
  )
}
