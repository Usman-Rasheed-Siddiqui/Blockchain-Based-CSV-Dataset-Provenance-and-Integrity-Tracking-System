import { Route, Routes } from 'react-router'
import About from './pages/About'
import ComingSoon from './pages/ComingSoon'
import Home from './pages/Home'
import Verify from './pages/Verify'
import Layout from './site/Layout'

function App() {
  return (
    <Routes>
      {/* every page sits inside Layout, which holds the shared header and footer */}
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="verify" element={<Verify />} />
        <Route path="about" element={<About />} />
        <Route
          path="register"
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
      </Route>
    </Routes>
  )
}

export default App
