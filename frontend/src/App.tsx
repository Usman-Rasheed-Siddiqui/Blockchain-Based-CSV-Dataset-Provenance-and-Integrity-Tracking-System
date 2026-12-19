import { Route, Routes } from 'react-router'
import ComingSoon from './pages/ComingSoon'
import Home from './pages/Home'
import Verify from './pages/Verify'

function App() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/verify" element={<Verify />} />
      <Route
        path="/register"
        element={
          <ComingSoon
            first="Register"
            second="a dataset"
            text="Save your CSV's fingerprint on the blockchain so others can verify it. This page is being built next."
          />
        }
      />
      <Route
        path="*"
        element={
          <ComingSoon first="Page" second="not found" text="This page does not exist. Head back to the home page." />
        }
      />
    </Routes>
  )
}

export default App
