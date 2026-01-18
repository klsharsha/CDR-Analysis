import React from 'react'
import { Outlet, NavLink, useNavigate } from 'react-router-dom'
import { Box, Drawer, List, ListItemButton, ListItemText, Toolbar, AppBar, Typography, IconButton } from '@mui/material'
import MenuIcon from '@mui/icons-material/Menu'
import LogoutIcon from '@mui/icons-material/Logout'
import { useAuth } from '../context/AuthContext'

const drawerWidth = 240

const links = [
  { to: '/upload', label: '📂 Upload Data' },
  { to: '/search', label: '🔍 Search & Filter' },
  { to: '/analytics', label: '📊 Analytics Dashboard' },
  { to: '/link-analysis', label: '🕵‍♂ Link Analysis' },
  { to: '/sim-imei-swap', label: '📱 SIM/IMEI Swap' },
  { to: '/colocation', label: '📍 Co-Location Finder' },
  { to: '/ai', label: '🤖 Ask AI' },
  { to: '/report', label: '📑 Export Report' }
]

export default function Layout() {
  const { logout, user } = useAuth()
  const navigate = useNavigate()
  const [mobileOpen, setMobileOpen] = React.useState(false)

  const drawer = (
    <div>
      <Toolbar />
      <List>
        {links.map(l => (
          <ListItemButton key={l.to} component={NavLink} to={l.to} onClick={() => setMobileOpen(false)}>
            <ListItemText primary={l.label} />
          </ListItemButton>
        ))}
      </List>
    </div>
  )

  return (
    <Box sx={{ display: 'flex' }}>
      <AppBar position="fixed" sx={{ zIndex: theme => theme.zIndex.drawer + 1 }}>
        <Toolbar>
          <IconButton color="inherit" edge="start" onClick={() => setMobileOpen(!mobileOpen)} sx={{ mr: 2, display: { sm: 'none' } }}>
            <MenuIcon />
          </IconButton>
          <Typography variant="h6" sx={{ flexGrow: 1 }}>CDR/IPDR Investigator</Typography>
          <Typography variant="body2" sx={{ mr: 2 }}>{user}</Typography>
          <IconButton color="inherit" onClick={() => { logout(); navigate('/login') }}>
            <LogoutIcon />
          </IconButton>
        </Toolbar>
      </AppBar>
      <Box component="nav" sx={{ width: { sm: drawerWidth }, flexShrink: { sm: 0 } }}>
        <Drawer
          variant="temporary"
          open={mobileOpen}
            onClose={() => setMobileOpen(false)}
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
      <Box component="main" sx={{ flexGrow: 1, p: 3 }}>
        <Toolbar />
        <Outlet />
      </Box>
    </Box>
  )
}
