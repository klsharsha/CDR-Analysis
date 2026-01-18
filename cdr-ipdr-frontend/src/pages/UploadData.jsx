import React, { useState } from 'react'
import { Box, Typography, Paper, Button, Stack } from '@mui/material'
import { uploadCsv, seedDemo } from '../services/api'

export default function UploadData() {
  const [uploading, setUploading] = useState(false)

  const handleFile = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    const formData = new FormData()
    formData.append('file', file)
    setUploading(true)
    try {
      await uploadCsv(formData)
      alert('File ingested successfully')
    } catch (err) {
      alert(err.response?.data?.detail || 'Upload failed')
    } finally {
      setUploading(false)
    }
  }

  const handleSeed = async () => {
    try {
      await seedDemo()
      alert('Demo dataset loaded.')
    } catch (e) {
      alert(e.response?.data?.detail || 'Seed failed')
    }
  }

  return (
    <Box>
      <Typography variant="h5" gutterBottom>📂 Upload or Seed Data</Typography>
      <Paper sx={{ p:3 }}>
        <Stack spacing={2}>
          <input type="file" accept=".csv" onChange={handleFile} disabled={uploading} />
          <Button variant="contained" onClick={handleSeed}>Load Demo Dataset (250 rows)</Button>
        </Stack>
      </Paper>
    </Box>
  )
}
