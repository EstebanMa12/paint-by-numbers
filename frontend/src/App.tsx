import { Route, Routes } from 'react-router-dom'
import { StudioPage } from './pages/StudioPage'

export default function App() {
  return (
    <div className="app-shell">
      <Routes>
        <Route path="/" element={<StudioPage />} />
      </Routes>
    </div>
  )
}
